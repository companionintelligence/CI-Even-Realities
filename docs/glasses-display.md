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
7. [SDK display APIs](#sdk-display-apis)
8. [Design guidelines](#design-guidelines)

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

The G2 display renders text in a fixed-size font. The app uses two native text
containers: a static Companion label and a framed 528 px answer area. The
answer area has a 1 px border and 10 px padding on each side, leaving 506 px
for text within the 576 × 288 canvas. Only the answer area captures gestures.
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

![Companion HUD phone preview in the Even Hub simulator](ui/g2-hud-phone-preview.png)

The image shows the **phone WebView preview** in the desktop Even Hub
simulator. The ready text appears after the renderer sends that same status to
the simulated G2. This is not a photograph of the glasses or a
physical-device acceptance result.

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

1. **`textContainerUpgrade`** — Lightweight content-only update. Used when the container already exists.
2. **`rebuildPageContainer`** — Full container rebuild. Used as a fallback when the lightweight update fails (e.g. on first use after a display sleep).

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

---

## SDK display APIs

### Container initialisation

Called once after the bridge is ready:

```typescript
const container = new CreateStartUpPageContainer({
  containerTotalNum: 1,
  textObject: [
    new TextContainerProperty({
      containerID: 1,
      containerName: 'main',
      xPosition: 0,
      yPosition: 0,
      width: 488,
      height: 288,
      isEventCapture: 1,
      content: '',
    }),
  ],
});
await bridge.createStartUpPageContainer(container);
```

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
    containerTotalNum: 1,
    textObject: [
      new TextContainerProperty({
        containerID: 1,
        containerName: 'main',
        xPosition: 0,
        yPosition: 0,
        width: 488,
        height: 288,
        isEventCapture: 1,
        content: 'Hello, world!\n[1/2]',
      }),
    ],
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
