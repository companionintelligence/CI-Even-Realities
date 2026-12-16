// Run with Node 22+, ImageMagick 7, the stock G2 SDK and the native simulator executable.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const here = import.meta.dirname;
const binary = resolve(process.argv[2] || '');
assert.equal(execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim(), '0.9.5');
const assets = new Map([
  ['/', ['text/html', '<!doctype html><meta charset="utf-8"><title>G2 lens test</title><script type="module" src="./demo.mjs"></script>']],
  ['/demo.mjs', ['text/javascript', readFileSync(join(here, 'demo.mjs'))]],
  ['/sdk.js', ['text/javascript', readFileSync(join(here, '../../../ci-glasses-app/node_modules/@evenrealities/even_hub_sdk/dist/index.js'))]],
  ['/ridge.png', ['image/png', readFileSync(join(here, '../prototype/ridge.png'))]],
]);
const server = createServer(({ url }, res) => {
  const item = assets.get(url);
  if (!item) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': item[0], 'Cache-Control': 'no-store' }).end(item[1]);
});
async function address(listener) {
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  return 'http://127.0.0.1:' + listener.address().port;
}
const probe = createServer();
const base = await address(probe);
const url = await address(server);
probe.close();
await once(probe, 'close');
const work = mkdtempSync(join(tmpdir(), 'lens-'));
const simulator = spawn(binary, [url + '/', '--automation-port', new URL(base).port, '--no-glow',
  '--config', join(work, 'config.json')], { cwd: work, stdio: ['ignore', 'ignore', 'inherit'] });
const closed = once(simulator, 'close');
const stop = () => simulator.kill('SIGTERM');
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

async function api(route) {
  const response = await fetch(base + '/api/' + route, {
    signal: AbortSignal.timeout(2500),
    ...(route === 'input' && { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'down' }) }),
  });
  assert(response.ok, route + ' failed');
  return response;
}

// Verify the actual framebuffer, not just the bridge acknowledgment.
function inspect(rgb, i) {
  assert.equal(rgb.length, 576 * 288 * 3);
  const boxes = [[36, i < 2 ? 94 : 124, 144, i < 2 ? 96 : 38],
    [208, 76, 348, 38], [208, 124, 348, 38], [208, 172, 348, 38]];
  const pixels = boxes.map(() => 0), peak = boxes.map(() => 0);
  for (let p = 0; p < 576 * 288; p++) {
    const g = rgb[p * 3 + 1];
    if (g < 5) continue;
    const x = p % 576, y = Math.floor(p / 576);
    const slot = boxes.findIndex(([left, top, w, h]) =>
      x >= left && x < left + w && y >= top && y < top + h);
    assert(slot >= 0, 'Frame ' + i + ' overflow at ' + x + ',' + y);
    pixels[slot]++;
    peak[slot] = Math.max(peak[slot], g);
  }
  assert(pixels.every(n => n > 30), 'Blank slot in frame ' + i + ' ' + pixels);
  assert(peak[2] > peak[1] && peak[2] > peak[3], 'Focus row is not brightest');
  console.log('frame', i, 'lit pixels', pixels, 'peak green', peak);
}

try {
  for (let n = 0; n < 60 && !await api('ping').catch(() => false); n++) await sleep(150);
  const images = [];
  let previous;
  for (let i = 0; i < 6; i++) {
    if (i) await api('input');
    const deadline = Date.now() + 9000;
    let sample;
    while (Date.now() < deadline) {
      await sleep(150);
      const { entries } = await (await api('console')).json();
      const failure = entries.find(e => e.level === 'error' || /^\[(uncaught|unhandledrejection|fetch)\]/i.test(e.message));
      if (failure) throw Error(failure.message.slice(0, 180));
      if (!entries.some(e => e.message.includes('lens-ready-' + i))) continue;
      const png = Buffer.from(await (await api('screenshot/glasses')).arrayBuffer());
      assert.equal(png.readUInt32BE(16), 576);
      assert.equal(png.readUInt32BE(20), 288);
      const rgb = execFileSync('magick', ['png:-', '-background', 'black', '-alpha', 'remove',
        '-alpha', 'off', '-depth', '8', 'rgb:-'], { input: png });
      if (rgb.equals(previous ?? Buffer.alloc(0)) || !sample?.equals(rgb)) { sample = rgb; continue; }
      inspect(rgb, i);
      previous = rgb;
      const file = join(work, i + '.png');
      execFileSync('magick', ['-size', '576x288', '-depth', '8', 'rgb:-', file], { input: rgb });
      images.push(file);
      break;
    }
    assert.equal(images.length, i + 1, 'Frame timed out ' + i);
  }
  execFileSync('magick', ['montage', ...images, '-tile', '2x3', '-geometry', '+1+1',
    '-background', '#101913', '-strip', join(here, 'frames.png')]);
} finally {
  server.close();
  server.closeAllConnections();
  stop();
  const force = setTimeout(() => simulator.kill('SIGKILL'), 2000);
  await closed;
  clearTimeout(force);
  rmSync(work, { recursive: true, force: true });
}
