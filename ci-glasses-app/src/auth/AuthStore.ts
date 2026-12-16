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

export interface Identity {
  sub?: string;
  email?: string;
  name?: string;
}

const TOKENS_KEY = 'ci-oidc-tokens';
/** Refresh this many ms before the hard expiry to avoid edge races. */
const REFRESH_SKEW_MS = 60_000;

export class AuthStore {
  private tokens?: TokenSet;
  private identity: Identity = {};
  private loaded = false;
  private refreshInFlight?: { epoch: number; id: symbol; promise: Promise<string | undefined> };
  private sessionEpoch = 0;
  private storageMutation: Promise<void> = Promise.resolve();

  constructor(
    private client: OidcClient,
    private storage: StoragePort
  ) {}

  /**
   * Point the store at a different backing store. If a session is already
   * loaded it is written through; otherwise we (re)load from the new store —
   * this is how an on-device launch picks up tokens saved to bridge storage on
   * a previous run after starting on localStorage.
   */
  async useStorage(storage: StoragePort): Promise<void> {
    await this.storageMutation;
    if (this.tokens && !this.matchesCurrentConfig(this.tokens)) {
      await this.clearSession();
    }
    this.storage = storage;
    if (this.tokens) {
      await this.persist();
    } else {
      this.loaded = false;
      await this.load();
    }
  }

  /** Load persisted tokens (idempotent). */
  async load(): Promise<void> {
    if (this.loaded) return;
    await this.storageMutation;
    if (this.loaded) return;
    const storage = this.storage;
    const raw = await storage.get(TOKENS_KEY);
    if (storage !== this.storage) return;
    this.loaded = true;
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
    await this.persist();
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
        const next = await this.client.refresh(refreshToken, previous.binding);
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
    const storage = this.storage;
    await this.enqueueStorage(() => storage.set(TOKENS_KEY, value));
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
    const storage = this.storage;
    return this.enqueueStorage(() => storage.remove(TOKENS_KEY));
  }

  private enqueueStorage(operation: () => Promise<void>): Promise<void> {
    const run = this.storageMutation.then(operation, operation);
    this.storageMutation = run.catch(() => undefined);
    return run;
  }
}
