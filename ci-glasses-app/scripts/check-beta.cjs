// From ci-glasses-app with Playwright 1.48+ and Chromium available locally
// NODE_PATH=/path/to/node_modules node scripts/check-beta.cjs
// Optional G2_BETA_SCREENSHOTS writes synthetic phone captures to a directory.
// Build in isolation so fixture routing can never overwrite the owner's package.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve, sep } = require('node:path');
const { chromium } = require('playwright');

const root = resolve(__dirname, '..');
const local = 'http://127.0.0.1:5173';
const owner = 'https://fixture.test.ts.net:8788';
const secret = 's'.repeat(43);
const token = 't'.repeat(43);
const threadID = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const note = 'Level 2, row B12';
const targets = [
  { id: 'local-llm/qwen', label: 'Qwen', kind: 'model', privacy: 'pool' },
  { id: 'local-llm/gemma', label: 'Gemma', kind: 'model', privacy: 'pool' },
  { id: 'opencode/opencode:build', label: 'OpenCode', kind: 'agent', privacy: 'unknown' },
  { id: 'hermes/hermes-agent', label: 'Hermes', kind: 'agent', privacy: 'unknown' },
  { id: 'openclaw/openclaw/default', label: 'OpenClaw', kind: 'agent', privacy: 'unknown' },
];

function fixtureBuild(work) {
  for (const name of ['src', 'node_modules']) symlinkSync(join(root, name), join(work, name), 'dir');
  mkdirSync(join(work, 'beta'));
  for (const name of ['index.html', 'icon.png', 'vite.config.ts']) {
    copyFileSync(join(root, 'beta', name), join(work, 'beta', name));
  }
  copyFileSync(join(root, 'package.json'), join(work, 'package.json'));
  execFileSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', 'beta'], {
    cwd: work, env: { ...process.env, G2_OWNER_ORIGIN: owner },
  });
  const manifest = JSON.parse(readFileSync(join(work, 'beta/app.json'), 'utf8'));
  assert.equal(manifest.package_id, 'com.companionintelligence.cibeta');
  assert.deepEqual(manifest.permissions.find(item => item.name === 'network').whitelist, [owner]);
  const dist = join(work, 'beta/dist');
  assert.ok(readFileSync(join(dist, 'index.html'), 'utf8').includes(owner));
  return dist;
}

// Only the Flutter host is substituted. The real bundled SDK still serializes
// page updates, routes input and converts audio-source events.
function host() {
  window.lens = {};
  window.flutter_inappwebview = {
    async callHandler(name, request) {
      const { method, data } = JSON.parse(request);
      if (name !== 'evenAppMessage') throw Error('Unexpected host operation');
      switch (method) {
        case 'createStartUpPageContainer':
        case 'rebuildPageContainer':
          window.lens = Object.fromEntries(data.textObject.map(item => [item.containerName, item.content]));
          return method === 'createStartUpPageContainer' ? 0 : true;
        case 'updateImageRawData': return 0;
        case 'textContainerUpgrade':
          window.lens[data.containerName] = data.content;
          return true;
        case 'shutDownPageContainer':
          window.exitMode = data.exitMode;
          return true;
        case 'audioControl':
          window.mic = data;
          return true;
        default:
          console.error('Unexpected host method', method);
          return false;
      }
    },
  };
}

