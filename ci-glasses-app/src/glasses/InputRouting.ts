import { EventSourceType, OsEventTypeList } from '@evenrealities/even_hub_sdk';

export type GlassesInputAction = 'click' | 'doubleClick' | 'scrollUp' | 'scrollDown' | null;
export type GlassesMicAction = 'start' | 'stop' | null;
type EventItem = { eventType?: OsEventTypeList; eventSource?: EventSourceType };
type GlassesGestureEvent = {
  listEvent?: EventItem;
  textEvent?: EventItem;
  sysEvent?: EventItem;
};

/** Text-page taps arrive as sysEvent; textEvent carries scroll boundaries. */
export function glassesInputAction(event: GlassesGestureEvent): GlassesInputAction {
  const list = event.listEvent;
  const text = event.textEvent;
  const sys = event.sysEvent;

  if (
    sys?.eventType === OsEventTypeList.DOUBLE_CLICK_EVENT ||
    list?.eventType === OsEventTypeList.DOUBLE_CLICK_EVENT ||
    text?.eventType === OsEventTypeList.DOUBLE_CLICK_EVENT
  ) return 'doubleClick';

  // The host may omit the zero-valued CLICK_EVENT in a present sys/list event.
  if (
    (sys && (sys.eventType ?? OsEventTypeList.CLICK_EVENT) === OsEventTypeList.CLICK_EVENT) ||
    (list && (list.eventType ?? OsEventTypeList.CLICK_EVENT) === OsEventTypeList.CLICK_EVENT) ||
    text?.eventType === OsEventTypeList.CLICK_EVENT
  ) return 'click';

  if (
    text?.eventType === OsEventTypeList.SCROLL_TOP_EVENT ||
    list?.eventType === OsEventTypeList.SCROLL_TOP_EVENT
  ) return 'scrollUp';

  if (
    text?.eventType === OsEventTypeList.SCROLL_BOTTOM_EVENT ||
    list?.eventType === OsEventTypeList.SCROLL_BOTTOM_EVENT
  ) return 'scrollDown';

  return null;
}

/** Foreground enter/exit describe the OS menu overlay, not mic press/release. */
export function glassesMicAction(event: GlassesGestureEvent): GlassesMicAction {
  // Voice is advertised on the temples. An accidental ring hold must not
  // start a recording or send a partial question from a concurrent G2 hold.
  if (event.sysEvent?.eventSource === EventSourceType.TOUCH_EVENT_FROM_RING) return null;
  const sysType = event.sysEvent?.eventType;
  const textType = event.textEvent?.eventType;
  if (
    sysType === OsEventTypeList.LONG_PRESS_EVENT ||
    textType === OsEventTypeList.LONG_PRESS_EVENT
  ) return 'start';
  if (
    sysType === OsEventTypeList.LONG_PRESS_RELEASE_EVENT ||
    textType === OsEventTypeList.LONG_PRESS_RELEASE_EVENT
  ) return 'stop';
  return null;
}
