/** Authenticated discovery for configured agents and live Hub pool models. */
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import type { Adapter, BackendKind } from './adapters/Adapter.ts';
import type { HubConfig } from './config.ts';

export interface Target {
  kind: BackendKind;
  model: string;
  label: string;
}

const DISCOVERY_TIMEOUT_MS = 2_000;
const MAX_MODEL_RESPONSE_BYTES = 256 * 1024;
const MAX_MODELS = 64;

function configuredUrl(raw: string): URL | undefined {
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

/** Read only enough of a peer's model response to render a bounded picker. */
export async function boundedJson(
  response: Response,
  maxBytes = MAX_MODEL_RESPONSE_BYTES
): Promise<unknown> {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes) return undefined;
  if (!response.body) return undefined;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) return undefined;
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return undefined;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function fetchBoundedJson(
  url: string,
  headers: Record<string, string>,
  signal?: AbortSignal
): Promise<unknown> {
  try {
    // Keep the timeout active while consuming the body, not only until headers.
    const response = await fetch(url, {
      headers,
      redirect: 'error',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS)])
        : AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    });
    if (!response.ok) return undefined;
    return await boundedJson(response);
  } catch {
    return undefined;
  }
}

export async function discoverPoolModels(cfg: HubConfig): Promise<string[]> {
  const base = configuredUrl(cfg.downstreamUrl);
  if (!base) return [];
  const url = `${base.toString().replace(/\/+$/, '')}/v1/models`;
  const headers: Record<string, string> = {};
  if (cfg.downstreamApiKey) headers['Authorization'] = `Bearer ${cfg.downstreamApiKey}`;
  try {
    const parsed = await fetchBoundedJson(url, headers) as { data?: unknown } | undefined;
    if (!parsed || !Array.isArray(parsed.data)) return [];
    const ids = new Set<string>();
    for (const item of parsed.data) {
      if (typeof item !== 'object' || item === null) continue;
      const id = (item as Record<string, unknown>)['id'];
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_.:/@+-]{1,160}$/.test(id)) continue;
      ids.add(id);
      if (ids.size >= MAX_MODELS) break;
    }
    return [...ids];
  } catch {
    // A pool outage is an empty model picker, never an invented model.
    return [];
  }
}

export async function discoverOpenCodeAgents(
  cfg: Pick<HubConfig, 'opencodeServerUrl' | 'opencodePassword'>,
  signal?: AbortSignal
): Promise<Target[]> {
  const base = configuredUrl(cfg.opencodeServerUrl);
  if (!base || !cfg.opencodePassword) return [];
  const url = `${base.toString().replace(/\/+$/, '')}/api/agent`;
  const parsed = await fetchBoundedJson(url, {
    Authorization: `Basic ${Buffer.from(`opencode:${cfg.opencodePassword}`).toString('base64')}`,
  }, signal);
  // OpenCode v2 agent.list returns { location, data: Agent.Info[] }.
  const entries = typeof parsed === 'object' && parsed !== null &&
    Array.isArray((parsed as Record<string, unknown>)['data'])
      ? (parsed as { data: unknown[] }).data
      : [];
  const targets: Target[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue;
    const agent = entry as Record<string, unknown>;
    const id = agent['id'];
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_.-]{1,64}$/.test(id) || seen.has(id) ||
        agent['hidden'] !== false || !['primary', 'all'].includes(String(agent['mode']))) continue;
    const name = typeof agent['name'] === 'string' && agent['name'].trim()
      ? agent['name'].trim().slice(0, 80)
      : id;
    seen.add(id);
    targets.push({ kind: 'opencode', model: `opencode/${id}`, label: `OpenCode · ${name}` });
    if (targets.length >= MAX_MODELS) break;
  }
  return targets;
}

async function executableAvailable(binary: string): Promise<boolean> {
  if (!binary || binary.includes('\0')) return false;
  const candidates = binary.includes('/')
    ? [binary]
    : (process.env['PATH'] ?? '').split(delimiter).filter(Boolean).map((dir) => join(dir, binary));
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return true;
    } catch { /* try the next PATH entry */ }
  }
  return false;
}

/** Never send endpoint URLs, bearer credentials, or owner identity to clients. */
export async function discoverTargets(
  cfg: HubConfig,
  registry: Map<BackendKind, Adapter>,
  allowedKinds: ReadonlySet<BackendKind> | null
): Promise<{ targets: Target[] }> {
  const allowed = (kind: BackendKind) => registry.has(kind) &&
    (!allowedKinds || allowedKinds.has(kind));
  const targets: Target[] = [];

  if (allowed('local-llm') || allowed('openai')) {
    const models = await discoverPoolModels(cfg);
    // Both kinds share this configured inference endpoint. List each model
    // once, under the preferred route this caller can actually select.
    for (const model of models) {
      targets.push({ kind: allowed('local-llm') ? 'local-llm' : 'openai', model, label: model });
    }
  }
  if (allowed('hermes') && configuredUrl(cfg.hermesGatewayUrl)) {
    targets.push({ kind: 'hermes', model: 'hermes-agent', label: 'Hermes' });
  }
  if (allowed('openclaw') && configuredUrl(cfg.openclawGatewayUrl)) {
    targets.push({ kind: 'openclaw', model: 'openclaw/default', label: 'OpenClaw' });
  }
  if (allowed('memory') && configuredUrl(cfg.ciServerUrl)) {
    targets.push({ kind: 'memory', model: 'ci-memory', label: 'Companion Memory' });
  }
  if (allowed('opencode')) {
    targets.push(...await discoverOpenCodeAgents(cfg));
  }
  if (allowed('claude-cli') && await executableAvailable(cfg.claudeBinary)) {
    targets.push({ kind: 'claude-cli', model: 'claude', label: 'Claude Code' });
  }
  if (allowed('codex-cli') && await executableAvailable(cfg.codexBinary)) {
    targets.push({ kind: 'codex-cli', model: 'codex', label: 'Codex' });
  }
  return { targets };
}
