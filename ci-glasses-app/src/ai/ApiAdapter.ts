/**
 * ApiAdapter.ts
 *
 * Unified adapter layer that speaks both Chat Completions and the Responses API
 * to any OpenAI-compatible backend. Handles auto-detection of supported API shape.
 */

import type { BackendConfig } from '../config/Settings.ts';
import type { AgentEvent } from './AgentEvent.ts';
import { ChatCompletions } from './ChatCompletions.ts';
import { ResponsesApi, ResponsesApiError } from './ResponsesApi.ts';
import { assertPortalTransport, authedFetch, bearerHeaders, type TokenProvider } from '../auth/TokenProvider.ts';

/**
 * Backend kinds that must route through the agent-hub (which speaks Chat
 * Completions). The Responses API is OpenAI-hosted and incompatible with the
 * hub's custom event surface.
 */
const HUB_ROUTED_KINDS = new Set<BackendConfig['backendKind']>([
  'claude-cli',
  'codex-cli',
  'openclaw',
  'opencode',
  'local-llm',
  'hermes',
  'memory',
  'auto',
]);

/** HTTP statuses that mean "this server has no such endpoint". */
const ENDPOINT_MISSING_STATUSES = new Set([404, 405, 501]);

interface AgentHubCapabilities {
  service: 'ci-glasses-agent-hub';
  version: 1;
  auth: 'portal' | 'static' | 'local';
  kinds: BackendConfig['backendKind'][];
  defaultRoute: BackendConfig['backendKind'] | null;
  features: {
    transcription: boolean;
    memoryAugmentation: boolean;
  };
}

interface ConnectionResult {
  reachable: boolean;
  supportsCompletions: boolean;
  supportsResponses: boolean;
  error?: string;
  /** Present only after the bridge accepted the same bearer used for chat. */
  hub?: AgentHubCapabilities;
}

function failedConnection(error: string): ConnectionResult {
  return { reachable: false, supportsCompletions: false, supportsResponses: false, error };
}

export class ApiAdapter {
  private chatCompletions: ChatCompletions;
  private responsesApi: ResponsesApi;
  private responsesApiSupported?: boolean;
  /** In-flight probe promise, cached so concurrent callers share one request. */
  private responsesApiProbe?: Promise<boolean>;

  constructor(
    private config: BackendConfig,
    private tokenProvider?: TokenProvider
  ) {
    this.chatCompletions = new ChatCompletions(config, tokenProvider);
    this.responsesApi = new ResponsesApi(config, tokenProvider);
  }

  updateConfig(config: BackendConfig): void {
    this.config = config;
    this.chatCompletions.updateConfig(config);
    this.responsesApi.updateConfig(config);
    // Reset cached capability when URL or mode changes
    this.responsesApiSupported = undefined;
    this.responsesApiProbe = undefined;
  }

  /** Swap the auth strategy (e.g. after sign-in / sign-out). */
  setTokenProvider(provider: TokenProvider | undefined): void {
    this.tokenProvider = provider;
    this.chatCompletions.setTokenProvider(provider);
    this.responsesApi.setTokenProvider(provider);
  }

  clearHistory(): void {
    this.chatCompletions.clearHistory();
    this.responsesApi.clearContext();
  }

  restoreConversation(messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>): void {
    this.responsesApi.clearContext();
    this.chatCompletions.restoreConversation(messages);
  }

  async *sendMessage(userText: string, signal?: AbortSignal): AsyncGenerator<string> {
    for await (const evt of this.sendMessageEvents(userText, signal)) {
      if (evt.type === 'text' && evt.delta) yield evt.delta;
      if (evt.type === 'error') throw new Error(evt.message);
    }
  }

