import { randomUUID } from 'node:crypto';
import type { ChatMessage } from '../adapters/Adapter.ts';
import { OpenCodeAdapter } from '../adapters/opencode.ts';
import { bindSession, dropSession } from '../sessions.ts';
import { boundedJson, discoverOpenCodeAgents, type Target } from '../targets.ts';
import { type BetaConfig, BetaError } from './config.ts';

type Gateway = { base: string; key: string };
type Data = Record<string, unknown>;
const asObject = (v: unknown): Data => v && typeof v === 'object' && !Array.isArray(v) ? v as Data : {};
const error = () => new BetaError(502, 'upstream_failed');
const timeout = (signal: AbortSignal, ms: number) => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
const headers = (key: string): Record<string, string> => key ? { authorization: 'Bearer ' + key } : {};

async function call(url: string, options: RequestInit, limit = 256 * 1024) {
  const response = await fetch(url, { ...options, redirect: 'error', credentials: 'omit' });
  if (!response.ok) {
    await response.body?.cancel();
    throw error();
  }
  const body = await boundedJson(response, limit);
  if (body == null || typeof body !== 'object' || Array.isArray(body)) throw error();
  return { data: asObject(body), headers: response.headers };
}

async function list(peer: Gateway, signal: AbortSignal): Promise<string[]> {
  try {
    const { data } = await call(peer.base + '/v1/models', {
      signal: timeout(signal, 4000), headers: headers(peer.key),
    });
    if (!Array.isArray(data.data)) return [];
    const ids = new Set<string>();
    for (const row of data.data) {
      const { id: name, owned_by: owner } = asObject(row);
      // Omit virtual automatic routing, context aliases, Ollama cloud models
      // and non-chat endpoints. Never silently remap the selected model.
      if (typeof name !== 'string' || !/^[a-zA-Z0-9_.:+/-]{1,128}$/.test(name) ||
          /^(?:auto|default)$|cloud|embed|rerank|whisper|(?:^|[-/:_])tts(?:[-/:_]|$)/i.test(name) ||
          (typeof owner === 'string' && /cloud|openai|anthropic/i.test(owner))) continue;
      ids.add(name);
      if (ids.size === 128) break;
    }
    return [...ids];
  } catch { return []; }
}

export function describe(target: Pick<Target, 'model' | 'kind'> & { label?: string }, cfg: BetaConfig) {
  const pool = target.kind === 'local-llm';
  const name = target.kind === 'hermes' ? cfg.hermes?.label ?? 'Hermes' : target.kind === 'openclaw' ? cfg.openclaw?.label ?? 'OpenClaw'
    : target.kind === 'opencode' ? 'OpenCode · ' + (cfg.opencode?.agent ? 'private' : target.model.slice(9)) : target.model;
  return {
    id: target.kind + '/' + target.model, label: target.label ?? name,
    kind: pool ? 'model' : 'agent', privacy: pool ? 'pool' : 'unknown',
  };
}

export class BetaServices {
  private readonly code?: OpenCodeAdapter;

  constructor(private readonly cfg: BetaConfig) {
    if (cfg.opencode) this.code = new OpenCodeAdapter(cfg.opencode);
  }

  async discover(signal: AbortSignal, id?: string): Promise<Target[]> {
    const { pool, hermes, openclaw, opencode } = this.cfg;
    const want = (kind: string) => !id || id.startsWith(kind + '/');
    const [models, agents, gateways, native] = await Promise.all([
      pool && want('local-llm') ? list({ ...pool, base: pool.base.slice(0, -3) }, signal) : [],
      hermes && want('hermes') ? list(hermes, signal) : [] as string[],
      openclaw && want('openclaw') ? list(openclaw, signal) : [] as string[],
      opencode && want('opencode') ? discoverOpenCodeAgents({
        opencodeServerUrl: opencode.serverUrl, opencodePassword: opencode.password,
      }, signal) : [],
    ]);
    const found: Target[] = models.map(model => ({ kind: 'local-llm', model, label: model }));
    if (hermes && agents.includes('hermes-agent')) found.push({ kind: 'hermes', model: 'hermes-agent', label: hermes.label });
    if (openclaw && gateways.includes('openclaw/default')) {
      found.push({ kind: 'openclaw', model: 'openclaw/default', label: openclaw.label });
    }
    for (const entry of native) {
      if (opencode?.agent && entry.model !== 'opencode/' + opencode.agent) continue;
      found.push(opencode?.agent ? { ...entry, label: 'OpenCode · private' } : entry);
    }
    return found;
  }

  async status(signal: AbortSignal) {
    const targets = (await this.discover(signal)).map(target => describe(target, this.cfg));
    return {
      targets,
      speech: !!this.cfg.speech,
      speechLabel: this.cfg.speech ? 'Hub · ' + this.cfg.speech.model : undefined,
      memory: { recall: !!this.cfg.memory, save: !!this.cfg.memory?.write, forget: false },
    };
  }

