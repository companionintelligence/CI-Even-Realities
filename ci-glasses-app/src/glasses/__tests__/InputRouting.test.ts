import { describe, expect, it } from 'vitest';
import { EventSourceType, OsEventTypeList } from '@evenrealities/even_hub_sdk';
import { glassesInputAction, glassesMicAction } from '../InputRouting.ts';

describe('glassesInputAction', () => {
  it('routes text-container system taps to a single click or double click', () => {
    expect(glassesInputAction({ sysEvent: { eventType: OsEventTypeList.CLICK_EVENT } }))
      .toBe('click');
    expect(glassesInputAction({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } }))
      .toBe('doubleClick');
    expect(glassesInputAction({ sysEvent: {} })).toBe('click');
  });

  it('routes text-container scroll boundaries to pagination', () => {
    expect(glassesInputAction({ textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } }))
      .toBe('scrollUp');
    expect(glassesInputAction({ textEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } }))
      .toBe('scrollDown');
  });

  it('retains list taps while ignoring unrelated system events', () => {
    expect(glassesInputAction({ listEvent: {} })).toBe('click');
    expect(glassesInputAction({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } }))
      .toBeNull();
    expect(glassesInputAction({ sysEvent: { eventType: OsEventTypeList.IMU_DATA_REPORT } }))
      .toBeNull();
    expect(glassesInputAction({})).toBeNull();
  });
});

describe('glassesMicAction', () => {
  it('ignores ring holds and releases for speech while keeping ring taps for navigation', () => {
    const eventSource = EventSourceType.TOUCH_EVENT_FROM_RING;
    for (const eventType of [OsEventTypeList.LONG_PRESS_EVENT, OsEventTypeList.LONG_PRESS_RELEASE_EVENT]) {
      expect(glassesMicAction({ sysEvent: { eventSource, eventType } })).toBeNull();
    }
    expect(glassesInputAction({ sysEvent: { eventSource, eventType: OsEventTypeList.CLICK_EVENT } })).toBe('click');
    expect(glassesMicAction({ sysEvent: { eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_L,
      eventType: OsEventTypeList.LONG_PRESS_EVENT } })).toBe('start');
  });
  it('uses native long-press events for capture start and stop', () => {
    expect(glassesMicAction({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } }))
      .toBe('start');
    expect(glassesMicAction({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT } }))
      .toBe('stop');
  });

  it('does not activate the mic when the system menu opens or closes', () => {
    expect(glassesMicAction({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_ENTER_EVENT } }))
      .toBeNull();
    expect(glassesMicAction({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_EXIT_EVENT } }))
      .toBeNull();
  });
});
