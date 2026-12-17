import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AudioInputSource as Source, DeviceConnectType, EventSourceType, ImageRawDataUpdateResult,
  OsEventTypeList as Event, StartUpPageCreateResult, evenHubEventFromJson,
  validateEvenHubPageContainer, waitForEvenAppBridge,
  type CreateStartUpPageContainer, type DeviceStatus, type EvenAppBridge, type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import { connectDevice, type Frame } from '../device.ts';

vi.mock('@evenrealities/even_hub_sdk', async importOriginal => ({
  ...await importOriginal<typeof import('@evenrealities/even_hub_sdk')>(),
  waitForEvenAppBridge: vi.fn(),
}));

const home: Frame = { lines: ['Heading out   1/3', '□ Wallet', 'Next   Work badge'], art: 'ridge' };
function makeBridge() {
  const events = new Set<(event: EvenHubEvent) => void>();
  const statuses = new Set<(status: DeviceStatus) => void>();
  const emit = (event: EvenHubEvent) => events.forEach(cb => cb(event));
  return {
    events, statuses,
    onEvenHubEvent(cb: (event: EvenHubEvent) => void) {
      events.add(cb);
      return () => events.delete(cb);
    },
    onDeviceStatusChanged(cb: (status: DeviceStatus) => void) {
      statuses.add(cb);
      return () => statuses.delete(cb);
    },
    event: (key: keyof EvenHubEvent, params: Record<string, unknown>) => emit(evenHubEventFromJson([key, params])),
    status: (connectType: DeviceConnectType) => statuses.forEach(cb => cb({ connectType } as DeviceStatus)),
    audio: (source: Source, length = 8000) =>
      emit({ audioEvent: { source, audioPcm: new Uint8Array(length).fill(17) } } as EvenHubEvent),
    createStartUpPageContainer: vi.fn(async (_: CreateStartUpPageContainer) => StartUpPageCreateResult.success),
    rebuildPageContainer: vi.fn().mockResolvedValue(true),
    textContainerUpgrade: vi.fn().mockResolvedValue(true),
    updateImageRawData: vi.fn().mockResolvedValue(ImageRawDataUpdateResult.success),
    shutDownPageContainer: vi.fn().mockResolvedValue(true),
    audioControl: vi.fn().mockResolvedValue(true),
  };
}

let sdk: ReturnType<typeof makeBridge>;
let device: Awaited<ReturnType<typeof connectDevice>>;
const input = vi.fn();
const sys = (eventType: Event) => sdk.event('sysEvent', { eventType });

beforeEach(async () => {
  vi.useFakeTimers();
  input.mockReset();
  sdk = makeBridge();
  vi.mocked(waitForEvenAppBridge).mockResolvedValue(sdk as unknown as EvenAppBridge);
  device = await connectDevice(input);
});
afterEach(() => vi.useRealTimers());

