import {
  CreateStartUpPageContainer, DeviceConnectType, ImageContainerProperty,
  ImageRawDataUpdate, ImageRawDataUpdateResult, MenuContainerProperty, MenuItemProperty,
  OsEventTypeList as Event, RebuildPageContainer, StartUpPageCreateResult,
  TextContainerProperty, TextContainerUpgrade, waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { glassesInputAction, glassesMicAction } from '../glasses/InputRouting.ts';
import orbit from '../glasses/orbit.png?inline';
import ridge from './ridge.png?inline';
import { deviceMic } from './deviceMic.ts';

export type Frame = { lines: [string, string, string]; art?: string; paired?: boolean };
export type Input = 'tap' | 'prev' | 'next' | 'hold' | 'release' | 'pause' | 'resume' | 'exit'
  | 'today' | 'chats' | 'ask' | 'recall' | 'go';

const menu: ReadonlyArray<[number, string, Input]> = [
  [101, 'Today', 'today'], [105, 'Chats', 'chats'], [102, 'Ask', 'ask'],
  [103, 'Recall', 'recall'], [104, 'Go', 'go'],
];
const offline: typeof menu = [menu[0], [106, 'Pair on phone', 'ask']];
const tiles = {
  ridge: { data: ridge, x: 36, width: 144, textX: 208 },
  orbit: { data: orbit, x: 12, width: 256, textX: 288 },
};

// Conservative width estimate for the fixed-size native font. The captured
// row must fit on a single line so swipes always reach a scroll boundary.
function width(char: string) {
  if (/[ ilI.,'!:|]/u.test(char)) return 6;
  if (/[MW@%]/u.test(char)) return 19;
  return /[\u2500-\u27ff\u2e80-\uffff]/u.test(char) ? 22 : 12;
}

function fit(line: string, limit: number) {
  let pixels = 0;
  let result = '';
  for (const char of line) {
    pixels += width(char);
    if (pixels > limit) return result.trimEnd() + '...';
    result += char;
  }
  return result || ' ';
}

function layout({ lines, art, paired = true }: Frame) {
  const rows = lines.map(line => line.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Extended_Pictographic}]/gu, ' ')
    .replace(/\s+/g, ' ').trim());
  const tile = art === 'ridge' || art === 'orbit' ? tiles[art] : undefined;
  const left = tile?.textX ?? 208;
  const wide = !art || rows.some(row => [...row].reduce((n, c) => n + width(c), 0) > 556 - left);
  const x = wide ? 20 : left;
  const texts = rows.map((line, i) => ({
    containerID: i + 1, containerName: 'line' + i, xPosition: x, yPosition: 76 + i * 48,
    width: 556 - x, height: 38, content: fit(line, 516), textColor: i === 1 ? 4 : 2,
    isEventCapture: i === 1 ? 1 : 0,
  }));
  if (!wide && !tile && art) {
    texts.push({ containerID: 5, containerName: 'mark', xPosition: 36, yPosition: 124,
      width: 144, height: 38, content: art.replace(/\s*[\r\n]+\s*/g, ' '), textColor: 3, isEventCapture: 0 });
  }
  const image = !wide && tile
    ? { containerID: 4, containerName: art, xPosition: tile.x, yPosition: 94, width: tile.width, height: 96 }
    : undefined;
  return {
    key: (wide ? 'wide' : tile ? art : 'mark') + (paired ? '-connected' : '-offline'),
    actions: paired ? menu : offline,
    texts, image, data: tile?.data,
  };
}

async function bounded<T>(operation: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), ms);
    })]);
  } finally { clearTimeout(timer); }
}

