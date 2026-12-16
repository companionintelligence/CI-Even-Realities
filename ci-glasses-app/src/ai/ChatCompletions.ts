/**
 * ChatCompletions.ts
 *
 * Handles OpenAI-compatible Chat Completions API (POST /v1/chat/completions).
 * Manages client-side conversation history.
 */

import { CES_BRIDGE, type BackendConfig } from '../config/Settings.ts';
import type { AgentEvent } from './AgentEvent.ts';
import { parseSSEEvents } from './StreamParser.ts';
import { authedFetch, bearerHeaders, type TokenProvider } from '../auth/TokenProvider.ts';

export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Backoff schedule between reconnect attempts, in ms; last value repeats. */
const RECONNECT_BACKOFF_MS = [500, 1500, 3000];
const MAX_RECONNECTS = RECONNECT_BACKOFF_MS.length;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ChatCompletions {
  private history: Message[] = [];
  private historyProvider?: TokenProvider;
  private historyEpoch?: number;

  constructor(
    private config: BackendConfig,
    private tokenProvider?: TokenProvider
  ) {}

  updateConfig(config: BackendConfig): void {
    if (this.config.baseUrl !== config.baseUrl || this.config.model !== config.model ||
        this.config.authMode !== config.authMode ||
        this.config.apiKey !== config.apiKey || this.config.oidcIssuer !== config.oidcIssuer ||
        this.config.oidcClientId !== config.oidcClientId || this.config.backendKind !== config.backendKind) {
      this.clearHistory();
    }
    this.config = config;
  }

  setTokenProvider(provider: TokenProvider | undefined): void {
    if (this.tokenProvider !== provider) this.clearHistory();
    this.tokenProvider = provider;
  }

  clearHistory(): void {
    this.history = [];
    this.historyProvider = this.tokenProvider;
    this.historyEpoch = this.tokenProvider?.getSessionEpoch?.();
  }

  getHistory(): ReadonlyArray<Message> {
    return this.history;
  }

  /** Only replay complete pairs in a deliberately reopened, same-recipient chat. */
  restoreConversation(messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>): void {
    this.clearHistory();
    const pairs: Message[] = [];
    for (let i = 1; i < messages.length; i++) {
      const user = messages[i - 1], reply = messages[i];
      if (user.role === 'user' && reply.role === 'assistant' && reply.content.trim()) {
        pairs.push({ role: 'user', content: user.content }, { role: 'assistant', content: reply.content });
      }
    }
    const count = Math.max(0, Math.floor(this.config.maxHistoryMessages / 2)) * 2;
    this.history = count ? pairs.slice(-count) : [];
  }

  /**
   * Backwards-compatible text-only generator. Equivalent to filtering
   * `sendEvents` to text deltas; preserved so existing callers that only
   * care about text continue to work.
   */
  async *send(userText: string, signal?: AbortSignal): AsyncGenerator<string> {
    for await (const evt of this.sendEvents(userText, signal)) {
      if (evt.type === 'text' && evt.delta) yield evt.delta;
      if (evt.type === 'error') throw new Error(evt.message);
    }
  }

  /**
   * Structured event generator. Yields text deltas plus any agent_* events
   * the backend hub emits (permission prompts, status changes, etc.).
   */
  async *sendEvents(
    userText: string,
    signal?: AbortSignal,
    metadata?: Record<string, unknown>,
    assertTurnCurrent: () => void = () => undefined
  ): AsyncGenerator<AgentEvent> {
    const requestConfig = this.config;
    const requestProvider = this.tokenProvider;
    const sessionEpoch = requestProvider?.getSessionEpoch?.();
    const assertCurrent = () => {
      signal?.throwIfAborted();
      assertTurnCurrent();
      if (this.config !== requestConfig || this.tokenProvider !== requestProvider ||
          requestProvider?.getSessionEpoch?.() !== sessionEpoch) {
        throw new Error('Companion session or backend settings changed. Send the request again.');
      }
    };
    assertCurrent();
    if (this.historyProvider !== requestProvider || this.historyEpoch !== sessionEpoch) {
      this.clearHistory();
    }
    // Push user message after confirming the request succeeds so that a
    // network or API error does not leave an orphaned message in history
    // that would corrupt the conversation context on the next call.
    const userMessage: Message = { role: 'user', content: userText };

    const localDemo = requestConfig.baseUrl.replace(/\/+$/, '') === CES_BRIDGE &&
      ['auto', 'local-llm'].includes(requestConfig.backendKind) && !requestConfig.useMemory;
    const systemPrompt = localDemo
      ? requestConfig.systemPrompt + '\nAnswer in one short sentence or up to five brief list items. ' +
        'This demo has only the current conversation. You cannot access Companion Memory, ' +
        'account details, personal files or external tools. Say so when asked. Never guess the user’s identity.'
      : requestConfig.systemPrompt;
    const messages: Message[] = [
      { role: 'system', content: systemPrompt },
      ...this.history,
      userMessage,
    ];

    const body: Record<string, unknown> = {
      model: requestConfig.model,
      messages,
      stream: requestConfig.streaming,
    };
    if (metadata) body['metadata'] = metadata;

    const url = `${requestConfig.baseUrl}/v1/chat/completions`;
    const response = await authedFetch(
      requestProvider,
      requestConfig.apiKey,
      url,
      requestConfig.authMode,
      (bearer) => ({
        method: 'POST',
        headers: {
          ...bearerHeaders(bearer),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal,
      }),
      () => { try { assertCurrent(); return true; } catch { return false; } }
    );
    assertCurrent();

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      assertCurrent();
      throw new Error(
        `Chat Completions error ${response.status}: ${errText}`
      );
    }

    // Request succeeded — commit the user message to history.
    this.history.push(userMessage);
    this.historyProvider = requestProvider;
    this.historyEpoch = sessionEpoch;

    let assistantContent = '';
    if (requestConfig.streaming) {
      const sessionId =
        typeof metadata?.['session_id'] === 'string'
          ? (metadata['session_id'] as string)
          : undefined;
      for await (const evt of this.streamWithResume(response, sessionId, signal, requestConfig, requestProvider, assertCurrent)) {
        assertCurrent();
        if (evt.type === 'text') assistantContent += evt.delta;
        yield evt;
      }
    } else {
      const data = await response.json() as {
        choices: Array<{ message: { content: string } }>;
      };
      assertCurrent();
      assistantContent = data.choices[0]?.message?.content ?? '';
      if (assistantContent) yield { type: 'text', delta: assistantContent };
    }

    assertCurrent();
    this.history.push({ role: 'assistant', content: assistantContent });

    // Trim history to stay within the configured budget. Keep an even number
    // of entries so that user/assistant turns stay paired. Oldest messages
    // are dropped first (slice from the end).
    const configuredMax = requestConfig.maxHistoryMessages;
    const max =
      configuredMax <= 0
        ? 0
        : configuredMax % 2 === 0
          ? configuredMax
          : configuredMax - 1;
    if (this.history.length > max) {
      this.history = this.history.slice(this.history.length - max);
    }
  }

  /**
   * Consume an SSE response, reconnecting through the agent-hub's resume
   * endpoint if the connection drops (or ends without `[DONE]`) mid-turn —
   * so a dropped wifi link or a backgrounded WebView loses at most a few
   * seconds of text instead of the whole in-flight answer. Only attempted
   * when a `sessionId` is available (hub-routed traffic); a deliberate
   * abort via `signal` is never retried. Plain OpenAI backends don't expose
   * a resume endpoint, so a reconnect attempt there just 404s once and the
   * original error surfaces — no special-casing needed.
   */
  private async *streamWithResume(
    initialResponse: Response,
    sessionId: string | undefined,
    signal: AbortSignal | undefined,
    requestConfig: BackendConfig,
    requestProvider: TokenProvider | undefined,
    assertCurrent: () => void
  ): AsyncGenerator<AgentEvent> {
    let response: Response | null = initialResponse;
    let cursor = -1;
    let attempt = 0;

    while (response) {
      try {
        const gen = parseSSEEvents(response);
        let sawDone = false;
        while (true) {
          const next = await gen.next();
          assertCurrent();
          if (next.done) {
            sawDone = next.value === true;
            break;
          }
          cursor++;
          yield next.value;
        }
        if (sawDone) return;
        throw new Error('SSE stream ended before [DONE]');
      } catch (e) {
        assertCurrent();
        if (signal?.aborted) throw e;
        if (!sessionId || attempt >= MAX_RECONNECTS) throw e;
        await sleep(
          RECONNECT_BACKOFF_MS[attempt] ??
            RECONNECT_BACKOFF_MS[RECONNECT_BACKOFF_MS.length - 1]!
        );
        assertCurrent();
        attempt++;
        response = await this.reconnectStream(sessionId, cursor, signal, requestConfig, requestProvider, assertCurrent);
        if (!response) throw e;
      }
    }
  }

  private async reconnectStream(
    sessionId: string,
    after: number,
    signal: AbortSignal | undefined,
    requestConfig: BackendConfig,
    requestProvider: TokenProvider | undefined,
    assertCurrent: () => void
  ): Promise<Response | null> {
    try {
      assertCurrent();
      const url = `${requestConfig.baseUrl}/v1/chat/completions/stream?session_id=${encodeURIComponent(sessionId)}&after=${after}`;
      const res = await authedFetch(
        requestProvider,
        requestConfig.apiKey,
        url,
        requestConfig.authMode,
        (bearer) => ({
          headers: bearerHeaders(bearer),
          signal,
        }),
        () => { try { assertCurrent(); return true; } catch { return false; } }
      );
      assertCurrent();
      return res.ok ? res : null;
    } catch {
      return null;
    }
  }
}
