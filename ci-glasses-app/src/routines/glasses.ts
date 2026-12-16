import {
  CreateStartUpPageContainer,
  DeviceConnectType,
  OsEventTypeList as Event,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { glassesInputAction } from '../glasses/InputRouting.ts';
import type { Routine } from './state.ts';

export type RoutineAction = 'next' | 'prev' | 'toggle' | 'resume' | 'pause' | 'exit';
export type ExitStatus = 'requested' | 'accepted' | 'failed' | 'dismissed';

// Native G2 drops emoji and check marks. Keep the original phone label intact.
function lensLabel(input: string, index: number): string {
  const text = input.normalize('NFC').replace(/[^\x20-\x7e\u00c0-\u024f\u0370-\u052f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
  return text || `Item ${index + 1}`;
}

/** Stable native text slots allow small brightness/content changes without a page flash. */
export function routineView({ items, selected }: Routine) {
  const done = items.filter(item => item.done).length;
  const first = Math.max(0, Math.min(selected - 1, items.length - 3));
  const slot = (id: number, name: string, x: number, y: number, width: number, content: string, textColor: number) => ({
    containerID: id, containerName: name, xPosition: x, yPosition: y, width, height: 36,
    content, textColor, isEventCapture: id === 1 ? 1 : 0,
  });

  // Capture on a short, non-scrolling heading so every swipe reaches a text boundary.
  return [
    slot(1, 'heading', 16, 18, 260, done === items.length ? 'All set' : 'Heading out', 4),
    slot(2, 'progress', 332, 18, 228,
      '━'.repeat(done) + '─'.repeat(items.length - done) + `    ${done}/${items.length}`, 3),
    ...[0, 1, 2].map(row => {
      const index = first + row;
      const item = items[index];
      const active = index === selected;
      // 24 full-width characters (480 px), 2 symbols and 4 spaces fit in 544 px.
      const line = item
        ? `${item.done ? '■' : '□'}  ${lensLabel(item.label, index)}${active ? '  ◀' : ''}`
        : ' ';
      return slot(3 + row, `item-${row}`, 16, 76 + 42 * row, 544, line, active ? 4 : item?.done ? 1 : 2);
    }),
    slot(6, 'gesture', 16, 230, 544,
      `Swipe to move   ·   Tap to ${items[selected].done ? 'undo' : 'check'}`, 2),
  ];
}

export async function connectGlasses(
  onAction: (action: RoutineAction) => void,
  onExitStatus?: (status: ExitStatus) => void,
) {
  const bridge = await waitForEvenAppBridge();
  let applied: ReturnType<typeof routineView> | undefined;
  let latest: Routine | undefined;
  let disposed = false;
  let overlay = false;
  let disconnected = false;
  let generation = 0;
  let connection = 0;
  let queue = Promise.resolve();
  let exitRequest: { pending: boolean } | undefined;

  function sendFrame(target: ReturnType<typeof routineView>): Promise<void> {
    const revision = ++generation;
    const session = connection;
    const stale = () => disposed || overlay || disconnected || revision !== generation;
    const send = queue.then(async () => {
      if (stale()) return;
      const page = { containerTotalNum: target.length, textObject: target.map(t => new TextContainerProperty(t)) };
      try {
        if (!applied) {
          const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
          if (result === StartUpPageCreateResult.success) {
            if (!disposed && session === connection) applied = target;
            return;
          }
        } else {
          for (const [i, current] of target.entries()) {
            if (stale()) return;
            const { containerID, containerName, content, textColor } = current;
            const before = applied[i];
            if (content === before.content && textColor === before.textColor) continue;
            const sent = await bridge.textContainerUpgrade(new TextContainerUpgrade({
              containerID, containerName, content, textColor,
            }));
            if (!sent) throw new Error('G2 text update rejected');
            if (!applied) return;
            applied[i] = current;
          }
          return;
        }
      } catch { /* The previous page can still be active after a WebView restart. */ }
      if (stale()) return;
      applied = undefined;
      if (!await bridge.rebuildPageContainer(new RebuildPageContainer(page))) {
        throw new Error('G2 could not display the checklist.');
      }
      if (!disposed && session === connection) applied = target;
    });
    queue = send.catch(() => undefined);
    return send;
  }

  function render(routine: Routine): Promise<void> {
    latest = routine;
    return sendFrame(routineView(routine));
  }

  async function requestExit() {
    if (exitRequest?.pending) return;
    const request = { pending: true };
    exitRequest = request;
    onExitStatus?.('requested');
    // Mode 1 delegates confirmation to Even. A positive acknowledgment is
    // only receipt. The wearer can still cancel, so keep subscriptions alive.
    let accepted = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      accepted = await Promise.race([
        bridge.shutDownPageContainer(1),
        // A dropped acknowledgment must not suppress future double presses.
        new Promise<false>(resolve => { timeout = setTimeout(() => resolve(false), 3000); }),
      ]);
    } catch { /* An interrupted bridge can reject instead of returning false. */ }
    finally { clearTimeout(timeout); }
    if (exitRequest !== request) return;
    request.pending = false;
    if (accepted || overlay) {
      onExitStatus?.('accepted');
      return;
    }
    exitRequest = undefined;
    onExitStatus?.('failed');
    // Do not close immediately or show an imitation exit dialog. The next
    // gesture can retry the native request or continue using the checklist.
    if (latest) {
      const hint = routineView(latest).map(slot => slot.containerName === 'gesture'
        ? { ...slot, content: 'Exit unavailable   ·   Double-tap to retry' }
        : slot);
      await sendFrame(hint).catch(() => console.warn('G2 exit hint unavailable.'));
    }
  }

  const stopEvents = bridge.onEvenHubEvent(event => {
    if (disposed || event.menuItemClickEvent) return;
    switch (event.sysEvent?.eventType) {
      case Event.ABNORMAL_EXIT_EVENT:
      case Event.SYSTEM_EXIT_EVENT:
        dispose();
        onAction('exit');
        return;
      // Enter/exit refer to the OS overlay above this app.
      case Event.FOREGROUND_ENTER_EVENT:
        overlay = true;
        onAction('pause');
        return;
      case Event.FOREGROUND_EXIT_EVENT:
        overlay = false;
        if (exitRequest) {
          exitRequest = undefined;
          onExitStatus?.('dismissed');
        }
        if (!disconnected) onAction('resume');
        return;
    }
    if (overlay || disconnected) return;
    const action = glassesInputAction(event);
    // The documented envelope is sysEvent. Accept an explicit double press
    // on text/list as well, without treating zero-valued list events as taps.
    if (action === 'doubleClick') {
      void requestExit();
      return;
    }
    if (applied && !event.listEvent) {
      // Protobuf may omit CLICK_EVENT (zero). A real temple/ring source is
      // sufficient in that case. Ignore untyped, sourceless startup events.
      if (action === 'click' && (event.sysEvent?.eventType === Event.CLICK_EVENT ||
          event.textEvent?.eventType === Event.CLICK_EVENT || event.sysEvent?.eventSource)) {
        onAction('toggle');
      }
      if (action === 'scrollUp') onAction('prev');
      if (action === 'scrollDown') onAction('next');
    }
  });
  const stopStatus = bridge.onDeviceStatusChanged(status => {
    if (disposed) return;
    if (status.connectType === DeviceConnectType.Disconnected || status.connectType === DeviceConnectType.ConnectionFailed) {
      if (!disconnected) {
        disconnected = true;
        overlay = false;
        exitRequest = undefined;
        generation++;
        connection++;
        applied = undefined;
        onAction('pause');
      }
    } else if (disconnected && status.connectType === DeviceConnectType.Connected) {
      disconnected = false;
      if (!overlay) onAction('resume');
    }
  });

  function dispose() {
    if (disposed) return;
    disposed = true;
    exitRequest = undefined;
    stopEvents();
    stopStatus();
  }

  return {
    render, dispose,
    async read(key: string): Promise<string | null> {
      return await bridge.getLocalStorage(key) || null;
    },
    async write(key: string, value: string): Promise<void> {
      if (!await bridge.setLocalStorage(key, value)) throw new Error('Even could not save the checklist.');
    },
  };
}
