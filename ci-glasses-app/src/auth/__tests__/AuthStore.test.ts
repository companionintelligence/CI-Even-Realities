import { describe, it, expect, vi } from 'vitest';
import { AuthStore } from '../AuthStore.ts';
import type { OidcBinding, OidcClient, TokenSet } from '../OidcClient.ts';
import type { StoragePort } from '../StoragePort.ts';
import { base64UrlEncode } from '../pkce.ts';

function memStorage(): StoragePort & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => {
      map.set(k, v);
    },
    remove: async (k) => {
      map.delete(k);
    },
  };
}

function idToken(claims: Record<string, unknown>): string {
  const seg = base64UrlEncode(new TextEncoder().encode(JSON.stringify(claims)));
  return `h.${seg}.s`;
}

const BINDING: OidcBinding = {
  issuer: 'https://hub.ci.computer/api/auth',
  clientId: 'ci-even',
};

function tokens(overrides: Partial<TokenSet> = {}): TokenSet {
  return {
    accessToken: 'at-1',
    tokenType: 'Bearer',
    expiresAt: Date.now() + 3_600_000,
    refreshToken: 'rt-1',
    idToken: idToken({ sub: 'u1', email: 'ada@ci.co', name: 'Ada' }),
    binding: BINDING,
    ...overrides,
  };
}

function fakeClient(over: Partial<OidcClient> = {}): OidcClient {
  return {
    refresh: vi.fn(),
    revoke: vi.fn(async () => undefined),
    getBinding: vi.fn(() => BINDING),
    ...over,
  } as unknown as OidcClient;
}

