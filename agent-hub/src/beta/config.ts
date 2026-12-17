import { isIPv4 } from 'node:net';
import { loadConfig } from '../config.ts';

const allowed = new Set(['local-llm', 'hermes', 'openclaw', 'opencode', 'memory']);
const loopback = /^http:\/\/(127\.0\.0\.1|localhost):[1-9]\d{0,4}$/;
const ownerId = /^[A-Za-z0-9_.:@-]{1,196}$/;
const local = /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;

function origin(raw: string): string {
  if (!loopback.test(raw) || new URL(raw).origin !== raw) throw new Error('Set exact G2_WEBVIEW_ORIGIN');
  return raw;
}

// Endpoints are host-operator input only. No redirects, public DNS names,
// implicit SDK defaults, URL credentials, or client-provided destinations.
function endpoint(raw: string, path: RegExp): string {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Invalid private endpoint'); }
  const host = url.hostname;
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || !path.test(url.pathname) ||
      !(isIPv4(host) ? local.test(host) : /^[a-z][a-z0-9_-]*$/i.test(host))) {
    throw new Error('Expected a local Hub endpoint');
  }
  return url.href.replace(/\/+$/, '');
}

export function betaConfig(env: NodeJS.ProcessEnv) {
  if (env.G2_BETA_ENABLED !== 'true') throw new Error('Private G2 beta is disabled');
  const cfg = loadConfig(env);
  const auth = env.G2_BETA_AUTH ?? 'portal';
  const owner = auth === 'device' ? env.G2_BETA_OWNER_ID ?? '' : cfg.portalOwnerSub;
  if (!ownerId.test(owner) || !['portal', 'device'].includes(auth) ||
      (auth === 'portal' && (!cfg.portalOidcOnly || cfg.portalIssuer !== 'https://hub.ci.computer' ||
       cfg.portalJwksUri !== 'https://hub.ci.computer/api/auth/jwks'))) {
    throw new Error('Pinned owner and strict authentication required');
  }
  if (auth === 'device' && (!/^[a-f0-9]{64}$/.test(owner) ||
      env.G2_BETA_OWNER_FILE !== '/run/g2-owner/current')) {
    throw new Error('Device pairing requires a live Hub owner lease');
  }
  const kinds = env.PORTAL_OIDC_ALLOWED_KINDS?.split(',').map(k => k.trim());
  if (!kinds?.every(k => allowed.has(k))) throw new Error('Explicitly scope beta backends');
  const bind = env.G2_BETA_BIND ?? '127.0.0.1';
  const port = Number(env.G2_BETA_PORT ?? '8788');
  if (!isIPv4(bind) || (bind !== '0.0.0.0' && !local.test(bind)) ||
      !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid beta listener');

  const has = (k: string) => kinds.includes(k);
  const pool = has('local-llm') && env.CI_LLM_BASE_URL ? {
    base: endpoint(env.CI_LLM_BASE_URL, /^\/api\/inference\/pool\/v1\/?$/),
    key: env.CI_LLM_API_KEY ?? '',
  } : undefined;
  if (pool && (!pool.key.trim() || env.CI_HUB_ALLOW_CLOUD_FALLBACK?.toLowerCase() === 'true')) {
    throw new Error('Set a dedicated Hub pool key and disable cloud fallback');
  }
  const memory = has('memory') && env.G2_BETA_MEMORY_URL && env.G2_BETA_MEMORY_READ_KEY ? {
    base: endpoint(env.G2_BETA_MEMORY_URL, /^\/(?:api\/)?memory\/?$/),
    key: env.G2_BETA_MEMORY_READ_KEY,
    write: env.G2_BETA_MEMORY_WRITE_KEY,
  } : undefined;
  if (memory && memory.write === memory.key) throw new Error('Use separate read and write keys');
  const agentBase = /^\/(?:v1(?:\/chat\/completions)?\/?)?$/;
  const hermes = has('hermes') && cfg.hermesToken && cfg.hermesGatewayUrl ? {
    base: endpoint(cfg.hermesGatewayUrl, agentBase).replace(/\/v1(?:\/chat\/completions)?$/, ''),
    key: cfg.hermesToken,
    label: env.G2_BETA_HERMES_PROFILE === 'private' ? 'Hermes · private' : 'Hermes',
  } : undefined;
  if (env.G2_BETA_HERMES_PROFILE !== undefined &&
      (!hermes || env.G2_BETA_HERMES_PROFILE !== 'private')) {
    throw new Error('Use G2_BETA_HERMES_PROFILE=private only with a scoped Hermes gateway');
  }
  const openclaw = has('openclaw') && cfg.openclawToken && cfg.openclawGatewayUrl ? {
    base: endpoint(cfg.openclawGatewayUrl, agentBase).replace(/\/v1(?:\/chat\/completions)?$/, ''),
    key: cfg.openclawToken,
    label: env.G2_BETA_OPENCLAW_PROFILE === 'private' ? 'OpenClaw · private' : 'OpenClaw',
  } : undefined;
  if (env.G2_BETA_OPENCLAW_PROFILE !== undefined &&
      (!openclaw || env.G2_BETA_OPENCLAW_PROFILE !== 'private')) {
    throw new Error('Use G2_BETA_OPENCLAW_PROFILE=private only with a scoped OpenClaw gateway');
  }
  const opencode = has('opencode') && cfg.opencodePassword && cfg.opencodeServerUrl ? {
    serverUrl: endpoint(cfg.opencodeServerUrl, /^\/$/), password: cfg.opencodePassword,
    agent: env.G2_BETA_OPENCODE_AGENT,
  } : undefined;
  if (env.G2_BETA_OPENCODE_AGENT !== undefined &&
      (!opencode || env.G2_BETA_OPENCODE_AGENT !== 'g2')) {
    throw new Error('Only the isolated g2 OpenCode agent can be pinned');
  }
  const speech = cfg.sttUrl ? {
    base: endpoint(cfg.sttUrl, /^\/(?:v1\/?)?$/).replace(/\/v1$/, ''),
    key: cfg.sttApiKey, model: env.G2_BETA_STT_MODEL || 'whisper-1',
  } : undefined;
  return {
    auth, owner, bind, port, origin: origin(env.G2_WEBVIEW_ORIGIN ?? ''),
    cfg, pool, memory, hermes, openclaw, opencode, speech,
  };
}

export type BetaConfig = ReturnType<typeof betaConfig>;

export class BetaError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
