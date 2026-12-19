/**
 * AuthStore.ts
 *
 * Owns the persisted OIDC session for the glasses app: the current token set
 * plus the signed-in identity derived from the id_token. Persists through a
 * swappable {@link StoragePort} so tokens survive app relaunches (bridge
 * storage on-device, localStorage in browser/simulator mode).
 *
 * `getValidAccessToken()` transparently refreshes when the access token is
 * near expiry, de-duplicating concurrent refreshes so a burst of requests
 * triggers a single token call.
 */

import { sameOidcBinding, type OidcClient, type TokenSet } from './OidcClient.ts';
import type { StoragePort } from './StoragePort.ts';
import { decodeJwtClaims } from './pkce.ts';
import type { TokenAlgRequest } from './TokenAlgPolicy.ts';

export interface Identity {
  sub?: string;
  email?: string;
  name?: string;
}

const TOKENS_KEY = 'ci-oidc-tokens';
const LOGOUT_KEY = 'ci-oidc-logout-marker';
/** Refresh this many ms before the hard expiry to avoid edge races. */
const REFRESH_SKEW_MS = 60_000;

export class AuthStore {
  private tokens?: TokenSet;
  private identity: Identity = {};
  private loaded = false;
  private refreshInFlight?: { epoch: number; id: symbol; promise: Promise<string | undefined> };
  private sessionEpoch = 0;
  private storageGeneration = 0;
  private storageMutation: Promise<void> = Promise.resolve();
  private readonly storages = new Set<StoragePort>();
  private readonly anchorStorage: StoragePort;
  private readonly sessionListeners = new Set<() => void>();

  /**
   * @param chooseTokenAlg Decides `ci_token_alg` for each refresh
   *        (TokenAlgPolicy.choose). Absent or failing means Ed25519.
   */
  constructor(
    private client: OidcClient,
    private storage: StoragePort,
    private readonly chooseTokenAlg?: () => Promise<TokenAlgRequest>
  ) {
    this.anchorStorage = storage;
    this.storages.add(storage);
  }

  /** Notify the UI when sign-in, restore, or automatic invalidation changes identity. */
  subscribeSessionChanges(listener: () => void): () => void {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }

  private notifySessionChange(): void {
    for (const listener of this.sessionListeners) {
      try { listener(); } catch (error) {
        console.warn('Companion session listener failed:', error);
      }
    }
  }

  /**
   * Point the store at a different backing store. If a session is already
   * loaded it is written through; otherwise we (re)load from the new store —
   * this is how an on-device launch picks up tokens saved to bridge storage on
   * a previous run after starting on localStorage.
   */
  async useStorage(storage: StoragePort): Promise<void> {
    const previous = this.storage;
    const epoch = this.sessionEpoch;
    const generation = ++this.storageGeneration;
    this.storages.add(storage);
    try {
      await this.enqueueStorage(async () => {
        if (epoch !== this.sessionEpoch || generation !== this.storageGeneration) return;
        const current = this.tokens;
        if (current && !this.matchesCurrentConfig(current)) {
          throw new Error('Saved Companion session no longer matches sign-in settings.');
        }
        if (current && storage !== previous) {
          const value = JSON.stringify(current);
          await storage.set(TOKENS_KEY, value);
          if (await storage.get(TOKENS_KEY) !== value) {
            throw new Error('Could not verify Companion session storage migration.');
          }
        }
        if (epoch !== this.sessionEpoch || generation !== this.storageGeneration) {
          if (storage !== previous) await storage.remove(TOKENS_KEY);
          return;
        }
        this.storage = storage;
        if (storage !== previous) {
          await previous.remove(TOKENS_KEY);
          if (await previous.get(TOKENS_KEY)) {
            throw new Error('Could not clear the previous Companion session store.');
          }
        }
      });
    } catch (error) {
      await this.clearSession();
      throw error;
    }
    if (epoch !== this.sessionEpoch || generation !== this.storageGeneration) return;
    if (!this.tokens) {
      this.loaded = false;
      await this.load();
    }
  }