describe('Private G2 lens', () => {
  it('puts text before art, captures on the middle row and changes only the affected slot', async () => {
    await device.draw(home);
    const page = sdk.createStartUpPageContainer.mock.calls[0][0];
    expect(validateEvenHubPageContainer(page).valid).toBe(true);
    expect(page.textObject?.map(slot => slot.isEventCapture)).toEqual([0, 1, 0]);
    expect(page.textObject?.map(slot => slot.textColor)).toEqual([2, 4, 2]);
    expect(page.textObject?.map(slot => slot.yPosition)).toEqual([76, 124, 172]);
    expect(page.imageObject?.[0]).toMatchObject({ width: 144, height: 96 });
    expect(page.menuObject?.menuItems?.map(item => item.itemName)).toEqual(['Today', 'Chats', 'Ask', 'Recall', 'Go']);
    expect(sdk.createStartUpPageContainer).toHaveBeenCalledBefore(sdk.updateImageRawData);
    await device.draw({ ...home, lines: [home.lines[0], '■ Wallet', home.lines[2]] });
    expect(sdk.textContainerUpgrade).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ containerID: 2 }));
    expect(sdk.rebuildPageContainer).not.toHaveBeenCalled();
    expect(sdk.updateImageRawData).toHaveBeenCalledOnce();
  });

  it('switches to marks, uses a wide fallback for long labels and keeps the native menu on rebuild', async () => {
    await device.draw(home);
    await device.draw({ ...home, art: '  ○  ●  ○' });
    await device.draw({ ...home, art: 'orbit' });
    await device.draw({ ...home, lines: ['Title', '車'.repeat(25), 'Tap to clear'] });
    const [mark, orbit, wide] = sdk.rebuildPageContainer.mock.calls.map(([page]) => page);
    for (const page of [mark, orbit, wide]) {
      expect(validateEvenHubPageContainer(page).valid).toBe(true);
      expect(page.menuObject.menuItems).toHaveLength(5);
    }
    expect(mark.textObject[3]).toMatchObject({ content: '  ○  ●  ○', isEventCapture: 0 });
    expect(orbit.imageObject[0]).toMatchObject({ width: 256, height: 96 });
    expect(wide.imageObject).toHaveLength(0);
    expect(wide.textObject[1]).toMatchObject({ width: 536, content: '車'.repeat(23) + '...' });
  });

  it('repairs a dropped update and discards superseded queued frames', async () => {
    await device.draw(home);
    sdk.textContainerUpgrade.mockResolvedValueOnce(false);
    await Promise.all([
      device.draw({ ...home, lines: ['Private', 'Do not replay', ''] }),
      device.draw({ ...home, lines: ['Today', 'New', ''] }),
    ]);
    expect(sdk.textContainerUpgrade).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ content: 'Today' }));
    expect(sdk.rebuildPageContainer.mock.calls[0][0].textObject[1].content).toBe('New');
  });

  it('leaves text usable when the native image has no acknowledgment', async () => {
    sdk.updateImageRawData.mockReturnValueOnce(new Promise(() => {}));
    const drawn = device.draw(home);
    await vi.advanceTimersByTimeAsync(100);
    sys(Event.CLICK_EVENT);
    expect(input).toHaveBeenCalledExactlyOnceWith('tap');
    await vi.advanceTimersByTimeAsync(1500);
    await drawn;
    expect(sdk.rebuildPageContainer).not.toHaveBeenCalled();
  });

  it('routes a selection across the native menu overlay and limits offline actions', async () => {
    await device.draw(home);
    sys(Event.FOREGROUND_ENTER_EVENT);
    sdk.event('menuItemClickEvent', { itemID: 105 });
    sys(Event.CLICK_EVENT);
    await expect(device.startMic('phone', vi.fn())).rejects.toThrow('paused');
    sys(Event.FOREGROUND_EXIT_EVENT);
    await device.draw({ ...home, paired: false });
    const items = sdk.rebuildPageContainer.mock.calls[0][0].menuObject.menuItems;
    expect(items.map((item: { itemName: string }) => item.itemName)).toEqual(['Today', 'Pair on phone']);
    sdk.event('menuItemClickEvent', { itemID: 103 });
    sdk.event('menuItemClickEvent', { itemID: 106 });
    expect(input.mock.calls.flat()).toEqual(['pause', 'resume', 'chats', 'ask']);
  });

  it('distinguishes taps, swipes and holds, ignoring accidental ring holds and untyped startup events', async () => {
    await device.draw(home);
    sdk.event('sysEvent', {});
    sdk.event('sysEvent', { eventSource: EventSourceType.TOUCH_EVENT_FROM_RING });
    sdk.event('textEvent', { eventType: Event.SCROLL_BOTTOM_EVENT });
    sdk.event('textEvent', { eventType: Event.SCROLL_TOP_EVENT });
    for (const eventType of [Event.LONG_PRESS_EVENT, Event.LONG_PRESS_RELEASE_EVENT]) {
      sdk.event('sysEvent', { eventSource: EventSourceType.TOUCH_EVENT_FROM_RING, eventType });
      sdk.event('sysEvent', { eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_L, eventType });
    }
    expect(input.mock.calls.flat()).toEqual(['tap', 'next', 'prev', 'hold', 'release']);
  });

  it.each(['listEvent', 'textEvent', 'sysEvent'] as const)('uses %s double taps only for native exit', async key => {
    await device.draw(home);
    sdk.event(key, { eventType: Event.DOUBLE_CLICK_EVENT });
    sys(Event.DOUBLE_CLICK_EVENT);
    expect(sdk.shutDownPageContainer).toHaveBeenCalledExactlyOnceWith(1);
    expect(input).not.toHaveBeenCalled();
    sys(Event.FOREGROUND_ENTER_EVENT);
    sys(Event.FOREGROUND_EXIT_EVENT);
    sys(Event.CLICK_EVENT);
    sys(Event.SYSTEM_EXIT_EVENT);
    sys(Event.CLICK_EVENT);
    expect(input.mock.calls.flat()).toEqual(['pause', 'resume', 'tap', 'exit']);
    expect(sdk.events.size + sdk.statuses.size).toBe(0);
  });

  it('drops stale pages on disconnect and requires a fresh frame before taking taps', async () => {
    await device.draw(home);
    sdk.status(DeviceConnectType.Disconnected);
    await device.draw({ lines: ['Private', 'Do not replay', ''] });
    sdk.status(DeviceConnectType.Connected);
    sys(Event.CLICK_EVENT);
    expect(input.mock.calls.flat()).toEqual(['pause', 'resume']);
    await device.draw(home);
    expect(sdk.createStartUpPageContainer).toHaveBeenCalledTimes(2);
    expect(sdk.rebuildPageContainer).not.toHaveBeenCalled();
  });
});

