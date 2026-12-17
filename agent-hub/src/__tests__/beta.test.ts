import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { betaConfig } from '../beta/config.ts';
import { Pairing } from '../beta/pairing.ts';
import { makeBetaRouter } from '../beta/router.ts';

const servers: Server[] = [];
const origin = 'http://127.0.0.1:26102';
const fixture = {
  G2_BETA_ENABLED: 'true', G2_BETA_AUTH: 'device', G2_WEBVIEW_ORIGIN: origin,
  G2_BETA_OWNER_ID: 'e'.repeat(64), G2_BETA_OWNER_FILE: '/run/g2-owner/current',
  PORTAL_OIDC_ALLOWED_KINDS: 'local-llm,hermes,openclaw,opencode,memory',
  HUB_TOKEN: 'must-be-ignored',
};
const poolId = 'local-llm/qwen4:35b-a3b';
const hello = { targetId: poolId, message: 'What is six plus seven?' };

afterEach(() => {
  vi.useRealTimers();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

async function listen(fn: RequestListener) {
  const server = createServer(fn);
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}

async function setup(overrides: Record<string, string> = {}) {
  const upstream: Array<{ url: string; token?: string; key?: string; body: any }> = [];
  const state = { approved: '', lease: true, attribution: true, outage: false, tool: false };
  const base = await listen(async (req, res) => {
    const url = req.url!;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString();
    const body = raw && req.headers['content-type']?.includes('application/json') ? JSON.parse(raw) : raw;
    upstream.push({ url, token: req.headers.authorization, key: req.headers['x-api-key'] as string, body });
    const respond = (x: object) => res.end(JSON.stringify(x));
    if (url === '/api/inference/pool/v1/models') {
      if (state.outage) return res.writeHead(502).end('private detail');
      return respond({ data: [
        { id: 'auto' }, { id: 'nomic-embed-text:latest' }, { id: 'qwen4:35b-a3b' }, { id: 'qwen4:35b-a3b' },
        { id: 'qwen4:35b-a3b@ctx-64k' }, { id: 'qwen-cloud' }, { id: 'bad id' },
        { id: 'other', owned_by: 'hub-pool' }, { id: 'cloud-owned', owned_by: 'openai' },
      ] });
    }
    if (url === '/v1/models' && req.headers.authorization === 'Bearer hermes-key') {
      return respond({ data: [{ id: 'hermes-agent' }] });
    }
    if (url === '/v1/models' && req.headers.authorization === 'Bearer scoped-claw') {
      return respond({ data: [{ id: 'openclaw/default' }] });
    }
    if (url === '/v1/models') return res.writeHead(404).end();
    if (url === '/api/agent') {
      return respond({ data: [{ id: 'ask', name: 'Ask', mode: 'primary', hidden: false },
        { id: 'hidden', mode: 'primary', hidden: true },
        ...(overrides.G2_BETA_OPENCODE_AGENT ? [{ id: 'g2', mode: 'primary', hidden: false }] : [])] });
    }
    if (url.endsWith('/chat/completions')) {
      if (state.attribution) {
        res.setHeader('X-Hub-Pool-Served-By', 'private-peer.internal');
        res.setHeader('X-Hub-Pool-Model', body.model);
        res.setHeader('X-Hub-Pool-Backend', 'ollama');
      }
      return respond({ choices: [{ finish_reason: state.tool ? 'tool_calls' : 'stop', message: { content: '13' } }] });
    }
    if (url === '/memory/recall') return respond({
      block: 'excluded', resultCount: 1, lines: [{ text: 'test memory', voice: 'own',
        ref: { id: 'internal-row-id', type: 'event', at: '2026-12-01T12:00:00.000Z' } }],
    });
    if (url === '/memory/write') return respond({ id: 'bea65388-189f-46ad-9ccc-4193a3f697f0' });
    if (url === '/v1/audio/transcriptions') return respond({ text: 'Hello' });
    return res.writeHead(404).end('private detail');
  });
  const cfg = betaConfig({
    ...fixture, CI_LLM_BASE_URL: base + '/api/inference/pool/v1', CI_LLM_API_KEY: 'pool-key',
    HERMES_GATEWAY_URL: base, HERMES_TOKEN: 'hermes-key',
    OPENCLAW_GATEWAY_URL: base, OPENCLAW_TOKEN: 'claw-key',
    OPENCODE_SERVER_URL: base, OPENCODE_SERVER_PASSWORD: 'test-pw',
    STT_URL: base, STT_API_KEY: 'speech-key', G2_BETA_STT_MODEL: 'private-speech',
    G2_BETA_MEMORY_URL: base + '/memory', G2_BETA_MEMORY_READ_KEY: 'read-key', ...overrides,
  });
  const service = await listen(makeBetaRouter(cfg, {
    lease: () => state.lease,
    approval: () => {
      const code = state.approved;
      state.approved = '';
      return code ? { code, time: Date.now() } : undefined;
    },
  })) + '/beta/v1';
  let accessToken = '';
  const request = (path: string, init: RequestInit = {}) => fetch(service + path, {
    ...init, headers: { origin, authorization: 'Bearer ' + accessToken, ...init.headers },
  });
  const post = (path: string, body: object) => request(path, {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
  });
  const pair = async () => {
    const { code, secret } = await (await post('/pair/start', {})).json();
    state.approved = code;
    const result = await (await post('/pair/check', { secret })).json();
    expect(result.accessToken).toHaveLength(43);
    expect(result.expiresAt).toBeGreaterThan(Date.now());
    accessToken = result.accessToken;
    return accessToken;
  };
  return { request, post, pair, state, upstream };
}

describe('isolated G2 beta', () => {
  it('requires explicit opt-in, isolated credentials, scopes, owner lease, private routes and exact CORS', () => {
    expect(betaConfig(fixture)).toMatchObject({ bind: '127.0.0.1', port: 8788 });
    for (const change of [
      { G2_BETA_ENABLED: 'false' }, { G2_BETA_AUTH: 'static' }, { G2_BETA_AUTH: 'portal' },
      { G2_BETA_OWNER_ID: '' }, { G2_BETA_OWNER_FILE: '/tmp/file' },
      { PORTAL_OIDC_ALLOWED_KINDS: 'claude-cli' }, { G2_WEBVIEW_ORIGIN: '*' },
      { STT_URL: 'https://example.com' }, { STT_URL: 'http://user:pw@internal' },
      { CI_LLM_BASE_URL: 'http://ci-hub:5002/api/inference/v1', CI_LLM_API_KEY: 'x' },
      { CI_LLM_BASE_URL: 'http://ci-hub:5002/api/inference/pool/v1', CI_LLM_API_KEY: 'x', CI_HUB_ALLOW_CLOUD_FALLBACK: 'true' },
    ]) expect(() => betaConfig({ ...fixture, ...change })).toThrow();
  });

  it('binds the approval to the displayed code and high entropy secret, expires and revokes', () => {
    vi.useFakeTimers();
    const revoke = vi.fn();
    const approval = vi.fn();
    const pairing = new Pairing(revoke, approval);
    const first = pairing.start();
    const other = pairing.start();
    expect(first.code).toMatch(/^\d{8}$/);
    expect(() => pairing.check(first.code)).toThrow('pair_expired');
    approval.mockReturnValueOnce({ code: first.code, time: Date.now() });
    expect(pairing.check(other.secret)).toEqual({ pending: true });
    const result = pairing.check(first.secret);
    if (!('accessToken' in result)) throw new Error('no session');
    expect(pairing.valid(result.accessToken)).toBe(true);
    expect(() => pairing.check(first.secret)).toThrow();
    vi.advanceTimersByTime(3_600_001);
    expect(pairing.valid(result.accessToken)).toBe(false);
    expect(revoke).toHaveBeenCalledOnce();
    const expired = pairing.start();
    for (let i = 0; i < 3; i++) pairing.start();
    expect(() => pairing.start()).toThrow('pair_rate_limited');
    vi.advanceTimersByTime(120_001);
    expect(() => pairing.check(expired.secret)).toThrow('pair_expired');
  });

  it('accepts only exact origins and authorized routes, revokes when the Hub owner lease lapses', async () => {
    const { request, pair, post, state, upstream } = await setup();
    expect((await request('/status', { headers: { authorization: 'Bearer must-be-ignored' } })).status).toBe(401);
    expect((await request('/status', { headers: { origin: 'http://127.0.0.1:22222' } })).status).toBe(403);
    const options = await request('/chat', { method: 'OPTIONS', headers: { 'access-control-request-method': 'POST' } });
    expect(options.status).toBe(204);
    expect(options.headers.get('access-control-allow-origin')).toBe(origin);
    expect((await post('/pair/start', { owner: 'other' })).status).toBe(400);
    await pair();
    state.lease = false;
    expect((await request('/status')).status).toBe(403);
    expect((await post('/pair/start', {})).status).toBe(403);
    state.lease = true;
    expect((await request('/status')).status).toBe(401);
    expect(upstream).toHaveLength(0);
  });

  it('exposes live models and reachable agents without aliases, keys, private addresses or hidden agents', async () => {
    const { pair, request } = await setup();
    await pair();
    const response = await request('/status');
    const body = await response.json();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(body.targets.map((s: any) => s.id)).toEqual([
      poolId, 'local-llm/other', 'hermes/hermes-agent', 'opencode/opencode/ask',
    ]);
    expect(body.memory).toEqual({ recall: true, save: false, forget: false });
    expect(body.speech).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/127\.0|internal|test-pw|key|cloud|embed|hidden/);
  });

  it('pins the optional private Hermes label across live discovery and resumed chats', async () => {
    expect(() => betaConfig({ ...fixture, G2_BETA_HERMES_PROFILE: 'private' })).toThrow();
    expect(() => betaConfig({ ...fixture, HERMES_TOKEN: 'test', HERMES_GATEWAY_URL: 'http://hermes',
      G2_BETA_HERMES_PROFILE: 'arbitrary' })).toThrow();
    for (const [profile, label] of [['private', 'Hermes · private'], [undefined, 'Hermes']] as const) {
      const { pair, request, post } = await setup(profile ? { G2_BETA_HERMES_PROFILE: profile } : {});
      await pair();
      const agent = { ...hello, targetId: 'hermes/hermes-agent' };
      const targets = (await (await request('/status')).json()).targets;
      expect(targets).toContainEqual({ id: agent.targetId, kind: 'agent', label, privacy: 'unknown' });
      expect((await post('/chat', agent)).status).toBe(403);
      const result = await (await post('/chat', { ...agent, confirmed: true })).json();
      expect((await (await request('/chats')).json()).chats[0].targetLabel).toBe(label);
      expect((await (await request('/chats/' + result.conversationId)).json()).chat.targetLabel).toBe(label);
    }
  });

  it('limits a private OpenCode profile to g2 and labels isolated OpenClaw chats', async () => {
    expect(() => betaConfig({ ...fixture, G2_BETA_OPENCLAW_PROFILE: 'private' })).toThrow();
    expect(() => betaConfig({ ...fixture, OPENCODE_SERVER_PASSWORD: 'test', OPENCODE_SERVER_URL: 'http://code',
      G2_BETA_OPENCODE_AGENT: 'build' })).toThrow();
    const { pair, request, post, upstream } = await setup({
      G2_BETA_OPENCLAW_PROFILE: 'private', OPENCLAW_TOKEN: 'scoped-claw', G2_BETA_OPENCODE_AGENT: 'g2',
    });
    await pair();
    const targets = (await (await request('/status')).json()).targets;
    expect(targets.map((t: any) => t.label)).toContain('OpenClaw · private');
    expect(targets.filter((t: any) => t.id.startsWith('opencode/'))).toEqual([
      { id: 'opencode/opencode/g2', label: 'OpenCode · private', kind: 'agent', privacy: 'unknown' },
    ]);
    const untrusted = { ...hello, targetId: 'opencode/opencode/ask', confirmed: true };
    expect((await post('/chat', untrusted)).status).toBe(404);
    expect(upstream.some(r => r.url.includes('session'))).toBe(false);
    expect((await post('/chat', { ...hello, targetId: 'openclaw/openclaw/default', confirmed: true })).status).toBe(200);
    expect((await (await request('/chats')).json()).chats[0].targetLabel).toBe('OpenClaw · private');
  });

  it('creates, lists, safely resumes, deletes, and separates paired sessions', async () => {
    const { pair, request, post, upstream } = await setup();
    const first = await pair();
    const result = await (await post('/chat', hello)).json();
    expect(result).toEqual({ reply: '13', conversationId: expect.any(String), servedBy: 'peer' });
    const { conversationId } = result;
    const detail = '/chats/' + conversationId;
    expect((await (await request('/chats')).json()).chats[0]).toMatchObject({
      id: conversationId, targetId: poolId, status: 'complete',
    });
    expect((await post('/chat', { ...hello, conversationId, targetId: 'local-llm/other' })).status).toBe(409);
    expect((await post('/chat', { ...hello, conversationId, messages: [] })).status).toBe(400);
    expect((await post('/chat', { ...hello, conversationId, message: 'Again?' })).status).toBe(200);
    const call = upstream.at(-1)!;
    expect(call.token).toBe('Bearer pool-key');
    expect(call.body.messages.slice(1)).toEqual([
      { role: 'user', content: hello.message }, { role: 'assistant', content: '13' }, { role: 'user', content: 'Again?' },
    ]);
    expect((await (await request(detail)).json()).chat.messages).toHaveLength(4);
    expect((await request(detail, { method: 'DELETE' })).status).toBe(200);
    expect((await request(detail)).status).toBe(404);
    expect((await post('/chat', { ...hello, conversationId })).status).toBe(404);
    await post('/chat', hello);
    await pair();
    expect((await request('/chats', { headers: { authorization: 'Bearer ' + first } })).status).toBe(401);
    expect(await (await request('/chats')).json()).toEqual({ chats: [] });
    expect((await request('/pair', { method: 'DELETE' })).status).toBe(200);
    expect((await request('/chats')).status).toBe(401);
  });

  it('rechecks live targets, enforces agent consent, and never dispatches tools or cloud fallback', async () => {
    const { pair, post, state, upstream } = await setup();
    await pair();
    expect((await post('/chat', { ...hello, targetId: 'local-llm/fabricated' })).status).toBe(404);
    const agent = { ...hello, targetId: 'hermes/hermes-agent' };
    expect((await post('/chat', agent)).status).toBe(403);
    expect((await post('/chat', { ...agent, confirmed: true })).status).toBe(200);
    expect(upstream.at(-1)?.token).toBe('Bearer hermes-key');
    expect((await post('/chat', { ...hello, use_memory: true })).status).toBe(400);
    state.tool = true;
    expect((await post('/chat', { ...agent, confirmed: true })).status).toBe(502);
    state.tool = false;
    state.attribution = false;
    expect((await post('/chat', hello)).status).toBe(502);
    state.outage = true;
    expect((await post('/chat', hello)).status).toBe(404);
    expect(upstream.some(call => /memory|approve/.test(call.url))).toBe(false);
  });

  it('keeps recalled lines separate, never replays them and requires a distinct key and explicit save', async () => {
    const { pair, post, request, upstream } = await setup();
    await pair();
    const result = await (await post('/memory/recall', { query: 'event' })).json();
    expect(result.items[0]).toMatchObject({ source: 'event', text: 'test memory', voice: 'own' });
    expect(JSON.stringify(result)).not.toMatch(/excluded|internal-row/);
    expect(upstream[0]).toMatchObject({ key: 'read-key', body: { query: 'event', maxResults: 5 } });
    expect((await post('/memory/save', { text: 'Note', confirmed: true })).status).toBe(503);
    expect((await post('/memory/forget', { id: 'x', confirmed: true })).status).toBe(501);
    expect(await (await request('/chats')).json()).toEqual({ chats: [] });
    await post('/chat', hello);
    expect(JSON.stringify(upstream.at(-1)?.body)).not.toContain('test memory');
    const writable = await setup({ G2_BETA_MEMORY_WRITE_KEY: 'write-key' });
    await writable.pair();
    expect((await writable.post('/memory/save', { text: 'Note' })).status).toBe(403);
    expect((await writable.post('/memory/save', { text: 'Note', confirmed: true })).status).toBe(200);
    expect(writable.upstream).toEqual([expect.objectContaining({
      url: '/memory/write', key: 'write-key', body: { content: 'Note', source: 'g2-beta' },
    })]);
  });

  it('bounds Whisper uploads and rebuilds multipart with a pinned model and no metadata', async () => {
    const { pair, request, upstream } = await setup();
    await pair();
    const raw = (body: Buffer) => request('/speech', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body });
    expect((await raw(Buffer.alloc(41))).status).toBe(400);
    expect((await raw(Buffer.alloc(2 * 1024 * 1024 + 1))).status).toBe(413);
    const audio = Buffer.alloc(3244);
    audio.write('RIFF');
    audio.writeUInt32LE(audio.length - 8, 4);
    audio.write('WAVEfmt ', 8);
    const form = new FormData();
    form.append('file', new Blob([audio]), 'private-filename.wav');
    form.append('model', 'external');
    form.append('prompt', 'metadata');
    expect(await (await request('/speech', { method: 'POST', body: form })).json()).toEqual({ text: 'Hello' });
    expect(upstream).toHaveLength(1);
    expect(upstream[0]?.body).toContain('private-speech');
    expect(upstream[0]?.body).not.toMatch(/external|metadata|private-filename/);
    expect(upstream[0]?.token).toBe('Bearer speech-key');
  });
});
