// For an empty, isolated beta instance only. Approval replaces a paired
// phone session. This script runs inside the beta container before pairing.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const env = process.env;
if (env.G2_BETA_SMOKE_UNPAIRED !== 'true' || env.G2_BETA_ENABLED !== 'true' ||
    env.G2_BETA_AUTH !== 'device' || !env.G2_WEBVIEW_ORIGIN) {
  console.error('Only run during an unpaired owner beta maintenance window.');
  process.exit(2);
}
const base = 'http://127.0.0.1:' + (env.G2_BETA_PORT || '8788') + '/beta/v1';
const origin = env.G2_WEBVIEW_ORIGIN;
let bearer;
let stage = 'authentication';

function requireResult(ok) {
  if (!ok) throw new Error('check failed');
}

async function request(path, { method = 'GET', data, status = 200, extra = {} } = {}) {
  const headers = { origin, ...extra };
  if (bearer) headers.authorization = 'Bearer ' + bearer;
  let body = data;
  if (data && !(data instanceof FormData)) {
    body = JSON.stringify(data);
    headers['content-type'] = 'application/json';
  }
  const start = Date.now();
  const response = await fetch(base + path, {
    method, headers, body, redirect: 'error', signal: AbortSignal.timeout(95_000),
  });
  const elapsed = Date.now() - start;
  console.log(method, path.startsWith('/chats/') ? '/chats/{id}' : path, response.status, elapsed + 'ms');
  requireResult(response.status === status && response.headers.get('cache-control') === 'no-store');
  requireResult(response.headers.get('access-control-allow-origin') === origin);
  return status === 204 ? {} : response.json();
}
const post = (path, data) => request(path, { method: 'POST', data });

async function check() {
  await request('/status', { status: 401 });
  await request('/chat', { method: 'OPTIONS', status: 204, extra: {
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'authorization,content-type',
  } });
  stage = 'device approval';
  const { code, secret } = await post('/pair/start', {});
  requireResult(/^\d{8}$/.test(code) && secret?.length === 43);
  requireResult((await post('/pair/check', { secret })).pending === true);
  const approved = spawnSync(process.execPath, ['dist/beta-approve.js'], {
    input: code, stdio: ['pipe', 'ignore', 'ignore'], timeout: 5000,
  });
  requireResult(approved.status === 0);
  bearer = (await post('/pair/check', { secret })).accessToken;
  requireResult(bearer?.length === 43);
  stage = 'live discovery';
  const { targets, memory, speech } = await request('/status');
  const models = targets.filter(t => t.kind === 'model');
  console.log('models', models.length, 'agents', targets.length - models.length,
    'speech configured', speech, 'recall configured', memory.recall);
  if (env.G2_BETA_SMOKE_RECALL === 'true') {
    stage = 'explicit read-only recall';
    requireResult(memory.recall);
    const result = await post('/memory/recall', { query: 'synthetic-g2-check-' + randomUUID() });
    requireResult(Array.isArray(result.items));
  }
  if (env.G2_BETA_SMOKE_SPEECH === 'true') {
    stage = 'synthetic speech';
    requireResult(speech);
    const wav = readFileSync('/tmp/g2-synthetic-voice.wav');
    requireResult(wav.length <= 2_000_000);
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'audio.wav');
    const result = await post('/speech', form);
    requireResult(/^what is the capital of france[?.]?$/i.test(result.text));
  }
  stage = 'direct pool model';
  const targetId = models.find(t => t.id === 'local-llm/qwen4:35b-a3b')?.id ?? models[0]?.id;
  requireResult(targetId);
  const chat = await post('/chat', { targetId, message: 'What is six plus seven? Reply with just the number.' });
  requireResult(/^13\.?$/.test(chat.reply) && ['hub', 'peer'].includes(chat.servedBy));
  const { conversationId } = chat;
  requireResult((await request('/chats')).chats.length === 1);
  stage = 'resume';
  const next = await post('/chat', {
    targetId, conversationId, message: 'Add 2 to the previous answer. Reply with just the number.',
  });
  requireResult(/^15\.?$/.test(next.reply) && next.conversationId === conversationId);
  const path = '/chats/' + encodeURIComponent(conversationId);
  requireResult((await request(path)).chat.messages.length === 4);
  stage = 'deletion';
  await request(path, { method: 'DELETE' });
  await request(path, { status: 404 });
}

try {
  await check();
} catch {
  console.error('Beta smoke check failed at ' + stage);
  process.exitCode = 1;
} finally {
  if (bearer) {
    try {
      await request('/pair', { method: 'DELETE' });
      await request('/status', { status: 401 });
    } catch {
      console.error('Could not confirm grant revocation.');
      process.exitCode = 1;
    }
  }
}
