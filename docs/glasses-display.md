# G2 Glasses Display Reference

Technical details about the Even Realities G2 MicroLED display and how `GlassesRenderer.ts` formats content for it.

---

## Table of Contents

1. [Hardware specs](#hardware-specs)
2. [Display constraints](#display-constraints)
3. [Text rendering pipeline](#text-rendering-pipeline)
4. [Pagination](#pagination)
5. [BLE update strategy](#ble-update-strategy)
6. [Ring gesture navigation](#ring-gesture-navigation)
7. [Contextual menu](#contextual-menu)
8. [SDK display APIs](#sdk-display-apis)
9. [Design guidelines](#design-guidelines)

---

## Hardware specs

| Property | Value |
|---|---|
| Display type | Binocular MicroLED waveguide |
| Resolution | 576 × 288 px per eye |
| Color | Green on black (monochrome) |
| Connectivity | Bluetooth Low Energy (BLE) via phone |
| Audio | Four-mic input; no glasses speaker (optional TTS plays on the phone) |
| Input | Temple touchpads, optional R1 ring |

---

## Display constraints

The startup screen pairs one 256 × 96 px orbit with a single native
instruction, **Hold to ask**. Long-press the G2 touchbar to speak and release
to send. The [Glyph generator](prototypes/g2-glyph/README.md#regenerate-the-ready-artwork)
draws the orbit ahead of time. The phone preview and the glasses share the PNG.

![Orbit and Hold to ask in Even Hub simulator 0.9.5](ui/g2-orbit-simulator-095.png)

[Phone preview in the same simulator](ui/g2-orbit-ask-simulator-095.png)

The phone's Ask tab starts with the display preview and four shortcuts.
When the first question arrives the preview moves above the composer, leaving
the rest of the screen for the conversation. The microphone button starts
phone capture. Hold the G2 touchbar for glasses capture.

The first status, menu selection, or answer replaces the startup screen with
two native text slots. Short messages such as `Thinking…` leave the context
blank. Replies put the selected target and any page count above the answer.
The answer uses the full 528 px between the side margins, with no inner
border or permanent brand heading. Only the main text slot captures gestures
on either layout.

| Parameter | Value |
|---|---|
| Answer width | 528 px |
| Width used to estimate wrapping | 506 px |
| Font size | ~21 px |
| Character width ratio | 0.55 (average char width / font size) |
| Characters per line | ≈ 43 (`floor(506 / (21 × 0.55))`) |
| Lines per screen | 5 |

These values are defined as constants in `GlassesRenderer.ts`:

```typescript
const CARD_WIDTH_PX     = 528;
const DISPLAY_WIDTH_PX  = 506; // Allow for wider native glyphs.
const FONT_SIZE_PX      = 21;
const LINES_PER_SCREEN  = 5;
const CHARS_PER_LINE    = Math.floor(DISPLAY_WIDTH_PX / (FONT_SIZE_PX * 0.55)); // ≈ 43
```

> **Note:** The character count is an empirical approximation. The G2 uses a proportional font that varies by character. Verify long answers and prompt cards on the actual glasses before shipping.

![Companion G2 phone front door in the Even Hub simulator](ui/g2-home-phone.png)

The front door is a **phone WebView screenshot** from the desktop Even Hub
simulator. Its top `Even app ready` label and `IN EVEN APP` badge refer to the
simulated bridge. The five cards distinguish the current Ask flow, a Memory
route handoff after an authenticated capability check, planned Today and Go
views, and native Even Terminal. This is not a
physical G2 acceptance result.

The [earlier phone preview](ui/g2-hud-phone-preview.png) documents the
`?screen=prompt` simulator route before the layout change. Its synthetic
approval card cannot authorize a real agent action. On a live prompt,
double-tap to approve or tap once to deny.

The phone's Today/Ask/Remember/Go/Agents front door labels planned routes and
native Even Terminal separately. The five-item glasses menu gives read-only
status and setup guidance; it does not make planned data routes live.

---

## Text rendering pipeline

When a response (streaming or complete) arrives, it goes through two stages:

### Stage 1: Word wrap (`wordWrap`)

`wordWrap(text, maxChars)` splits the raw response string into display-width lines:

1. Split on existing newlines (preserve paragraph structure).
2. For each paragraph, accumulate words into the current line.
3. When adding a word would exceed `maxChars`, push the current line and start a new one.
4. Words longer than `maxChars` are hard-wrapped at the character boundary.

```typescript
export function wordWrap(text: string, maxChars: number): string[]
```

### Stage 2: Pagination (`paginate`)

`paginate(lines, linesPerScreen)` groups the wrapped lines into pages of 5 lines each:

```typescript
export function paginate(lines: string[], linesPerScreen: number): string[][]
```

### Page indicator

`showCurrentPage()` appends the page count to the context only when an answer
spans multiple pages. All five lines remain available for the answer. The old
layout overwrote the fifth line of each full page with the counter.

---

## Pagination

For an eleven-line answer with Memory selected, verify that lines 5 and 10
are still readable when paging forward and back.

| Context | Answer lines |
|---|---|
| `Target · MEMORY    1/3` | 1–5 |
| `Target · MEMORY    2/3` | 6–10 |
| `Target · MEMORY    3/3` | 11 |

The [renderer tests](../ci-glasses-app/src/glasses/__tests__/GlassesRenderer.test.ts)
check that all eleven lines reach the bridge in order. Starting a new status
clears the previous pages so a swipe cannot bring back the old answer.

---

## BLE update strategy

The G2 communicates over BLE which has limited throughput. Sending a display update on every streamed token would cause:

- **Flickering** on the display
- **BLE buffer overflow**
- **Excessive battery drain**

`Main.ts` and the renderer's standalone `displayStreaming()` helper both
throttle intermediate updates.

```typescript
const STREAMING_THROTTLE_MS = 150;
```

In the app, `flushGlasses()` sends the accumulated response to `displayText()`,
which starts on page 1. The standalone helper shows the most recent page
while streaming. Both paths request a final update on page 1.

After streaming completes, the user can navigate pages with ring gestures.

### Update method priority

Leaving the ready screen requires one `rebuildPageContainer` to remove the
image slot. After that, `textContainerUpgrade` updates the main text and
only rewrites the context if it changes. A failed upgrade falls back to a
rebuild of both text slots and the menu. Streaming never resends the orbit.

---

## Ring gesture navigation

Once a response is fully rendered, users navigate with the **Even Ring** or touchbar:

| Gesture | SDK Event | Action |
|---|---|---|
| Single tap | `sysEvent` / `CLICK_EVENT` | Deny an active prompt; otherwise next page |
| Double tap | `sysEvent` / `DOUBLE_CLICK_EVENT` | Approve an active prompt; otherwise system exit confirmation |
| Scroll up | `textEvent` / `SCROLL_TOP_EVENT` | Previous page (`prevPage()`) |
| Scroll down | `textEvent` / `SCROLL_BOTTOM_EVENT` | Next page (`nextPage()`) |
| Long press start | `sysEvent` / `LONG_PRESS_EVENT` | Begin G2 voice recording |
| Long press end | `sysEvent` / `LONG_PRESS_RELEASE_EVENT` | Stop recording, transcribe, send |

`FOREGROUND_ENTER_EVENT` and `FOREGROUND_EXIT_EVENT` describe the system menu
overlay and do not start or stop recording.

## Contextual menu

The [Even Hub contextual menu](https://hub.evenrealities.com/docs/build/contextual-menu)
is attached to both the ready and text layouts. The OS keeps its own
Display off, Brightness, and Close items around these five Companion actions.
The menu click is a separate `menuItemClickEvent`, so the handler returns before
tap, double-tap, scroll, or microphone routing. Unknown menu IDs also return
without falling through to a tap. A pending approval, voice capture, or agent
turn is not replaced by menu guidance.

| Item | ID | Current behavior |
|---|---:|---|
| Today | 101 | Points to the phone for connection status. |
| Ask | 102 | Shows the route state learned from phone Test Connection and explains the long-press voice gesture. A route check does not prove chat or STT. |
| Remember | 103 | Offers the voice gesture only when the Hub advertises Memory and Memory is selected. Otherwise the wearer gets setup guidance. |
| Go | 104 | Points to Compass on the phone for directions. |
| Agents | 105 | Points to native Even Terminal for live coding; Companion status handoff remains planned. |

`menuObject` is present on both the startup page and every fallback rebuild.
Omitting it on a rebuild would clear the Companion menu. Exactly one text slot
still has `isEventCapture: 1`; a menu click does not depend on that slot.
Simulator 0.9 or newer can draw the OS menu, while the pinned 0.7.3 simulator
in this repository cannot. A physical G2 must still verify the menu overlay,
item selection, microphone handoff, pagination, and approval/denial gestures
before including this slice in a beta.

### Simulator 0.9.5 check (2026-12-16)

An isolated simulator 0.9.5 install loaded the earlier layout at `cd06fe2` from a
local Vite server. Its automation API opened the contextual menu and selected
each item with `context_menu`, zero to four `down` actions, then `click`.
The WebView event log reported `menuItemClickEvent.itemID` 101, 102, 103,
104, and 105 in order; the HUD showed the corresponding Today, Ask, Remember,
Go, and Agents status cards. Menu open and close sent foreground events 4 and
5, not microphone events. This is simulated input and display evidence; it
does not verify Bluetooth, a signed-in route, live Memory, or physical gestures.

![Five Companion items in simulator 0.9.5](ui/g2-context-menu-simulator-095.png)

![Today status after selecting menu item 101 in simulator 0.9.5](ui/g2-today-menu-selection-simulator-095.png)

The simulator screenshot endpoint returns a transparent RGBA framebuffer. The
previews above composite that framebuffer over black for legibility; their text
and layout are otherwise unchanged. This simulator view does not establish
which permanent system items a specific G2 firmware will show.

---

## SDK display APIs

### Container initialisation

After the bridge connects, `Main.ts` starts `display.init({ ready: true })`
and subscribes to gestures without waiting for artwork. Display startup
failure leaves phone input available. A later update can rebuild the text
page and clear the display warning.

The full app's ready page places the image at `(160,73)` and the instruction at
`(240,177)`. Once the page exists, `updateImageRawData` sends the PNG bytes.
If the WebView reloads while the page still exists, the renderer uses
`rebuildPageContainer` to replace it. If the host lacks image support or
rejects the image container, the renderer tries text alone at `(240,130)`.
If the image transfer fails or takes longer than 1.5 seconds, the queue
can move on and the phone preview omits the orbit. The native instruction
and menu stay in place. An SDK acknowledgment cannot verify optical output.

`pageText()` places the quieter context (brightness 2) at `(24,32)` and the
answer (default brightness 4) at `(24,72)`. Both startup and rebuild paths
set `isEventCapture: 1` on `main`.

### Text update (preferred)

```typescript
await bridge.textContainerUpgrade(
  new TextContainerUpgrade({
    containerID: 1,
    containerName: 'main',
    content: 'Hello, world!',
  })
);
```

### Full rebuild (fallback)

```typescript
await bridge.rebuildPageContainer(
  new RebuildPageContainer({
    containerTotalNum: 2,
    textObject: pageText('Hello, world!', 'Target · API'),
    menuObject: createCompanionMenu(),
  })
);
```

---

## Design guidelines

Even Realities publishes official design guidelines for Even Hub apps:

**Figma:** [Even Realities — Software Design Guidelines (Public)](https://www.figma.com/design/X82y5uJvqMH95jgOfmV34j/Even-Realities---Software-Design-Guidelines--Public-?node-id=2922-80782)

Key guidelines relevant to this app:

- **Color palette:** Green (`#00FF00`) on black (`#000000`) for the MicroLED display.
- **Page margins:** Use the published pixel values for text positioning.
- **Font size:** 21 px is the standard body text size for G2 apps.
- **Contrast:** All foreground elements should use high-contrast green/white tones for legibility on the waveguide display.
- **Brevity:** Responses are displayed on a 5-line screen. AI system prompts should instruct the model to be concise.

The UI in the phone app (ChatView, SettingsView) follows a dark-mode style consistent with the Even brand aesthetic (`styles.css`).
