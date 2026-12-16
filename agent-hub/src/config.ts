/**
 * config.ts
 *
 * Reads hub configuration from environment variables. The hub multiplexes every
 * configured target at once (see server.ts `buildRegistry`); each request picks
 * its adapter by `metadata.agent_kind`. `AGENT_KIND` only sets the default used
 * when a request omits `agent_kind`.
 */

import type { BackendKind } from './adapters/Adapter.ts';

export interface HubConfig {
  /** Port the HTTP server binds to. */
  port: number;
  /**
   * Interface to bind on. When the user hasn't set HUB_BIND explicitly we
   * default to `127.0.0.1` for safety: an empty `HUB_TOKEN` would otherwise
   * leave the hub exposed to any client on the LAN. Set `HUB_BIND=0.0.0.0`
   * (or a specific interface) only after configuring authentication and a
   * protected ingress. Portal-only deployments ignore `HUB_TOKEN`.
   */
  bind: string;
  /** Bearer token required on requests. Skipped when empty. */
  authToken: string;
  /** Default target when a request omits `agent_kind` ('auto' = classify). */
  agentKind: BackendKind;
  /** Downstream URL for `openai` / `local-llm` adapters. */
  downstreamUrl: string;
  /** Downstream auth, if any. */
  downstreamApiKey: string;
  /** Binary name for claude-cli adapter (allows nvm-style overrides). */
  claudeBinary: string;
  /** Binary name for codex-cli adapter. */
  codexBinary: string;
  /** OpenClaw Gateway URL (for openclaw adapter). */
  openclawGatewayUrl: string;
  /** OpenClaw Gateway token. */
  openclawToken: string;
  /** Explicit OpenCode v2 server URL. Empty means the route is unavailable. */
  opencodeServerUrl: string;
  /** OpenCode v2 HTTP Basic password; never sent to a glasses client. */
  opencodePassword: string;
  /** Working directory passed to coding-agent subprocesses. */
  agentCwd: string;
  /**
   * Kill a claude-cli/codex-cli subprocess turn if no event arrives on
   * stdout for this long (ms). Guards against a hung CLI leaving the HUD
   * stuck on "thinking…" forever.
   */
  agentInactivityTimeoutMs: number;
  /** Hard ceiling on a claude-cli/codex-cli turn regardless of activity (ms). */
  agentWallClockMaxMs: number;
  /**
   * While a claude-cli/codex-cli turn is silently working (e.g. a slow tool
   * call) but hasn't hit the inactivity timeout, emit a status ping at this
   * interval so the HUD doesn't look frozen (ms).
   */
  agentHeartbeatIntervalMs: number;

  // ── CI-Portal OIDC resource-server ────────────────────────────────────────
  /** When true, accept CI-Portal-issued JWTs (verified via JWKS) as auth. */
  portalOidcEnabled: boolean;
  /** Reject the static HUB_TOKEN and anonymous development auth, even if configured. */
  portalOidcOnly: boolean;
  /** Expected `iss` claim, e.g. `https://hub.ci.computer`. */
  portalIssuer: string;
  /** JWKS endpoint used to verify token signatures (EdDSA). */
  portalJwksUri: string;
  /** Comma-separated allowed `aud` values (CI-Portal sets aud === client_id). */
  portalAudience: string;
  /** Portal account `sub` that owns this hub. OIDC fails closed when unset. */
  portalOwnerSub: string;
  /** Backends an owner-issued glasses token may reach. CLI targets are opt-in. */
  portalAllowedKinds: BackendKind[];

  // ── Ecosystem targets (multiplexed by metadata.agent_kind) ────────────────
  /** Hermes agent gateway base URL (OpenAI-compatible, e.g. http://<hub>:8642). */
  hermesGatewayUrl: string;
  /** Hermes gateway bearer token (its APP_SEED). */
  hermesToken: string;
  /** CI-Server ("Companion Memory") base URL (e.g. http://<hub>:3030). */
  ciServerUrl: string;
  /** Memory-scoped CI-Server API key (sent as x-api-key). */
  ciServerApiKey: string;
  /** Recall path; `/memory/recall` direct, `/api/memory/recall` via Hub proxy. */
  ciServerMemoryPath: string;
  /** Turn write-back path used by memory augmentation (metadata.use_memory). */
  ciServerTurnPath: string;
  /**
   * Abort a CI-Server recall/turn-write-back call that hasn't responded
   * within this long (ms). Guards against a hung CI-Server stalling a chat
   * turn on recall, or leaking a socket on the fire-and-forget write-back.
   */
  ciServerTimeoutMs: number;

  // ── Speech-to-text proxy ──────────────────────────────────────────────────
  /**
   * Base URL of any Whisper-compatible transcription server — faster-whisper-
   * server, speaches, LocalAI, or OpenAI itself. When set, the hub proxies
   * `POST /v1/audio/transcriptions` to `${sttUrl}/v1/audio/transcriptions` so
   * the glasses need exactly one base URL for chat AND voice. Empty = 501.
   */
  sttUrl: string;
  /** Upstream STT bearer token, injected server-side (never on the glasses). */
  sttApiKey: string;
}

const KINDS = new Set<BackendKind>([
  'openai',
  'local-llm',
  'claude-cli',
  'codex-cli',
  'hermes',
  'memory',
  'openclaw',
  'opencode',
  // Virtual default: the router classifies each utterance (routing/intent.ts).
  'auto',
]);
const DEFAULT_PORTAL_KINDS: BackendKind[] = [
  'openai', 'local-llm', 'memory', 'hermes', 'openclaw',
];

