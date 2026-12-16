/**
 * auth.ts
 *
 * Optional CI-Portal OIDC resource-server verification. When enabled, the hub
 * accepts CI-Portal-issued JWTs (alongside the static HUB_TOKEN unless
 * PORTAL_OIDC_ONLY is enabled) as request authentication — the same trust model the rest of the platform uses
 * (Hub-side services validate Portal tokens against the Portal JWKS).
 *
 * This is a direct port of CI-Server's `PortalTokenService` verify path: `jose`
 * `createRemoteJWKSet` + `jwtVerify`, checking issuer, audience, expiry, and
 * EdDSA signature. Strict Bridge mode requires the exact ci-even client token.
 */

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey, type KeyLike } from 'jose';
import type { HubConfig } from './config.ts';

export interface VerifyResult {
  ok: boolean;
  sub?: string;
  email?: string;
  error?: string;
}

export interface PortalVerifierOptions {
  enabled: boolean;
  /** Require the exact unaddressed ci-even access-token shape for the Bridge. */
  strict?: boolean;
  issuer: string;
  jwksUri: string;
  audience: string;
  /** Only tokens for this Portal account may control the local hub. */
  subject: string;
}

export class PortalTokenVerifier {
  private jwks?: JWTVerifyGetKey;
  private readonly audiences: string[];

  /**
   * @param keyOverride Test seam: a fixed key / resolver used instead of the
   *        remote JWKS (so unit tests can verify against a locally-generated
   *        Ed25519 key without network access).
   */
  constructor(
    private readonly opts: PortalVerifierOptions,
    private readonly keyOverride?: KeyLike | Uint8Array | JWTVerifyGetKey
  ) {
    this.audiences = (opts.audience ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
  }

  get enabled(): boolean {
    return this.opts.enabled;
  }

  private getKey(): KeyLike | Uint8Array | JWTVerifyGetKey {
    if (this.keyOverride) return this.keyOverride;
    if (!this.jwks) this.jwks = createRemoteJWKSet(new URL(this.opts.jwksUri));
    return this.jwks;
  }

  async verify(token: string): Promise<VerifyResult> {
    if (!this.opts.enabled) return { ok: false, error: 'oidc_disabled' };
    if (!this.opts.subject || this.audiences.length === 0) {
      return { ok: false, error: 'oidc_owner_or_audience_unconfigured' };
    }
    try {
      const { payload } = await jwtVerify(token, this.getKey() as JWTVerifyGetKey, {
        issuer: this.opts.issuer,
        audience: this.audiences,
        algorithms: ['EdDSA'],
      });
      // jose validates exp when present; a signed token with no exp would
      // otherwise remain usable forever. Portal access tokens always have it.
      if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= Date.now() / 1000) {
        return { ok: false, error: 'expiration_missing_or_expired' };
      }
      if (this.opts.strict) {
        const aud = payload.aud;
        const exactAudience = aud === 'ci-even' ||
          (Array.isArray(aud) && aud.length === 1 && aud[0] === 'ci-even');
        if (
          this.audiences.length !== 1 || this.audiences[0] !== 'ci-even' ||
          !exactAudience || payload['client_id'] !== 'ci-even' ||
          (payload.azp !== undefined && payload.azp !== 'ci-even')
        ) {
          return { ok: false, error: 'not_exact_ci_even_access_token' };
        }
      }
      if (payload.sub !== this.opts.subject) {
        return { ok: false, error: 'subject_mismatch' };
      }
      const email =
        typeof (payload as Record<string, unknown>)['email'] === 'string'
          ? ((payload as Record<string, unknown>)['email'] as string)
          : undefined;
      return {
        ok: true,
        sub: payload.sub,
        email,
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

/** Build a verifier from hub config. */
export function makePortalVerifier(cfg: HubConfig): PortalTokenVerifier {
  return new PortalTokenVerifier({
    enabled: cfg.portalOidcEnabled,
    strict: cfg.portalOidcOnly,
    issuer: cfg.portalIssuer,
    jwksUri: cfg.portalJwksUri,
    audience: cfg.portalAudience,
    subject: cfg.portalOwnerSub,
  });
}
