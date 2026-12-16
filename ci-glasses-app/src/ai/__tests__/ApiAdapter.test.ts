import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ApiAdapter } from '../ApiAdapter.ts';
import type { BackendConfig } from '../../config/Settings.ts';
import type { TokenProvider } from '../../auth/TokenProvider.ts';

const BASE_CONFIG: BackendConfig = {
  baseUrl: 'http://localhost:8080',
  apiKey: 'test-key',
  model: 'test-model',
  backendKind: 'openai',
  apiMode: 'auto',
  systemPrompt: 'You are a test assistant.',
  streaming: false,
  storeContext: false,
  ttsEnabled: false,
  maxHistoryMessages: 20,
  authMode: 'apiKey',
  oidcIssuer: 'https://hub.ci.computer/api/auth',
  oidcClientId: 'ci-hub',
  oidcScope: 'openid email profile offline_access',
  hubBaseUrl: 'http://localhost',
  useMemory: false,
};

/** Build a non-streaming completions Response. */
function makeCompletionsResponse(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

/** Collect all yielded strings. */
async function collect(gen: AsyncGenerator<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

describe('ApiAdapter', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never sends an original prompt to a new backend after an auto-mode probe', async () => {
    let resolveOldProbe!: (response: Response) => void;
    const oldProbe = new Promise<Response>((resolve) => { resolveOldProbe = resolve; });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === 'https://old.example.test/v1/responses' && init?.method === 'OPTIONS') return oldProbe;
      if (init?.method === 'OPTIONS') return new Response(null, { status: 404 });
      return makeCompletionsResponse('ok');
    });
    const oldConfig = { ...BASE_CONFIG, baseUrl: 'https://old.example.test' };
    const adapter = new ApiAdapter(oldConfig);
    const pending = collect(adapter.sendMessage('private old prompt'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    adapter.updateConfig({ ...oldConfig, baseUrl: 'https://new.example.test' });
    resolveOldProbe(new Response(null, { status: 404 }));
    await expect(pending).rejects.toThrow(/session or backend settings changed/);
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0);
    await collect(adapter.sendMessage('new prompt'));
    const posted = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST');
    expect(posted.map(([url]) => url)).toEqual(['https://new.example.test/v1/chat/completions']);
    expect(JSON.stringify(posted[0]?.[1])).not.toContain('private old prompt');
  });

  it('honors a captured UI turn binding before the async generator starts', async () => {
    const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'completions' });
    let current = true;
    const stream = adapter.sendMessageEvents('captured voice', undefined, undefined, () => {
      if (!current) throw new Error('turn changed');
    });
    current = false;
    await expect((async () => { for await (const _event of stream) { /* consume */ } })())
      .rejects.toThrow('turn changed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('Test Connection against Companion bridge', () => {
    const health = () => new Response(JSON.stringify({ service: 'ci-glasses-agent-hub' }), { status: 200 });
    const capabilities = (overrides: Record<string, unknown> = {}) => new Response(JSON.stringify({
      service: 'ci-glasses-agent-hub',
      version: 1,
      auth: 'portal',
      kinds: ['openai', 'local-llm', 'memory'],
      defaultRoute: 'local-llm',
      features: { transcription: true, memoryAugmentation: true },
      ...overrides,
    }), { status: 200 });

    it('checks the selected route using the same bearer as chat', async () => {
      fetchMock.mockImplementation(async (url: string) =>
        url.endsWith('/healthz') ? health() : capabilities());
      const provider: TokenProvider = { getBearer: async () => 'owner-token' };
      const adapter = new ApiAdapter({ ...BASE_CONFIG, backendKind: 'auto', useMemory: true }, provider);
      const result = await adapter.testConnection();
      expect(result.reachable).toBe(true);
      expect(result.hub?.defaultRoute).toBe('local-llm');
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        'http://localhost:8080/healthz',
        'http://localhost:8080/v1/capabilities',
      ]);
      expect((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.headers).toEqual({
        Authorization: 'Bearer owner-token',
      });
      expect((fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.headers).toEqual({
        Authorization: 'Bearer owner-token',
      });
    });

    it('rejects a bad bearer even when the bridge would accept OPTIONS', async () => {
      fetchMock.mockImplementation(async (url: string) =>
        url.endsWith('/healthz') ? health() : new Response(null, { status: 401 }));
      const result = await new ApiAdapter({ ...BASE_CONFIG, backendKind: 'auto' }).testConnection();
      expect(result).toMatchObject({ reachable: false, error: expect.stringContaining('HTTP 401') });
      expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit)?.method === 'OPTIONS')).toBe(false);
    });

    it.each([401, 403, 302, 502])('does not treat a protected or broken health check (HTTP %i) as a connection', async (status) => {
      fetchMock.mockImplementation(async () => new Response(null, {
        status,
        ...(status === 302 ? { headers: { Location: 'https://hub.ci.computer/' } } : {}),
      }));
      const result = await new ApiAdapter({ ...BASE_CONFIG, backendKind: 'auto' }).testConnection();
      expect(result.reachable).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['missing', () => new Response(null, { status: 404 })],
      ['wrong service', () => new Response(JSON.stringify({ service: 'other' }), { status: 200 })],
      ['malformed JSON', () => new Response('not-json', { status: 200 })],
      ['timeout', () => { throw new Error('timeout'); }],
    ])('fails closed for a Bridge health %s without OPTIONS fallback', async (_label, reply) => {
      fetchMock.mockImplementation(async () => reply());
      const result = await new ApiAdapter({ ...BASE_CONFIG, backendKind: 'auto' }).testConnection();
      expect(result.reachable).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('refreshes an expired Portal bearer once before reporting success', async () => {
      let bearer = 'expired';
      const provider: TokenProvider = {
        getBearer: vi.fn().mockImplementation(async () => bearer),
        onUnauthorized: vi.fn().mockImplementation(async () => { bearer = 'renewed'; return true; }),
      };
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/healthz')) return health();
        return (init?.headers as Record<string, string>)?.Authorization === 'Bearer renewed'
          ? capabilities()
          : new Response(null, { status: 401 });
      });
      const result = await new ApiAdapter({
        ...BASE_CONFIG, baseUrl: 'https://bridge.example.test', backendKind: 'openai', authMode: 'oidc', oidcClientId: 'ci-even',
      }, provider).testConnection();
      expect(result.reachable).toBe(true);
      expect(provider.onUnauthorized).toHaveBeenCalledOnce();
      expect(fetchMock.mock.calls).toHaveLength(3);
    });

    it('requires a Portal session before any Bridge probe despite a saved static key', async () => {
      const result = await new ApiAdapter({
        ...BASE_CONFIG, baseUrl: 'https://bridge.example.test', backendKind: 'auto', authMode: 'oidc', oidcClientId: 'ci-even',
      }).testConnection();
      expect(result).toMatchObject({ reachable: false, error: expect.stringContaining('Sign in') });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('requires Portal capabilities and never uses a saved static key in OIDC mode', async () => {
      fetchMock.mockImplementation(async (url: string) => url.endsWith('/healthz')
        ? health()
        : capabilities({ auth: 'static' }));
      const provider: TokenProvider = { getBearer: async () => 'owner-token' };
      const result = await new ApiAdapter({
        ...BASE_CONFIG, baseUrl: 'https://bridge.example.test', backendKind: 'auto', authMode: 'oidc', oidcClientId: 'ci-even',
      }, provider).testConnection();
      expect(result).toMatchObject({ reachable: false, error: expect.stringContaining('Portal sign-in') });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      for (const [, init] of fetchMock.mock.calls) {
        expect((init as RequestInit | undefined)?.headers).toEqual({ Authorization: 'Bearer owner-token' });
      }
    });

    it('blocks a saved HTTP preset before reading a Portal token and rechecks changed URLs', async () => {
      const provider: TokenProvider = { kind: 'oidc', getBearer: vi.fn(async () => 'owner-token') };
      const adapter = new ApiAdapter({
        ...BASE_CONFIG, baseUrl: 'http://ci-hub.local:8787', backendKind: 'auto',
        authMode: 'oidc', oidcClientId: 'ci-even',
      }, provider);
      expect(await adapter.testConnection()).toMatchObject({
        reachable: false, error: expect.stringContaining('HTTPS Backend URL'),
      });
      expect(provider.getBearer).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();

      fetchMock.mockImplementation(async (url: string) =>
        url.endsWith('/healthz') ? health() : capabilities());
      adapter.updateConfig({
        ...BASE_CONFIG, baseUrl: 'https://bridge.example.test', backendKind: 'auto',
        authMode: 'oidc', oidcClientId: 'ci-even',
      });
      expect((await adapter.testConnection()).reachable).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      adapter.updateConfig({
        ...BASE_CONFIG, baseUrl: 'http://ci-hub.local:8787', backendKind: 'auto',
        authMode: 'oidc', oidcClientId: 'ci-even',
      });
      expect((await adapter.testConnection()).reachable).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(provider.getBearer).toHaveBeenCalledTimes(3);
    });

    it('does not read or send a Portal token for chat, responses, approval, or cancel on HTTP', async () => {
      const provider: TokenProvider = { kind: 'oidc', getBearer: vi.fn(async () => 'owner-token') };
      const config = { ...BASE_CONFIG, backendKind: 'auto' as const, authMode: 'oidc' as const };
      const adapter = new ApiAdapter(config, provider);
      await expect(collect(adapter.sendMessage('hello'))).rejects.toThrow(/HTTPS Backend URL/);
      await expect(adapter.approvePrompt('session', 'prompt', 'allow')).rejects.toThrow(/HTTPS Backend URL/);
      await adapter.cancelSession('session');
      adapter.updateConfig({ ...config, backendKind: 'openai', apiMode: 'responses' });
      await expect(collect(adapter.sendMessage('hello'))).rejects.toThrow(/HTTPS Backend URL/);
      expect(provider.getBearer).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('does not send a signed-out chat payload with a saved API key in OIDC mode', async () => {
      const provider: TokenProvider = { kind: 'oidc', getBearer: vi.fn(async () => undefined) };
      const adapter = new ApiAdapter({
        ...BASE_CONFIG, baseUrl: 'https://bridge.example.test', backendKind: 'auto',
        authMode: 'oidc', apiKey: 'saved-static-key',
      }, provider);
      await expect(collect(adapter.sendMessage('private request after sign-out')))
        .rejects.toThrow(/sign-in is required/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('authenticates and refreshes a health check protected by Hub login', async () => {
      let bearer = 'expired';
      const provider: TokenProvider = {
        getBearer: async () => bearer,
        onUnauthorized: vi.fn().mockImplementation(async () => { bearer = 'renewed'; return true; }),
      };
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        const authorized = (init?.headers as Record<string, string>)?.Authorization === 'Bearer renewed';
        if (url.endsWith('/healthz')) return authorized ? health() : new Response(null, { status: 401 });
        return authorized ? capabilities() : new Response(null, { status: 401 });
      });
      const result = await new ApiAdapter({ ...BASE_CONFIG, backendKind: 'auto' }, provider).testConnection();
      expect(result.reachable).toBe(true);
      expect(provider.onUnauthorized).toHaveBeenCalledOnce();
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        'http://localhost:8080/healthz',
        'http://localhost:8080/healthz',
        'http://localhost:8080/v1/capabilities',
      ]);
    });

    it('reports denied route, missing Memory context, and no permitted default', async () => {
      fetchMock.mockImplementation(async (url: string) => url.endsWith('/healthz')
        ? health()
        : capabilities({ kinds: ['openai'], features: { transcription: false, memoryAugmentation: false } }));
      const denied = await new ApiAdapter({ ...BASE_CONFIG, backendKind: 'codex-cli' }).testConnection();
      expect(denied).toMatchObject({ reachable: false, error: expect.stringContaining('codex-cli') });
      const memory = await new ApiAdapter({ ...BASE_CONFIG, backendKind: 'openai', useMemory: true }).testConnection();
      expect(memory).toMatchObject({ reachable: false, error: expect.stringContaining('Memory') });
      fetchMock.mockImplementation(async (url: string) => url.endsWith('/healthz')
        ? health()
        : capabilities({ kinds: ['openai'], defaultRoute: null }));
      const noDefault = await new ApiAdapter({ ...BASE_CONFIG, backendKind: 'auto' }).testConnection();
      expect(noDefault).toMatchObject({ reachable: false, error: expect.stringContaining('No default route') });
    });

    it('keeps generic OpenAI-compatible endpoint probes when no bridge marker exists', async () => {
      fetchMock.mockImplementation(async (url: string) => url.endsWith('/healthz')
        ? new Response(null, { status: 404 })
        : new Response(null, { status: 204 }));
      const result = await new ApiAdapter(BASE_CONFIG).testConnection();
      expect(result).toMatchObject({ reachable: true, supportsCompletions: true, supportsResponses: true });
      expect(fetchMock.mock.calls.map(([, init]) => (init as RequestInit | undefined)?.method))
        .toEqual([undefined, 'OPTIONS', 'OPTIONS']);
      expect((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.headers).toBeUndefined();
    });

    it('keeps generic OpenAI probes when its unrelated health route rejects the key', async () => {
      fetchMock.mockImplementation(async (url: string) => url.endsWith('/healthz')
        ? new Response(null, { status: 401 })
        : new Response(null, { status: 204 }));
      const result = await new ApiAdapter(BASE_CONFIG).testConnection();
      expect(result).toMatchObject({ reachable: true, supportsCompletions: true });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });

  describe('auto mode — fallback to Chat Completions', () => {
    it('falls back when OPTIONS /v1/responses throws (network error)', async () => {
      fetchMock.mockImplementation(async (url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') {
          if ((url as string).includes('/v1/responses')) {
            throw new Error('Network error');
          }
          // completions probe succeeds
          return new Response(null, { status: 200 });
        }
        // actual POST
        return makeCompletionsResponse('hello from completions');
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      const result = await collect(adapter.sendMessage('hi'));
      expect(result).toEqual(['hello from completions']);
    });

    it('falls back when OPTIONS /v1/responses returns non-ok/405', async () => {
      fetchMock.mockImplementation(async (url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') {
          if ((url as string).includes('/v1/responses')) {
            return new Response(null, { status: 404 });
          }
          return new Response(null, { status: 200 });
        }
        return makeCompletionsResponse('completions answer');
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      const result = await collect(adapter.sendMessage('hi'));
      expect(result).toEqual(['completions answer']);
    });
  });

  describe('auto mode — selects Responses API on 200 or 405', () => {
    it('selects Responses API when OPTIONS returns 200', async () => {
      fetchMock.mockImplementation(async (_url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') {
          return new Response(null, { status: 200 });
        }
        // Responses API non-streaming
        return new Response(
          JSON.stringify({ id: 'resp-1', output_text: 'responses answer' }),
          { status: 200 }
        );
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      const result = await collect(adapter.sendMessage('hi'));
      expect(result).toEqual(['responses answer']);
    });

    it('selects Responses API when OPTIONS returns 405', async () => {
      fetchMock.mockImplementation(async (_url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') {
          return new Response(null, { status: 405 });
        }
        return new Response(
          JSON.stringify({ id: 'resp-2', output_text: 'responses 405' }),
          { status: 200 }
        );
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      const result = await collect(adapter.sendMessage('hi'));
      expect(result).toEqual(['responses 405']);
    });
  });

  describe('auto mode — probe false positive (server answers OPTIONS on every path)', () => {
    /**
     * Servers with global CORS handling (agent-hub, Express `cors()`, …) answer
     * a preflight OPTIONS with 2xx for ANY path, so the probe reports
     * "Responses API supported" for an endpoint that does not exist. The
     * first real POST then 404s. Auto mode must recover from that.
     */
    function mockOptionsOkEverywhere(responsesStatus: number) {
      fetchMock.mockImplementation(async (url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') return new Response(null, { status: 204 });
        if ((url as string).endsWith('/v1/responses')) {
          return new Response('{"error":"not_found"}', { status: responsesStatus });
        }
        return makeCompletionsResponse('completions answer');
      });
    }

    const postedUrls = () =>
      fetchMock.mock.calls
        .filter(([, o]) => (o as RequestInit)?.method === 'POST')
        .map(([u]) => u as string);

    it.each([404, 405, 501])(
      'retries the same turn on Chat Completions when POST /v1/responses returns %i',
      async (status) => {
        mockOptionsOkEverywhere(status);

        const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
        const result = await collect(adapter.sendMessage('hi'));

        expect(result).toEqual(['completions answer']);
        expect(postedUrls()).toEqual([
          'http://localhost:8080/v1/responses',
          'http://localhost:8080/v1/chat/completions',
        ]);
      }
    );

    it('remembers the fallback so later turns skip the Responses endpoint', async () => {
      mockOptionsOkEverywhere(404);

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      await collect(adapter.sendMessage('first'));
      await collect(adapter.sendMessage('second'));

      expect(postedUrls()).toEqual([
        'http://localhost:8080/v1/responses',
        'http://localhost:8080/v1/chat/completions',
        'http://localhost:8080/v1/chat/completions',
      ]);
    });

    it('does not mask real server errors: a 500 still surfaces', async () => {
      mockOptionsOkEverywhere(500);

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      await expect(collect(adapter.sendMessage('hi'))).rejects.toThrow(
        /Responses API error 500/
      );
      expect(postedUrls()).toEqual(['http://localhost:8080/v1/responses']);
    });

    it('does not fall back when the user explicitly chose the Responses API', async () => {
      mockOptionsOkEverywhere(404);

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'responses' });
      await expect(collect(adapter.sendMessage('hi'))).rejects.toThrow(
        /Responses API error 404/
      );
      expect(postedUrls()).toEqual(['http://localhost:8080/v1/responses']);
    });

    it('re-probes after updateConfig even once a fallback was remembered', async () => {
      mockOptionsOkEverywhere(404);

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      await collect(adapter.sendMessage('first'));
      adapter.updateConfig({ ...BASE_CONFIG, apiMode: 'auto', baseUrl: 'http://localhost:9090' });
      fetchMock.mockClear();
      await collect(adapter.sendMessage('second'));

      expect(postedUrls()[0]).toBe('http://localhost:9090/v1/responses');
    });
  });

  describe('concurrent callers share a single OPTIONS probe', () => {
    it('calls OPTIONS exactly once even when two messages are sent concurrently', async () => {
      let optionsCallCount = 0;

      fetchMock.mockImplementation(async (_url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') {
          optionsCallCount++;
          // Simulate a slightly delayed probe
          await new Promise<void>((r) => setTimeout(r, 5));
          return new Response(null, { status: 404 });
        }
        return makeCompletionsResponse('ok');
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      // Fire two concurrent messages — both require the probe
      await Promise.all([
        collect(adapter.sendMessage('msg1')),
        collect(adapter.sendMessage('msg2')),
      ]);

      expect(optionsCallCount).toBe(1);
    });
  });

  describe('updateConfig clears the capability cache', () => {
    it('re-probes after updateConfig even when result is already cached', async () => {
      let optionsCallCount = 0;

      fetchMock.mockImplementation(async (_url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') {
          optionsCallCount++;
          return new Response(null, { status: 404 });
        }
        return makeCompletionsResponse('after update');
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });

      // First call — probe fires once
      await collect(adapter.sendMessage('first'));
      expect(optionsCallCount).toBe(1);

      // Second call — cache hit, no new probe
      await collect(adapter.sendMessage('second'));
      expect(optionsCallCount).toBe(1);

      // Update config — cache cleared
      adapter.updateConfig({ ...BASE_CONFIG, apiMode: 'auto', baseUrl: 'http://new-url' });

      // Third call — probe fires again
      await collect(adapter.sendMessage('third'));
      expect(optionsCallCount).toBe(2);
    });
  });

  describe('explicit mode overrides', () => {
    it('uses Chat Completions directly when apiMode is "completions"', async () => {
      fetchMock.mockResolvedValue(makeCompletionsResponse('completions direct'));

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'completions' });
      const result = await collect(adapter.sendMessage('hi'));

      // No OPTIONS probe should have been made
      const calls = fetchMock.mock.calls as [string, RequestInit | undefined][];
      expect(calls.every(([, opts]) => opts?.method !== 'OPTIONS')).toBe(true);
      expect(result).toEqual(['completions direct']);
    });

    it('uses Responses API directly when apiMode is "responses"', async () => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ id: 'r1', output_text: 'responses direct' }), {
          status: 200,
        })
      );

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'responses' });
      const result = await collect(adapter.sendMessage('hi'));
      expect(result).toEqual(['responses direct']);
    });
  });

  describe('ecosystem kinds are hub-routed (force chat completions)', () => {
    it.each(['hermes', 'memory', 'openclaw', 'auto'] as const)(
      'never probes /v1/responses for %s',
      async (backendKind) => {
        fetchMock.mockResolvedValue(makeCompletionsResponse(`${backendKind} ok`));
        const adapter = new ApiAdapter({ ...BASE_CONFIG, backendKind, apiMode: 'auto' });
        const result = await collect(adapter.sendMessage('hi'));
        const calls = fetchMock.mock.calls as [string, RequestInit | undefined][];
        expect(calls.every(([, opts]) => opts?.method !== 'OPTIONS')).toBe(true);
        expect(result).toEqual([`${backendKind} ok`]);
      }
    );
  });

  describe('cancelSession', () => {
    it('POSTs to /v1/sessions/:id/cancel for hub-routed backend kinds', async () => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      const adapter = new ApiAdapter({ ...BASE_CONFIG, backendKind: 'claude-cli' });
      await adapter.cancelSession('sess-1');

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('http://localhost:8080/v1/sessions/sess-1/cancel');
      expect(init.method).toBe('POST');
    });

    it('is a no-op for non-hub-routed backend kinds', async () => {
      const adapter = new ApiAdapter({ ...BASE_CONFIG, backendKind: 'openai' });
      await adapter.cancelSession('sess-1');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('swallows fetch failures (best-effort)', async () => {
      fetchMock.mockRejectedValue(new TypeError('network down'));
      const adapter = new ApiAdapter({ ...BASE_CONFIG, backendKind: 'claude-cli' });
      await expect(adapter.cancelSession('sess-1')).resolves.toBeUndefined();
    });
  });

  describe('sendMessage with AbortSignal', () => {
    it('passes the signal to fetch and propagates abort', async () => {
      const controller = new AbortController();

      fetchMock.mockImplementation(async (_url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') return new Response(null, { status: 404 });
        // Simulate abort mid-request
        controller.abort();
        throw new DOMException('Aborted', 'AbortError');
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'completions' });
      await expect(collect(adapter.sendMessage('hi', controller.signal))).rejects.toThrow();
    });

    it('throws AbortError immediately when signal is already aborted before sendMessage', async () => {
      fetchMock.mockImplementation(async () => makeCompletionsResponse('should not reach'));

      const controller = new AbortController();
      controller.abort();

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      await expect(collect(adapter.sendMessage('hi', controller.signal))).rejects.toThrow();

      // fetch should not have been called at all
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('aborts the OPTIONS probe when the signal fires mid-probe', async () => {
      const controller = new AbortController();
      let probeStarted = false;

      fetchMock.mockImplementation(async (_url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') {
          probeStarted = true;
          // Abort the signal while the probe is in-flight
          controller.abort();
          // Then simulate the abort reaching fetch
          throw new DOMException('Aborted', 'AbortError');
        }
        return makeCompletionsResponse('should not reach');
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });
      await expect(collect(adapter.sendMessage('hi', controller.signal))).rejects.toThrow();
      expect(probeStarted).toBe(true);
    });

    it('allows a subsequent call to re-probe after an aborted probe', async () => {
      const controller = new AbortController();
      let optionsCallCount = 0;

      fetchMock.mockImplementation(async (_url: string, opts: RequestInit) => {
        if (opts?.method === 'OPTIONS') {
          optionsCallCount++;
          if (optionsCallCount === 1) {
            // First probe is aborted
            controller.abort();
            throw new DOMException('Aborted', 'AbortError');
          }
          // Second probe succeeds (falls back to completions)
          return new Response(null, { status: 404 });
        }
        return makeCompletionsResponse('retry ok');
      });

      const adapter = new ApiAdapter({ ...BASE_CONFIG, apiMode: 'auto' });

      // First call — probe is aborted
      await expect(collect(adapter.sendMessage('hi', controller.signal))).rejects.toThrow();

      // Second call with no signal — should re-probe and succeed
      const result = await collect(adapter.sendMessage('hi'));
      expect(result).toEqual(['retry ok']);
      expect(optionsCallCount).toBe(2);
    });
  });
});