function hubFixture() {
  const calls = [];
  const turns = [];
  const chats = new Map();
  let revoked = false;
  function respond(request) {
    const url = new URL(request.url());
    assert.equal(url.origin, owner);
    assert.ok(url.pathname.startsWith('/beta/v1/'));
    assert.equal(url.search, '');
    const path = url.pathname.slice('/beta/v1'.length);
    const headers = request.headers();
    assert.equal(headers.cookie, undefined);
    assert.equal(headers.referer, undefined);
    assert.equal(headers.authorization, path.startsWith('/pair/') ? undefined : 'Bearer ' + token);
    assert.equal(revoked, false);
    const key = request.method() + ' ' + path;
    calls.push(key);
    const body = key === 'POST /speech' ? undefined : request.postDataJSON();
    switch (key) {
      case 'POST /pair/start':
        assert.deepEqual(body, {});
        return { secret, code: '12345678' };
      case 'POST /pair/check':
        assert.deepEqual(body, { secret });
        return { accessToken: token, expiresAt: Date.now() + 3_600_000 };
      case 'GET /status':
        return { targets, speech: true, speechLabel: 'Home speech',
          memory: { recall: true, save: false, forget: false } };
      case 'GET /chats':
        return { chats: [...chats.values()].reverse().map(({ messages, ...summary }) => summary) };
      case 'POST /speech': {
        assert.match(headers['content-type'], /^multipart\/form-data;/);
        const bytes = request.postDataBuffer();
        const start = bytes.indexOf('RIFF');
        assert.ok(start > 0);
        assert.equal(bytes.readUInt32LE(start + 24), 16_000);
        assert.equal(bytes.readUInt32LE(start + 40), 8_000);
        return { text: 'Synthetic transcript' };
      }
      case 'POST /chat': {
        const { targetId, conversationId, message, confirmed } = body;
        assert.deepEqual(body, { targetId, ...(conversationId ? { conversationId } : {}), message, confirmed });
        const target = targets.find(item => item.id === targetId);
        assert.ok(target);
        assert.equal(confirmed, target.kind === 'agent');
        const id = conversationId || threadID(chats.size + 1);
        const updatedAt = Date.now();
        const chat = chats.get(id) ?? {
          id, title: message, targetId, targetLabel: target.label, status: 'complete', messages: [],
        };
        assert.equal(chat.targetId, targetId);
        const reply = target.label + ' reply ' + (chat.messages.length / 2 + 1);
        chat.updatedAt = updatedAt;
        chat.messages.push({ role: 'user', content: message, timestamp: updatedAt },
          { role: 'assistant', content: reply, timestamp: updatedAt });
        chats.set(id, chat);
        turns.push(body);
        return { conversationId: id, reply, servedBy: target.kind === 'model' ? 'hub' : undefined };
      }
      case 'POST /memory/recall':
        assert.deepEqual(body, { query: 'parking spot' });
        return { items: [{ id: 'parking', text: note, source: 'Scan', when: '08:10' }] };
      case 'DELETE /pair':
        revoked = true;
        return { ok: true };
      default:
        if (key.startsWith('GET /chats/')) {
          const chat = chats.get(path.slice('/chats/'.length));
          assert.ok(chat);
          return { chat };
        }
        throw Error('Unexpected beta operation ' + key);
    }
  }
  return { calls, turns, respond };
}

