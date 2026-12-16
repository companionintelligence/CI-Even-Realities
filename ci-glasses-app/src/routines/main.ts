import './style.css';
import { version } from '../../routines/app.json';
import { connectGlasses, type RoutineAction } from './glasses';
import { customize, decode, encode, MAX_ITEMS, MAX_LABEL, move, rollDay, STORAGE_KEY, toggle, type Routine } from './state';

function el(id: string) {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element ' + id);
  return element;
}

const editor = el('editor');
const list = el('list');
const fields = el('labels');
const inputs = () => Array.from(fields.querySelectorAll('input'));
const date = new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short' });
el('version').textContent = 'CI Companion · ' + version;

// The phone can render before the Even host arrives. Browser storage keeps an
// immediate copy and Even's app-scoped storage survives WebView origin changes.
function readPhone(): string | null {
  try { return window.localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

let routine = decode(readPhone());
let device: Awaited<ReturnType<typeof connectGlasses>> | undefined;
let saving = Promise.resolve();
let paused = false;
let closed = false;
let revision = 0;
let saveWarning = '';
let screenWarning = '';
function status() {
  el('warning').textContent = [saveWarning, screenWarning].filter(Boolean).join(' ');
}

function save() {
  const data = encode(routine);
  let cached = false;
  try {
    window.localStorage.setItem(STORAGE_KEY, data);
    cached = true;
  } catch { /* The Even host may still persist the list. */ }
  const host = device;
  const current = ++revision;
  const error = 'Unable to save. Keep this screen open and try again.';
  saveWarning = cached || host ? '' : error;
  status();
  if (!host) return;
  // Serialize writes so older taps can never roll back a later check.
  saving = saving.then(async () => {
    if (current !== revision) return;
    try {
      await host.write(STORAGE_KEY, data);
      saveWarning = '';
    } catch {
      if (current === revision) saveWarning = cached ? 'Saved in this phone view only.' : error;
    }
    status();
  });
}

function display() {
  if (!device || paused || closed) return;
  const frame = routine;
  void device.render(frame).then(() => {
    if (frame === routine) { screenWarning = ''; status(); }
  }, () => {
    if (frame === routine) {
      screenWarning = 'Check the G2 connection, then tap an item to retry.';
      status();
    }
  });
}

function present() {
  const count = routine.items.filter(item => item.done).length;
  const total = routine.items.length;
  const complete = count === total;
  el('date').textContent = date.format(new Date());
  el('title').textContent = complete ? 'All set' : 'Heading out';
  el('progress').textContent = complete ? 'Everything’s packed.' : count + ' of ' + total + ' packed';
  el('arc').setAttribute('stroke-dashoffset', String(100 - count * 100 / total));
  el('needle').setAttribute('d', complete ? 'M32 50l12 12 24-25' : 'M36 64 64 36M41 36h23v23');

  // Reuse focused buttons and put user-supplied labels in text nodes only.
  while (list.children.length > total) list.lastElementChild?.remove();
  routine.items.forEach((item, index) => {
    let button = list.children[index];
    if (!button) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'item';
      row.setAttribute('role', 'checkbox');
      row.innerHTML = '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" stroke-width="1.7"/><path d="M8 14l4 4 8-9" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg><span></span>';
      row.onclick = () => apply(r => toggle(r, index));
      button = list.appendChild(row);
    }
    button.setAttribute('aria-checked', String(item.done));
    button.setAttribute('aria-current', String(index === routine.selected));
    const label = button.lastElementChild;
    if (label && label.textContent !== item.label) label.textContent = item.label;
  });
  display();
}

function apply(update: (r: Routine) => Routine) {
  if (closed) return;
  const next = update(rollDay(routine));
  if (next === routine) return;
  routine = next;
  save();
  present();
}

function configure(editing: boolean) {
  editor.hidden = !editing;
  el('today').hidden = editing;
  el('edit').hidden = editing;
  fields.replaceChildren();
  el('invalid').textContent = '';
  if (editing) {
    routine.items.forEach(item => addField(item.label));
    inputs()[0]?.focus();
  } else el('edit').focus();
}
function updateFields() {
  el('add').hidden = inputs().length >= MAX_ITEMS;
  inputs().forEach((input, i) => {
    input.setAttribute('aria-label', 'Item ' + (i + 1));
    const remove = input.nextElementSibling;
    if (remove instanceof HTMLButtonElement) {
      remove.setAttribute('aria-label', 'Remove item ' + (i + 1));
      remove.hidden = inputs().length === 1;
    }
  });
  el('invalid').textContent = '';
}
function addField(label: string) {
  if (inputs().length >= MAX_ITEMS) return;
  const field = document.createElement('div');
  field.className = 'field';
  const input = document.createElement('input');
  input.type = 'text';
  input.value = label;
  input.placeholder = 'Item name';
  input.maxLength = MAX_LABEL;
  input.autocomplete = 'off';
  input.oninput = () => { el('invalid').textContent = ''; };
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '×';
  remove.onclick = () => {
    field.remove();
    updateFields();
    el('add').focus();
  };
  field.append(input, remove);
  fields.append(field);
  updateFields();
}

el('edit').onclick = () => configure(true);
el('cancel').onclick = () => configure(false);
el('add').onclick = () => {
  addField('');
  const rows = inputs();
  rows[rows.length - 1]?.focus();
};
editor.onsubmit = event => {
  event.preventDefault();
  const labels = inputs().map(input => input.value.trim().replace(/\s+/gu, ' ').normalize('NFC'));
  if (labels.some(label => !label)) {
    el('invalid').textContent = 'Name each item or remove the empty row.';
  } else if (labels.some(label => /[^\x20-\x7e\u00c0-\u024f\u0370-\u052f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]/u.test(label))) {
    el('invalid').textContent = 'Use plain text that the glasses can display. Remove emoji and special symbols.';
  } else if (new Set(labels.map(label => label.toLowerCase())).size !== labels.length) {
    el('invalid').textContent = 'Give each item a different name.';
  } else {
    apply(r => customize(r, labels));
    configure(false);
  }
};

function tick() { apply(r => r); }
function resetExitHint() {
  el('exit').textContent = 'Double-tap to exit';
}

function action(input: RoutineAction) {
  if (input === 'exit') {
    closed = true;
    window.clearInterval(clock);
    device?.dispose();
    return;
  }
  if (input === 'pause') { paused = true; return; }
  resetExitHint();
  if (input === 'resume') {
    paused = false;
    tick();
    display();
    return;
  }
  if (!paused) apply(r => input === 'toggle' ? toggle(r) : move(r, input === 'next' ? 1 : -1));
}

async function start() {
  const host = await connectGlasses(action, state => {
    // An SDK acknowledgment alone cannot tell us whether the wearer saw
    // the system dialog. Keep the feedback local and avoid claiming exit.
    el('exit').textContent = {
      requested: 'Requesting the G2 exit dialog…',
      accepted: 'Exit requested on G2',
      failed: 'Exit unavailable. Double-tap G2 to retry.',
      dismissed: 'Double-tap to exit',
    }[state];
  });
  if (closed) { host.dispose(); return; }
  // Never replace user input with an older snapshot from a slow SDK read.
  const reading = host.read(STORAGE_KEY).catch(() => null);
  const stored = await Promise.race([reading, new Promise<null>(resolve => setTimeout(() => resolve(null), 1300))]);
  if (closed) { host.dispose(); return; }
  device = host;
  if (stored && !readPhone() && revision === 0 && editor.hidden) {
    routine = decode(stored);
    try { window.localStorage.setItem(STORAGE_KEY, encode(routine)); } catch { /* Even owns the saved copy. */ }
  } else if (revision > 0) save();
  present();
}

present();
const clock = window.setInterval(tick, 30_000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { tick(); display(); }
});
window.addEventListener('pageshow', tick);
window.addEventListener('pagehide', event => {
  if (!event.persisted) action('exit');
});
void start().catch(() => {
  screenWarning = 'Open in Even with your glasses connected to use G2 controls.';
  status();
});
