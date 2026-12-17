import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ChatMessage } from '../adapters/Adapter.ts';
import { makePortalVerifier } from '../auth.ts';
import { ConversationArchive } from '../conversations.ts';
import { type BetaConfig, BetaError } from './config.ts';
import { hasOwnerLease, Pairing } from './pairing.ts';
import { BetaServices, describe } from './services.ts';

const prefix = '/beta/v1';
const detail = /^\/chats\/([0-9a-f-]{36})$/;
const routes = new Map([
  ['/status', ['GET']], ['/chat', ['POST']], ['/chats', ['GET']], ['/speech', ['POST']],
  ['/memory/recall', ['POST']], ['/memory/save', ['POST']], ['/memory/forget', ['POST']],
  ['/pair/start', ['POST']], ['/pair/check', ['POST']], ['/pair', ['DELETE']],
]);

function emit(res: ServerResponse, status: number, body: object) {
  if (!res.destroyed && !res.writableEnded) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  }
}

async function read(req: IncomingMessage, limit: number): Promise<Buffer> {
  if (Number(req.headers['content-length']) > limit) throw new BetaError(413, 'too_large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new BetaError(413, 'too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function json(req: IncomingMessage, keys: string[]): Promise<Record<string, unknown>> {
  if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new BetaError(415, 'json_required');
  }
  const bytes = await read(req, 24 * 1024);
  try {
    const body = JSON.parse(bytes.toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body) &&
        Object.keys(body).every(k => keys.includes(k))) return body;
  } catch { /* never log client input */ }
  throw new BetaError(400, 'invalid_request');
}

function text(value: unknown, max = 4096) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new BetaError(400, 'invalid_request');
  return value.trim();
}

function summary(item: ReturnType<ConversationArchive['list']>['conversations'][number], cfg: BetaConfig) {
  const { id, title, status, updatedAt } = item;
  const target = describe(item, cfg);
  return { id, title, status, updatedAt, targetId: target.id, targetLabel: target.label };
}