  async ask(target: Target, sessionId: string, messages: ChatMessage[], signal: AbortSignal) {
    signal.throwIfAborted();
    if (target.kind === 'opencode' && this.code) {
      bindSession(sessionId, this.code, 'portal:' + this.cfg.owner);
      const response = this.code.run({ model: target.model, messages, stream: false }, { sessionId, signal });
      let reply = '';
      for await (const event of response) {
        if (event.type === 'text') reply += event.delta;
        else if (event.type !== 'agent_status') throw error();
      }
      if (!reply.trim()) throw error();
      return { reply: reply.slice(0, 4096) };
    }
    const pool = target.kind === 'local-llm';
    const gateway = pool ? this.cfg.pool :
      target.kind === 'hermes' ? this.cfg.hermes : target.kind === 'openclaw' ? this.cfg.openclaw : undefined;
    if (!gateway) throw new BetaError(404, 'target_unavailable');
    const url = gateway.base + (pool ? '' : '/v1') + '/chat/completions';
    const { data, headers: result } = await call(url, {
      method: 'POST', signal,
      headers: { ...headers(gateway.key), 'content-type': 'application/json' },
      body: JSON.stringify({
        model: target.model, stream: false, max_tokens: 640,
        messages: [{ role: 'system', content: 'Answer briefly for glasses. Give the result first. Use plain text.' },
          ...messages.map(({ role, content }) => ({ role, content }))],
        ...(!pool && { user: 'g2-' + sessionId }),
      }),
    });
    const choice = asObject(Array.isArray(data.choices) && data.choices[0]);
    const message = asObject(choice.message);
    const text = message.content;
    if (typeof text !== 'string' || !text.trim() || message.tool_calls || message.function_call ||
        (choice.finish_reason && !['stop', 'length'].includes(String(choice.finish_reason))) ||
        (gateway.key && text.includes(gateway.key))) throw error();
    const reply = text.trim().slice(0, 4096);
    if (!pool) return { reply };
    const served = result.get('x-hub-pool-served-by');
    if (!served || !result.get('x-hub-pool-backend') || result.get('x-hub-pool-model') !== target.model) {
      throw new BetaError(502, 'route_unverified');
    }
    return { reply, servedBy: served === 'local' ? 'hub' : 'peer' };
  }

  release(id: string) {
    if (this.code) dropSession(id);
  }

  async recall(query: string, signal: AbortSignal) {
    const cfg = this.cfg.memory;
    if (!cfg) throw new BetaError(503, 'recall_unavailable');
    const { data } = await call(cfg.base + '/recall', {
      method: 'POST', signal: timeout(signal, 12_000),
      headers: { 'x-api-key': cfg.key, 'content-type': 'application/json' },
      body: JSON.stringify({ query, maxResults: 5 }),
    });
    if (!Array.isArray(data.lines)) throw error();
    const items = data.lines.slice(0, 5).flatMap((line: unknown) => {
      const { text, ref, voice } = asObject(line);
      const { type, at } = asObject(ref);
      if (typeof text !== 'string' || !text.trim() || text.includes(cfg.key)) return [];
      return [{
        id: randomUUID(), text: text.slice(0, 1600),
        source: typeof type === 'string' ? type.slice(0, 64) : 'Memory',
        when: typeof at === 'string' && Number.isFinite(Date.parse(at)) ? at : undefined,
        voice: voice === 'own' ? 'own' : 'other',
      }];
    });
    return { items };
  }

  async save(content: string, signal: AbortSignal) {
    const cfg = this.cfg.memory;
    if (!cfg?.write) throw new BetaError(503, 'save_unavailable');
    const { data } = await call(cfg.base + '/write', {
      method: 'POST', signal: timeout(signal, 12_000),
      headers: { 'x-api-key': cfg.write, 'content-type': 'application/json' },
      body: JSON.stringify({ content, source: 'g2-beta' }),
    });
    if (typeof data.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(data.id)) throw error();
    return { id: data.id };
  }

  async transcribe(body: Buffer, contentType: string, signal: AbortSignal) {
    const cfg = this.cfg.speech;
    if (!cfg) throw new BetaError(503, 'speech_unavailable');
    let audio: Blob;
    if (/^multipart\/form-data;/i.test(contentType)) {
      const form = await new Response(new Uint8Array(body), {
        headers: { 'content-type': contentType },
      }).formData().catch(() => null);
      const file = form?.get('file');
      if (!(file instanceof Blob) || form?.getAll('file').length !== 1) throw new BetaError(400, 'invalid_audio');
      audio = file;
    } else if (/^audio\/wav$/i.test(contentType)) {
      audio = new Blob([new Uint8Array(body)], { type: 'audio/wav' });
    } else throw new BetaError(415, 'invalid_audio');
    const head = Buffer.from(await audio.slice(0, 44).arrayBuffer());
    if (head.length !== 44 || head.toString('ascii', 0, 4) !== 'RIFF' ||
        head.toString('ascii', 8, 12) !== 'WAVE' || head.readUInt32LE(4) + 8 !== audio.size ||
        audio.size <= 44) throw new BetaError(400, 'invalid_audio');
    // Rebuild a canonical Whisper request. Ignore client file paths, model
    // overrides, prompt hints and any extra multipart fields.
    const form = new FormData();
    form.append('file', audio.slice(0, audio.size, 'audio/wav'), 'audio.wav');
    form.append('model', cfg.model);
    form.append('response_format', 'json');
    const { data } = await call(cfg.base + '/v1/audio/transcriptions', {
      method: 'POST', signal: timeout(signal, 30_000), headers: headers(cfg.key), body: form,
    }, 32_768);
    if (typeof data.text !== 'string' || !data.text.trim() || (cfg.key && data.text.includes(cfg.key))) {
      throw new BetaError(502, 'no_transcript');
    }
    return { text: data.text.trim().slice(0, 4096) };
  }
}
