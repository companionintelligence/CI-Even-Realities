import './theme.css';
import { connectDevice, type Input, type Frame } from './device.ts';
import { Hub, LostGrant, type Note, type Summary, type Target } from './api.ts';
import { move, toggle, customize } from '../routines/state.ts';
import { View, persist } from './state.ts';
import { screen, matches } from './screens.ts';
import { short, icon } from './views.ts';

const hub = new Hub();
const el = (id: string) => document.getElementById(id) as HTMLElement;
const value = (id: string) => (el(id) as HTMLInputElement | null)?.value.trim() || '';
const phone = el('phone'),
  tabs = el('tabs'),
  feedback = el('feedback');
let s = new View();
let device: Awaited<ReturnType<typeof connectDevice>> | undefined;
let generation = 0;
let micTimer: number | undefined,
  cueTimer: number | undefined,
  toastTimer: number | undefined,
  stepTimer: number | undefined,
  expiryTimer: number | undefined;
let pointer: number | undefined;
let paused = false;
let lastPage = '';
const inbox = ['thread', 'chats', 'new', 'review', 'clearThread'];
const archive = ['memory', 'note', 'write', 'forget'];
function toast(message = '') {
  clearTimeout(toastTimer);
  feedback.textContent = message;
  feedback.hidden = !message;
  if (message) toastTimer = window.setTimeout(() => toast(), 5500);
}
function draw() {
  if (!device || paused) return;
  const frame: Frame = document.hidden ? { lines: [' ', ' ', ' '], paired: false } : s.frame();
  void device.draw(frame).catch(() => {
    s.attached = false;
    toast('Open Even and check the G2 connection.');
  });
}
function render() {
  if (s.recording) return;
  const tab = inbox.includes(s.page) ? 'chats' : archive.includes(s.page) ? 'memory' : 'today';
  phone.innerHTML =
    screen(s) +
    (s.busy.startsWith('Waiting for ')
      ? '<button class="secondary" data-do="background">Continue in Chats</button>'
      : '');
  tabs.innerHTML = ['today', 'chats', 'memory']
    .map(
      (k) =>
        '<button aria-current="' +
        (tab === k) +
        '" data-do="' +
        k +
        '">' +
        icon(k) +
        k[0].toUpperCase() +
        k.slice(1) +
        '</button>',
    )
    .join('');
  const locked = s.page === 'routes' || !!s.code || s.page === 'review';
  tabs.hidden = locked;
  for (const b of document.querySelectorAll<HTMLButtonElement>('button')) {
    const action = b.dataset.do || '';
    if (
      s.busy &&
      !['cancelPair', 'disconnect', 'background'].includes(action) &&
      !(s.busy.startsWith('Waiting for ') && ['today', 'chats', 'memory'].includes(action))
    )
      b.disabled = true;
  }
  if (s.page === 'thread') phone.scrollTop = phone.scrollHeight;
  else if (lastPage !== s.page) phone.scrollTop = 0;
  lastPage = s.page;
  draw();
}
function dismiss() {
  clearTimeout(cueTimer);
  s.cue = undefined;
  draw();
}
function show(lines: Frame['lines'], art?: string, persistent = false) {
  clearTimeout(cueTimer);
  s.cue = { lines, art };
  draw();
  if (!persistent) cueTimer = window.setTimeout(dismiss, 12000);
}
function clearWork() {
  generation++;
  hub.cancel();
  clearTimeout(micTimer);
  clearTimeout(cueTimer);
  pointer = undefined;
  s.recording = undefined;
  s.micReady = false;
  s.cue = undefined;
  s.busy = '';
  void device?.cancelMic().catch(() => toast('Check microphone access. Reopen Even.'));
}
function disconnect(message = 'Phone only') {
  clearWork();
  hub.revoke();
  clearTimeout(stepTimer);
  clearTimeout(expiryTimer);
  const { list, attached } = s;
  s = new View();
  s.list = list;
  s.attached = attached;
  render();
  toast(message);
}
function failed(err: unknown, why: string) {
  if (err instanceof LostGrant) return disconnect('Access ended. Pair again.');
  if (s.code || s.page === 'routes') return disconnect(why);
  toast(why);
  show(['Hub', short(why, 32), 'Tap to return'], '!');
}
async function run(label: string, why: string, work: (valid: () => boolean) => Promise<void>) {
  if (s.busy || s.recording) return;
  const id = ++generation;
  const valid = () => generation === id;
  s.busy = label;
  toast(label);
  render();
  try {
    await work(valid);
    if (valid() && feedback.textContent === label) toast();
  } catch (e) {
    if (valid()) failed(e, why);
  } finally {
    if (valid()) {
      s.busy = '';
      render();
    }
  }
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function pair() {
  return run(
    'Opening private link…',
    'Could not pair. Check the private network and try again.',
    async (valid) => {
      const { code, secret } = await hub.start();
      if (!valid()) return;
      if (!/^\d{8}$/.test(code) || !secret) throw new Error();
      s.code = code;
      render();
      toast();
      const until = Date.now() + 120000;
      while (valid() && Date.now() < until) {
        await delay(2000);
        if (!valid()) return;
        const grant = await hub.poll(secret);
        if (!valid()) return;
        if ('pending' in grant) continue;
        hub.use(grant);
        s.expiresAt = grant.expiresAt;
        expiryTimer = window.setTimeout(
          () => disconnect('Session ended. Pair again.'),
          grant.expiresAt - Date.now(),
        );
        const health = await hub.status();
        if (!valid()) return;
        s.health = health;
        s.code = '';
        s.page = 'routes';
        return;
      }
      if (valid()) disconnect('Code expired. Start pairing again.');
    },
  );
}
function choose(target?: Target) {
  s.target = target;
  s.thread = undefined;
  s.draft = '';
  s.review = '';
  s.browse = -1;
}
function chats() {
  s.page = 'chats';
  s.search = '';
  s.filter = 'All';
  s.browse = -1;
  if (!s.paired) return render();
  return run('Checking chats…', 'Cannot refresh chats. Results may be stale.', async (valid) => {
    const { chats } = await hub.list();
    if (valid()) s.chats = chats;
  });
}
function openChat(c: Summary, lens = false) {
  if (!c) return;
  return run('Opening chat…', 'Could not open chat.', async (valid) => {
    const { chat } = await hub.open(c.id);
    if (!valid()) return;
    if (chat.id !== c.id || chat.targetId !== c.targetId) throw new Error();
    choose(s.health?.targets.find((t) => t.id === c.targetId));
    s.thread = chat;
    s.page = 'thread';
    if (lens)
      show(
        [
          chat.targetLabel,
          chat.status === 'active' ? 'Still running' : 'Chat selected',
          s.target ? 'Hold to continue' : 'Unavailable',
        ],
        '>',
      );
  });
}
// The Bridge owns in-flight chat work. Drop only the UI callback when the
// wearer switches away, so a late answer cannot cover a different task.
function leaveTurn() {
  generation++;
  s.busy = '';
  choose();
  dismiss();
  toast('Follow this reply in Chats.');
}
function submit(text: string, approved = false) {
  const route = s.target;
  if (!text || !s.paired || !route) return;
  const previous = s.thread;
  if (previous?.status === 'active') return toast('This chat is still running.');
  if (previous && previous.targetId !== route.id) return;
  if (route.kind === 'agent' && !approved) {
    s.review = text;
    s.draft = '';
    s.page = 'review';
    render();
    return;
  }
  if (approved && (route.kind !== 'agent' || s.review !== text)) return;
  s.review = '';
  s.draft = '';
  if (approved) s.page = 'thread';
  const id = previous?.id;
  show([route.label, 'Thinking…', 'Tap to return'], 'orbit', true);
  return run('Waiting for ' + route.label + '…', 'No reply. Check Chats before retrying.', async (valid) => {
    const turn = await hub.send(route.id, id, text, approved);
    if (!valid()) return;
    if (!turn.reply || !turn.conversationId || (id && turn.conversationId !== id)) throw new Error();
    const now = Date.now();
    const current: Summary = {
      id: turn.conversationId,
      targetId: route.id,
      targetLabel: route.label,
      title: previous?.title || short(text, 44),
      updatedAt: now,
      status: 'complete',
    };
    s.thread = {
      ...current,
      messages: [
        ...(previous?.messages || []),
        { role: 'user', content: text, timestamp: now },
        { role: 'assistant', content: turn.reply, timestamp: now },
      ],
    };
    s.chats = [current, ...s.chats.filter((c) => c.id !== current.id)];
    if (s.page !== 'today' && s.page !== 'go') s.page = 'thread';
    toast(short(turn.reply, 84));
    show([
      route.label,
      short(turn.reply.replace(/\s+/g, ' '), 36),
      turn.reply.length > 36 ? 'More in Chats' : 'Tap to return',
    ]);
  });
}
function display(n: Note) {
  if (!n) return;
  show(
    [short(n.source || 'Memory', 22), short(n.text, 34), n.when ? short(n.when, 22) : 'Tap to return'],
    '*',
  );
  toast('Shown for up to 12 seconds.');
}
function saveList() {
  s.reviewing = false;
  if (!persist(s.list)) toast('Changes last until you close the app. Phone storage is unavailable.');
  render();
}
function stopWalk() {
  clearTimeout(stepTimer);
  s.validUntil = 0;
  s.steps = [];
  s.step = 0;
  s.page = 'today';
  render();
}
function step(by: number) {
  if (!s.walking) return;
  s.step = Math.max(0, Math.min(s.steps.length - 1, s.step + by));
  render();
}
function record(from: 'phone' | 'glasses') {
  if (s.busy || s.review || s.recording || paused || document.hidden) return;
  if (s.browse >= 0) return toast('Resume a chat before asking.');
  if (s.thread?.status === 'active') return toast('This chat is still running.');
  if (!s.voice || !device) {
    show(
      [
        'Ask',
        !s.paired
          ? 'Pair on phone'
          : !s.target
            ? 'Choose a chat'
            : !device
              ? 'Open in Even'
              : 'Speech unavailable',
        'Tap to return',
      ],
      '!',
    );
    return toast(!s.paired ? 'Pair your Hub to ask.' : 'Check Even, speech and your chat destination.');
  }
  dismiss();
  s.browse = -1;
  const id = ++generation;
  s.recording = from;
  s.micReady = false;
  draw();
  toast('Opening microphone…');
  micTimer = window.setTimeout(() => {
    if (id !== generation) return;
    clearWork();
    render();
    toast('15 second limit. Audio discarded.');
    show(['Mic off', 'Time limit', 'Nothing sent']);
  }, 15000);
  void device
    .startMic(from, () => {
      if (id !== generation || s.recording !== from) return;
      s.micReady = true;
      draw();
      toast('Listening · Release to ' + (s.target?.kind === 'agent' ? 'review' : 'send'));
      document.querySelector('.ask')?.classList.add('speaking');
    })
    .catch(() => {
      if (id !== generation) return;
      clearWork();
      render();
      toast('Check microphone access in Even.');
      show(['Mic off', 'Check Even access', 'Tap to return']);
    });
}
async function release(from: 'phone' | 'glasses') {
  if (!device || s.recording !== from) return;
  const id = ++generation;
  s.recording = undefined;
  pointer = undefined;
  clearTimeout(micTimer);
  s.busy = 'Closing mic';
  render();
  let audio: Blob | null;
  try {
    audio = await device.stopMic();
  } catch {
    if (id !== generation) return;
    clearWork();
    render();
    toast('Mic stop failed. Reopen Even.');
    show(['Check mic', 'Reopen Even', 'Nothing sent']);
    return;
  }
  if (id !== generation) return;
  s.busy = '';
  if (!audio?.size || !s.micReady) {
    render();
    toast('No audio. Try again.');
    show(['Mic off', 'No audio', 'Try again']);
    return;
  }
  s.micReady = false;
  show([s.speech, 'Transcribing…', 'Tap to cancel'], 'orbit', true);
  let transcript = '';
  await run('Transcribing…', 'Transcription failed. Try again.', async (valid) => {
    const { text } = await hub.speech(audio);
    if (!valid()) return;
    transcript = text.trim();
    if (!transcript) throw new Error();
  });
  if (generation !== id + 1 || !transcript) return;
  dismiss();
  submit(transcript);
}

function act(action: string) {
  const [k, arg] = action.split(':');
  const i = Number(arg);
  if (k === 'disconnect' || k === 'cancelPair') return disconnect();
  if (s.busy.startsWith('Waiting for ') && ['today', 'chats', 'memory', 'background'].includes(k)) {
    leaveTurn();
    if (k === 'background') return chats();
  }
  if (s.recording || s.busy) return;
  if (s.review && k !== 'approve' && k !== 'decline') return;
  if (
    !s.paired &&
    ![
      'pair',
      'privacy',
      'start',
      'connect',
      'edit',
      'today',
      'chats',
      'memory',
      'saveList',
      'add',
      'check',
    ].includes(k)
  )
    return;
  toast();
  dismiss();
  switch (k) {
    case 'start':
      return pair();
    case 'connect':
      if (!s.health || !s.expiresAt) return;
      s.paired = true;
      s.page = 'today';
      choose(
        s.health.targets.find((t) => t.id === 'local-llm/qwen4:35b-a3b') ||
          s.health.targets.find((t) => t.kind === 'model'),
      );
      break;
    case 'refresh':
      return run('Refreshing…', 'Could not refresh destinations.', async (valid) => {
        const h = await hub.status();
        if (!valid()) return;
        s.health = h;
        if (s.target && !h.targets.some((t) => t.id === s.target?.id && t.kind === s.target.kind)) choose();
        toast('Destinations updated.');
      });
    case 'check':
      s.tick();
      s.list = toggle(s.list, i);
      return saveList();
    case 'add': {
      const count = el('items').children.length;
      if (count >= 8) return toast('Eight items maximum.');
      const label = document.createElement('label');
      label.innerHTML = 'Item ' + (count + 1) + '<input name="item" maxlength="24">';
      el('items').append(label);
      label.querySelector('input')?.focus();
      return;
    }
    case 'saveList': {
      const labels = Array.from(document.querySelectorAll<HTMLInputElement>('[name=item]'), (e) =>
        e.value.trim(),
      ).filter(Boolean);
      const list = customize(s.list, labels);
      if (!labels.length || list.items.length !== labels.length)
        return toast('Use at least one item and distinct names.');
      s.list = list;
      s.page = 'today';
      return saveList();
    }
    case 'chats':
    case 'reload':
      return chats();
    case 'new':
      s.page = 'new';
      s.kind = 'Models';
      s.search = '';
      break;
    case 'kind':
      s.kind = arg;
      s.search = '';
      break;
    case 'filter':
      s.filter = arg;
      break;
    case 'target': {
      const t = s.health?.targets[i];
      if (!t) return;
      choose(t);
      s.page = 'thread';
      show(
        [
          t.kind === 'agent' ? 'Review on phone' : 'Hub pool',
          t.label,
          s.voice ? 'Hold to ask' : 'Type on phone',
        ],
        '>',
      );
      break;
    }
    case 'chat':
      return openChat(s.chats[i]);
    case 'send':
      return submit(value('message'));
    case 'approve':
      return submit(s.review, true);
    case 'decline':
      s.review = '';
      s.page = 'thread';
      break;
    case 'remove': {
      const id = s.thread?.id;
      if (!id) return;
      return run('Clearing…', 'Unable to clear this chat.', async (valid) => {
        await hub.remove(id);
        if (!valid()) return;
        choose(s.target);
        s.chats = s.chats.filter((c) => c.id !== id);
        s.page = 'chats';
      });
    }
    case 'recall': {
      const query = value('query');
      if (!query || !s.health?.memory.recall) return;
      s.query = query;
      s.notes = [];
      s.note = undefined;
      return run('Searching Memory…', 'Could not search Memory.', async (valid) => {
        const { items } = await hub.recall(query);
        if (!valid()) return;
        s.notes = items;
        if (!items.length) toast('No matches in Memory.');
      });
    }
    case 'note':
      s.note = s.notes[i];
      s.page = 'note';
      break;
    case 'pin':
      s.pin = s.note;
      s.page = 'memory';
      toast('Pinned until you disconnect or exit.');
      break;
    case 'unpin':
      s.pin = undefined;
      break;
    case 'show':
      if (s.note) display(s.note);
      return;
    case 'recallPin':
      if (s.pin) display(s.pin);
      return;
    case 'write':
    case 'scan':
    case 'excerpt':
      if (!s.health?.memory.save) return;
      s.excerpt = k === 'excerpt' ? s.thread?.messages[i]?.content.slice(0, 1800) || '' : '';
      s.page = 'write';
      break;
    case 'save': {
      const text = value('excerpt');
      if (!text || !s.health?.memory.save) return;
      return run('Saving…', 'No receipt. Check Memory before retrying.', async (valid) => {
        const { id } = await hub.save(text);
        if (!valid()) return;
        if (!id) throw new Error();
        s.excerpt = '';
        s.note = { id, text, source: 'Companion' };
        s.notes.unshift(s.note);
        s.page = 'note';
        toast('Saved to Memory.');
      });
    }
    case 'confirmForget': {
      const id = s.note?.id;
      if (!id || !s.health?.memory.forget) return;
      return run('Forgetting…', 'Could not confirm removal.', async (valid) => {
        const { ok } = await hub.forget(id);
        if (!valid()) return;
        if (!ok) throw new Error();
        s.notes = s.notes.filter((n) => n.id !== id);
        if (s.pin?.id === id) s.pin = undefined;
        s.note = undefined;
        s.page = 'memory';
        toast('Removed from Memory.');
      });
    }
    case 'walk': {
      const steps = value('steps')
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean);
      if (!steps.length || steps.length > 8 || steps.some((v) => v.length > 30))
        return toast('Use 1–8 steps of up to 30 characters each.');
      s.steps = steps;
      s.step = 0;
      s.validUntil = Date.now() + 300000;
      clearTimeout(stepTimer);
      stepTimer = window.setTimeout(() => {
        s.steps = [];
        s.validUntil = 0;
        if (s.recording || s.busy) {
          draw();
          return;
        }
        show(['Walking cues', 'Check phone', 'Steps expired'], '!');
        if (s.page === 'go' || s.page === 'today') render();
      }, 300000);
      break;
    }
    case 'previous':
      return step(-1);
    case 'nextStep':
      return step(1);
    case 'stop':
      return stopWalk();
    case 'today':
      s.browse = -1;
      s.page = 'today';
      break;
    case 'memory':
    case 'thread':
    case 'clearThread':
    case 'forget':
    case 'go':
    case 'edit':
    case 'privacy':
    case 'pair':
      s.page = k;
      break;
    default:
      return;
  }
  render();
}
function interrupt() {
  clearWork();
  s.browse = -1;
  if (s.code || s.page === 'routes') return disconnect();
  toast();
  render();
}
function input(k: Input) {
  if (k === 'exit') return disconnect();
  if (k === 'pause') {
    paused = true;
    return interrupt();
  }
  if (k === 'resume') {
    paused = false;
    draw();
    return;
  }
  if (document.hidden || paused) return;
  if (k === 'hold') return record('glasses');
  if (k === 'release') return void release('glasses');
  if (s.busy.startsWith('Waiting for ') && (k === 'tap' || k === 'chats')) {
    leaveTurn();
    if (k === 'tap') {
      s.page = 'today';
      render();
      return;
    }
  }
  if (s.busy || s.recording) {
    if (k === 'tap' && (s.recording || s.cue)) {
      clearWork();
      render();
      toast('Stopped waiting. An in-flight request may finish.');
    }
    return;
  }
  if (s.review || s.code || s.page === 'routes') return;
  if (k === 'tap' && s.cue) return dismiss();
  if (k === 'today') {
    s.browse = -1;
    dismiss();
    return stopWalk();
  }
  if (k === 'ask') {
    if (!s.paired) {
      s.page = 'pair';
      render();
    }
    return show(
      [s.speech, !s.paired ? 'Pair on phone' : s.destination, s.voice ? 'Hold to ask' : 'Open on phone'],
      'orbit',
    );
  }
  if (k === 'recall') {
    if (s.pin) return display(s.pin);
    s.page = 'memory';
    render();
    return show(['Memory', 'Choose on phone', 'Tap to return'], '*');
  }
  if (k === 'chats') {
    dismiss();
    void run('Opening chats…', 'Cannot refresh chats.', async (valid) => {
      const { chats } = await hub.list();
      if (!valid()) return;
      s.chats = chats;
      if (chats.length) s.browse = 0;
      else show(['Chats', 'Start on phone', 'Tap to return'], '+');
    });
    return;
  }
  if (k === 'go') {
    dismiss();
    s.page = 'go';
    s.browse = -1;
    render();
    if (!s.walking) show(['Walking cues', 'Add steps on phone', 'Tap to return'], '>');
    return;
  }
  if (s.cue) return;
  const by = k === 'prev' ? -1 : 1;
  if (s.browse >= 0 && s.chats.length) {
    if (k === 'tap') return void openChat(s.chats[s.browse], true);
    s.browse = (s.browse + by + s.chats.length) % s.chats.length;
    draw();
    return;
  }
  if (s.walking) return k === 'tap' ? stopWalk() : step(by);
  s.tick();
  if (k === 'tap' && s.complete && !s.reviewing) {
    s.reviewing = true;
    draw();
    return;
  }
  s.list = k === 'tap' ? toggle(s.list) : move(s.list, by);
  if (k !== 'tap' && s.complete) {
    s.reviewing = true;
    persist(s.list);
    render();
    return;
  }
  saveList();
}
document.addEventListener('input', (e) => {
  const target = e.target as HTMLInputElement;
  switch (target.id) {
    case 'search':
      s.search = target.value;
      el('matches').innerHTML = matches(s);
      break;
    case 'message':
      s.draft = target.value;
      break;
    case 'query':
      s.query = target.value;
      break;
    case 'excerpt':
      s.excerpt = target.value;
      break;
  }
});
const action = (e: Event) => (e.target as Element)?.closest<HTMLButtonElement>('button[data-do]')?.dataset.do;
document.addEventListener('click', (e) => {
  const a = action(e);
  if (a && a !== 'record') void act(a);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    const id = (e.target as HTMLElement).id;
    if (id === 'message' || id === 'query') {
      e.preventDefault();
      void act(id === 'message' ? 'send' : 'recall');
    }
  }
});
document.addEventListener('pointerdown', (e) => {
  if (action(e) !== 'record' || pointer !== undefined || e.button !== 0) return;
  e.preventDefault();
  (e.target as Element).setPointerCapture(e.pointerId);
  record('phone');
  if (s.recording === 'phone') pointer = e.pointerId;
});
document.addEventListener('pointerup', (e) => {
  if (e.pointerId === pointer) void release('phone');
});
for (const event of ['pointercancel', 'lostpointercapture'] as const) {
  document.addEventListener(event, (e) => {
    if ((e as PointerEvent).pointerId === pointer) interrupt();
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    interrupt();
    return;
  }
  if (s.expiresAt && s.expiresAt <= Date.now()) return disconnect();
  s.tick();
  render();
});
window.addEventListener('pagehide', () => disconnect());
window.addEventListener('blur', () => {
  if (s.recording) interrupt();
});
setInterval(() => {
  if (!s.recording && !s.busy && s.tick()) render();
}, 20000);
render();
void connectDevice(input)
  .then((d) => {
    device = d;
    s.attached = true;
    draw();
  })
  .catch(() => toast('G2 unavailable. You can still use the phone.'));

// Reconcile only visible running jobs. A response may not move an active
// cursor, change the selected chat or put a background reply on the lenses.
let checking = false;
setInterval(async () => {
  if (checking || document.hidden || paused || !s.paired || s.busy || s.recording || s.browse >= 0) return;
  const same = generation;
  const view = s.page;
  const id = s.thread?.id;
  const current = () => same === generation && view === s.page && id === s.thread?.id;
  try {
    checking = true;
    if (view === 'chats' && s.chats.some((c) => c.status === 'active')) {
      const list = await hub.list();
      if (current()) {
        s.chats = list.chats;
        el('matches').innerHTML = matches(s);
      }
    } else if (view === 'thread' && id && s.thread?.status === 'active') {
      const { chat } = await hub.open(id);
      if (current() && chat.id === id && chat.targetId === s.target?.id && chat.status !== 'active') {
        s.thread = chat;
        render();
      }
    }
  } catch (e) {
    if (current() && e instanceof LostGrant) disconnect('Access ended. Pair again.');
  } finally {
    checking = false;
  }
}, 5000);
