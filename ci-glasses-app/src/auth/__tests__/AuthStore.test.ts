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
  it('never restores a residual bridge token when the local logout marker is unreadable', async () => {
    const anchor = memStorage();
    const read = anchor.get;
    anchor.get = async (key) => {
      if (key === 'ci-oidc-logout-marker') throw new Error('localStorage blocked');
      return read(key);
    };
    const bridge = memStorage();
    bridge.map.set('ci-oidc-tokens', JSON.stringify(tokens()));
    for (let relaunch = 0; relaunch < 2; relaunch++) {
      const store = new AuthStore(fakeClient(), anchor);
      await store.load();
      await store.useStorage(bridge);
      expect(store.isSignedIn()).toBe(false);
      expect(await store.getValidAccessToken()).toBeUndefined();
    }
  });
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

  it('discards an expired bridge session without refresh before showing an identity', async () => {
    const local = memStorage();
    const bridge = memStorage();
    bridge.map.set('ci-oidc-tokens', JSON.stringify(tokens({
      refreshToken: undefined, expiresAt: Date.now() - 1,
    })));
    const store = new AuthStore(fakeClient(), local);
    const onSessionChange = vi.fn(() => store.isSignedIn());
    store.subscribeSessionChanges(onSessionChange);
    await store.load();
    await store.useStorage(bridge);
    expect(onSessionChange).toHaveBeenCalledOnce();
    expect(onSessionChange).toHaveReturnedWith(false);
    expect(store.getIdentity()).toEqual({});
    expect(bridge.map.has('ci-oidc-tokens')).toBe(false);
    expect(local.map.get('ci-oidc-logout-marker')).toBe('1');
  });

  it.each(['access', 'status'])('keeps an unrefreshable token until expiry, then signs out on %s check', async (check) => {
    const storage = memStorage();
    const refresh = vi.fn();
    const store = new AuthStore(fakeClient({ refresh }), storage);
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    try {
      await store.signIn(tokens({ refreshToken: undefined, expiresAt: 100_001 }));
      const onSessionChange = vi.fn();
      store.subscribeSessionChanges(onSessionChange);
      const epoch = store.getSessionEpoch();
      expect(store.isSignedIn()).toBe(true);
      expect(await store.getValidAccessToken()).toBe('at-1');
      expect(onSessionChange).not.toHaveBeenCalled();

      now.mockReturnValue(100_001);
      if (check === 'access') expect(await store.getValidAccessToken()).toBeUndefined();
      expect(store.isSignedIn()).toBe(false);
      expect(store.getSessionEpoch()).toBe(epoch + 1);
      expect(store.getIdentity()).toEqual({});
      expect(await store.getValidAccessToken()).toBeUndefined();
      expect(onSessionChange).toHaveBeenCalledOnce();
      expect(refresh).not.toHaveBeenCalled();
      await store.invalidateForCurrentConfig();
      expect(storage.map.has('ci-oidc-tokens')).toBe(false);
    } finally {
      now.mockRestore();
    }
  });

  it('clears an unrefreshable session rejected by a 401 even before expiry', async () => {
    const storage = memStorage();
    const refresh = vi.fn();
    const store = new AuthStore(fakeClient({ refresh }), storage);
    await store.signIn(tokens({ refreshToken: undefined }));
    const onSessionChange = vi.fn();
    store.subscribeSessionChanges(onSessionChange);
    expect(await store.forceRefresh()).toBeUndefined();
    expect(await store.forceRefresh()).toBeUndefined();
    expect(onSessionChange).toHaveBeenCalledOnce();
    expect(store.isSignedIn()).toBe(false);
    expect(storage.map.has('ci-oidc-tokens')).toBe(false);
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
    const onSessionChange = vi.fn();
    store.subscribeSessionChanges(onSessionChange);
    await store.signIn(tokens({ expiresAt: Date.now() - 1 }));
    onSessionChange.mockClear();
    expect(await store.forceRefresh()).toBeUndefined();
    expect(store.isSignedIn()).toBe(false);
    expect(storage.map.get('ci-oidc-tokens')).toBeUndefined();
    expect(onSessionChange).toHaveBeenCalledOnce();
  });

  it('notifies listeners when a bridge session is restored and supports unsubscribe', async () => {
    const local = memStorage();
    const bridge = memStorage();
    bridge.map.set('ci-oidc-tokens', JSON.stringify(tokens()));
    const store = new AuthStore(fakeClient(), local);
    await store.load();
    const onSessionChange = vi.fn();
    const unsubscribe = store.subscribeSessionChanges(onSessionChange);
    await store.useStorage(bridge);
    expect(store.isSignedIn()).toBe(true);
    expect(onSessionChange).toHaveBeenCalledOnce();
    unsubscribe();
    await store.signOut();
    expect(onSessionChange).toHaveBeenCalledOnce();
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

  it('moves a callback session to bridge storage and clears both stores on sign-out', async () => {
    const local = memStorage();
    const bridge = memStorage();
    const store = new AuthStore(fakeClient(), local);
    await store.signIn(tokens());
    expect(local.map.has('ci-oidc-tokens')).toBe(true);

    await store.useStorage(bridge);
    expect(local.map.has('ci-oidc-tokens')).toBe(false);
    expect(bridge.map.has('ci-oidc-tokens')).toBe(true);
    await store.signOut();
    expect(local.map.has('ci-oidc-tokens')).toBe(false);
    expect(bridge.map.has('ci-oidc-tokens')).toBe(false);
    expect(local.map.get('ci-oidc-logout-marker')).toBe('1');

    const relaunched = new AuthStore(fakeClient(), local);
    await relaunched.load();
    await relaunched.useStorage(bridge);
    expect(relaunched.isSignedIn()).toBe(false);
    expect(await relaunched.getValidAccessToken()).toBeUndefined();
  });

  it('blocks an old bridge token after logout before the bridge attaches', async () => {
    const local = memStorage();
    const bridge = memStorage();
    bridge.map.set('ci-oidc-tokens', JSON.stringify(tokens({ accessToken: 'old-bridge' })));
    const store = new AuthStore(fakeClient(), local);
    await store.load();
    await store.signOut();
    await store.useStorage(bridge);
    expect(store.isSignedIn()).toBe(false);
    expect(bridge.map.has('ci-oidc-tokens')).toBe(false);

    bridge.map.set('ci-oidc-tokens', JSON.stringify(tokens({ accessToken: 'stale-replica' })));
    const relaunched = new AuthStore(fakeClient(), local);
    await relaunched.load();
    await relaunched.useStorage(bridge);
    expect(relaunched.isSignedIn()).toBe(false);
    expect(bridge.map.has('ci-oidc-tokens')).toBe(false);
  });

  it('clears the logout marker only after a fresh session is saved', async () => {
    const local = memStorage();
    const store = new AuthStore(fakeClient(), local);
    await store.signOut();
    expect(local.map.get('ci-oidc-logout-marker')).toBe('1');
    await store.signIn(tokens({ accessToken: 'fresh-session' }));
    expect(local.map.has('ci-oidc-logout-marker')).toBe(false);
    const relaunched = new AuthStore(fakeClient(), local);
    await relaunched.load();
    expect(await relaunched.getValidAccessToken()).toBe('fresh-session');
  });

  it('drops a new session if its previous logout marker cannot be cleared', async () => {
    const local = memStorage();
    const store = new AuthStore(fakeClient(), local);
    await store.signOut();
    const originalRemove = local.remove;
    local.remove = async (key) => {
      if (key === 'ci-oidc-logout-marker') throw new Error('storage unavailable');
      await originalRemove(key);
    };
    await expect(store.signIn(tokens())).rejects.toThrow(/Could not clear/);
    expect(store.isSignedIn()).toBe(false);
    expect(local.map.has('ci-oidc-tokens')).toBe(false);
    expect(local.map.get('ci-oidc-logout-marker')).toBe('1');
  });

  it('clears both legacy replicas when signing out after a bridge migration', async () => {
    const local = memStorage();
    const bridge = memStorage();
    local.map.set('ci-oidc-tokens', JSON.stringify(tokens()));
    bridge.map.set('ci-oidc-tokens', JSON.stringify(tokens()));
    const store = new AuthStore(fakeClient(), local);
    await store.load();
    await store.useStorage(bridge);
    await store.signOut();
    expect(local.map.has('ci-oidc-tokens')).toBe(false);
    expect(bridge.map.has('ci-oidc-tokens')).toBe(false);
  });

  it('does not let an old cold load revive the session during storage migration', async () => {
    const local = memStorage();
    const bridge = memStorage();
    const stale = JSON.stringify(tokens({ accessToken: 'old-local' }));
    let finishRead!: (value: string | null) => void;
    const read = new Promise<string | null>((resolve) => { finishRead = resolve; });
    let started!: () => void;
    const readStarted = new Promise<void>((resolve) => { started = resolve; });
    const originalGet = local.get;
    let reads = 0;
    local.get = vi.fn(async (key) => {
      if (key === 'ci-oidc-tokens' && reads++ === 0) {
        started();
        return read;
      }
      return originalGet(key);
    });
    bridge.map.set('ci-oidc-tokens', JSON.stringify(tokens({ accessToken: 'bridge-session' })));
    const store = new AuthStore(fakeClient(), local);
    const oldLoad = store.load();
    await readStarted;
    const migration = store.useStorage(bridge);
    finishRead(stale);
    await Promise.all([oldLoad, migration]);
    expect(await store.getValidAccessToken()).toBe('bridge-session');
    expect(local.map.has('ci-oidc-tokens')).toBe(false);
  });

  it('does not let an old cold load overwrite a new sign-in', async () => {
    const storage = memStorage();
    let finishRead!: (value: string | null) => void;
    let started!: () => void;
    const readStarted = new Promise<void>((resolve) => { started = resolve; });
    const originalGet = storage.get;
    let reads = 0;
    storage.get = vi.fn(async (key) => {
      if (key === 'ci-oidc-tokens' && reads++ === 0) {
        started();
        return new Promise<string | null>((resolve) => { finishRead = resolve; });
      }
      return originalGet(key);
    });
    const store = new AuthStore(fakeClient(), storage);
    const oldLoad = store.load();
    await readStarted;
    await store.signIn(tokens({ accessToken: 'new-session' }));
    finishRead(JSON.stringify(tokens({ accessToken: 'old-session' })));
    await oldLoad;
    expect(await store.getValidAccessToken()).toBe('new-session');
  });
});
