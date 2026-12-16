import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setImmediate as flush } from 'node:timers/promises';
import {
  DeviceConnectType, EventSourceType, OsEventTypeList as Event, StartUpPageCreateResult,
  evenHubEventFromJson, validateEvenHubPageContainer, waitForEvenAppBridge,
  type DeviceStatus, type EvenAppBridge, type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import { connectGlasses, routineView } from '../glasses.ts';
import { customize, initial, move, toggle } from '../state.ts';

vi.mock('@evenrealities/even_hub_sdk', async importOriginal => ({
  ...await importOriginal<typeof import('@evenrealities/even_hub_sdk')>(),
  waitForEvenAppBridge: vi.fn(),
}));

describe('Departure HUD', () => {
  it('stays on one native page with unique, non-overlapping slots and one capture target', () => {
    const rows = routineView(initial());
    expect(rows.filter(r => r.isEventCapture)).toHaveLength(1);
    expect(new Set(rows.map(r => r.containerID)).size).toBe(rows.length);
    expect(validateEvenHubPageContainer({ textObject: rows }).valid).toBe(true);
    for (const [i, row] of rows.entries()) {
      expect(row.xPosition + row.width).toBeLessThanOrEqual(576);
      expect(row.yPosition + row.height).toBeLessThanOrEqual(288);
      for (const prior of rows.slice(0, i)) {
        expect(row.xPosition >= prior.xPosition + prior.width ||
          row.yPosition >= prior.yPosition + prior.height).toBe(true);
      }
    }
    expect(rows[2].content).toBe('□  Keys  ◀');
    expect(rows[2].textColor).toBeGreaterThan(rows[3].textColor);
    expect(rows[5].content).toContain('Tap to check');
  });

  it('scrolls through eight items, shows final progress and keeps a clear undo target', () => {
    let r = customize(initial(), Array.from({ length: 8 }, (_, i) => `Thing ${i}`));
    expect(routineView(move(r, -1))[4].content).toBe('□  Thing 7  ◀');
    for (let i = 0; i < 8; i++) {
      const active = routineView(r).filter(row => row.content.includes('◀'));
      expect(active.map(row => row.content)).toEqual([`□  Thing ${i}  ◀`]);
      r = toggle(r);
    }
    const page = routineView(r);
    expect(page[0].content).toBe('All set');
    expect(page[1].content).toContain('8/8');
    expect(page[4].content).toBe('■  Thing 7  ◀');
    expect(page[5].content).toContain('Tap to undo');
  });

  it('preserves displayable text and supplies a numbered fallback for missing glyphs', () => {
    const r = customize(initial(), ['🚲 Bike', '🧢']);
    const page = routineView(r);
    expect(page[2].content).toContain('Bike');
    expect(page[3].content).toContain('Item 2');
    expect(page[4].content.trim()).toBe('');
    expect(r.items[1].label).toBe('🧢');
  });
});

describe('Even G2 offline bridge', () => {
  function host() {
    return {
      onEvenHubEvent: vi.fn((_: (event: EvenHubEvent) => void) => vi.fn()),
      onDeviceStatusChanged: vi.fn((_: (status: DeviceStatus) => void) => vi.fn()),
      createStartUpPageContainer: vi.fn().mockResolvedValue(StartUpPageCreateResult.success),
      rebuildPageContainer: vi.fn().mockResolvedValue(true),
      textContainerUpgrade: vi.fn().mockResolvedValue(true),
      shutDownPageContainer: vi.fn().mockResolvedValue(true),
      setLocalStorage: vi.fn().mockResolvedValue(true),
      getLocalStorage: vi.fn().mockResolvedValue(''),
    };
  }

  let sdk: ReturnType<typeof host>;
  const action = vi.fn();
  const event = (type: keyof EvenHubEvent, data: Record<string, unknown>) =>
    sdk.onEvenHubEvent.mock.calls[0][0](evenHubEventFromJson([type, data]));
  const status = (connectType: DeviceConnectType) =>
    sdk.onDeviceStatusChanged.mock.calls[0][0]({ connectType } as DeviceStatus);

  beforeEach(() => {
    action.mockClear();
    sdk = host();
    vi.mocked(waitForEvenAppBridge).mockResolvedValue(sdk as unknown as EvenAppBridge);
  });

  it('accepts temple and ring events, ignores unrelated input and delegates confirmation to the OS', async () => {
    const glasses = await connectGlasses(action);
    event('sysEvent', { eventType: Event.CLICK_EVENT });
    await glasses.render(initial());
    event('sysEvent', {});
    event('sysEvent', { eventSource: EventSourceType.TOUCH_EVENT_FORM_DUMMY_NULL });
    event('listEvent', {});
    event('textEvent', { eventType: Event.SCROLL_BOTTOM_EVENT });
    event('textEvent', { eventType: Event.SCROLL_TOP_EVENT });
    event('sysEvent', { eventSource: EventSourceType.TOUCH_EVENT_FROM_RING });
    event('sysEvent', { eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_L, eventType: Event.CLICK_EVENT });
    event('sysEvent', { eventType: Event.LONG_PRESS_EVENT });
    event('sysEvent', { eventType: Event.LONG_PRESS_RELEASE_EVENT });
    event('sysEvent', { eventType: Event.IMU_DATA_REPORT });
    event('menuItemClickEvent', { itemID: 1 });
    sdk.onEvenHubEvent.mock.calls[0][0]({});
    event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
    expect(action.mock.calls.flat()).toEqual(['next', 'prev', 'toggle', 'toggle']);
    expect(sdk.shutDownPageContainer).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each(['sysEvent', 'textEvent', 'listEvent'] as const)(
    'routes explicit %s double presses to native confirmation without toggling', async envelope => {
      const exit = vi.fn();
      const glasses = await connectGlasses(action, exit);
      await glasses.render(initial());
      event(envelope, { eventType: Event.DOUBLE_CLICK_EVENT, eventSource: EventSourceType.TOUCH_EVENT_FROM_RING });
      await flush();
      expect(sdk.shutDownPageContainer).toHaveBeenCalledExactlyOnceWith(1);
      expect(exit.mock.calls.flat()).toEqual(['requested', 'accepted']);
      expect(action).not.toHaveBeenCalled();
    }
  );

  it('keeps input available after cancel, ignores menu selections and waits for system exit', async () => {
    const exit = vi.fn();
    const glasses = await connectGlasses(action, exit);
    await glasses.render(initial());
    event('menuItemClickEvent', { itemID: 3 });
    expect(sdk.shutDownPageContainer).not.toHaveBeenCalled();
    event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
    event('sysEvent', { eventType: Event.FOREGROUND_ENTER_EVENT });
    await flush();
    event('sysEvent', { eventType: Event.FOREGROUND_EXIT_EVENT });
    event('sysEvent', { eventType: Event.CLICK_EVENT });
    event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
    await flush();
    event('sysEvent', { eventType: Event.SYSTEM_EXIT_EVENT });
    expect(sdk.shutDownPageContainer.mock.calls).toEqual([[1], [1]]);
    expect(exit.mock.calls.flat()).toEqual(['requested', 'accepted', 'dismissed', 'requested', 'accepted']);
    expect(action.mock.calls.flat()).toEqual(['pause', 'resume', 'toggle', 'exit']);
  });

  it.each(['false', 'rejection'])('shows a retry hint for %s, never forces exit', async failure => {
    const exit = vi.fn();
    const glasses = await connectGlasses(action, exit);
    await glasses.render(initial());
    if (failure === 'false') sdk.shutDownPageContainer.mockResolvedValueOnce(false);
    else sdk.shutDownPageContainer.mockRejectedValueOnce(new Error('Interrupted'));
    event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
    await flush();
    expect(sdk.textContainerUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ containerName: 'gesture', content: expect.stringContaining('retry') })
    );
    expect(exit.mock.calls.flat()).toEqual(['requested', 'failed']);
    expect(action).not.toHaveBeenCalled();
    event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
    await flush();
    expect(sdk.shutDownPageContainer.mock.calls).toEqual([[1], [1]]);
    expect(exit).toHaveBeenLastCalledWith('accepted');
  });

  it('discards a late rejection after dismissing a native dialog', async () => {
    let settle!: (accepted: boolean) => void;
    sdk.shutDownPageContainer.mockReturnValueOnce(new Promise<boolean>(resolve => { settle = resolve; }));
    const exit = vi.fn();
    const glasses = await connectGlasses(action, exit);
    await glasses.render(initial());
    event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
    event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
    event('sysEvent', { eventType: Event.FOREGROUND_ENTER_EVENT });
    event('sysEvent', { eventType: Event.FOREGROUND_EXIT_EVENT });
    settle(false);
    await flush();
    expect(sdk.shutDownPageContainer).toHaveBeenCalledExactlyOnceWith(1);
    expect(exit.mock.calls.flat()).toEqual(['requested', 'dismissed']);
    expect(sdk.textContainerUpgrade).not.toHaveBeenCalled();
  });

  it('allows a deliberate retry after a missing native acknowledgment', async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      const glasses = await connectGlasses(action, exit);
      await glasses.render(initial());
      sdk.shutDownPageContainer.mockReturnValueOnce(new Promise(() => {}));
      event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
      await vi.advanceTimersByTimeAsync(3100);
      expect(exit).toHaveBeenLastCalledWith('failed');
      event('sysEvent', { eventType: Event.DOUBLE_CLICK_EVENT });
      await vi.advanceTimersByTimeAsync(1);
      expect(exit).toHaveBeenLastCalledWith('accepted');
      expect(sdk.shutDownPageContainer.mock.calls).toEqual([[1], [1]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('only writes changed slots, and rebuilds on a rejected update', async () => {
    const glasses = await connectGlasses(action);
    const r = initial();
    await glasses.render(r);
    await glasses.render(r);
    expect(sdk.textContainerUpgrade).not.toHaveBeenCalled();
    await glasses.render(move(r, 1));
    expect(sdk.textContainerUpgrade.mock.calls.map(([row]) => row.containerName)).toEqual(['item-0', 'item-1']);
    sdk.textContainerUpgrade.mockResolvedValueOnce(false);
    await glasses.render(toggle(r));
    expect(sdk.rebuildPageContainer).toHaveBeenCalledTimes(1);
    expect(sdk.rebuildPageContainer.mock.calls[0][0].textObject[2].content).toContain('■  Keys');
    expect(sdk.createStartUpPageContainer).toHaveBeenCalledTimes(1);
  });

  it('recovers from startup and rebuild failure on a later request', async () => {
    const glasses = await connectGlasses(action);
    sdk.createStartUpPageContainer.mockRejectedValueOnce(new Error('Busy'));
    sdk.rebuildPageContainer.mockResolvedValueOnce(false);
    await expect(glasses.render(initial())).rejects.toThrow(/display/);
    await glasses.render(initial());
    expect(sdk.createStartUpPageContainer).toHaveBeenCalledTimes(2);
  });

  it('serializes slow updates and coalesces superseded frames', async () => {
    const glasses = await connectGlasses(action);
    let resolve!: (sent: boolean) => void;
    const r = initial();
    await glasses.render(r);
    sdk.textContainerUpgrade.mockReturnValueOnce(new Promise<boolean>(done => { resolve = done; }));
    const moving = glasses.render(move(r, 1));
    await Promise.resolve();
    const older = glasses.render(move(r, 2));
    const latest = glasses.render(r);
    expect(sdk.textContainerUpgrade).toHaveBeenCalledTimes(1);
    resolve(true);
    await Promise.all([moving, older, latest]);
    expect(sdk.textContainerUpgrade).toHaveBeenCalledTimes(2);
    expect(sdk.textContainerUpgrade.mock.calls[1][0].content).toBe('□  Keys  ◀');
  });

  it('suppresses gestures during overlays, reconnects and releases listeners on exit', async () => {
    const glasses = await connectGlasses(action);
    await glasses.render(initial());
    event('sysEvent', { eventType: Event.FOREGROUND_ENTER_EVENT });
    event('sysEvent', { eventType: Event.CLICK_EVENT });
    event('sysEvent', { eventType: Event.FOREGROUND_EXIT_EVENT });
    event('sysEvent', { eventType: Event.CLICK_EVENT });
    status(DeviceConnectType.Disconnected);
    event('sysEvent', { eventType: Event.CLICK_EVENT });
    status(DeviceConnectType.Connected);
    await glasses.render(initial());
    expect(sdk.createStartUpPageContainer).toHaveBeenCalledTimes(2);
    event('sysEvent', { eventType: Event.SYSTEM_EXIT_EVENT });
    event('sysEvent', { eventType: Event.CLICK_EVENT });
    glasses.dispose();
    expect(action.mock.calls.flat()).toEqual(['pause', 'resume', 'toggle', 'pause', 'resume', 'exit']);
    expect(sdk.onEvenHubEvent.mock.results[0].value).toHaveBeenCalledTimes(1);
    expect(sdk.onDeviceStatusChanged.mock.results[0].value).toHaveBeenCalledTimes(1);
  });

  it('ignores a stale startup acknowledgment following a disconnect and reconnect', async () => {
    const glasses = await connectGlasses(action);
    let resolve!: (result: StartUpPageCreateResult) => void;
    sdk.createStartUpPageContainer.mockReturnValueOnce(
      new Promise<StartUpPageCreateResult>(done => { resolve = done; })
    );
    const first = glasses.render(initial());
    await Promise.resolve();
    status(DeviceConnectType.Disconnected);
    status(DeviceConnectType.Connected);
    resolve(StartUpPageCreateResult.success);
    await first;
    await glasses.render(initial());
    expect(sdk.createStartUpPageContainer).toHaveBeenCalledTimes(2);
  });

  it('distinguishes empty storage from a failed save', async () => {
    const glasses = await connectGlasses(action);
    expect(await glasses.read('key')).toBeNull();
    sdk.getLocalStorage.mockResolvedValueOnce('saved');
    expect(await glasses.read('key')).toBe('saved');
    await glasses.write('key', 'value');
    expect(sdk.setLocalStorage).toHaveBeenCalledWith('key', 'value');
    sdk.setLocalStorage.mockResolvedValueOnce(false);
    await expect(glasses.write('key', 'value')).rejects.toThrow(/save/);
  });
});
