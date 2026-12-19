/**
 * OidcClient.ts
 *
 * Issuer-agnostic OpenID Connect client for the "Sign in with Companion
 * Intelligence" flow. CI-Portal is a Better-Auth `oidcProvider` (PKCE
 * mandatory, EdDSA-signed JWTs). Because the Even Hub SDK cannot open an
 * external browser, we run the Authorization-Code + PKCE flow *inside the phone
 * WebView* via a full-page redirect, then complete the code exchange when the
 * app reloads at the redirect URI with `?code=&state=`.
 *
 * Endpoints are resolved from the provider's discovery document
 * (`/.well-known/openid-configuration`); if discovery is unreachable we fall
 * back to Better-Auth's well-known route layout under the configured base URL.
 *
 * The client holds no secret (public client) — safe for a shippable web
 * bundle. See notes/even-realities-resources.md §"Security model".
 *
 * Token algorithm: the code exchange and refresh carry `ci_token_alg=ML-DSA-65`
 * only when the caller asks for it, which it does when the Bridge that checks
 * the token lists ML-DSA-65 (TokenAlgPolicy.ts, Companion Hub ADR 004
 * decision 6). Otherwise Portal signs Ed25519.
 */

import { createPkcePair, randomUrlToken } from './pkce.ts';
import type { StoragePort } from './StoragePort.ts';
import { ML_DSA_65, type TokenAlgRequest } from './TokenAlgPolicy.ts';

export interface OidcConfig {
  /**
   * Provider base URL. For CI-Portal this is the Better-Auth mount, e.g.
   * `https://hub.ci.computer/api/auth`. Discovery + endpoint fallbacks are
   * derived from it.
   */
  issuer: string;
  clientId: string;
  scope: string;
  /** Redirect URI; defaults to the app's own origin+path at call time. */
  redirectUri?: string;
}

export interface OidcEndpoints {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri?: string;
  end_session_endpoint?: string;
  revocation_endpoint?: string;
}

/** The exact provider and public client that issued a saved session. */
export interface OidcBinding {
  issuer: string;
  clientId: string;
}

export function sameOidcBinding(value: unknown, expected: OidcBinding): value is OidcBinding {
  if (!value || typeof value !== 'object') return false;
  const binding = value as Partial<OidcBinding>;
  return binding.issuer === expected.issuer && binding.clientId === expected.clientId;
}

export interface TokenSet {
  accessToken: string;
  tokenType: string;
  /** Absolute expiry (epoch ms), derived from `expires_in`. */
  expiresAt: number;
  refreshToken?: string;
  idToken?: string;
  scope?: string;
  binding: OidcBinding;
}

/** Transient record persisted across the authorize redirect. */
interface PendingAuth {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
  binding: OidcBinding;
  /** `ci_token_alg` decided before the redirect; absent means Ed25519. */
  tokenAlg?: TokenAlgRequest;
}

/** Add `ci_token_alg` to a token request when ML-DSA-65 was asked for. */
function withTokenAlg(body: URLSearchParams, tokenAlg: TokenAlgRequest): URLSearchParams {
  if (tokenAlg === ML_DSA_65) body.set('ci_token_alg', ML_DSA_65);
  return body;
}

const PENDING_KEY = 'ci-oidc-pending';
const MAX_PENDING_AGE_MS = 10 * 60 * 1000;

function requireHttpsEndpoint(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Companion sign-in requires a valid HTTPS OIDC endpoint.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('Companion sign-in requires an HTTPS OIDC endpoint.');
  }
}

export class OidcClient {
  private endpoints?: OidcEndpoints;
  private endpointBinding?: OidcBinding;

  constructor(
    private config: OidcConfig,
    private storage: StoragePort,
    private fetchImpl: typeof fetch = (...a) => fetch(...a)
  ) {}

  updateConfig(config: OidcConfig): void {
    this.config = config;
    this.endpoints = undefined; // re-discover against the new issuer
    this.endpointBinding = undefined;
  }

  getBinding(): OidcBinding {
    const issuer = new URL(this.config.issuer);
    requireHttpsEndpoint(issuer.toString());
    if (issuer.search || issuer.hash || !this.config.clientId) {
      throw new Error('Companion sign-in requires a valid issuer and client ID.');
    }
    return {
      issuer: `${issuer.origin}${issuer.pathname.replace(/\/+$/, '')}`,
      clientId: this.config.clientId,
    };
  }

  private assertCurrentBinding(binding: OidcBinding): void {
    if (!sameOidcBinding(this.getBinding(), binding)) {
      throw new Error('Companion sign-in settings changed. Sign in again.');
    }
  }

