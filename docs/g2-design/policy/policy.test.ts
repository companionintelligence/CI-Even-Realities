import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beginVoice, canAsk, confirmMemory, type Snapshot } from './policy.ts';

const here = ['home'];
const proof = {
  binding: 'session-1', pinned: true, noAutoSave: true, expiresAt: performance.now() + 120_000,
  processors: { chat: here, speech: here, recall: here, save: here },
};
const route: Snapshot = { binding: proof.binding, approvedHubs: here, proof };
const preview = 'a'.repeat(64);

test('require current proof and an explicit approved processor for every hop', () => {
  assert.equal(canAsk(route), true);
  assert.equal(canAsk(null), false);
  assert.equal(canAsk({ ...route, proof: undefined }), false);
  for (const patch of [
    { expiresAt: 0 }, { expiresAt: Infinity }, { binding: 'stale' },
    { pinned: false }, { noAutoSave: false }, { processors: {} },
    { processors: { chat: [] } }, { processors: { chat: ['home', 'peer'] } },
  ]) assert.equal(canAsk({ ...route, proof: { ...proof, ...patch } }), false);
  assert.equal(canAsk({ ...route, approvedHubs: ['home', 'peer'],
    proof: { ...proof, processors: { chat: ['home', 'peer'] } } }), true);
});

test('a verified model does not establish speech or Memory access', () => {
  const current = () => ({ ...route, proof: { ...proof, processors: { chat: here, speech: ['external'] } } });
  assert.equal(canAsk(current()), true);
  assert.equal(beginVoice(current, 'phone', assert.fail), null);
  assert.equal(confirmMemory(current, 'recall', preview), null);
  assert.equal(confirmMemory(current, 'save', preview), null);
});

test('recalling, sharing a selection and saving each require a one-use decision', () => {
  for (const [action, sink] of [
    ['recall', 'phone-only'], ['share', 'selected-destination'], ['save', 'memory-write'],
  ] as const) {
    const redeem = confirmMemory(() => route, action, preview)!;
    assert.equal(redeem(action, preview), sink);
    assert.equal(redeem(action, preview), null);
  }
});

test('changed text, wrong operation, owner change and timeout invalidate confirmation', t => {
  let now = 5;
  t.mock.method(performance, 'now', () => now);
  let active = route;
  const confirm = () => confirmMemory(() => active, 'save', preview)!;
  assert.equal(confirm()('save', 'b'.repeat(64)), null);
  const wrong = confirm();
  assert.equal(wrong('share', preview), null);
  assert.equal(wrong('save', preview), null);
  const stale = confirm();
  active = { ...route };
  assert.equal(stale('save', preview), null);
  const timed = confirm();
  now += 30_000;
  assert.equal(timed('save', preview), null);
});

test('allow one matching release after a confirmed microphone stop', () => {
  const voice = beginVoice(() => route, 'glasses', assert.fail)!;
  assert.equal(voice.frame('glasses', 4000), true);
  assert.equal(voice.frame('glasses', 4000), true);
  assert.equal(voice.release('glasses', true, 8000), true);
  assert.equal(voice.release('glasses', true, 8000), false);
});

test('discard exactly once on wrong source, malformed PCM, excess, interruption or stop failure', () => {
  for (const failure of ['source', 'short', 'odd', 'overflow', 'cancel', 'stop', 'changed', 'length']) {
    let discarded = 0;
    let active: Snapshot | null = route;
    const voice = beginVoice(() => active, 'phone', () => { discarded++; })!;
    voice.frame('phone', failure === 'short' ? 7998 : 8000);
    if (failure === 'source') voice.frame('glasses', 8000);
    if (failure === 'odd') voice.frame('phone', 1);
    if (failure === 'overflow') voice.frame('phone', 480000);
    if (failure === 'cancel') voice.cancel();
    if (failure === 'changed') active = null;
    const total = failure === 'short' ? 7998 : failure === 'length' ? 8002 : 8000;
    assert.equal(voice.release('phone', failure !== 'stop', total), false, failure);
    voice.cancel();
    assert.equal(discarded, 1, failure);
  }
});

test('a missing release or expiring proof stops an idle mic', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(performance, 'now', () => 0);
  for (const expiresAt of [900, 90_000]) {
    const active = { ...route, proof: { ...proof, expiresAt } };
    const stop = t.mock.fn();
    const voice = beginVoice(() => active, 'glasses', stop)!;
    t.mock.timers.tick(Math.min(expiresAt, 15_000));
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(voice.frame('glasses', 8000), false);
  }
});

test('late release fails even if a suspended WebView delayed the stop timer', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const stop = t.mock.fn();
  const voice = beginVoice(() => route, 'phone', stop)!;
  assert.equal(voice.frame('phone', 8000), true);
  now = 15_000;
  assert.equal(voice.release('phone', true, 8000), false);
  assert.equal(stop.mock.callCount(), 1);
});
