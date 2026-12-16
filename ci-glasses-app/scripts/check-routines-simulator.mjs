// Run from ci-glasses-app after building routines/dist. Needs ImageMagick 7.
// node scripts/check-routines-simulator.mjs <output-directory> <native-simulator-binary>
// Use the native @evenrealities/sim-<platform>-<arch>/bin/evenhub-simulator
// from @evenrealities/evenhub-simulator@0.9.5 so cleanup targets only this run.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [, , output, binary] = process.argv;
assert(output && binary, 'Pass the output directory and native simulator executable.');
const simulator = resolve(binary);
assert.equal(execFileSync(simulator, ['--version'], { encoding: 'utf8' }).trim(), '0.9.5');
execFileSync('magick', ['-version']);

const root = resolve(import.meta.dirname, '../routines/dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };
const assets = new Map();
for (const path of readdirSync(root, { recursive: true })) {
  if (types[extname(path)]) assets.set('/' + path, readFileSync(join(root, path)));
}
assert(assets.has('/index.html'), 'Build the offline app before capturing.');
const web = createServer((req, res) => {
  const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  if (!assets.has(path)) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': types[extname(path)], 'Cache-Control': 'no-store' });
  res.end(assets.get(path));
});
async function port(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
const probe = createServer();
const apiPort = await port(probe);
const url = 'http://127.0.0.1:' + await port(web) + '/';
probe.close();
await once(probe, 'close');

const work = mkdtempSync(join(tmpdir(), 'routines-sim-'));
const child = spawn(simulator, [url, '--automation-port', String(apiPort), '--no-glow',
  '--config', join(work, 'config.json')], { cwd: work, stdio: ['ignore', 'ignore', 'inherit'] });
const closed = once(child, 'close');
const stop = () => child.kill('SIGTERM');
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

async function api(path, action) {
  const response = await fetch('http://127.0.0.1:' + apiPort + '/api/' + path, {
    signal: AbortSignal.timeout(2500),
    ...(action && { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }) }),
  });
  assert(response.ok, path + ' HTTP ' + response.status);
  return response;
}

// Even exports a transparent framebuffer. Composite onto black without
// scaling or changing the display content. Keep the raw PNGs for comparison.
function convert(png, format) {
  return execFileSync('magick', ['png:-', '-background', 'black', '-alpha', 'remove',
    '-alpha', 'off', '-depth', '8', format], { input: png });
}
// Match the six text slots of routineView. The standard departure list fills all six.
const boxes = [[16, 18, 260], [332, 18, 228], [16, 76, 544], [16, 118, 544], [16, 160, 544], [16, 230, 544]];
function inspect(rgb) {
  assert.equal(rgb.length, 576 * 288 * 3);
  const counts = boxes.map(() => 0);
  const brightness = boxes.map(() => 0);
  for (let pixel = 0; pixel < 576 * 288; pixel++) {
    const green = rgb[pixel * 3 + 1];
    if (green < 5) continue;
    const x = pixel % 576, y = Math.floor(pixel / 576);
    const slot = boxes.findIndex(([left, top, width]) =>
      x >= left && x < left + width && y >= top && y < top + 36);
    assert(slot >= 0, 'Unexpected pixel outside the six text slots at ' + x + ',' + y);
    counts[slot]++;
    brightness[slot] = Math.max(brightness[slot], green);
  }
  if (counts.some(n => n < 30)) return;
  // Each checkbox has a dark center until checked. Only the active row is at full brightness.
  const checks = boxes.slice(2, 5).map(([x, y]) =>
    rgb[3 * (576 * (y + 14) + x + 9) + 1] > 5 ? '1' : '0').join('');
  const focus = brightness.slice(2, 5).map(b => b === 255);
  if (focus.filter(Boolean).length === 1) return { checks, selected: focus.indexOf(true) };
}

const shots = new Map();
async function capture(name, checks, selected, action) {
  if (action) await api('input', action);
  const deadline = Date.now() + 12_000;
  let prior;
  while (Date.now() < deadline) {
    assert(child.exitCode === null && !child.signalCode, 'Simulator closed');
    await delay(180);
    const png = Buffer.from(await (await api('screenshot/glasses')).arrayBuffer());
    assert.equal(png.readUInt32BE(16), 576);
    assert.equal(png.readUInt32BE(20), 288);
    const rgb = convert(png, 'rgb:-');
    const view = inspect(rgb);
    if (view?.checks !== checks || view.selected !== selected) {
      prior = undefined;
      continue;
    }
    if (prior?.equals(rgb)) {
      shots.set(name, png);
      console.log(name, '576x288', checks, 'focus', selected);
      return rgb;
    }
    prior = rgb;
  }
  throw Error(name + ' never reached a complete, stable, changed frame');
}

try {
  for (let i = 0; i < 60; i++) {
    if (await api('ping').catch(() => null)) break;
    assert(child.exitCode === null && !child.signalCode, 'Simulator exited during startup');
    await delay(200);
  }
  await capture('01-ready', '000', 0);
  await capture('02-keys', '100', 1, 'click');
  await capture('03-wallet', '110', 2, 'click');
  await capture('04-complete', '111', 2, 'click');
  const selected = await capture('05-swipe', '111', 1, 'up');
  await capture('06-undo', '101', 1, 'click');
  const restored = await capture('07-redo', '111', 1, 'click');
  assert(restored.equals(selected), 'Checking Wallet again should restore the swiped frame.');
  const { entries } = await (await api('console')).json();
  assert(entries.length, 'Expected simulator console output');
  const failures = entries.filter(({ level, message }) =>
    level === 'error' || /^\[(?:uncaught|unhandledrejection|fetch)\]/i.test(message));
  if (failures.length) throw new Error('Simulator reported ' + failures[0].message.slice(0, 220));
  console.log(entries.length, 'console entries, no errors or failed fetches');
  mkdirSync(join(output, 'raw'), { recursive: true });
  for (const [name, png] of shots) {
    writeFileSync(join(output, 'raw', name + '.png'), png);
    writeFileSync(join(output, name + '.png'), convert(png, 'png24:-'));
  }
} finally {
  web.close();
  web.closeAllConnections();
  stop();
  const force = setTimeout(() => child.kill('SIGKILL'), 2000);
  await closed;
  clearTimeout(force);
  rmSync(work, { recursive: true, force: true });
}
