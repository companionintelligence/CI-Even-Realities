import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type JWK } from 'jose';
import { describe, expect, it, vi } from 'vitest';

import { PortalTokenVerifier } from '../auth.ts';
import { PORTAL_ML_DSA_ALG, portalTokenAlg, verifyPortalMlDsaJwt, type PortalKeySource } from '../portalMlDsa.ts';
import portalVector from './fixtures/portal-ml-dsa-65-token.json';

const ISSUER = 'https://hub.ci.computer';
const OPTIONS = { issuer: ISSUER, audience: ['ci-even'] };

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);

function keyFromSeed(byte: number) {
  const { publicKey, secretKey } = ml_dsa65.keygen(new Uint8Array(32).fill(byte));
  return { publicKey, sign: (message: Uint8Array) => ml_dsa65.sign(message, secretKey) };
}

// The vector's key: Portal's signer from a seed of 32 bytes of 0x01.
const portalKey = keyFromSeed(1);
const otherKey = keyFromSeed(2);

const jwk = (key: { publicKey: Uint8Array }, extra: Partial<JWK> = {}): JWK =>
  ({ kty: 'AKP', alg: PORTAL_ML_DSA_ALG, kid: 'pq-1', pub: Buffer.from(key.publicKey).toString('base64url'), ...extra }) as JWK;

const claims = (extra: Record<string, unknown> = {}) => ({
  iss: ISSUER,
  aud: 'ci-even',
  client_id: 'ci-even',
  sub: 'owner-1',
  iat: now(),
  exp: now() + 3600,
  ...extra,
});

function sign(
  payload: Record<string, unknown>,
  { key = portalKey, header = { alg: PORTAL_ML_DSA_ALG, kid: 'pq-1' } as Record<string, unknown> } = {}
) {
  const input = `${b64(header)}.${b64(payload)}`;
  return `${input}.${Buffer.from(key.sign(Buffer.from(input, 'ascii'))).toString('base64url')}`;
}

/** A key source like jose's remote set: `sets` are what each successive reload fetches. */
function source(sets: JSONWebKeySet[], { fresh = true, coolingDown = false } = {}) {
  let current: JSONWebKeySet | undefined = sets[0];
  let next = 1;
  const reload = vi.fn(async () => {
    current = sets[Math.min(next, sets.length - 1)];
    next += 1;
  });
  return { jwks: () => current, reload, fresh, coolingDown } satisfies PortalKeySource;
}

const keySet = (...keys: JWK[]): JSONWebKeySet => ({ keys });

