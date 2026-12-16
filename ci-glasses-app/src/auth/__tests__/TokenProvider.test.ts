import { describe, it, expect, vi, afterEach } from 'vitest';
import { authedFetch, StaticKeyProvider, type TokenProvider } from '../TokenProvider.ts';

const secureUrl = 'https://bridge.example.test/v1/capabilities';
const initFor = (bearer: string | undefined): RequestInit => ({
  headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
});

afterEach(() => vi.unstubAllGlobals());

describe('authedFetch', () => {
  it('sends the provider bearer only to the checked HTTPS URL', async () => {
    const provider: TokenProvider = { kind: 'oidc', getBearer: async () => 'tok-1' };
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await authedFetch(provider, 'fallback', secureUrl, 'oidc', initFor);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(secureUrl, {
      headers: { Authorization: 'Bearer tok-1' }, redirect: 'error', credentials: 'omit',
    });
  });

  it('refuses an OIDC request before sending private payloads when no token is available', async () => {
    const provider: TokenProvider = { kind: 'oidc', getBearer: async () => undefined };
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(authedFetch(provider, 'saved-key', secureUrl, 'oidc', initFor))
      .rejects.toThrow(/sign-in is required/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows a static key on local HTTP in API key mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await authedFetch(undefined, 'the-key', 'http://localhost:8080/v1/capabilities', 'apiKey', initFor);
    expect(fetchMock.mock.calls[0]?.[1].headers).toEqual({ Authorization: 'Bearer the-key' });
  });

  it.each(['oidc', 'apiKey'] as const)('blocks an OIDC provider on HTTP before token retrieval when settings say %s', async (mode) => {
    const provider: TokenProvider = { kind: 'oidc', getBearer: vi.fn(async () => 'owner-token') };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(authedFetch(provider, 'saved-key', 'http://ci-hub.local:8787/v1/chat/completions', mode, initFor))
      .rejects.toThrow(/requires an HTTPS Backend URL/);
    expect(provider.getBearer).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('blocks OIDC mode on HTTP even if the provider is missing', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(authedFetch(undefined, 'saved-key', 'http://ci-hub.local:8787/v1/chat/completions', 'oidc', initFor))
      .rejects.toThrow(/requires an HTTPS Backend URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a stale provider after changing auth modes without reading its token', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const oidc: TokenProvider = { kind: 'oidc', getBearer: vi.fn(async () => 'owner-token') };
    await expect(authedFetch(oidc, 'saved-key', secureUrl, 'apiKey', initFor))
      .rejects.toThrow(/authentication changed/);
    expect(oidc.getBearer).not.toHaveBeenCalled();

    const staticKey: TokenProvider = { kind: 'static', getBearer: vi.fn(async () => 'saved-key') };
    await expect(authedFetch(staticKey, 'saved-key', secureUrl, 'oidc', initFor))
      .rejects.toThrow(/authentication changed/);
    expect(staticKey.getBearer).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes once and retries on 401', async () => {
    let bearer = 'stale';
    const provider: TokenProvider = {
      kind: 'oidc', getBearer: async () => bearer,
      onUnauthorized: vi.fn(async () => { bearer = 'fresh'; return true; }),
    };
    const seen: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const sent = (init.headers as Record<string, string>).Authorization;
      seen.push(sent);
      return new Response(null, { status: sent === 'Bearer fresh' ? 200 : 401 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await authedFetch(provider, undefined, secureUrl, 'oidc', initFor);
    expect(res.status).toBe(200);
    expect(seen).toEqual(['Bearer stale', 'Bearer fresh']);
    expect(provider.onUnauthorized).toHaveBeenCalledOnce();
  });

  it('refuses an anonymous retry if a refresh says success but no token remains', async () => {
    let bearer: string | undefined = 'stale';
    const provider: TokenProvider = {
      kind: 'oidc', getBearer: async () => bearer,
      onUnauthorized: async () => { bearer = undefined; return true; },
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(authedFetch(provider, undefined, secureUrl, 'oidc', initFor))
      .rejects.toThrow(/sign-in is required/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1].headers).toEqual({ Authorization: 'Bearer stale' });
  });

  it('does not retry an old payload with a new account bearer after a late 401', async () => {
    let epoch = 1;
    let completeFetch!: (response: Response) => void;
    const firstFetch = new Promise<Response>((resolve) => { completeFetch = resolve; });
    const provider: TokenProvider = {
      kind: 'oidc',
      getSessionEpoch: () => epoch,
      getBearer: vi.fn(async () => epoch === 1 ? 'old-owner' : 'new-owner'),
      onUnauthorized: vi.fn(async () => true),
    };
    const fetchMock = vi.fn(async () => firstFetch);
    vi.stubGlobal('fetch', fetchMock);
    const pending = authedFetch(provider, 'saved-key', secureUrl, 'oidc', initFor);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    epoch++;
    completeFetch(new Response(null, { status: 401 }));
    await expect(pending).rejects.toThrow(/session or backend settings changed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(provider.onUnauthorized).not.toHaveBeenCalled();
  });

  it('stops a 401 retry when backend settings change during the request', async () => {
    let current = true;
    let completeFetch!: (response: Response) => void;
    const firstFetch = new Promise<Response>((resolve) => { completeFetch = resolve; });
    const provider: TokenProvider = {
      kind: 'oidc', getSessionEpoch: () => 1,
      getBearer: vi.fn(async () => 'owner-token'),
      onUnauthorized: vi.fn(async () => true),
    };
    const fetchMock = vi.fn(async () => firstFetch);
    vi.stubGlobal('fetch', fetchMock);
    const pending = authedFetch(provider, undefined, secureUrl, 'oidc', initFor, () => current);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    current = false;
    completeFetch(new Response(null, { status: 401 }));
    await expect(pending).rejects.toThrow(/session or backend settings changed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops a retry if refresh switches the account', async () => {
    let epoch = 1;
    const provider: TokenProvider = {
      kind: 'oidc', getSessionEpoch: () => epoch,
      getBearer: vi.fn(async () => epoch === 1 ? 'old-owner' : 'new-owner'),
      onUnauthorized: vi.fn(async () => { epoch++; return true; }),
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(authedFetch(provider, undefined, secureUrl, 'oidc', initFor))
      .rejects.toThrow(/session or backend settings changed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(provider.getBearer).toHaveBeenCalledOnce();
  });

  it('does not retry when refresh fails or when using a static provider', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    const oidc: TokenProvider = { kind: 'oidc', getBearer: async () => 'stale', onUnauthorized: async () => false };
    expect((await authedFetch(oidc, undefined, secureUrl, 'oidc', initFor)).status).toBe(401);
    const staticKey = new StaticKeyProvider(() => 'k');
    expect((await authedFetch(staticKey, undefined, 'http://localhost:8080/v1/capabilities', 'apiKey', initFor)).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await new StaticKeyProvider(() => '').getBearer()).toBeUndefined();
  });
});