  /** Default redirect URI = the app's own URL without query/hash. */
  private defaultRedirectUri(config: OidcConfig): string {
    if (typeof location === 'undefined') return config.redirectUri ?? '';
    return config.redirectUri ?? `${location.origin}${location.pathname}`;
  }

  /**
   * Resolve the provider endpoints from the discovery document, caching the
   * result. Falls back to Better-Auth's conventional route layout when the
   * document can't be fetched (e.g. offline dev against a bare mount).
   */
  async discover(binding = this.getBinding()): Promise<OidcEndpoints> {
    this.assertCurrentBinding(binding);
    if (this.endpoints && sameOidcBinding(this.endpointBinding, binding)) return this.endpoints;
    const base = binding.issuer;
    requireHttpsEndpoint(base);
    const url = `${base}/.well-known/openid-configuration`;
    let doc: Partial<OidcEndpoints> | undefined;
    try {
      const res = await this.fetchImpl(url, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
      });
      if (res.ok) {
        doc = (await res.json()) as Partial<OidcEndpoints>;
      }
    } catch {
      // fall through to conventional layout
    }
    this.assertCurrentBinding(binding);
    if (doc?.authorization_endpoint && doc.token_endpoint) {
      const configured = new URL(binding.issuer);
      const documentedIssuer = doc.issuer ? new URL(doc.issuer) : null;
      const issuerName = documentedIssuer
        ? `${documentedIssuer.origin}${documentedIssuer.pathname.replace(/\/+$/, '')}`
        : '';
      const portalBareOrigin = configured.pathname === '/api/auth' && issuerName === configured.origin;
      if (documentedIssuer?.search || documentedIssuer?.hash ||
          (issuerName !== binding.issuer && !portalBareOrigin)) {
        throw new Error('OIDC discovery issuer does not match the configured issuer.');
      }
      const endpoints: OidcEndpoints = {
        issuer: doc.issuer ?? base,
        authorization_endpoint: doc.authorization_endpoint,
        token_endpoint: doc.token_endpoint,
        userinfo_endpoint: doc.userinfo_endpoint,
        jwks_uri: doc.jwks_uri,
        end_session_endpoint: doc.end_session_endpoint,
        revocation_endpoint: doc.revocation_endpoint,
      };
      for (const endpoint of Object.values(endpoints)) {
        if (!endpoint) continue;
        requireHttpsEndpoint(endpoint);
        if (new URL(endpoint).origin !== configured.origin) {
          throw new Error('OIDC discovery endpoint does not match the configured issuer origin.');
        }
      }
      this.endpoints = endpoints;
      this.endpointBinding = binding;
      return endpoints;
    }
    this.endpoints = {
      issuer: base,
      authorization_endpoint: `${base}/oauth2/authorize`,
      token_endpoint: `${base}/oauth2/token`,
      userinfo_endpoint: `${base}/oauth2/userinfo`,
      jwks_uri: `${base}/jwks`,
    };
    this.endpointBinding = binding;
    return this.endpoints;
  }

  /**
   * Begin login: persist a PKCE + state record and return the authorize URL.
   * Callers navigate the WebView to it (see {@link redirectToLogin}).
   */
  async createAuthorizeUrl(tokenAlg?: TokenAlgRequest): Promise<string> {
    const config = { ...this.config };
    const binding = this.getBinding();
    const endpoints = await this.discover(binding);
    requireHttpsEndpoint(endpoints.authorization_endpoint);
    const { verifier, challenge } = await createPkcePair();
    const state = randomUrlToken(16);
    const redirectUri = this.defaultRedirectUri(config);
    this.assertCurrentBinding(binding);

    const pending: PendingAuth = {
      state,
      codeVerifier: verifier,
      redirectUri,
      createdAt: Date.now(),
      binding,
      ...(tokenAlg === ML_DSA_65 ? { tokenAlg } : {}),
    };
    await this.storage.set(PENDING_KEY, JSON.stringify(pending));
    this.assertCurrentBinding(binding);

    const url = new URL(endpoints.authorization_endpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', binding.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', config.scope);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  /** Convenience: begin login and navigate the current WebView to the IdP. */
  async redirectToLogin(tokenAlg?: TokenAlgRequest): Promise<void> {
    const url = await this.createAuthorizeUrl(tokenAlg);
    if (typeof location !== 'undefined') location.assign(url);
  }

  /** True when the current URL looks like an OIDC redirect callback. */
  static isCallback(search: string): boolean {
    const p = new URLSearchParams(search);
    return p.has('code') && p.has('state');
  }

  /**
   * Complete login from a redirect. Accepts a raw query string, a full URL, or
   * an already-parsed `{ code, state }`. Validates state against the persisted
   * PKCE record and exchanges the code for tokens.
   */
  async completeLoginFromRedirect(
    input: string | { code: string; state: string }
  ): Promise<TokenSet> {
    let code: string | null;
    let state: string | null;
    if (typeof input === 'string') {
      const qs = input.includes('?') ? input.slice(input.indexOf('?') + 1) : input;
      const p = new URLSearchParams(qs);
      if (p.get('error')) {
        throw new Error(
          `Authorization failed: ${p.get('error')}${
            p.get('error_description') ? ` — ${p.get('error_description')}` : ''
          }`
        );
      }
      code = p.get('code');
      state = p.get('state');
    } else {
      code = input.code;
      state = input.state;
    }
    if (!code || !state) throw new Error('Missing code/state in redirect');

    const raw = await this.storage.get(PENDING_KEY);
    if (!raw) throw new Error('No pending login (start sign-in on this device first)');
    const pending = JSON.parse(raw) as PendingAuth;
    if (pending.state !== state) throw new Error('State mismatch — aborting for safety');

    const binding = this.getBinding();
    if (!sameOidcBinding(pending.binding, binding) ||
        !Number.isFinite(pending.createdAt) ||
        Date.now() - pending.createdAt > MAX_PENDING_AGE_MS ||
        pending.createdAt > Date.now()) {
      await this.storage.remove(PENDING_KEY);
      throw new Error('Sign-in settings changed or the login expired. Start sign-in again.');
    }

    const tokens = await this.exchangeCode(
      code, pending.codeVerifier, pending.redirectUri, binding, pending.tokenAlg
    );
    await this.storage.remove(PENDING_KEY);
    return tokens;
  }

  private async exchangeCode(
    code: string,
    codeVerifier: string,
    redirectUri: string,
    binding: OidcBinding,
    tokenAlg: TokenAlgRequest
  ): Promise<TokenSet> {
    const endpoints = await this.discover(binding);
    const body = withTokenAlg(new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: binding.clientId,
      code_verifier: codeVerifier,
    }), tokenAlg);
    return this.tokenRequest(endpoints.token_endpoint, body, binding);
  }

  /** Exchange a refresh token for a fresh token set. */
  async refresh(refreshToken: string, binding: OidcBinding, tokenAlg?: TokenAlgRequest): Promise<TokenSet> {
    const endpoints = await this.discover(binding);
    const body = withTokenAlg(new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: binding.clientId,
    }), tokenAlg);
    const next = await this.tokenRequest(endpoints.token_endpoint, body, binding);
    // Providers may omit a rotated refresh token; keep the old one if so.
    if (!next.refreshToken) next.refreshToken = refreshToken;
    return next;
  }

  private async tokenRequest(
    endpoint: string,
    body: URLSearchParams,
    binding: OidcBinding
  ): Promise<TokenSet> {
    this.assertCurrentBinding(binding);
    requireHttpsEndpoint(endpoint);
    const res = await this.fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      redirect: 'error',
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Token endpoint ${res.status}: ${text.slice(0, 200)}`);
    }
    const json = (await res.json()) as {
      access_token: string;
      token_type?: string;
      expires_in?: number;
      refresh_token?: string;
      id_token?: string;
      scope?: string;
    };
    if (!json.access_token) throw new Error('Token response missing access_token');
    this.assertCurrentBinding(binding);
    const expiresInMs = (json.expires_in ?? 3600) * 1000;
    return {
      accessToken: json.access_token,
      tokenType: json.token_type ?? 'Bearer',
      expiresAt: Date.now() + expiresInMs,
      refreshToken: json.refresh_token,
      idToken: json.id_token,
      scope: json.scope,
      binding,
    };
  }

  /** Fetch OIDC userinfo with the given access token. */
  async fetchUserInfo(accessToken: string, binding: OidcBinding): Promise<Record<string, unknown> | null> {
    try {
      const endpoints = await this.discover(binding);
      if (!endpoints.userinfo_endpoint) return null;
      this.assertCurrentBinding(binding);
      requireHttpsEndpoint(endpoints.userinfo_endpoint);
      const res = await this.fetchImpl(endpoints.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
        redirect: 'error',
      });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  /** Best-effort token revocation; ignores provider errors. */
  async revoke(token: string, binding: OidcBinding): Promise<void> {
    try {
      const endpoints = await this.discover(binding);
      if (!endpoints.revocation_endpoint) return;
      this.assertCurrentBinding(binding);
      requireHttpsEndpoint(endpoints.revocation_endpoint);
      await this.fetchImpl(endpoints.revocation_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token, client_id: binding.clientId }).toString(),
        redirect: 'error',
      });
    } catch {
      // ignore
    }
  }
}
