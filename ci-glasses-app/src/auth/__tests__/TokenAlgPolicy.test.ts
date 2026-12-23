import { describe, it, expect, vi, afterEach } from 'vitest';
import { AuthStore } from '../AuthStore.ts';
import { OidcClient, type OidcConfig, type TokenSet } from '../OidcClient.ts';
import type { StoragePort } from '../StoragePort.ts';
import { authedFetch, bearerHeaders, OidcTokenProvider } from '../TokenProvider.ts';
import { ED25519_ONLY_MS, jwtAlg, ML_DSA_65, TokenAlgPolicy } from '../TokenAlgPolicy.ts';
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

const segment = (value: unknown) => base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)));
const jwt = (alg: string, n: number) => `${segment({ alg, kid: 'k' })}.${segment({ sub: 'owner-1', n })}.sig`;

const BRIDGE = 'https://bridge.example.test';
const CONFIG: OidcConfig = {
  issuer: 'https://hub.ci.computer/api/auth',
  clientId: 'ci-even',
  scope: 'openid email profile offline_access',
  redirectUri: 'https://app.local/',
};
const BINDING = { issuer: CONFIG.issuer, clientId: CONFIG.clientId };
const TOKEN_ENDPOINT = 'https://hub.ci.computer/api/auth/oauth2/token';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * Portal, a Bridge and its health answer behind one fetch. Portal signs
 * ML-DSA-65 exactly when the token request carries ci_token_alg=ML-DSA-65.
 */
function world(options: {
  health?: () => Promise<Response> | Response;
  bridgeRefusesMlDsa?: boolean;
  bridgeRefusesEd25519?: boolean;
} = {}) {
  const tokenBodies: URLSearchParams[] = [];
  const healthReads: string[] = [];
  const bridgeBearers: string[] = [];
  let issued = 0;
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/.well-known/')) return new Response('none', { status: 404 });
    if (url === TOKEN_ENDPOINT) {
      const body = new URLSearchParams(String(init?.body ?? ''));
      tokenBodies.push(body);
      const alg = body.get('ci_token_alg') === ML_DSA_65 ? ML_DSA_65 : 'EdDSA';
      return json({ access_token: jwt(alg, ++issued), expires_in: 3600, refresh_token: 'rt-next' });
    }
    if (url.endsWith('/healthz')) {
      healthReads.push(url);
      return options.health
        ? options.health()
        : json({ ok: true, service: 'ci-glasses-agent-hub', portalTokenAlgs: ['EdDSA', ML_DSA_65] });
    }
    if (url.startsWith(BRIDGE)) {
      const bearer = String((init?.headers as Record<string, string>)?.Authorization ?? '').replace('Bearer ', '');
      bridgeBearers.push(bearer);
      const refused = jwtAlg(bearer) === ML_DSA_65 ? options.bridgeRefusesMlDsa : options.bridgeRefusesEd25519;
      return new Response(null, { status: refused ? 401 : 200 });
    }
    throw new Error(`unexpected ${url}`);
  });
  return { fetchImpl, tokenBodies, healthReads, bridgeBearers };
}

function setup(w: ReturnType<typeof world>, options: { now?: () => number; timeoutMs?: number; bridge?: () => string } = {}) {
  const fetchImpl = w.fetchImpl as unknown as typeof fetch;
  const storage = memStorage();
  const policyStorage = memStorage();
  const policy = new TokenAlgPolicy(options.bridge ?? (() => BRIDGE), policyStorage, fetchImpl, options.now ?? Date.now,
    options.timeoutMs);
  const client = new OidcClient(CONFIG, storage, fetchImpl);
  const store = new AuthStore(client, storage, () => policy.choose());
  const provider = new OidcTokenProvider(store, policy);
  vi.stubGlobal('fetch', fetchImpl);
  return { policy, policyStorage, client, store, provider };
}

async function signIn(client: OidcClient, store: AuthStore, policy: TokenAlgPolicy) {
  const url = new URL(await client.createAuthorizeUrl(await policy.choose({ fresh: true })));
  await store.signIn(await client.completeLoginFromRedirect(`?code=c&state=${url.searchParams.get('state')}`));
}

function session(accessToken: string, withRefreshToken = true): TokenSet {
  return {
    accessToken, tokenType: 'Bearer', expiresAt: Date.now() + 3_600_000, binding: BINDING,
    ...(withRefreshToken ? { refreshToken: 'rt-1' } : {}),
  };
}