function parseKind(raw: string | undefined): BackendKind {
  if (raw && KINDS.has(raw as BackendKind)) return raw as BackendKind;
  return 'openai';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): HubConfig {
  const authToken = env['HUB_TOKEN'] ?? '';
  const portalOidcOnlyValue = env['PORTAL_OIDC_ONLY']?.trim().toLowerCase();
  if (portalOidcOnlyValue && !['true', 'false', '1', '0'].includes(portalOidcOnlyValue)) {
    throw new Error('PORTAL_OIDC_ONLY must be true or false.');
  }
  const portalOidcOnly = portalOidcOnlyValue === 'true' || portalOidcOnlyValue === '1';
  const portalOidcEnabled = (env['PORTAL_OIDC_ENABLED'] ?? '').toLowerCase() === 'true';
  const portalOwnerSub = env['PORTAL_OIDC_SUBJECT']?.trim() ?? '';
  const portalAudience = env['PORTAL_OIDC_AUDIENCE'] ?? 'ci-even';
  if (portalOidcOnly && (!portalOidcEnabled || !portalOwnerSub || portalAudience !== 'ci-even')) {
    throw new Error('PORTAL_OIDC_ONLY requires enabled Portal OIDC, an owner subject, and the ci-even audience.');
  }
  // Safe default: bind loopback without a usable static token. Portal-only
  // deployments must opt in to a network bind explicitly.
  const explicitBind = env['HUB_BIND'];
  const bind = explicitBind ?? (authToken && !portalOidcOnly ? '0.0.0.0' : '127.0.0.1');

  // Canonical CI-Hub inference env vars (see CI-Hub inference-env-resolver):
  // `CI_LLM_BASE_URL` is `${ollama}/v1`; the passthrough adapter appends
  // `/v1/...` itself, so strip a trailing `/v1` when using it as downstream.
  const ciLlmBase = env['CI_LLM_BASE_URL'];
  const downstreamUrl =
    env['DOWNSTREAM_URL'] ??
    (ciLlmBase ? ciLlmBase.replace(/\/v1\/?$/, '') : 'http://localhost:11434');
  const downstreamApiKey =
    env['DOWNSTREAM_API_KEY'] ?? env['CI_LLM_API_KEY'] ?? '';

  // Portal OIDC verification. Issuer/JWKS default to CI-Portal prod and match
  // CI-Server's PortalTokenService defaults so tokens verify identically.
  const portalIssuer =
    env['PORTAL_OIDC_ISSUER'] ?? env['CI_CLOUD_URL'] ?? 'https://hub.ci.computer';
  const portalJwksUri =
    env['PORTAL_OIDC_JWKS_URI'] ??
    `${portalIssuer.replace(/\/+$/, '')}/api/auth/jwks`;

  return {
    port: Number(env['HUB_PORT'] ?? 8787),
    bind,
    authToken,
    agentKind: parseKind(env['AGENT_KIND']),
    downstreamUrl,
    downstreamApiKey,
    claudeBinary: env['CLAUDE_BIN'] ?? 'claude',
    codexBinary: env['CODEX_BIN'] ?? 'codex',
    openclawGatewayUrl: env['OPENCLAW_GATEWAY_URL'] ?? '',
    openclawToken: env['OPENCLAW_TOKEN'] ?? '',
    opencodeServerUrl: env['OPENCODE_SERVER_URL'] ?? '',
    opencodePassword: env['OPENCODE_SERVER_PASSWORD'] ?? '',
    agentCwd: env['AGENT_CWD'] ?? process.cwd(),
    agentInactivityTimeoutMs: Number(env['AGENT_INACTIVITY_TIMEOUT_MS'] ?? 45_000),
    agentWallClockMaxMs: Number(env['AGENT_WALL_CLOCK_MAX_MS'] ?? 300_000),
    agentHeartbeatIntervalMs: Number(env['AGENT_HEARTBEAT_INTERVAL_MS'] ?? 5_000),
    portalOidcEnabled,
    portalOidcOnly,
    portalIssuer,
    portalJwksUri,
    portalAudience,
    portalOwnerSub,
    portalAllowedKinds: env['PORTAL_OIDC_ALLOWED_KINDS']
      ? [...new Set(env['PORTAL_OIDC_ALLOWED_KINDS'].split(',').map((kind) => kind.trim())
          .filter((kind): kind is BackendKind => KINDS.has(kind as BackendKind) && kind !== 'auto'))]
      : DEFAULT_PORTAL_KINDS,
    hermesGatewayUrl: env['HERMES_GATEWAY_URL'] ?? '',
    hermesToken: env['HERMES_APP_SEED'] ?? env['HERMES_TOKEN'] ?? '',
    ciServerUrl: env['CI_SERVER_URL'] ?? '',
    ciServerApiKey: env['CI_SERVER_API_KEY'] ?? env['CI_SERVER_TOKEN'] ?? '',
    ciServerMemoryPath: env['CI_SERVER_MEMORY_PATH'] ?? '/memory/recall',
    ciServerTurnPath: env['CI_SERVER_TURN_PATH'] ?? '/memory/turn',
    ciServerTimeoutMs: Number(env['CI_SERVER_TIMEOUT_MS'] ?? 8_000),
    sttUrl: env['STT_URL'] ?? '',
    sttApiKey: env['STT_API_KEY'] ?? '',
  };
}