describe('Private G2 speech capture', () => {
  it.each([['phone', Source.Phone], ['glasses', Source.Glasses]] as const)(
    'returns only selected %s PCM as 16 kHz mono WAV on explicit stop', async (source, expected) => {
      const first = vi.fn();
      await device.startMic(source, first);
      expect(sdk.audioControl).toHaveBeenCalledWith(true, expected);
      sdk.audio(expected === Source.Phone ? Source.Glasses : Source.Phone);
      expect(first).not.toHaveBeenCalled();
      sdk.audio(expected, 4000);
      sdk.audio(expected, 4000);
      expect(first).toHaveBeenCalledOnce();
      const result = device.stopMic();
      expect(sdk.audioControl).toHaveBeenLastCalledWith(false);
      await vi.advanceTimersByTimeAsync(130);
      const wav = await result;
      expect(wav).toMatchObject({ type: 'audio/wav', size: 8044 });
      if (!wav) throw new Error('Missing WAV');
      vi.useRealTimers();
      const data = await new Promise<DataView>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new DataView(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(wav);
      });
      expect(data.getUint16(22, true)).toBe(1);
      expect(data.getUint32(24, true)).toBe(16000);
      expect(data.getUint16(34, true)).toBe(16);
      expect(data.getUint8(44)).toBe(17);
      expect(sdk.events.size).toBe(1);
    });

  it.each([0, 128, 8001])('discards empty, accidental or truncated %i-byte audio', async bytes => {
    await device.startMic('glasses', vi.fn());
    sdk.audio(Source.Glasses, bytes);
    const result = device.stopMic();
    await vi.advanceTimersByTimeAsync(130);
    await expect(result).resolves.toBeNull();
  });

  it('fences a delayed native open after cancel and blocks overlapping recordings', async () => {
    let admit!: (ready: boolean) => void;
    sdk.audioControl.mockReturnValueOnce(new Promise<boolean>(resolve => { admit = resolve; }));
    const first = vi.fn();
    const opening = device.startMic('glasses', first);
    const cancel = device.cancelMic();
    expect(sdk.audioControl).toHaveBeenLastCalledWith(false);
    sdk.audio(Source.Glasses);
    await expect(device.startMic('phone', vi.fn())).rejects.toThrow('busy');
    admit(true);
    await Promise.all([opening, cancel]);
    expect(first).not.toHaveBeenCalled();
    expect(sdk.audioControl.mock.calls).toEqual([[true, Source.Glasses], [false], [false]]);
    await expect(device.stopMic()).resolves.toBeNull();
    await device.startMic('phone', first);
    await device.cancelMic();
  });

  it('cancels on BLE loss even during the final audio drain', async () => {
    await device.startMic('phone', vi.fn());
    sdk.audio(Source.Phone);
    const result = device.stopMic();
    sdk.status(DeviceConnectType.ConnectionFailed);
    await vi.advanceTimersByTimeAsync(130);
    await expect(result).resolves.toBeNull();
    expect(sdk.audioControl.mock.calls).toEqual([[true, Source.Phone], [false]]);
    expect(sdk.events.size).toBe(1);
  });

  it('stops at 15 seconds without sending and suppresses audio on an overlay or exit', async () => {
    for (const reason of ['timeout', 'menu', 'exit']) {
      await device.startMic('glasses', vi.fn());
      sdk.audio(Source.Glasses);
      if (reason === 'timeout') await vi.advanceTimersByTimeAsync(15_000);
      if (reason === 'menu') sys(Event.FOREGROUND_ENTER_EVENT);
      if (reason === 'exit') sys(Event.ABNORMAL_EXIT_EVENT);
      await expect(device.stopMic()).resolves.toBeNull();
      expect(sdk.audioControl).toHaveBeenLastCalledWith(false);
      if (reason === 'menu') sys(Event.FOREGROUND_EXIT_EVENT);
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(sdk.events.size).toBe(0);
  });

  it('does not expose native errors or submit after a failed close', async () => {
    sdk.audioControl.mockRejectedValueOnce(new Error('sensitive user detail'));
    await expect(device.startMic('phone', vi.fn())).rejects.toThrow('Check microphone access in Even');
    await device.startMic('glasses', vi.fn());
    sdk.audio(Source.Glasses);
    sdk.audioControl.mockResolvedValueOnce(false);
    await expect(device.stopMic()).rejects.toThrow('Mic stop failed');
    expect(sdk.audioControl.mock.calls.slice(-2)).toEqual([[false], [false]]);
    expect(sdk.events.size).toBe(1);
  });
});