const callBridge = (provider: OidcTokenProvider) =>
  authedFetch(provider, undefined, `${BRIDGE}/v1/chat/completions`, 'oidc', (bearer) => ({
    headers: bearerHeaders(bearer),
  }));

afterEach(() => vi.unstubAllGlobals());

describe('TokenAlgPolicy', () => {
  it('asks for ML-DSA-65 on the code exchange and every refresh when the Bridge lists it', async () => {
    const w = world();
    const { client, store, policy } = setup(w);
    await signIn(client, store, policy);
    await store.forceRefresh();
    await store.forceRefresh();

    expect(w.tokenBodies.map((b) => [b.get('grant_type'), b.get('ci_token_alg')])).toEqual([
      ['authorization_code', ML_DSA_65],
      ['refresh_token', ML_DSA_65],
      ['refresh_token', ML_DSA_65],
    ]);
    expect(jwtAlg(await store.getValidAccessToken())).toBe(ML_DSA_65);
  });

  it('reads the Bridge before each sign-in, and only once for refreshes after a start', async () => {
    const w = world();
    const { client, store, policy } = setup(w);
    await store.signIn(session(jwt('EdDSA', 0)));
    await store.forceRefresh();
    await store.forceRefresh();
    expect(w.healthReads).toEqual([`${BRIDGE}/healthz`]);
    await signIn(client, store, policy);
    expect(w.healthReads).toHaveLength(2);
  });

  it.each([
    ['the field is missing', () => json({ ok: true, service: 'ci-glasses-agent-hub' })],
    ['the field is not an array', () => json({ portalTokenAlgs: 'EdDSA,ML-DSA-65' })],
    ['the field lists only EdDSA', () => json({ portalTokenAlgs: ['EdDSA'] })],
    ['the read fails with HTTP 500', () => json({ portalTokenAlgs: [ML_DSA_65] }, 500)],
    ['the answer is not JSON', () => new Response('<html>', { status: 200 })],
    ['the request throws', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('sends no parameter when %s', async (_name, health) => {
    const w = world({ health });
    const { client, store, policy } = setup(w);
    await signIn(client, store, policy);
    await store.forceRefresh();
    expect(w.tokenBodies.map((b) => b.has('ci_token_alg'))).toEqual([false, false]);
  });

  it('sends no parameter, without holding up sign-in, when the read times out', async () => {
    const w = world({ health: () => new Promise<Response>(() => undefined) });
    const { client, store, policy } = setup(w, { timeoutMs: 20 });
    const started = Date.now();
    await signIn(client, store, policy);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(w.tokenBodies[0]?.has('ci_token_alg')).toBe(false);
  });

  it('on a 401 for an ML-DSA-65 token, refreshes once without the parameter and retries once', async () => {
    const w = world({ bridgeRefusesMlDsa: true });
    const { client, store, policy, provider, policyStorage } = setup(w);
    await signIn(client, store, policy);

    const res = await callBridge(provider);

    expect(res.status).toBe(200);
    expect(w.bridgeBearers.map(jwtAlg)).toEqual([ML_DSA_65, 'EdDSA']);
    expect(w.tokenBodies.map((b) => [b.get('grant_type'), b.get('ci_token_alg')])).toEqual([
      ['authorization_code', ML_DSA_65],
      ['refresh_token', null],
    ]);
    const marks = JSON.parse(policyStorage.map.get('ci-token-alg-ed25519-only') ?? '{}');
    expect(Object.keys(marks)).toEqual([BRIDGE]);

    // Later refreshes and requests stay Ed25519 without another refusal.
    await store.forceRefresh();
    expect(w.tokenBodies[w.tokenBodies.length - 1]?.has('ci_token_alg')).toBe(false);
    expect((await callBridge(provider)).status).toBe(200);
  });

  it('remembers Ed25519 for that Bridge for 24 hours, then asks it again', async () => {
    let now = 1_000_000;
    const w = world({ bridgeRefusesMlDsa: true });
    const { client, store, policy, provider } = setup(w, { now: () => now });
    await signIn(client, store, policy);
    await callBridge(provider);

    now += ED25519_ONLY_MS - 1;
    expect(await policy.choose()).toBeUndefined();
    expect(await policy.choose({ fresh: true })).toBeUndefined();

    now += 2;
    expect(await policy.choose()).toBe(ML_DSA_65);
  });

  it('keeps asking a Bridge that takes only ML-DSA-65, even after it refuses such a token', async () => {
    // Refused for another reason: another account's token, say.
    const w = world({ health: () => json({ portalTokenAlgs: [ML_DSA_65] }), bridgeRefusesMlDsa: true });
    const { client, store, policy, provider } = setup(w);
    await signIn(client, store, policy);

    expect((await callBridge(provider)).status).toBe(401);
    await signIn(client, store, policy);

    expect(w.bridgeBearers.map(jwtAlg)).toEqual([ML_DSA_65, ML_DSA_65]);
    expect(w.tokenBodies.every((b) => b.get('ci_token_alg') === ML_DSA_65)).toBe(true);
  });

  it('recovers when the health read failed and the Bridge then refuses Ed25519', async () => {
    let up = false;
    const w = world({
      health: () => up ? json({ portalTokenAlgs: [ML_DSA_65] }) : Promise.reject(new TypeError('Failed to fetch')),
      bridgeRefusesEd25519: true,
    });
    const { client, store, policy, provider } = setup(w);
    await signIn(client, store, policy);
    up = true;

    expect((await callBridge(provider)).status).toBe(200);
    expect(w.bridgeBearers.map(jwtAlg)).toEqual(['EdDSA', ML_DSA_65]);
  });

  it('keeps the memory per Bridge: another Bridge is still asked', async () => {
    let bridge = BRIDGE;
    const w = world();
    const { policy } = setup(w, { bridge: () => bridge });
    await policy.rememberEd25519Only();
    expect(await policy.choose()).toBeUndefined();
    bridge = 'https://other-bridge.example.test/';
    expect(await policy.choose()).toBe(ML_DSA_65);
  });

  it('never loops: a Bridge that refuses every token gets one refresh and one retry', async () => {
    const w = world({ bridgeRefusesMlDsa: true });
    const { client, store, policy, provider } = setup(w);
    await signIn(client, store, policy);
    // A Bridge that refuses the Ed25519 retry too.
    w.fetchImpl.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === TOKEN_ENDPOINT) {
        const body = new URLSearchParams(String(init?.body ?? ''));
        w.tokenBodies.push(body);
        return json({ access_token: jwt('EdDSA', 99), expires_in: 3600, refresh_token: 'rt-next' });
      }
      if (url.endsWith('/healthz')) return json({ portalTokenAlgs: ['EdDSA', ML_DSA_65] });
      if (url.startsWith(BRIDGE)) {
        w.bridgeBearers.push(String((init?.headers as Record<string, string>)?.Authorization));
        return new Response(null, { status: 401 });
      }
      return new Response('none', { status: 404 });
    });

    const res = await callBridge(provider);
    expect(res.status).toBe(401);
    expect(w.bridgeBearers).toHaveLength(2);
    expect(w.tokenBodies.filter((b) => b.get('grant_type') === 'refresh_token')).toHaveLength(1);
  });

  it('does not remember Ed25519 when an Ed25519 token is refused', async () => {
    const w = world({ health: () => json({ portalTokenAlgs: ['EdDSA'] }) });
    const { store, provider, policyStorage } = setup(w);
    await store.signIn(session(jwt('EdDSA', 0)));
    expect(await provider.onUnauthorized(jwt('EdDSA', 0))).toBe(true);
    expect(policyStorage.map.has('ci-token-alg-ed25519-only')).toBe(false);
  });

  it('without a refresh token, falls back on the next sign-in instead', async () => {
    const w = world();
    const { client, store, policy, provider } = setup(w);
    await store.signIn(session(jwt(ML_DSA_65, 0), false));

    expect(await provider.onUnauthorized(jwt(ML_DSA_65, 0))).toBe(false);
    expect(w.tokenBodies).toHaveLength(0);

    await signIn(client, store, policy);
    expect(w.tokenBodies[0]?.get('grant_type')).toBe('authorization_code');
    expect(w.tokenBodies[0]?.has('ci_token_alg')).toBe(false);
  });

  it('treats unreadable remembered state as nothing remembered', async () => {
    const w = world();
    const { policy, policyStorage } = setup(w);
    policyStorage.map.set('ci-token-alg-ed25519-only', '{not json');
    expect(await policy.choose()).toBe(ML_DSA_65);
    policyStorage.get = async () => { throw new Error('storage blocked'); };
    expect(await policy.choose()).toBe(ML_DSA_65);
  });
});

describe('jwtAlg', () => {
  it.each([
    [jwt(ML_DSA_65, 1), ML_DSA_65],
    [jwt('EdDSA', 1), 'EdDSA'],
    ['not-a-jwt', null],
    [undefined, null],
  ])('%s → %s', (token, alg) => {
    expect(jwtAlg(token)).toBe(alg);
  });
});
