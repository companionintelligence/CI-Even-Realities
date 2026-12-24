/**
 * TokenProvider.ts
 *
 * Abstracts "what bearer token do I send?" so the AI/STT clients don't care
 * whether auth is a static API key or a live OIDC session. `authedFetch`
 * resolves the bearer, performs the request, and — for providers that support
 * it — refreshes once and retries on a 401. A selected provider is authoritative:
 * an unavailable OIDC token must never fall back to a saved static key.
 */

import type { AuthStore } from './AuthStore.ts';
import type { AuthMode } from '../config/Settings.ts';
import { jwtAlg, ML_DSA_65, type TokenAlgPolicy } from './TokenAlgPolicy.ts';

export interface TokenProvider {
  /** OIDC providers must never resolve a token for a plain HTTP destination. */
  kind?: 'oidc' | 'static';
  /** The bearer to send, or undefined to send no Authorization header. */
  getBearer(): Promise<string | undefined>;
  /**
   * Called after a 401 with the bearer that was refused. Returns true if a
   * fresh bearer is now available and the request is worth retrying.
   * Optional — static keys can't refresh.
   */
  onUnauthorized?(rejectedBearer?: string): Promise<boolean>;
  /** Changes on sign-in, sign-out, or session invalidation. */
  getSessionEpoch?(): number;
}

/** Static API-key provider (legacy "paste your key" mode). */
export class StaticKeyProvider implements TokenProvider {
  readonly kind = 'static' as const;
  constructor(private getKey: () => string) {}
  async getBearer(): Promise<string | undefined> {
    const key = this.getKey();
    return key ? key : undefined;
  }
}

/** OIDC provider backed by the {@link AuthStore} (auto-refreshing). */
export class OidcTokenProvider implements TokenProvider {
  readonly kind = 'oidc' as const;
  constructor(private store: AuthStore, private tokenAlgs?: TokenAlgPolicy) {}
  async getBearer(): Promise<string | undefined> {
    return this.store.getValidAccessToken();
  }
  async onUnauthorized(rejectedBearer?: string): Promise<boolean> {
    // The Bridge, or a Hub gateway in front of it, refused a post-quantum
    // token: refresh without ci_token_alg, and keep to Ed25519 there for a
    // day, unless the Bridge takes nothing else (Companion Hub ADR 004
    // decision 6). A refused Ed25519 token may mean the Bridge now requires
    // ML-DSA-65, so ask it again. authedFetch retries only once.
    if (jwtAlg(rejectedBearer) === ML_DSA_65) await this.tokenAlgs?.rememberEd25519Only();
    else this.tokenAlgs?.readAgain();
    const token = await this.store.forceRefresh();
    return !!token;
  }
  getSessionEpoch(): number {
    return this.store.getSessionEpoch();
  }
}

/** Reject an insecure target before asking a provider for a Portal token. */
export function assertPortalTransport(url: string, authMode: AuthMode, provider?: TokenProvider): void {
  if (authMode !== 'oidc' && provider?.kind !== 'oidc') return;
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error('Companion sign-in requires a valid HTTPS Backend URL. Use API key mode for local HTTP development.');
  }
  if (target.protocol !== 'https:' || target.username || target.password) {
    throw new Error('Companion sign-in requires an HTTPS Backend URL. Use API key mode for local HTTP development.');
  }
}

export function bearerHeaders(bearer: string | undefined): Record<string, string> {
  return bearer ? { Authorization: `Bearer ${bearer}` } : {};
}

/**
 * Fetch one authenticated URL, refreshing once on 401. This function owns the
 * checked destination and never follows a redirect with the bearer.
 */
export async function authedFetch(
  provider: TokenProvider | undefined,
  fallbackKey: string | undefined,
  url: string,
  authMode: AuthMode,
  buildInit: (bearer: string | undefined) => RequestInit,
  isRequestCurrent: () => boolean = () => true
): Promise<Response> {
  assertPortalTransport(url, authMode, provider);
  if ((authMode === 'oidc' && provider?.kind === 'static') ||
      (authMode === 'apiKey' && provider?.kind === 'oidc')) {
    throw new Error('Backend authentication changed. Reconnect before sending a request.');
  }
  const sessionEpoch = provider?.getSessionEpoch?.();
  const assertCurrent = () => {
    if (!isRequestCurrent() || provider?.getSessionEpoch?.() !== sessionEpoch) {
      throw new Error('Companion session or backend settings changed. Send the request again.');
    }
  };
  assertCurrent();
  let bearer = provider ? await provider.getBearer() : (authMode === 'oidc' ? undefined : (fallbackKey || undefined));
  assertCurrent();
  if (authMode === 'oidc' && !bearer) {
    throw new Error('Companion sign-in is required before sending a request.');
  }
  const request = (value: string | undefined) => {
    assertCurrent();
    const init = buildInit(value);
    return fetch(url, { ...init, redirect: init.redirect === 'manual' ? 'manual' : 'error' });
  };
  const res = await request(bearer);
  assertCurrent();
  if (res.status !== 401 || !provider?.onUnauthorized) return res;
  assertCurrent();
  const refreshed = await provider.onUnauthorized(bearer);
  assertCurrent();
  if (!refreshed) return res;
  bearer = await provider.getBearer();
  assertCurrent();
  if (authMode === 'oidc' && !bearer) {
    throw new Error('Companion sign-in is required before retrying a request.');
  }
  return request(bearer);
}
