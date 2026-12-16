/**
 * ResponsesApi.ts
 *
 * Handles the OpenAI Responses API (POST /v1/responses).
 * Supports server-side conversation context via previous_response_id.
 */

import type { BackendConfig } from '../config/Settings.ts';
import type { AgentEvent } from './AgentEvent.ts';
import { parseSSEEvents } from './StreamParser.ts';
import { authedFetch, bearerHeaders, type TokenProvider } from '../auth/TokenProvider.ts';

/**
 * A non-2xx answer from `POST /v1/responses`. Carries the HTTP status so
 * callers can tell "this server has no such endpoint" (404/405/501) from a
 * real failure without parsing the message. Only ever thrown before any text
 * has been yielded.
 */
export class ResponsesApiError extends Error {
  constructor(
    readonly status: number,
    body: string
  ) {
    super(`Responses API error ${status}: ${body}`);
    this.name = 'ResponsesApiError';
  }
}

export class ResponsesApi {
  private previousResponseId?: string;
  private contextProvider?: TokenProvider;
  private contextEpoch?: number;

  constructor(
    private config: BackendConfig,
    private tokenProvider?: TokenProvider
  ) {}

  updateConfig(config: BackendConfig): void {
    if (this.config.baseUrl !== config.baseUrl || this.config.model !== config.model ||
        this.config.authMode !== config.authMode ||
        this.config.apiKey !== config.apiKey || this.config.oidcIssuer !== config.oidcIssuer ||
        this.config.oidcClientId !== config.oidcClientId || this.config.backendKind !== config.backendKind) {
      this.clearContext();
    }
    this.config = config;
  }

  setTokenProvider(provider: TokenProvider | undefined): void {
    if (this.tokenProvider !== provider) this.clearContext();
    this.tokenProvider = provider;
  }

  clearContext(): void {
    this.previousResponseId = undefined;
    this.contextProvider = this.tokenProvider;
    this.contextEpoch = this.tokenProvider?.getSessionEpoch?.();
  }

  async *send(userText: string, signal?: AbortSignal, assertTurnCurrent: () => void = () => undefined): AsyncGenerator<string> {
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
    if (this.contextProvider !== requestProvider || this.contextEpoch !== sessionEpoch) {
      this.clearContext();
    }
    const priorResponseId = this.previousResponseId;
    let response = await this.postResponse(userText, signal, requestConfig, requestProvider, priorResponseId, assertCurrent);
    assertCurrent();

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      assertCurrent();
      // Server-side context can expire (e.g. it aged out); if this looks
      // like that, drop it and retry once as a fresh turn instead of
      // surfacing a raw API error the user can't do anything about.
      if (this.isExpiredContextError(response.status, errText) && priorResponseId) {
        this.previousResponseId = undefined;
        response = await this.postResponse(userText, signal, requestConfig, requestProvider, undefined, assertCurrent);
        assertCurrent();
        if (!response.ok) {
          const retryErrText = await response.text().catch(() => '');
          assertCurrent();
          throw new ResponsesApiError(response.status, retryErrText);
        }
      } else {
        throw new ResponsesApiError(response.status, errText);
      }
    }

    if (requestConfig.streaming) {
      for await (const evt of parseSSEEvents(response)) {
        assertCurrent();
        if (evt.type === 'text' && evt.delta) yield evt.delta;
        else if (evt.type === 'response_id') {
          this.previousResponseId = evt.id;
          this.contextProvider = requestProvider;
          this.contextEpoch = sessionEpoch;
        }
      }
    } else {
      const data = await response.json() as {
        id?: string;
        output_text?: string;
      };
      assertCurrent();
      if (data.id) {
        this.previousResponseId = data.id;
        this.contextProvider = requestProvider;
        this.contextEpoch = sessionEpoch;
      }
      yield data.output_text ?? '';
    }
  }

  private async postResponse(
    userText: string,
    signal: AbortSignal | undefined,
    requestConfig: BackendConfig,
    requestProvider: TokenProvider | undefined,
    priorResponseId: string | undefined,
    assertCurrent: () => void
  ): Promise<Response> {
    assertCurrent();
    const body: Record<string, unknown> = {
      model: requestConfig.model,
      input: userText,
      instructions: requestConfig.systemPrompt,
      stream: requestConfig.streaming,
    };

    if (requestConfig.storeContext) {
      body['store'] = true;
      if (priorResponseId) {
        body['previous_response_id'] = priorResponseId;
      }
    }

    const url = `${requestConfig.baseUrl}/v1/responses`;
    return authedFetch(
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
  }

  /**
   * Heuristically detect an expired/unknown `previous_response_id` from
   * OpenAI's Responses API. There's no dedicated error code for this — it
   * surfaces as a 400 (or 404) whose message names the response id — so we
   * match on the wording OpenAI uses rather than a structured field.
   */
  private isExpiredContextError(status: number, body: string): boolean {
    if (status !== 400 && status !== 404) return false;
    return /previous_response_id|previous response/i.test(body);
  }

  /**
   * Structured-event wrapper for symmetry with ChatCompletions.sendEvents.
   * The OpenAI Responses API does not emit agent_* events itself, so this is
   * just a text→event lift; the hub never routes Responses-shape traffic.
   */
  async *sendEvents(
    userText: string,
    signal?: AbortSignal,
    assertTurnCurrent?: () => void
  ): AsyncGenerator<AgentEvent> {
    for await (const delta of this.send(userText, signal, assertTurnCurrent)) {
      if (delta) yield { type: 'text', delta };
    }
  }
}
