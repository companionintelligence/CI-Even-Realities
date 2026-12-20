/**
 * TokenAlgPolicy.ts
 *
 * Decides whether to ask Portal for an ML-DSA-65 (post-quantum) login token
 * instead of Ed25519, per Companion Hub ADR 004 decision 6. The service that
 * checks this app's token is the Companion Glasses Bridge, so the Bridge
 * plays the part decision 6 gives a Memory:
 *
 * - Before a sign-in, and on the first refresh after the app starts, read the
 *   Bridge's unauthenticated `GET /healthz`. If its `portalTokenAlgs` lists
 *   `ML-DSA-65`, send `ci_token_alg=ML-DSA-65` on the code exchange and on
 *   every refresh. A missing field, an error or a timeout means Ed25519: a
 *   failed read never blocks sign-in.
 * - If the Bridge (or a Hub gateway in front of it) refuses an ML-DSA-65
 *   token with 401, remember that Bridge as Ed25519-only for 24 hours, then
 *   ask again. The caller refreshes and retries once (see TokenProvider.ts).
 */

import { base64UrlDecode } from './pkce.ts';
import type { StoragePort } from './StoragePort.ts';

/** The one value Portal accepts for `ci_token_alg`. */
export const ML_DSA_65 = 'ML-DSA-65';
export type TokenAlgRequest = typeof ML_DSA_65 | undefined;

const ED25519_ONLY_KEY = 'ci-token-alg-ed25519-only';
export const ED25519_ONLY_MS = 24 * 60 * 60 * 1000;
export const HEALTH_TIMEOUT_MS = 3000;

/** The JWT header's `alg`, or null when the header cannot be read. Verifies nothing. */
export function jwtAlg(jwt: string | undefined): string | null {
  const segment = jwt?.split('.')[0];
  if (!segment) return null;
  try {
    const header = JSON.parse(base64UrlDecode(segment)) as { alg?: unknown };
    return typeof header?.alg === 'string' ? header.alg : null;
  } catch {
    return null;
  }
}

/** The Bridge's base URL without query, hash or trailing slash; '' when unusable. */
function bridgeKey(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export class TokenAlgPolicy {
  /** One health read per Bridge per app run, unless a sign-in asks again. */
  private readonly health = new Map<string, Promise<boolean>>();

  constructor(
    private readonly getBridgeUrl: () => string,
    private readonly storage: StoragePort,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
    private readonly now: () => number = Date.now,
    private readonly timeoutMs = HEALTH_TIMEOUT_MS
  ) {}

  /**
   * The `ci_token_alg` to send for the current Bridge, or undefined for
   * Ed25519. `fresh` reads the Bridge again (used before each sign-in).
   * Never throws.
   */
  async choose(options: { fresh?: boolean } = {}): Promise<TokenAlgRequest> {
    const key = bridgeKey(this.getBridgeUrl());
    if (!key) return undefined;
    if (await this.isEd25519Only(key)) return undefined;
    if (options.fresh) this.health.delete(key);
    let listed = this.health.get(key);
    if (!listed) {
      listed = this.readHealth(key);
      this.health.set(key, listed);
    }
    return (await listed) ? ML_DSA_65 : undefined;
  }

  /** Remember the current Bridge as Ed25519-only for 24 hours. Never throws. */
  async rememberEd25519Only(): Promise<void> {
    const key = bridgeKey(this.getBridgeUrl());
    if (!key) return;
    this.health.delete(key);
    try {
      const marks = await this.readMarks();
      const now = this.now();
      for (const [bridge, until] of Object.entries(marks)) {
        if (until <= now) delete marks[bridge];
      }
      marks[key] = now + ED25519_ONLY_MS;
      await this.storage.set(ED25519_ONLY_KEY, JSON.stringify(marks));
    } catch {
      // Not remembered: the next refresh asks the Bridge again, and the next
      // 401 on an ML-DSA-65 token lands here again. Still one retry per request.
    }
  }

  private async isEd25519Only(key: string): Promise<boolean> {
    try {
      const until = (await this.readMarks())[key];
      return typeof until === 'number' && until > this.now();
    } catch {
      return false;
    }
  }

  private async readMarks(): Promise<Record<string, number>> {
    const raw = await this.storage.get(ED25519_ONLY_KEY);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      return Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>)
          .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))
      );
    } catch {
      return {};
    }
  }

  private async readHealth(key: string): Promise<boolean> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(false);
      }, this.timeoutMs);
    });
    const read = (async () => {
      try {
        const res = await this.fetchImpl(`${key}/healthz`, {
          headers: { Accept: 'application/json' },
          credentials: 'omit',
          redirect: 'error',
          signal: controller.signal,
        });
        if (!res.ok) return false;
        const body = (await res.json()) as { portalTokenAlgs?: unknown };
        return Array.isArray(body?.portalTokenAlgs) && body.portalTokenAlgs.includes(ML_DSA_65);
      } catch {
        return false;
      }
    })();
    try {
      return await Promise.race([read, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