  /** Load persisted tokens (idempotent). */
  async load(): Promise<void> {
    if (this.loaded) return;
    const generation = this.storageGeneration;
    const epoch = this.sessionEpoch;
    await this.storageMutation;
    if (this.loaded) return;
    const storage = this.storage;
    let signedOut: string | null;
    try {
      signedOut = await this.anchorStorage.get(LOGOUT_KEY);
    } catch {
      if (storage !== this.storage || generation !== this.storageGeneration ||
          epoch !== this.sessionEpoch) return;
      // The anchor holds the cross-store sign-out marker. If it is unreadable,
      // a bridge token could be a stale replica from before logout.
      this.tokens = undefined;
      this.identity = {};
      this.sessionEpoch++;
      this.loaded = true;
      this.notifySessionChange();
      return;
    }
    const raw = await storage.get(TOKENS_KEY);
    if (storage !== this.storage ||
        generation !== this.storageGeneration ||
        epoch !== this.sessionEpoch) return;
    this.loaded = true;
    if (signedOut) {
      await this.clearSession();
      return;
    }
    if (!raw) return;
    let parsed: TokenSet;
    try {
      parsed = JSON.parse(raw) as TokenSet;
    } catch {
      await this.clearSession();
      return;
    }
    this.tokens = parsed;
    if (!this.matchesCurrentConfig(parsed)) {
      await this.clearSession();
      return;
    }
    this.deriveIdentity();
    this.sessionEpoch++;
    this.notifySessionChange();
  }

  isSignedIn(): boolean {
    if (this.tokens && !this.matchesCurrentConfig(this.tokens)) {
      void this.clearSession().catch(() => undefined);
    }
    return !!this.tokens;
  }

  getIdentity(): Identity {
    if (!this.isSignedIn()) return {};
    return { ...this.identity };
  }

  getSessionEpoch(): number {
    return this.sessionEpoch;
  }

  /** Clear an old session as soon as issuer or client settings change. */
  async invalidateForCurrentConfig(): Promise<void> {
    if (this.tokens && !this.matchesCurrentConfig(this.tokens)) {
      await this.clearSession();
    }
    await this.storageMutation;
  }

  /** Adopt a freshly-obtained token set (e.g. after the redirect exchange). */
  async signIn(tokens: TokenSet): Promise<void> {
    await this.storageMutation;
    if (!this.matchesCurrentConfig(tokens)) {
      throw new Error('Sign-in settings changed. Start sign-in again.');
    }
    const epoch = ++this.sessionEpoch;
    this.tokens = tokens;
    this.loaded = true;
    this.deriveIdentity();
    this.notifySessionChange();
    await this.persist();
    if (epoch !== this.sessionEpoch || !this.matchesCurrentConfig(tokens)) {
      await this.invalidateForCurrentConfig();
      throw new Error('Sign-in settings changed. Start sign-in again.');
    }
    try {
      await this.enqueueStorage(() => this.anchorStorage.remove(LOGOUT_KEY));
      if (await this.anchorStorage.get(LOGOUT_KEY)) {
        throw new Error('Logout marker remains in storage.');
      }
    } catch {
      await this.clearSession();
      throw new Error('Could not clear the previous Companion sign-out marker.');
    }
    if (epoch !== this.sessionEpoch || !this.matchesCurrentConfig(tokens)) {
      await this.invalidateForCurrentConfig();
      throw new Error('Sign-in settings changed. Start sign-in again.');
    }
  }

  async signOut(): Promise<void> {
    await this.load();
    const previous = this.tokens;
    await this.clearSession();
    if (previous && this.matchesCurrentConfig(previous)) {
      await this.client.revoke(previous.accessToken, previous.binding);
    }
  }

  /**
   * Return a usable access token, refreshing first when it is expired or within
   * the skew window. Returns undefined when signed out or refresh fails.
   */
  async getValidAccessToken(): Promise<string | undefined> {
    await this.load();
    if (!this.tokens) return undefined;
    if (!this.matchesCurrentConfig(this.tokens)) {
      await this.clearSession();
      return undefined;
    }
    if (Date.now() < this.tokens.expiresAt - REFRESH_SKEW_MS) {
      return this.tokens.accessToken;
    }
    return this.forceRefresh();
  }

