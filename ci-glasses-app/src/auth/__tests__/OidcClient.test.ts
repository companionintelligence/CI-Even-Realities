import { describe, it, expect, vi } from 'vitest';
import { OidcClient, type OidcConfig } from '../OidcClient.ts';
import type { StoragePort } from '../StoragePort.ts';

function memStorage(): StoragePort {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      m.set(k, v);
    },
    remove: async (k) => {
      m.delete(k);
    },
  };
}

const CONFIG: OidcConfig = {
  issuer: 'https://hub.ci.computer/api/auth',
  clientId: 'ci-hub',
  scope: 'openid email profile offline_access',
  redirectUri: 'https://app.local/',
};
const BINDING = { issuer: CONFIG.issuer, clientId: CONFIG.clientId };

const DISCOVERY = {
  issuer: 'https://hub.ci.computer',
  authorization_endpoint: 'https://hub.ci.computer/api/auth/oauth2/authorize',
  token_endpoint: 'https://hub.ci.computer/api/auth/oauth2/token',
  userinfo_endpoint: 'https://hub.ci.computer/api/auth/oauth2/userinfo',
  jwks_uri: 'https://hub.ci.computer/api/auth/jwks',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('OidcClient', () => {
  it('discovers endpoints from the well-known document', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toContain('/.well-known/openid-configuration');
      return jsonResponse(DISCOVERY);
    });
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    const eps = await client.discover();
    expect(eps.authorization_endpoint).toBe(DISCOVERY.authorization_endpoint);
    expect(eps.token_endpoint).toBe(DISCOVERY.token_endpoint);
  });

  it('falls back to Better-Auth route layout when discovery fails', async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 404 }));
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    const eps = await client.discover();
    expect(eps.authorization_endpoint).toBe(
      'https://hub.ci.computer/api/auth/oauth2/authorize'
    );
    expect(eps.token_endpoint).toBe('https://hub.ci.computer/api/auth/oauth2/token');
  });

  it('rejects an HTTP issuer before sending a stored refresh token', async () => {
    const fetchMock = vi.fn();
    const client = new OidcClient({ ...CONFIG, issuer: 'http://ci-hub.local/api/auth' },
      memStorage(), fetchMock as unknown as typeof fetch);
    await expect(client.refresh('stored-refresh-token', BINDING)).rejects.toThrow(/HTTPS OIDC endpoint/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an HTTP token endpoint from discovery before sending a refresh token', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse({
      ...DISCOVERY,
      token_endpoint: 'http://ci-hub.local/oauth2/token',
    }));
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    await expect(client.refresh('stored-refresh-token', BINDING)).rejects.toThrow(/HTTPS OIDC endpoint/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error', credentials: 'omit' });
  });

  it.each([
    ['issuer', { issuer: 'https://other.example.test' }],
    ['token endpoint', { token_endpoint: 'https://other.example.test/oauth2/token' }],
    ['userinfo endpoint', { userinfo_endpoint: 'https://other.example.test/oauth2/userinfo' }],
    ['revoke endpoint', { revocation_endpoint: 'https://other.example.test/oauth2/revoke' }],
  ])('rejects a mismatched HTTPS discovery %s before sending a refresh token', async (_label, override) => {
    const fetchMock = vi.fn(async () => jsonResponse({ ...DISCOVERY, ...override }));
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    await expect(client.refresh('stored-refresh-token', BINDING))
      .rejects.toThrow(/does not match the configured issuer/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never sends an access token to an HTTP userinfo endpoint', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      ...DISCOVERY,
      userinfo_endpoint: 'http://ci-hub.local/oauth2/userinfo',
    }));
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    expect(await client.fetchUserInfo('owner-token', BINDING)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('builds an authorize URL with PKCE + state and persists the pending record', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(DISCOVERY));
    const storage = memStorage();
    const client = new OidcClient(CONFIG, storage, fetchMock as unknown as typeof fetch);

    const url = new URL(await client.createAuthorizeUrl());
    expect(url.origin + url.pathname).toBe(DISCOVERY.authorization_endpoint);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('ci-hub');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.local/');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    const state = url.searchParams.get('state')!;
    expect(state).toBeTruthy();

    const pending = JSON.parse((await storage.get('ci-oidc-pending'))!);
    expect(pending.state).toBe(state);
    expect(pending.codeVerifier).toBeTruthy();
  });

  it('completes login: validates state and exchanges the code', async () => {
    const tokenBody = {
      access_token: 'at-123',
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: 'rt-123',
      id_token: 'h.e.s',
    };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/.well-known/')) return jsonResponse(DISCOVERY);
      if (url.includes('/oauth2/token')) {
        const body = String(init?.body ?? '');
        expect(body).toContain('grant_type=authorization_code');
        expect(body).toContain('code_verifier=');
        expect(body).toContain('code=the-code');
        return jsonResponse(tokenBody);
      }
      throw new Error(`unexpected ${url}`);
    });
    const storage = memStorage();
    const client = new OidcClient(CONFIG, storage, fetchMock as unknown as typeof fetch);

    const url = new URL(await client.createAuthorizeUrl());
    const state = url.searchParams.get('state')!;

    const tokens = await client.completeLoginFromRedirect(
      `?code=the-code&state=${state}`
    );
    expect(tokens.accessToken).toBe('at-123');
    expect(tokens.refreshToken).toBe('rt-123');
    expect(tokens.binding).toEqual(BINDING);
    expect(tokens.expiresAt).toBeGreaterThan(Date.now());
    // pending record consumed
    expect(await storage.get('ci-oidc-pending')).toBeNull();
  });

  it('rejects a state mismatch', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(DISCOVERY));
    const storage = memStorage();
    const client = new OidcClient(CONFIG, storage, fetchMock as unknown as typeof fetch);
    await client.createAuthorizeUrl();
    await expect(
      client.completeLoginFromRedirect('?code=x&state=WRONG')
    ).rejects.toThrow(/state mismatch/i);
  });

  it('rejects a callback started under another issuer or client before code exchange', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(DISCOVERY));
    const storage = memStorage();
    const client = new OidcClient(CONFIG, storage, fetchMock as unknown as typeof fetch);
    const authorize = new URL(await client.createAuthorizeUrl());
    const state = authorize.searchParams.get('state');
    if (!state) throw new Error('missing test state');
    client.updateConfig({ ...CONFIG, clientId: 'other-client' });
    await expect(client.completeLoginFromRedirect({
      code: 'old-code', state,
    })).rejects.toThrow(/settings changed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await storage.get('ci-oidc-pending')).toBeNull();
  });

  it('rejects legacy pending callbacks without a binding', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(DISCOVERY));
    const storage = memStorage();
    const client = new OidcClient(CONFIG, storage, fetchMock as unknown as typeof fetch);
    const authorize = new URL(await client.createAuthorizeUrl());
    const state = authorize.searchParams.get('state');
    const pending = await storage.get('ci-oidc-pending');
    if (!state || !pending) throw new Error('missing test callback state');
    const raw = JSON.parse(pending);
    delete raw.binding;
    await storage.set('ci-oidc-pending', JSON.stringify(raw));
    await expect(client.completeLoginFromRedirect({
      code: 'old-code', state,
    })).rejects.toThrow(/settings changed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never sends old refresh or revoke tokens after switching to another HTTPS provider', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(DISCOVERY));
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    client.updateConfig({
      ...CONFIG, issuer: 'https://other.example.test/api/auth', clientId: 'other-client',
    });
    await expect(client.refresh('old-refresh', BINDING)).rejects.toThrow(/settings changed/);
    await client.revoke('old-access', BINDING);
    expect(await client.fetchUserInfo('old-access', BINDING)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stops an in-flight refresh before POST when issuer changes during discovery', async () => {
    let completeDiscovery!: (response: Response) => void;
    const discovery = new Promise<Response>((resolve) => { completeDiscovery = resolve; });
    const fetchMock = vi.fn(async () => discovery);
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    const pending = client.refresh('old-refresh', BINDING);
    client.updateConfig({ ...CONFIG, issuer: 'https://other.example.test/api/auth' });
    completeDiscovery(jsonResponse(DISCOVERY));
    await expect(pending).rejects.toThrow(/settings changed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('discards an in-flight token response after the client changes', async () => {
    let completePost!: (response: Response) => void;
    let postStarted!: () => void;
    const postSeen = new Promise<void>((resolve) => { postStarted = resolve; });
    const post = new Promise<Response>((resolve) => { completePost = resolve; });
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/.well-known/')) return jsonResponse(DISCOVERY);
      postStarted();
      return post;
    });
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    const pending = client.refresh('old-refresh', BINDING);
    await postSeen;
    client.updateConfig({ ...CONFIG, clientId: 'other-client' });
    completePost(jsonResponse({ access_token: 'late-access', expires_in: 3600 }));
    await expect(pending).rejects.toThrow(/settings changed/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops an in-flight revoke before POST when issuer changes during discovery', async () => {
    let completeDiscovery!: (response: Response) => void;
    const discovery = new Promise<Response>((resolve) => { completeDiscovery = resolve; });
    const fetchMock = vi.fn(async () => discovery);
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    const pending = client.revoke('old-access', BINDING);
    client.updateConfig({ ...CONFIG, clientId: 'other-client' });
    completeDiscovery(jsonResponse({ ...DISCOVERY, revocation_endpoint: `${CONFIG.issuer}/oauth2/revoke` }));
    await pending;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('surfaces an error response from the IdP', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(DISCOVERY));
    const storage = memStorage();
    const client = new OidcClient(CONFIG, storage, fetchMock as unknown as typeof fetch);
    await client.createAuthorizeUrl();
    await expect(
      client.completeLoginFromRedirect('?error=access_denied&error_description=nope')
    ).rejects.toThrow(/access_denied/);
  });

  it('refreshes and preserves a missing rotated refresh token', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/.well-known/')) return jsonResponse(DISCOVERY);
      if (url.includes('/oauth2/token')) {
        expect(String(init?.body)).toContain('grant_type=refresh_token');
        expect(init?.redirect).toBe('error');
        expect(init?.credentials).toBe('omit');
        return jsonResponse({ access_token: 'at-new', expires_in: 3600 });
      }
      throw new Error('unexpected');
    });
    const client = new OidcClient(CONFIG, memStorage(), fetchMock as unknown as typeof fetch);
    const next = await client.refresh('rt-old', BINDING);
    expect(next.accessToken).toBe('at-new');
    expect(next.refreshToken).toBe('rt-old'); // preserved
  });
});
