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

The G2 display renders text in a fixed-size font. The app uses three native
text containers: a static Companion label, a state/selected-target label, and
a framed 528 px answer area. The answer area has a 1 px border and 10 px
padding on each side, leaving 506 px for text within the 576 × 288 canvas.
Only the answer area captures gestures.
This follows the native-text approach explored in the stock-firmware
[Glyph study](https://github.com/gabrielevierti/glyph) while preserving the
existing Even Hub SDK renderer and its streaming path.

| Parameter | Value |
|---|---|
| Usable answer width | 506 px |
| Font size | ~21 px |
| Character width ratio | 0.55 (average char width / font size) |
| Characters per line | ≈ 43 (`floor(506 / (21 × 0.55))`) |
| Lines per screen | 5 |

These values are defined as constants in `GlassesRenderer.ts`:

```typescript
const DISPLAY_WIDTH_PX  = 506; // card width minus border and padding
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

![Companion HUD prompt preview in the Even Hub simulator](ui/g2-hud-phone-preview.png)

The second phone screenshot uses the `?screen=prompt` simulator route. Its
approval card is synthetic and cannot authorize a real agent action. It shows
the HUD's brand, `ACTION / REVIEW` context, and deliberate double-tap approve
versus single-tap deny mapping. The simulator's glasses screenshot endpoint
returns a solid green frame on both this branch and unchanged main, so the
physical glasses layout still needs checking.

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

When there are multiple pages, the last line of each page is replaced with a page indicator:

```
[1/3]
[2/3]
[3/3]
```

This reserves one line for navigation feedback, giving 4 lines of content per page when a response spans multiple screens.

---

## Pagination

### Example

Input text: `"The quick brown fox jumps over the lazy dog. And then the fox ran away into the forest."` (≈ 88 characters)

After word-wrap (43 chars/line):

```
Line 1: "The quick brown fox jumps over the lazy"
Line 2: "dog. And then the fox ran away into the"
Line 3: "forest."
```

Paginated at 5 lines/screen → 1 page (no indicator needed):

```
Screen 1:
  The quick brown fox jumps over the lazy
  dog. And then the fox ran away into the
  forest.
```

---

## BLE update strategy

The G2 communicates over BLE which has limited throughput. Sending a display update on every streamed token would cause:

- **Flickering** on the display
- **BLE buffer overflow**
- **Excessive battery drain**

`GlassesRenderer.displayStreaming()` therefore **throttles** BLE writes:

```typescript
const STREAMING_THROTTLE_MS = 150;
```

During streaming:
- A display update is sent **at most once every 150 ms**.
- The **last page** of the accumulated response is shown (auto-scrolling to the most recent content).
- A **final guaranteed update** is sent when the stream ends, showing page 1 of the full paginated response.

After streaming completes, the user can navigate pages with ring gestures.

### Update method priority

The SDK provides two methods for updating the display. `GlassesRenderer` tries the faster one first:

1. **`textContainerUpgrade`** — Updates the answer for each throttled stream flush. The state label changes only when the view changes (ready, listening, answer, prompt, etc.).
2. **`rebuildPageContainer`** — Rebuilds all three slots if an update fails (e.g. after display sleep).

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
is attached to the same page as the three text slots. The OS keeps its own
Display off, Brightness, and Close items around these five Companion actions.
The menu click is a separate `menuItemClickEvent`, so the handler returns before
tap, double-tap, scroll, or microphone routing. Unknown menu IDs also return
without falling through to a tap. A pending approval, voice capture, or agent
turn is not replaced by menu guidance.

| Item | ID | Current behavior |
|---|---:|---|
| Today | 101 | Says the next-action Widget is planned and points to phone Home. |
| Ask | 102 | Shows the route state learned from phone Test Connection and explains the long-press voice gesture. A route check does not prove chat or STT. |
| Remember | 103 | Gives Memory setup guidance. It only calls a route advertised when the authenticated Hub capability check passed **and** Memory is the selected target. No recall starts from a menu tap. |
| Go | 104 | Says Compass guidance is not connected to this HUD and points to the phone. |
| Agents | 105 | Points to native Even Terminal for live coding; Companion status handoff remains planned. |

`menuObject` is present on both the startup page and every fallback rebuild.
Omitting it on a rebuild would clear the Companion menu. Exactly one text slot
still has `isEventCapture: 1`; a menu click does not depend on that slot.
Simulator 0.9 or newer can draw the OS menu, while the pinned 0.7.3 simulator
in this repository cannot. A physical G2 must still verify the menu overlay,
item selection, microphone handoff, pagination, and approval/denial gestures
before including this slice in a beta.

### Simulator 0.9.5 check (2026-12-16)

An isolated simulator 0.9.5 install loaded this branch at `cd06fe2` from a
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

### Glyph-inspired native text hierarchy

The [Glyph visual study](prototypes/g2-glyph/README.md) suggested keeping the
brand and context quieter than the answer. The main app still owns its
Even SDK event handler and uses native text containers; it now sets text
brightness to 3 for the brand, 2 for the context, and the default 4 for the
answer. It retains the lightweight streamed text updates and the existing
microphone, menu, paging, and approval routing intact. Simulator 0.9.5
accepted the changed containers and rendered this ready card; on-glasses
contrast remains a beta QA check.

![Native ready card with Glyph-inspired text hierarchy in simulator 0.9.5](ui/g2-ready-tone-simulator-095.png)

---

## SDK display APIs

### Container initialisation

Called once after the bridge is ready:

```typescript
const container = new CreateStartUpPageContainer({
  containerTotalNum: 3,
  textObject: pageText('', 'READY / ASK'),
  menuObject: createCompanionMenu(),
});
await bridge.createStartUpPageContainer(container);
```

`pageText` is the renderer's internal layout helper. It puts `brand` at
`(24,14)`, `context` at `(24,49)`, and the input-capturing `main` card at
`(24,85)`. Exactly one slot has `isEventCapture: 1`.

### Text update (preferred)

```typescript
await bridge.textContainerUpgrade(
  new TextContainerUpgrade({
    containerID: 1,
    containerName: 'main',
    content: 'Hello, world!\n[1/2]',
  })
);
```

### Full rebuild (fallback)

```typescript
await bridge.rebuildPageContainer(
  new RebuildPageContainer({
    containerTotalNum: 3,
    textObject: pageText('Hello, world!\n[1/2]', 'ANSWER / TARGET API'),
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