export function makeBetaRouter(cfg: BetaConfig, hooks: {
  verify?: ReturnType<typeof makePortalVerifier>;
  lease?: typeof hasOwnerLease;
  approval?: ConstructorParameters<typeof Pairing>[1];
} = {}) {
  const verifier = hooks.verify ?? makePortalVerifier(cfg.cfg);
  const services = new BetaServices(cfg);
  const auth = { principal: 'portal:' + cfg.owner, allowedKinds: new Set(cfg.cfg.portalAllowedKinds) };
  const active = new Map<string, AbortController>();
  const archive = new ConversationArchive(id => {
    active.get(id)?.abort();
    services.release(id);
  });
  let ownerSession = new AbortController();
  const pairing = new Pairing(() => {
    ownerSession.abort();
    for (const { id } of archive.list(auth).conversations) archive.forget(auth, id);
    ownerSession = new AbortController();
  }, hooks.approval);

  function lease() {
    if (cfg.auth === 'device' && !(hooks.lease ?? hasOwnerLease)(cfg.owner)) {
      pairing.revoke();
      throw new BetaError(403, 'owner_unavailable');
    }
  }

  async function chat(req: IncomingMessage, signal: AbortSignal) {
    const fields = await json(req, ['targetId', 'message', 'confirmed', 'conversationId']);
    const targetId = text(fields.targetId, 160);
    const content = text(fields.message);
    const existing = fields.conversationId === undefined ? undefined : text(fields.conversationId, 36);
    const sessionId = existing ?? randomUUID();
    if (!targetId.startsWith('local-llm/') && fields.confirmed !== true) {
      throw new BetaError(403, 'agent_confirmation_required');
    }
    signal.throwIfAborted();
    const target = (await services.discover(signal, targetId)).find(t => describe(t, cfg).id === targetId);
    if (!target) throw new BetaError(404, 'target_unavailable');
    const previous = existing ? archive.detail(auth, existing)?.conversation : undefined;
    if (existing && !previous) throw new BetaError(404, 'chat_not_found');
    if (previous && describe(previous, cfg).id !== targetId) throw new BetaError(409, 'target_changed');
    if (active.has(sessionId)) throw new BetaError(409, 'busy');
    if (active.size >= 4) throw new BetaError(429, 'busy');
    // Only replay completed pairs on a matching server-owned route. A failed
    // question, recalled item or client-injected history must never reappear.
    const messages: ChatMessage[] = [];
    for (const [index, msg] of (previous?.messages ?? []).entries()) {
      const question = previous?.messages[index - 1];
      if (msg.role === 'assistant' && question?.role === 'user') messages.push(question, msg);
    }
    messages.push({ role: 'user', content });
    signal.throwIfAborted();
    lease();
    const turn = archive.begin(auth, { ...target, useMemory: false, messages, sessionId });
    if (!archive.detail(auth, sessionId)) throw new BetaError(409, 'chat_unavailable');
    const control = new AbortController();
    active.set(sessionId, control);
    const abort = AbortSignal.any([signal, control.signal]);
    try {
      const result = await services.ask(target, sessionId, messages, abort);
      abort.throwIfAborted();
      lease();
      turn.append(result.reply);
      turn.complete();
      return { conversationId: sessionId, ...result };
    } catch (e) {
      turn.error();
      throw e;
    } finally { active.delete(sessionId); }
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const origin = req.headers.origin;
    if (origin && origin !== cfg.origin) throw new BetaError(403, 'origin_denied');
    if (origin) res.setHeader('Access-Control-Allow-Origin', cfg.origin);
    res.setHeader('Vary', 'Origin');
    const path = req.url?.startsWith(prefix + '/') ? req.url.slice(prefix.length) : '';
    const id = detail.exec(path)?.[1];
    const methods = id ? ['GET', 'DELETE'] : routes.get(path);
    const method = req.method;
    if (!methods || (cfg.auth !== 'device' && path.startsWith('/pair'))) throw new BetaError(404, 'not_found');
    if (method === 'OPTIONS') {
      if (!origin || !methods.includes(req.headers['access-control-request-method'] ?? '')) {
        throw new BetaError(403, 'invalid_preflight');
      }
      res.setHeader('Access-Control-Allow-Methods', methods.join(', '));
      res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
      res.writeHead(204).end();
      return;
    }
    if (!method || !methods.includes(method)) throw new BetaError(405, 'method_denied');
    if (path === '/pair/start' || path === '/pair/check') {
      if (origin !== cfg.origin) throw new BetaError(403, 'origin_denied');
      lease();
      const input = await json(req, path === '/pair/start' ? [] : ['secret']);
      lease();
      return path === '/pair/start' ? pairing.start() : pairing.check(input.secret);
    }
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new BetaError(401, 'unauthorized');
    if (cfg.auth === 'portal') {
      const owner = await verifier.verify(token);
      if (!owner.ok || owner.sub !== cfg.owner) throw new BetaError(401, 'unauthorized');
    } else if (!pairing.valid(token)) throw new BetaError(401, 'unauthorized');
    lease();
    if (path === '/pair') {
      pairing.revoke();
      return { ok: true };
    }

    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const signal = AbortSignal.any([controller.signal, ownerSession.signal, AbortSignal.timeout(90_000)]);
    const check = () => { signal.throwIfAborted(); lease(); };
    if (id) {
      if (method === 'DELETE') {
        if (!archive.forget(auth, id)) throw new BetaError(404, 'chat_not_found');
        return { ok: true };
      }
      const entry = archive.detail(auth, id)?.conversation;
      if (!entry) throw new BetaError(404, 'chat_not_found');
      return { chat: { ...summary(entry, cfg), messages: entry.messages } };
    }
    if (path === '/chats') return { chats: archive.list(auth).conversations.map(entry => summary(entry, cfg)) };
    if (path === '/chat') return chat(req, signal);
    let result: object;
    if (path === '/status') result = await services.status(signal);
    else if (path === '/speech') {
      const bytes = await read(req, 2 * 1024 * 1024);
      check();
      result = await services.transcribe(bytes, req.headers['content-type'] ?? '', signal);
    } else if (path === '/memory/recall') {
      const input = await json(req, ['query']);
      check();
      result = await services.recall(text(input.query, 2000), signal);
    } else if (path === '/memory/save') {
      const input = await json(req, ['text', 'confirmed']);
      if (input.confirmed !== true) throw new BetaError(403, 'confirmation_required');
      check();
      result = await services.save(text(input.text), signal);
    } else throw new BetaError(501, 'forget_unsupported');
    check();
    return result;
  }

  return (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    void handle(req, res).then(result => {
      if (result) emit(res, 200, result);
    }).catch(error => {
      if (error instanceof BetaError) emit(res, error.status, { error: error.message });
      else emit(res, 502, { error: 'request_failed' });
    });
  };
}