describe('AuthStore', () => {
  it('signs in, derives identity, and persists', async () => {
    const storage = memStorage();
    const store = new AuthStore(fakeClient(), storage);
    await store.signIn(tokens());
    expect(store.isSignedIn()).toBe(true);
    expect(store.getIdentity()).toEqual({ sub: 'u1', email: 'ada@ci.co', name: 'Ada' });
    expect(storage.map.get('ci-oidc-tokens')).toBeTruthy();
  });

  it('restores a persisted session on load', async () => {
    const storage = memStorage();
    storage.map.set('ci-oidc-tokens', JSON.stringify(tokens()));
    const store = new AuthStore(fakeClient(), storage);
    await store.load();
    expect(store.isSignedIn()).toBe(true);
  });

  it('discards legacy sessions without an issuer and client binding', async () => {
    const storage = memStorage();
    const legacy = tokens();
    delete (legacy as Partial<TokenSet>).binding;
    storage.map.set('ci-oidc-tokens', JSON.stringify(legacy));
    const refresh = vi.fn();
    const store = new AuthStore(fakeClient({ refresh }), storage);
    await store.load();
    expect(store.isSignedIn()).toBe(false);
    expect(await store.getValidAccessToken()).toBeUndefined();
    expect(storage.map.has('ci-oidc-tokens')).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    { issuer: 'https://other.example.test/api/auth', clientId: BINDING.clientId },
    { issuer: BINDING.issuer, clientId: 'other-client' },
  ])('discards a persisted session for a different issuer or client', async (current) => {
    const storage = memStorage();
    storage.map.set('ci-oidc-tokens', JSON.stringify(tokens()));
    const store = new AuthStore(fakeClient({ getBinding: () => current }), storage);
    await store.load();
    expect(store.isSignedIn()).toBe(false);
    expect(storage.map.has('ci-oidc-tokens')).toBe(false);
  });

  it('returns the current token while fresh (no refresh)', async () => {
    const refresh = vi.fn();
    const store = new AuthStore(fakeClient({ refresh }), memStorage());
    await store.signIn(tokens());
    expect(await store.getValidAccessToken()).toBe('at-1');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes when the token is within the skew window', async () => {
    const refresh = vi.fn(async () => tokens({ accessToken: 'at-2', expiresAt: Date.now() + 3_600_000 }));
    const store = new AuthStore(fakeClient({ refresh }), memStorage());
    await store.signIn(tokens({ expiresAt: Date.now() + 1_000 })); // ~expired
    expect(await store.getValidAccessToken()).toBe('at-2');
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('de-dupes concurrent refreshes into one call', async () => {
    // Deferred created up-front so `resolve` exists before refresh is invoked.
    let resolve!: (t: TokenSet) => void;
    const deferred = new Promise<TokenSet>((r) => {
      resolve = r;
    });
    const refresh = vi.fn(() => deferred);
    const store = new AuthStore(fakeClient({ refresh }), memStorage());
    await store.signIn(tokens({ expiresAt: Date.now() - 1 }));

    const p1 = store.getValidAccessToken();
    const p2 = store.getValidAccessToken();
    resolve(tokens({ accessToken: 'at-shared' }));
    const [a, b] = await Promise.all([p1, p2]);
    expect(a).toBe('at-shared');
    expect(b).toBe('at-shared');
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('clears the session when refresh fails', async () => {
    const refresh = vi.fn(async () => {
      throw new Error('refresh boom');
    });
    const storage = memStorage();
    const store = new AuthStore(fakeClient({ refresh }), storage);
    await store.signIn(tokens({ expiresAt: Date.now() - 1 }));
    expect(await store.forceRefresh()).toBeUndefined();
    expect(store.isSignedIn()).toBe(false);
    expect(storage.map.get('ci-oidc-tokens')).toBeUndefined();
  });

  it('signOut clears storage and revokes', async () => {
    const revoke = vi.fn(async () => undefined);
    const storage = memStorage();
    const store = new AuthStore(fakeClient({ revoke }), storage);
    await store.signIn(tokens());
    await store.signOut();
    expect(store.isSignedIn()).toBe(false);
    expect(revoke).toHaveBeenCalledWith('at-1', BINDING);
    expect(storage.map.get('ci-oidc-tokens')).toBeUndefined();
  });

  it('does not revoke a saved token at a newly selected HTTPS issuer', async () => {
    let current = BINDING;
    const revoke = vi.fn(async () => undefined);
    const storage = memStorage();
    const store = new AuthStore(fakeClient({ getBinding: () => current, revoke }), storage);
    await store.signIn(tokens());
    current = { issuer: 'https://other.example.test/api/auth', clientId: 'other-client' };
    await store.signOut();
    expect(revoke).not.toHaveBeenCalled();
    expect(storage.map.has('ci-oidc-tokens')).toBe(false);
  });

  it('clears a current session when issuer or client settings change', async () => {
    let current = BINDING;
    const storage = memStorage();
    const store = new AuthStore(fakeClient({ getBinding: () => current }), storage);
    await store.signIn(tokens());
    current = { issuer: BINDING.issuer, clientId: 'other-client' };
    expect(store.isSignedIn()).toBe(false);
    expect(store.getIdentity()).toEqual({});
    expect(await store.getValidAccessToken()).toBeUndefined();
    await store.invalidateForCurrentConfig();
    expect(storage.map.has('ci-oidc-tokens')).toBe(false);
    current = BINDING;
    expect(store.isSignedIn()).toBe(false);
  });

  it('ignores a refresh result after the issuer changes or a new session begins', async () => {
    let current = BINDING;
    let resolve!: (value: TokenSet) => void;
    const deferred = new Promise<TokenSet>((done) => { resolve = done; });
    const refresh = vi.fn(() => deferred);
    const storage = memStorage();
    const store = new AuthStore(fakeClient({ getBinding: () => current, refresh }), storage);
    await store.signIn(tokens({ expiresAt: Date.now() - 1 }));
    const oldRefresh = store.forceRefresh();
    current = { issuer: 'https://other.example.test/api/auth', clientId: 'other-client' };
    await store.invalidateForCurrentConfig();
    await store.signIn(tokens({ binding: current, accessToken: 'new-session' }));
    resolve(tokens({ accessToken: 'old-refresh' }));
    expect(await oldRefresh).toBeUndefined();
    expect(await store.getValidAccessToken()).toBe('new-session');
    expect(JSON.parse(storage.map.get('ci-oidc-tokens') ?? '{}').accessToken).toBe('new-session');
  });

  it('refreshes a new session while the previous session refresh is still pending', async () => {
    let current = BINDING;
    let resolveOld!: (value: TokenSet) => void;
    const oldRequest = new Promise<TokenSet>((done) => { resolveOld = done; });
    const refresh = vi.fn()
      .mockImplementationOnce(() => oldRequest)
      .mockImplementationOnce(async () => tokens({ binding: current, accessToken: 'new-refresh' }));
    const store = new AuthStore(fakeClient({ getBinding: () => current, refresh }), memStorage());
    await store.signIn(tokens({ expiresAt: Date.now() - 1 }));
    const oldRefresh = store.forceRefresh();
    current = { issuer: 'https://other.example.test/api/auth', clientId: 'other-client' };
    await store.invalidateForCurrentConfig();
    await store.signIn(tokens({ binding: current, accessToken: 'new-session', expiresAt: Date.now() - 1 }));
    expect(await store.forceRefresh()).toBe('new-refresh');
    resolveOld(tokens({ accessToken: 'old-refresh' }));
    expect(await oldRefresh).toBeUndefined();
    expect(await store.getValidAccessToken()).toBe('new-refresh');
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('does not restore a session when an in-flight refresh finishes after sign-out', async () => {
    let resolve!: (value: TokenSet) => void;
    const deferred = new Promise<TokenSet>((done) => { resolve = done; });
    const storage = memStorage();
    const store = new AuthStore(fakeClient({ refresh: () => deferred }), storage);
    await store.signIn(tokens({ expiresAt: Date.now() - 1 }));
    const oldRefresh = store.forceRefresh();
    await store.signOut();
    resolve(tokens({ accessToken: 'late-token' }));
    expect(await oldRefresh).toBeUndefined();
    expect(store.isSignedIn()).toBe(false);
    expect(storage.map.has('ci-oidc-tokens')).toBe(false);
  });

  it('clears the session if a refresh returns a different issuer binding', async () => {
    const storage = memStorage();
    const store = new AuthStore(fakeClient({
      refresh: async () => tokens({ binding: {
        issuer: 'https://other.example.test/api/auth', clientId: BINDING.clientId,
      } }),
    }), storage);
    await store.signIn(tokens({ expiresAt: Date.now() - 1 }));
    expect(await store.forceRefresh()).toBeUndefined();
    expect(store.isSignedIn()).toBe(false);
    expect(storage.map.has('ci-oidc-tokens')).toBe(false);
  });

  it('rejects a callback token set issued for the previous client', async () => {
    const storage = memStorage();
    const store = new AuthStore(fakeClient({
      getBinding: () => ({ issuer: BINDING.issuer, clientId: 'new-client' }),
    }), storage);
    await expect(store.signIn(tokens())).rejects.toThrow(/settings changed/);
    expect(store.isSignedIn()).toBe(false);
    expect(storage.map.has('ci-oidc-tokens')).toBe(false);
  });

  it('useStorage loads a session from the newly-attached store', async () => {
    const store = new AuthStore(fakeClient(), memStorage());
    await store.load(); // empty
    expect(store.isSignedIn()).toBe(false);

    const bridge = memStorage();
    bridge.map.set('ci-oidc-tokens', JSON.stringify(tokens()));
    await store.useStorage(bridge);
    expect(store.isSignedIn()).toBe(true);
  });
});