describe('verifyPortalMlDsaJwt', () => {
  it('verifies a token made by Portal’s own signer (fixtures/portal-ml-dsa-65-token.json)', async () => {
    const { payload } = await verifyPortalMlDsaJwt(
      portalVector.token,
      source([keySet(jwk(portalKey, { kid: portalVector.kid }))]),
      { issuer: 'https://hub.test', audience: ['ci-server'] }
    );
    expect(payload).toMatchObject({ sub: 'portal-sub-1', ci_appliance_binding: 2 });
  });

  it('refuses a changed payload', async () => {
    const [header, , signature] = sign(claims()).split('.');
    const forged = `${header}.${b64(claims({ sub: 'someone-else' }))}.${signature}`;
    await expect(verifyPortalMlDsaJwt(forged, source([keySet(jwk(portalKey))]), OPTIONS))
      .rejects.toMatchObject({ code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' });
  });

  it('refuses a token signed by a key Portal does not list, under a listed kid', async () => {
    await expect(verifyPortalMlDsaJwt(sign(claims(), { key: otherKey }), source([keySet(jwk(portalKey))]), OPTIONS))
      .rejects.toMatchObject({ code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' });
  });

  it('refuses a token whose kid Portal does not list', async () => {
    await expect(verifyPortalMlDsaJwt(sign(claims()), source([keySet(jwk(portalKey, { kid: 'pq-2' }))]), OPTIONS))
      .rejects.toMatchObject({ code: 'ERR_JWKS_NO_MATCHING_KEY' });
  });

  it('fetches the key set again for an unknown kid, and uses the new key', async () => {
    const keys = source([keySet(), keySet(jwk(portalKey))]);
    await expect(verifyPortalMlDsaJwt(sign(claims()), keys, OPTIONS)).resolves.toBeTruthy();
    expect(keys.reload).toHaveBeenCalledTimes(1);
  });

  it.each(['EdDSA', 'ML-DSA-44', 'none'])('refuses alg %s', async (alg) => {
    await expect(verifyPortalMlDsaJwt(sign(claims(), { header: { alg, kid: 'pq-1' } }), source([keySet(jwk(portalKey))]), OPTIONS))
      .rejects.toMatchObject({ code: 'ERR_JOSE_ALG_NOT_ALLOWED' });
  });

  it('refuses an expired token', async () => {
    const token = sign(claims({ iat: now() - 7200, exp: now() - 3600 }));
    await expect(verifyPortalMlDsaJwt(token, source([keySet(jwk(portalKey))]), OPTIONS))
      .rejects.toMatchObject({ code: 'ERR_JWT_EXPIRED' });
  });

  it.each([
    ['another issuer', { iss: 'https://elsewhere.test' }],
    ['another audience', { aud: 'ci-server' }],
  ])('refuses %s', async (_name, extra) => {
    await expect(verifyPortalMlDsaJwt(sign(claims(extra)), source([keySet(jwk(portalKey))]), OPTIONS))
      .rejects.toMatchObject({ code: 'ERR_JWT_CLAIM_VALIDATION_FAILED' });
  });
});

describe('portalTokenAlg', () => {
  it.each([
    [`${b64({ alg: 'ML-DSA-65' })}.e30.sig`, 'ML-DSA-65'],
    [`${b64({ alg: 'EdDSA' })}.e30.sig`, 'EdDSA'],
    ['not-a-jwt', null],
    ['+++.e30.sig', null],
  ])('%s → %s', (token, alg) => {
    expect(portalTokenAlg(token)).toBe(alg);
  });
});

describe('PortalTokenVerifier with ML-DSA-65', () => {
  /** jose's local key set over a JWKS listing both Portal keys, with the remote set's cache surface. */
  async function portalJwks() {
    const ed = await generateKeyPair('EdDSA', { extractable: true });
    const keys: JSONWebKeySet = {
      keys: [{ ...(await exportJWK(ed.publicKey)), kid: 'ed-1', alg: 'EdDSA', use: 'sig' }, jwk(portalKey)],
    };
    const local = createLocalJWKSet(keys);
    const mlDsaKeys: PortalKeySource = { jwks: () => keys, reload: async () => {}, fresh: true, coolingDown: false };
    const signEd = (payload: Record<string, unknown>, alg = 'EdDSA') =>
      new SignJWT(payload)
        .setProtectedHeader({ alg, kid: 'ed-1' })
        .setIssuer(ISSUER)
        .setAudience('ci-even')
        .setSubject('owner-1')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(ed.privateKey);
    const verifier = (strict = true, mlDsaRequired = true) => new PortalTokenVerifier(
      {
        enabled: true,
        strict,
        issuer: ISSUER,
        jwksUri: 'https://unused.example/jwks',
        audience: 'ci-even',
        subject: 'owner-1',
        mlDsaRequired,
      },
      local,
      mlDsaKeys
    );
    return { verifier, signEd };
  }

  it('accepts an ML-DSA-65 ci-even access token for the owner, in strict mode', async () => {
    const { verifier } = await portalJwks();
    expect(await verifier().verify(sign(claims({ email: 'ada@ci.co' })))).toMatchObject({
      ok: true,
      sub: 'owner-1',
      email: 'ada@ci.co',
    });
  });

  it('refuses a good EdDSA token, and takes it when ML-DSA-65 is not required', async () => {
    const { verifier, signEd } = await portalJwks();
    const token = await signEd({ client_id: 'ci-even' });
    expect(await verifier().verify(token)).toEqual({ ok: false, error: 'ml_dsa_65_required' });
    expect(await verifier(true, false).verify(token)).toMatchObject({ ok: true });
  });

  it('applies the owner and strict client checks to ML-DSA-65 tokens too', async () => {
    const { verifier } = await portalJwks();
    expect(await verifier().verify(sign(claims({ sub: 'intruder' })))).toMatchObject({ ok: false, error: 'subject_mismatch' });
    expect(await verifier().verify(sign(claims({ client_id: 'ci-hub' }))))
      .toMatchObject({ ok: false, error: 'not_exact_ci_even_access_token' });
  });

  it.each([
    ['a tampered payload', () => {
      const [header, , signature] = sign(claims()).split('.');
      return `${header}.${b64(claims({ email: 'mallory@ci.co' }))}.${signature}`;
    }],
    ['a wrong kid', () => sign(claims(), { header: { alg: PORTAL_ML_DSA_ALG, kid: 'pq-9' } })],
    ['an expired token', () => sign(claims({ iat: now() - 7200, exp: now() - 3600 }))],
    ['a wrong audience', () => sign(claims({ aud: 'ci-server' }))],
  ])('refuses %s', async (_name, make) => {
    const { verifier } = await portalJwks();
    expect(await verifier(false).verify(make())).toMatchObject({ ok: false });
  });

  it('refuses an EdDSA signature relabelled as ML-DSA-65', async () => {
    const { verifier, signEd } = await portalJwks();
    const [, payload, signature] = (await signEd({ client_id: 'ci-even' })).split('.');
    expect(await verifier().verify(`${b64({ alg: 'ML-DSA-65', kid: 'pq-1' })}.${payload}.${signature}`))
      .toMatchObject({ ok: false });
  });

  it.each(['ML-DSA-44', 'ML-DSA-87', 'ES256', 'none'])('refuses alg %s', async (alg) => {
    const { verifier } = await portalJwks();
    expect(await verifier(false).verify(sign(claims(), { header: { alg, kid: 'pq-1' } }))).toMatchObject({ ok: false });
  });
});