  /**
   * Structured-event variant of {@link sendMessage}. Yields text deltas and
   * any agent_* events (permission prompts, status) emitted by the hub.
   *
   * Hub-routed backend kinds (claude-cli, codex-cli, openclaw, local-llm)
   * always use Chat Completions regardless of the configured API mode — the
   * hub does not speak the Responses API and the custom SSE event surface
   * lives on the chat completions endpoint.
   */
  async *sendMessageEvents(
    userText: string,
    signal?: AbortSignal,
    metadata?: Record<string, unknown>,
    assertTurnCurrent: () => void = () => undefined
  ): AsyncGenerator<AgentEvent> {
    assertTurnCurrent();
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
    const forceCompletions = HUB_ROUTED_KINDS.has(requestConfig.backendKind);
    const useResponses = forceCompletions
      ? false
      : await this.shouldUseResponsesApi(requestConfig, signal);

    // Throw immediately if the signal was aborted while waiting on the probe.
    assertCurrent();

    if (useResponses) {
      try {
        yield* this.responsesApi.sendEvents(userText, signal, assertCurrent);
        assertCurrent();
        return;
      } catch (e) {
        assertCurrent();
        if (!this.isEndpointMissing(e, requestConfig)) throw e;
        // The OPTIONS probe said the Responses API exists but the real POST
        // says it doesn't. Servers with global CORS handling (agent-hub,
        // Express `cors()`, …) answer a preflight 2xx for ANY path, so the
        // probe cannot be trusted. ResponsesApiError is only thrown before any
        // text is yielded, so retrying this turn on Chat Completions can't
        // duplicate output. Remember it so later turns skip the dead endpoint.
        if (this.config === requestConfig) this.responsesApiSupported = false;
      }
    }

    assertCurrent();
    const meta = {
      ...(metadata ?? {}),
      agent_kind: requestConfig.backendKind,
    };
    yield* this.chatCompletions.sendEvents(userText, signal, meta, assertCurrent);
  }

  /**
   * Whether `e` means the Responses endpoint doesn't exist and we may retry on
   * Chat Completions. Only in `auto` mode — an explicit `responses` choice must
   * surface its error — and only for endpoint-missing statuses, so a real
   * server failure (500, …) is never silently masked.
   */
  private isEndpointMissing(e: unknown, config: BackendConfig): boolean {
    return (
      config.apiMode === 'auto' &&
      e instanceof ResponsesApiError &&
      ENDPOINT_MISSING_STATUSES.has(e.status)
    );
  }

