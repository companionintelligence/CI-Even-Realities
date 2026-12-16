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
const clear = get('clear') as HTMLButtonElement;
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
  let busy = true;
  let canPage = false;
  function updateControls() {
    note.readOnly = busy;
    show.disabled = busy || !note.value.trim();
    clear.disabled = busy;
  }
  async function write(action: () => Promise<void>, failed: string) {
    if (busy) return;
    busy = true;
    updateControls();
    try {
      await action();
    } catch {
      status.textContent = failed;
    } finally {
      busy = false;
      updateControls();
    }
  }
  bridge.onEvenHubEvent(async event => {
    const item = companionMenuAction(event);
    const input = glassesInputAction(event);
    if (item || glassesMicAction(event) === 'start') {
      status.textContent = item ? `Menu selection · ${item}` : 'Hold detected. The microphone is off.';
    } else if (input === 'doubleClick') {
      await bridge.shutDownPageContainer(1).catch(() => { status.textContent = 'Could not close the display.'; });
    } else if (canPage && input) {
      await write(() => input === 'scrollUp' ? display.prevPage() : display.nextPage(), 'Could not turn the page.');
    }
  });
  if (!await display.init({ ready: true, preview: true })) throw new Error('Display unavailable');
  art.hidden = !display.readyImageShown;
  status.textContent = art.hidden ? 'Text only. Type a note to try the display.' : 'Your note stays on your phone and glasses.';
  busy = false;
  note.oninput = updateControls;
  updateControls();
  show.onclick = async () => {
    const text = note.value.trim();
    if (!text) return;
    await write(async () => {
      canPage = false;
      clear.hidden = false;
      art.hidden = true;
      get('hint').textContent = '';
      await display.displayText(text, 'Note');
      canPage = display.pageCount > 1;
      get('hint').textContent = text.slice(0, 80);
      status.textContent = canPage ? 'Swipe to read the next page.' : 'Even accepted the note.';
    }, 'Could not confirm delivery. Check the glasses or clear the note.');
  };
  clear.onclick = async () => {
    await write(async () => {
      canPage = false;
      note.value = '';
      get('hint').textContent = '';
      await display.resetSession();
      clear.hidden = true;
      get('hint').textContent = 'Session changed';
      status.textContent = 'Note cleared.';
    }, 'Note removed from the phone. Tap Clear again to retry the glasses.');
  };
}
void start().catch(() => { status.textContent = 'Open in Even with the glasses connected.'; });