  /**
   * Force a refresh (used on a 401). De-dupes concurrent callers. Returns the
   * new access token, or undefined if no refresh token / refresh failed (in
   * which case the session is cleared so the UI can prompt re-login).
   */
  async forceRefresh(): Promise<string | undefined> {
    // Guard BEFORE any await so concurrent callers share one refresh. The
    // load() below only awaits on a cold store, by which point the guard has
    // already been re-checked.
    if (this.refreshInFlight?.epoch === this.sessionEpoch) return this.refreshInFlight.promise;
    if (!this.loaded) await this.load();
    if (this.refreshInFlight?.epoch === this.sessionEpoch) return this.refreshInFlight.promise;
    const previous = this.tokens;
    if (previous && !this.matchesCurrentConfig(previous)) {
      await this.clearSession();
      return undefined;
    }
    const refreshToken = previous?.refreshToken;
    if (!refreshToken) return undefined;
    const epoch = this.sessionEpoch;
    const id = Symbol('refresh');

    const promise: Promise<string | undefined> = (async () => {
      try {
        const tokenAlg = await this.chooseTokenAlg?.().catch(() => undefined);
        const next = await this.client.refresh(refreshToken, previous.binding, tokenAlg);
        if (epoch !== this.sessionEpoch) return undefined;
        if (!this.matchesCurrentConfig(previous) ||
            !sameOidcBinding(next.binding, previous.binding)) {
          await this.clearSession();
          return undefined;
        }
        this.tokens = next;
        this.deriveIdentity();
        await this.persist();
        if (epoch !== this.sessionEpoch || !this.matchesCurrentConfig(next)) return undefined;
        return next.accessToken;
      } catch {
        // Refresh failed — treat the session as dead.
        if (epoch === this.sessionEpoch && this.tokens === previous) {
          await this.clearSession();
        }
        return undefined;
      } finally {
        if (this.refreshInFlight?.id === id) this.refreshInFlight = undefined;
      }
    })();
    this.refreshInFlight = { epoch, id, promise };
    return promise;
  }

  private deriveIdentity(): void {
    const claims = this.tokens?.idToken ? decodeJwtClaims(this.tokens.idToken) : null;
    if (!claims) {
      this.identity = {};
      return;
    }
    this.identity = {
      sub: typeof claims['sub'] === 'string' ? claims['sub'] : undefined,
      email: typeof claims['email'] === 'string' ? claims['email'] : undefined,
      name:
        (typeof claims['name'] === 'string' && claims['name']) ||
        (typeof claims['email'] === 'string' && claims['email']) ||
        undefined,
    };
  }

  private async persist(): Promise<void> {
    if (!this.tokens) return;
    const value = JSON.stringify(this.tokens);
    await this.enqueueStorage(() => this.storage.set(TOKENS_KEY, value));
  }

  private matchesCurrentConfig(tokens: TokenSet): boolean {
    try {
      return sameOidcBinding(tokens.binding, this.client.getBinding());
    } catch {
      return false;
    }
  }

  private clearSession(): Promise<void> {
    this.sessionEpoch++;
    this.tokens = undefined;
    this.identity = {};
    this.loaded = true;
    this.notifySessionChange();
    return this.enqueueStorage(async () => {
      let failed = false;
      try {
        await this.anchorStorage.set(LOGOUT_KEY, '1');
        if (await this.anchorStorage.get(LOGOUT_KEY) !== '1') failed = true;
      } catch {
        failed = true;
      }
      for (const storage of this.storages) {
        try {
          await storage.remove(TOKENS_KEY);
          if (await storage.get(TOKENS_KEY)) failed = true;
        } catch {
          failed = true;
        }
      }
      if (failed) throw new Error('Could not clear all Companion session stores.');
    });
  }

  private enqueueStorage(operation: () => Promise<void>): Promise<void> {
    const run = this.storageMutation.then(operation, operation);
    this.storageMutation = run.catch(() => undefined);
    return run;
  }
}