  /**
   * Send an approval (or denial) for a `permission_prompt` event to the hub.
   *
   * Returns true if the hub acknowledged the approval. Non-hub backend kinds
   * (`openai`) never emit prompts, so this is a no-op.
   */
  async approvePrompt(
    sessionId: string,
    promptId: string,
    optionId: string,
    signal?: AbortSignal
  ): Promise<boolean> {
    if (!HUB_ROUTED_KINDS.has(this.config.backendKind)) return false;
    const requestConfig = this.config;
    const requestProvider = this.tokenProvider;
    const url = `${this.config.baseUrl}/v1/sessions/${encodeURIComponent(sessionId)}/approve`;
    const res = await authedFetch(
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
        body: JSON.stringify({ prompt_id: promptId, option_id: optionId }),
        signal,
      }),
      () => this.config === requestConfig && this.tokenProvider === requestProvider
    );
    return res.ok;
  }

  /**
   * Cancel an in-flight turn when abandoning the session. A new streaming
   * turn supersedes the previous one at the Hub. Do not race a session-wide
   * cancellation against a replacement POST to the same session. A
   * dropped client connection no longer cancels a turn on its own (it may
   * reconnect and resume — see {@link sendMessageEvents}), so callers must
   * call this explicitly wherever the app itself decides a turn is done.
   * Best-effort: failures are swallowed since the hub's own inactivity/
   * wall-clock timeouts still bound an abandoned turn's lifetime. Non-hub
   * backend kinds (`openai`) have no server-side turn to cancel.
   */
  async cancelSession(sessionId: string, signal?: AbortSignal): Promise<void> {
    if (!HUB_ROUTED_KINDS.has(this.config.backendKind)) return;
    try {
      const requestConfig = this.config;
      const requestProvider = this.tokenProvider;
      const url = `${this.config.baseUrl}/v1/sessions/${encodeURIComponent(sessionId)}/cancel`;
      await authedFetch(
        requestProvider,
        requestConfig.apiKey,
        url,
        requestConfig.authMode,
        (bearer) => ({
          method: 'POST',
          headers: bearerHeaders(bearer),
          signal,
        }),
        () => this.config === requestConfig && this.tokenProvider === requestProvider
      );
    } catch {
      // Best-effort — see doc comment above.
    }
  }

  /**
   * Test whether the configured backend is reachable.
   * Returns an object describing success/failure and which APIs are supported.
   */
  async testConnection(): Promise<ConnectionResult> {
    // Agent Hub answers OPTIONS before authentication, so a preflight cannot
    // establish that the owner's route works. Hub-routed modes must complete
    // an authenticated health + capability check and fail closed on any error.
    try {
      assertPortalTransport(`${this.config.baseUrl}/healthz`, this.config.authMode, this.tokenProvider);
    } catch (e) {
      return failedConnection(e instanceof Error ? e.message : String(e));
    }
    if (this.config.authMode === 'oidc') {
      try {
        if (!await this.tokenProvider?.getBearer()) {
          return failedConnection('Sign in with Companion Intelligence before testing this connection.');
        }
      } catch (e) {
        return failedConnection(`Companion sign-in is unavailable: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const expectsBridge = HUB_ROUTED_KINDS.has(this.config.backendKind) ||
      (this.config.authMode === 'oidc' && this.config.oidcClientId === 'ci-even');
    if (expectsBridge) {
      return this.testExpectedBridgeConnection();
    }

    // Generic OpenAI backends may have no /healthz endpoint. Probe it without
    // credentials (including on HTTP), then preserve the legacy API probes.
    try {
      const health = await fetch(`${this.config.baseUrl}/healthz`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
      });
      if (health.ok) {
        const data = (await health.json()) as { service?: unknown };
        if (data.service === 'ci-glasses-agent-hub') {
          return this.testAgentHubConnection();
        }
      }
    } catch {
      // A generic backend can still be usable without a health endpoint.
    }

    let supportsCompletions = false;
    let supportsResponses = false;
    let error: string | undefined;

    try {
      // Probe Chat Completions
      const completionsRes = await fetch(
        `${this.config.baseUrl}/v1/chat/completions`,
        { method: 'OPTIONS', signal: AbortSignal.timeout(5000) }
      );
      supportsCompletions = completionsRes.ok || completionsRes.status === 405;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }

    try {
      // Probe Responses API
      const responsesRes = await fetch(
        `${this.config.baseUrl}/v1/responses`,
        { method: 'OPTIONS', signal: AbortSignal.timeout(5000) }
      );
      supportsResponses = responsesRes.ok || responsesRes.status === 405;
    } catch (e) {
      // Surface the responses probe error only when the completions probe
      // did not already set one, so partial failures are visible to the user.
      if (!error) {
        error = e instanceof Error ? e.message : String(e);
      }
    }

    return {
      reachable: supportsCompletions || supportsResponses,
      supportsCompletions,
      supportsResponses,
      error,
    };
  }

  private async testExpectedBridgeConnection(): Promise<ConnectionResult> {
    let health: Response;
    try {
      const requestConfig = this.config;
      const requestProvider = this.tokenProvider;
      const url = `${this.config.baseUrl}/healthz`;
      health = await authedFetch(
        requestProvider,
        requestConfig.authMode === 'oidc' ? undefined : requestConfig.apiKey,
        url,
        requestConfig.authMode,
        (bearer) => ({
          headers: bearerHeaders(bearer),
          redirect: 'manual',
          signal: AbortSignal.timeout(5000),
        }),
        () => this.config === requestConfig && this.tokenProvider === requestProvider
      );
    } catch (e) {
      return failedConnection(`Companion bridge health check failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (health.type === 'opaqueredirect' || (health.status >= 300 && health.status < 400)) {
      return failedConnection('Companion bridge health check redirected to sign-in.');
    }
    if (!health.ok) {
      return failedConnection(`Companion bridge health check failed (HTTP ${health.status}).`);
    }
    try {
      const data = (await health.json()) as { service?: unknown };
      if (data.service !== 'ci-glasses-agent-hub') {
        return failedConnection('The configured backend is not Companion Agent Hub.');
      }
    } catch {
      return failedConnection('Companion bridge health check returned invalid JSON.');
    }
    return this.testAgentHubConnection();
  }

  private async testAgentHubConnection(): Promise<ConnectionResult> {
    let res: Response;
    try {
      const requestConfig = this.config;
      const requestProvider = this.tokenProvider;
      const url = `${this.config.baseUrl}/v1/capabilities`;
      res = await authedFetch(
        requestProvider,
        requestConfig.authMode === 'oidc' ? undefined : requestConfig.apiKey,
        url,
        requestConfig.authMode,
        (bearer) => ({
          headers: bearerHeaders(bearer),
          redirect: 'manual',
          signal: AbortSignal.timeout(5000),
        }),
        () => this.config === requestConfig && this.tokenProvider === requestProvider
      );
    } catch (e) {
      return {
        reachable: false,
        supportsCompletions: false,
        supportsResponses: false,
        error: `Companion bridge check failed: ${e instanceof Error ? e.message : String(e)}`,
      };
    }

    if (!res.ok) {
      return {
        reachable: false,
        supportsCompletions: false,
        supportsResponses: false,
        error: res.status === 401
          ? 'Companion bridge rejected this sign-in or API key (HTTP 401).'
          : `Companion bridge capability check failed (HTTP ${res.status}).`,
      };
    }

    let hub: AgentHubCapabilities;
    try {
      hub = (await res.json()) as AgentHubCapabilities;
      if (
        hub.service !== 'ci-glasses-agent-hub' ||
        hub.version !== 1 ||
        !['portal', 'static', 'local'].includes(hub.auth) ||
        !Array.isArray(hub.kinds) ||
        (hub.defaultRoute !== null && typeof hub.defaultRoute !== 'string') ||
        typeof hub.features?.transcription !== 'boolean' ||
        typeof hub.features?.memoryAugmentation !== 'boolean'
      ) throw new Error('invalid capability response');
    } catch {
      return {
        reachable: false,
        supportsCompletions: false,
        supportsResponses: false,
        error: 'Companion bridge returned invalid capabilities.',
      };
    }

    if (this.config.authMode === 'oidc' && hub.auth !== 'portal') {
      return failedConnection('Companion bridge did not authenticate this Portal sign-in.');
    }

    const selectedKind = this.config.backendKind === 'auto'
      ? hub.defaultRoute
      : this.config.backendKind;
    const blocked = selectedKind === null || !hub.kinds.includes(selectedKind);
    const memoryBlocked = this.config.useMemory && !hub.features.memoryAugmentation;
    const responsesOnly =
      this.config.backendKind === 'openai' && this.config.apiMode === 'responses';
    const error = blocked
      ? selectedKind === null
        ? 'No default route is available for this Companion bridge credential.'
        : `${selectedKind} is unavailable for this Companion bridge credential.`
      : memoryBlocked
        ? 'Companion Memory is unavailable for this bridge credential.'
        : responsesOnly
          ? 'Companion bridge uses Chat Completions; change API Mode from Responses API.'
          : undefined;

    return {
      reachable: !error,
      supportsCompletions: true,
      supportsResponses: false,
      ...(error ? { error } : {}),
      hub,
    };
  }

  private async shouldUseResponsesApi(config: BackendConfig, signal?: AbortSignal): Promise<boolean> {
    switch (config.apiMode) {
      case 'responses':
        return true;
      case 'completions':
        return false;
      case 'auto':
        if (this.responsesApiSupported !== undefined) {
          return this.responsesApiSupported;
        }
        // Short-circuit if the caller already aborted before the probe starts.
        signal?.throwIfAborted();
        // Cache the in-flight promise so that concurrent callers all await the
        // same OPTIONS probe instead of each launching a redundant request.
        // If the probe rejects (e.g. aborted or network error), clear the cache
        // so the next call can start a fresh probe.
        if (!this.responsesApiProbe) {
          const probe = this.probeResponsesApi(config, signal).then(
            (result) => {
              if (this.config === config && this.responsesApiProbe === probe) {
                this.responsesApiSupported = result;
              }
              return result;
            },
            (err: unknown) => {
              // Clear the cached probe so a subsequent caller can retry.
              if (this.responsesApiProbe === probe) this.responsesApiProbe = undefined;
              throw err;
            }
          );
          this.responsesApiProbe = probe;
        }
        return this.responsesApiProbe;
    }
  }

  private async probeResponsesApi(config: BackendConfig, signal?: AbortSignal): Promise<boolean> {
    try {
      // Combine the caller's AbortSignal with an internal timeout so the probe
      // is cancelled immediately when the user aborts (e.g. double-tap to
      // clear), rather than waiting for the full 3-second timeout to expire.
      const timeout = AbortSignal.timeout(3000);
      const combinedSignal =
        signal
          ? AbortSignal.any([signal, timeout])
          : timeout;
      const res = await fetch(`${config.baseUrl}/v1/responses`, {
        method: 'OPTIONS',
        signal: combinedSignal,
      });
      return res.ok || res.status === 405;
    } catch (e) {
      // Re-throw AbortErrors so the caller can distinguish a user-initiated
      // cancellation from a plain network failure.
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      return false;
    }
  }
}