export async function connectDevice(onInput: (key: Input) => void) {
  const bridge = await waitForEvenAppBridge();
  const mic = deviceMic(bridge);
  let applied: ReturnType<typeof layout> | undefined;
  let queue = Promise.resolve();
  let revision = 0;
  let overlay = false;
  let disconnected = false;
  let exited = false;
  let selection: Input | undefined;
  let requesting: Promise<void> | undefined;
  const paused = () => overlay || disconnected || exited;

  function draw(frame: Frame): Promise<void> {
    if (paused()) return Promise.resolve();
    const next = layout(frame);
    const id = ++revision;
    const stale = () => paused() || revision !== id;
    const send = queue.then(async () => {
      if (stale()) return;
      if (applied?.key === next.key) {
        try {
          const before = applied;
          for (const [i, slot] of next.texts.entries()) {
            if (stale()) return;
            if (slot.content === before.texts[i].content) continue;
            const { containerID, containerName, content, textColor } = slot;
            if (!await bounded(bridge.textContainerUpgrade(new TextContainerUpgrade({
              containerID, containerName, content, textColor,
            })), 2500)) throw new Error('G2 update failed');
            before.texts[i] = slot;
          }
          return;
        } catch { /* Repair a rejected update by rebuilding the native page. */ }
      }
      if (stale()) return;
      const page = {
        containerTotalNum: next.texts.length + (next.image ? 1 : 0),
        textObject: next.texts.map(slot => new TextContainerProperty(slot)),
        imageObject: next.image ? [new ImageContainerProperty(next.image)] : [],
        menuObject: new MenuContainerProperty({
          menuItems: next.actions.map(([itemID, itemName]) => new MenuItemProperty({ itemID, itemName })),
        }),
      };
      let created = false;
      if (!applied) {
        try {
          created = await bounded(bridge.createStartUpPageContainer(
            new CreateStartUpPageContainer(page)), 3000) === StartUpPageCreateResult.success;
        } catch { /* A restarted WebView may still own a page. */ }
      }
      applied = undefined;
      if (!created && !stale() && !await bounded(bridge.rebuildPageContainer(
        new RebuildPageContainer(page)), 3000)) throw new Error('G2 display unavailable');
      if (stale()) return;
      applied = next;
      // Native text is already actionable. The image is decorative only.
      if (next.image && next.data) {
        try {
          const imageData = Uint8Array.from(atob(next.data.split(',')[1]), c => c.charCodeAt(0));
          const result = await bounded(bridge.updateImageRawData(
            new ImageRawDataUpdate({ ...next.image, imageData })), 1500);
          if (result !== ImageRawDataUpdateResult.success) return;
        } catch { /* Preserve the text and native menu when BLE drops an image. */ }
      }
    });
    queue = send.catch(() => undefined);
    return send;
  }

  async function exit(): Promise<void> {
    if (paused()) return;
    if (requesting) return requesting;
    mic.interrupt();
    // Acknowledgment is receipt only. The OS may cancel or reject the dialog.
    const request = bounded(bridge.shutDownPageContainer(1), 3000).then(ok => {
      if (!ok && !paused()) throw new Error('Double-tap to retry exit');
    });
    requesting = request;
    try { await request; }
    finally { if (requesting === request) requesting = undefined; }
  }

  function pause() {
    revision++;
    mic.interrupt();
    onInput('pause');
  }

  const stopEvents = bridge.onEvenHubEvent(event => {
    if (exited || event.audioEvent) return;
    switch (event.sysEvent?.eventType) {
      case Event.ABNORMAL_EXIT_EVENT:
      case Event.SYSTEM_EXIT_EVENT:
        exited = true;
        applied = undefined;
        mic.interrupt();
        stopEvents();
        stopStatus();
        onInput('exit');
        return;
      case Event.FOREGROUND_ENTER_EVENT:
        if (!paused()) {
          overlay = true;
          pause();
        }
        return;
      case Event.FOREGROUND_EXIT_EVENT:
        if (overlay) {
          overlay = false;
          requesting = undefined;
          onInput('resume');
          if (selection) onInput(selection);
          selection = undefined;
        }
        return;
    }
    if (disconnected) return;
    if (event.menuItemClickEvent) {
      const action = applied?.actions.find(([id]) => id === event.menuItemClickEvent?.itemID)?.[2];
      if (overlay) selection = action;
      else if (action) onInput(action);
      return;
    }
    if (overlay) return;
    const action = glassesInputAction(event);
    if (action === 'doubleClick') {
      void exit().catch(() => undefined);
      return;
    }
    if (event.listEvent) return;
    const press = glassesMicAction(event);
    if (press === 'stop') return onInput('release');
    if (!applied) return;
    if (press === 'start') return onInput('hold');
    if (action === 'scrollUp') onInput('prev');
    if (action === 'scrollDown') onInput('next');
    // Omitted protobuf zero is only a tap with an actual temple/ring source.
    if (action === 'click' && (event.sysEvent?.eventType === Event.CLICK_EVENT ||
        event.textEvent?.eventType === Event.CLICK_EVENT || event.sysEvent?.eventSource)) onInput('tap');
  });
  const stopStatus = bridge.onDeviceStatusChanged(({ connectType }) => {
    if (exited) return;
    if (connectType === DeviceConnectType.Disconnected || connectType === DeviceConnectType.ConnectionFailed) {
      if (!disconnected) {
        disconnected = true;
        overlay = false;
        selection = requesting = applied = undefined;
        pause();
      }
    } else if (disconnected && connectType === DeviceConnectType.Connected) {
      disconnected = false;
      // The application will draw a fresh, safe frame. Never replay old content.
      onInput('resume');
    }
  });

  return {
    draw, exit,
    async startMic(source: 'glasses' | 'phone', onFirst: () => void) {
      if (paused()) throw new Error('G2 paused');
      return mic.startMic(source, onFirst);
    },
    stopMic: mic.stopMic, cancelMic: mic.cancelMic,
  };
}