async function run(browser, dist) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce',
  });
  const errors = [];
  const hub = hubFixture();
  let resumeTurn;
  const delayed = new Promise(resolve => { resumeTurn = resolve; });
  // Nothing falls through to the network. Serve bundled files from memory,
  // intercept even preflight requests and block all socket connections.
  await context.route('**/*', async route => {
    try {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === local && request.method() === 'GET') {
        const path = resolve(dist, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1)));
        assert.ok(path.startsWith(dist + sep));
        return await route.fulfill({ path });
      }
      assert.equal(url.origin, owner);
      const headers = {
        'Access-Control-Allow-Origin': local, 'Access-Control-Allow-Methods': 'GET, POST, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      };
      if (request.method() === 'OPTIONS') return await route.fulfill({ status: 204, headers });
      const response = hub.respond(request);
      if (request.url().endsWith('/chat') && request.postDataJSON().message === 'Delayed turn') {
        await delayed;
      }
      return await route.fulfill({ json: response, headers });
    } catch (error) {
      errors.push(error.message);
      await route.abort();
    }
  });
  await context.routeWebSocket('**/*', socket => {
    errors.push('Unexpected socket');
    return socket.close();
  });
  await context.addInitScript(host);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
    if ([secret, token, note, 'parking spot', 'Check workshop'].some(text => msg.text().includes(text))) {
      errors.push('Private data in console');
    }
  });
  const button = name => page.locator('button[data-do="' + name + '"]').first();
  const click = async (...actions) => { for (const action of actions) await button(action).click(); };
  const event = detail => page.evaluate(data => {
    window.dispatchEvent(new CustomEvent('evenHubEvent', { detail: data }));
  }, detail);
  const lens = text => page.waitForFunction(value =>
    Object.values(window.lens).some(line => line.includes(value)), text);
  const pcm = source => page.evaluate(input => {
    window.dispatchEvent(new CustomEvent('evenHubEvent', { detail: {
      audioEvent: { source: input, audioPcm: new Uint8Array(8000).fill(3) },
    } }));
  }, source);
  const visible = text => page.getByText(text, { exact: false }).first().waitFor();
  const target = label => page.locator('button[data-do^="target:"]').filter({ hasText: label }).click();
  const send = async text => {
    await page.locator('#message').fill(text);
    await click('send');
  };
  const checkpoint = async name => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      const overflow = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.querySelectorAll('html, body, #phone, #tabs')]
          .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.id || el.tagName);
      });
      assert.deepEqual(overflow, [], name + ' at ' + width + 'px');
    }
    if (process.env.G2_BETA_SCREENSHOTS) {
      await page.screenshot({ path: join(process.env.G2_BETA_SCREENSHOTS, name + '.png'), caret: 'hide' });
    }
    assert.deepEqual(errors, []);
  };
  const storage = async () => {
    const stores = await page.evaluate(async () => ({
      local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie,
      databases: await indexedDB.databases(), caches: await caches.keys(),
    }));
    assert.deepEqual(Object.keys(stores.local), ['ci.glasses.beta.checklist.1']);
    assert.deepEqual({ ...stores, local: {} }, { local: {}, session: {}, cookie: '', databases: [], caches: [] });
    return stores.local;
  };
  try {
    await page.clock.setFixedTime(new Date(Date.now() - 86_400_000));
    await page.goto(local);
    await lens('Keys');
    await checkpoint('01-today');
    await click('edit');
    await page.locator('input[name="item"]').first().fill('Passport');
    await click('saveList');
    await lens('Passport');
    await event({ sysEvent: { eventType: 0, eventSource: 3 } });
    await lens('1 / 3');
    // Advance a local day. Checks should reset without deleting custom labels.
    await page.clock.setFixedTime(new Date());
    await page.reload();
    await lens('Passport');
    await lens('0 / 3');
    const offline = await storage();
    assert.deepEqual(hub.calls, []);

    await click('pair', 'start');
    await button('connect').waitFor();
    await checkpoint('02-pair');
    assert.deepEqual(hub.calls, ['POST /pair/start', 'POST /pair/check', 'GET /status']);
    await click('connect', 'chats', 'new', 'kind:Models');
    await checkpoint('03-models');
    await target('Qwen');
    await send('Test a direct model');
    await visible('Qwen reply 1');
    await send('A follow-up');
    await visible('Qwen reply 2');
    assert.equal(hub.turns[1].conversationId, threadID(1));
    await click('chats', 'new', 'kind:Models');
    await target('Gemma');
    await send('A separate question');
    await visible('Gemma reply 1');
    assert.equal(hub.turns[2].conversationId, undefined);
    // The ring cannot open a mic. A real hold with no frames cannot reach speech.
    await event({ sysEvent: { eventType: 9, eventSource: 2 } });
    assert.equal(await page.evaluate(() => window.mic), undefined);
    await event({ sysEvent: { eventType: 9, eventSource: 3 } });
    await page.waitForFunction(() => window.mic?.isOpen === true);
    await event({ sysEvent: { eventType: 10, eventSource: 3 } });
    await lens('No audio');
    assert.ok(!hub.calls.includes('POST /speech'));
    await event({ sysEvent: { eventType: 9, eventSource: 3 } });
    await page.waitForFunction(() => window.mic?.isOpen === true);
    await pcm('glasses');
    await lens('Listening');
    assert.ok(!hub.calls.includes('POST /speech'));
    await event({ sysEvent: { eventType: 10, eventSource: 3 } });
    await page.waitForFunction(() => window.mic?.isOpen === false);
    await visible('Gemma reply 2');
    assert.equal(hub.turns[3].message, 'Synthetic transcript');
    assert.equal(hub.turns[3].conversationId, threadID(2));
    await click('chats', 'new', 'kind:Agents');
    await target('OpenCode');
    await send('Check workshop');
    await button('decline').waitFor();
    await checkpoint('04-review');
    await event({ sysEvent: { eventType: 3, eventSource: 2 } });
    await page.waitForFunction(() => window.exitMode === 1);
    await click('decline');
    assert.equal(hub.turns.length, 4);
    await send('Check workshop');
    await click('approve');
    await visible('OpenCode reply 1');
    assert.deepEqual(hub.turns.map(turn => turn.targetId), [targets[0].id, targets[0].id, targets[1].id, targets[1].id, targets[2].id]);
    await click('chats');
    await page.locator('button[data-do^="chat:"]').filter({ hasText: 'Test a direct model' }).waitFor();
    await checkpoint('05-chats');
    await page.locator('button[data-do^="chat:"]').filter({ hasText: 'Test a direct model' }).click();
    await visible('Qwen reply 2');
    assert.equal(await page.locator('#phone').getByText('OpenCode reply 1').count(), 0);

    await click('memory');
    await page.locator('#query').fill('parking spot');
    await click('recall', 'note:0');
    await visible(note);
    await checkpoint('06-memory');
    await click('show');
    await lens(note);
    await click('pin', 'today', 'go');
    await page.locator('#steps').fill('Walk ahead\nTurn left in 80 m');
    await click('walk');
    await lens('Walk ahead');
    await event({ textEvent: { eventType: 2 } });
    await lens('Turn left in 80 m');
    await event({ menuItemClickEvent: { itemID: 103 } });
    await lens(note);
    await event({ sysEvent: { eventType: 0, eventSource: 3 } });
    await lens('Turn left in 80 m');
    await click('today', 'recallPin');
    await lens(note);
    // Resume the earlier thread with a phone hold. Neither the pinned
    // excerpt nor any walking step belongs in the outgoing chat payload.
    await button('record').hover();
    await page.mouse.down();
    await page.waitForFunction(() => window.mic?.isOpen && window.mic.source === 'phone');
    await pcm('phone');
    await lens('Listening on phone');
    assert.equal(hub.calls.filter(call => call === 'POST /speech').length, 1);
    await page.mouse.up();
    await lens('Qwen reply 3');
    assert.deepEqual(hub.turns.at(-1), {
      targetId: targets[0].id, conversationId: threadID(1), message: 'Synthetic transcript', confirmed: false,
    });
    await event({ sysEvent: { eventType: 0, eventSource: 3 } });
    await lens('Turn left in 80 m');
    assert.deepEqual(await storage(), offline);
    // An earlier Hub request can finish while another chat is selected.
    await click('chats', 'new', 'kind:Models');
    await target('Qwen');
    const started = page.waitForRequest(req => req.url().endsWith('/chat') && req.method()==='POST');
    await send('Delayed turn');
    await started;
    await click('background', 'new', 'kind:Models');
    await target('Gemma');
    await page.locator('#message').fill('This belongs only to Gemma');
    const late = page.waitForResponse(res => res.url().endsWith('/chat') && res.request().method()==='POST');
    resumeTurn();
    await late;
    await lens('Gemma');
    assert.equal(await page.locator('#message').inputValue(), 'This belongs only to Gemma');
    assert.equal(await page.locator('.bubble').count(), 0);
    await click('chats', 'new', 'kind:Models');
    await target('Qwen');
    assert.equal(await page.locator('#message').inputValue(), '');
    await click('today', 'privacy');
    const revoke = page.waitForRequest(request => request.method() === 'DELETE' && new URL(request.url()).pathname === '/beta/v1/pair');
    await click('disconnect');
    await revoke;
    await button('pair').waitFor();
    assert.equal(hub.calls.at(-1), 'DELETE /pair');
    assert.deepEqual(await storage(), offline);
    await lens('Passport');
    await checkpoint('07-disconnected');
    await page.reload();
    await lens('Passport');
    await button('pair').waitFor();
    assert.equal(hub.calls.at(-1), 'DELETE /pair');
    assert.deepEqual(errors, []);
    console.log('G2 fixture checks passed. Offline list, pairing, models, both speech sources, agent review, Memory, walking cues, disconnect and storage isolation.');
  } catch (error) {
    console.error(errors, await page.locator('body').innerText(), hub.calls);
    throw error;
  } finally { await context.close(); }
}

async function main() {
  const work = mkdtempSync(join(tmpdir(), 'g2-beta-fixture-'));
  try {
    const dist = fixtureBuild(work);
    const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
    try { await run(browser, dist); }
    finally { await browser.close(); }
  } finally { rmSync(work, { recursive: true, force: true }); }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
