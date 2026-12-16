import '@fontsource-variable/manrope';
import '../src/ui/styles.css';
import orbit from '../src/glasses/orbit.png?inline';
import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import { GlassesRenderer } from '../src/glasses/GlassesRenderer.ts';
import { glassesInputAction, glassesMicAction } from '../src/glasses/InputRouting.ts';
import { companionMenuAction } from '../src/glasses/CompanionMenu.ts';

// This private display probe has no mic, auth store, chat client or persistence.
const get = (id: string) => document.getElementById(id)!;
const note = get('note') as HTMLTextAreaElement;
const show = get('show') as HTMLButtonElement;
const status = get('status');
const art = document.querySelector<HTMLElement>('.glasses-preview__orbit')!;
art.style.backgroundImage = `url("${orbit}")`;
get('origin').textContent = location.origin === 'null'
  ? `Opaque origin (${location.protocol})` : location.origin;

const check = get('check') as HTMLButtonElement;
check.onclick = async () => {
  check.disabled = true;
  const result = get('result');
  result.textContent = 'Checking…';
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 8000);
  try {
    const response = await fetch('https://hub.companionintel.com/api/auth/.well-known/openid-configuration', {
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: abort.signal,
    });
    const metadata = response.ok ? await response.json() : null;
    result.textContent = metadata?.authorization_endpoint && metadata?.token_endpoint
      ? 'Portal discovery reached' : `Discovery unavailable (HTTP ${response.status})`;
  } catch {
    result.textContent = 'Portal discovery blocked or unreachable';
  } finally {
    clearTimeout(timeout);
    check.disabled = false;
  }
};

async function start() {
  const bridge = await waitForEvenAppBridge();
  const display = new GlassesRenderer(bridge);
  if (!await display.init({ ready: true })) throw new Error('Display unavailable');
  status.textContent = 'Type a note here. It stays on your phone and glasses.';
  note.oninput = () => { show.disabled = !note.value.trim(); };
  show.onclick = async () => {
    const text = note.value.trim();
    if (!text) return;
    try {
      await display.displayText(text, 'Note');
      get('clear').hidden = false;
      art.hidden = true;
      get('hint').textContent = text.slice(0, 80);
      status.textContent = display.pageCount > 1 ? 'Swipe to read the next page.' : 'Sent to the display.';
    } catch {
      status.textContent = 'Could not send the note. Check your glasses.';
    }
  };
  get('clear').onclick = async () => {
    try {
      await display.resetSession();
      note.value = '';
      show.disabled = true;
      get('clear').hidden = true;
      get('hint').textContent = 'Session changed';
      status.textContent = 'Note cleared.';
    } catch {
      status.textContent = 'Could not clear the display. Check the glasses.';
    }
  };
  bridge.onEvenHubEvent(async event => {
    const item = companionMenuAction(event);
    const input = glassesInputAction(event);
    if (item || glassesMicAction(event) === 'start') {
      status.textContent = item ? `Menu selection · ${item}` : 'Hold detected. The microphone is off.';
    } else if (input === 'doubleClick') await bridge.shutDownPageContainer(1);
    else if (input === 'scrollUp') await display.prevPage();
    else if (input === 'scrollDown' || input === 'click') await display.nextPage();
  });
}
void start().catch(() => { status.textContent = 'Open in Even with the glasses connected.'; });
