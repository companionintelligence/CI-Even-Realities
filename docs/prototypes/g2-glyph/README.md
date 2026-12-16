# Companion G2 artwork and Glyph prototype

This directory uses the MIT-licensed stock firmware edition of
[Glyph](https://github.com/gabrielevierti/glyph) to draw the app's ready
artwork and run a separate browser prototype. The package pins the source
commit. The app uses the standard Even SDK with stock firmware.

## Regenerate the ready artwork

Start at the repository root with Node.js 20.19+ on the 20.x line, or
Node.js 22.12 or newer.

```bash
cd docs/prototypes/g2-glyph
npm ci
node render-orbit.mjs
```

[`render-orbit.mjs`](render-orbit.mjs) uses `GlyphRaster` and
`@napi-rs/canvas` to write the 256 × 96 px grayscale
[`orbit.png`](../../../ci-glasses-app/src/glasses/orbit.png). The phone
preview and glasses renderer import that file directly. Regenerate it when
changing the artwork. An ordinary app build uses the checked-in PNG and
doesn't need the prototype dependencies.

![Ready screen in Even Hub simulator 0.9.5](../../ui/g2-orbit-simulator-095.png)

The app sends the image once at launch. **Hold to ask** is native text and
remains available if the image fails. The first status or reply replaces
the orbit with an unframed text layout. The page count sits beside the
target so the answer keeps all five lines. See the
[display reference](../../glasses-display.md) for fallback behavior and
gesture handling. Physical G2 contrast and interaction checks are still open.

## Run the sample cards

From this directory after `npm ci`, run the browser study for Today,
Scan/Memory, Compass, and Agents.

```bash
npm run build
npm run dev
```

Open the address printed by Vite. The preview shows immediate output beside a
simulated Bluetooth delivery. Scroll or press the arrow keys to switch cards.
The content and progress bars are illustrative. No Scan, Memory, Compass,
Portal, Hub, or Terminal API is called.

The [Today](preview.png), [Go](preview-go.png), and
[Agents](preview-agents.png) previews were captured from the Glyph browser
simulator after the simulated Bluetooth delivery settled. These sample cards
run only in the browser study. The app owns its Even SDK event handling,
menu, and streaming text updates.

## Design constraints

- Use one small icon region and native text for fast updates over BLE.
- Fit each card into the 576 x 288 HUD with no overflow; use brightness and
  spacing for hierarchy on the G2's monochrome display.
- Keep actions explicit. A contextual menu can jump to Today, Ask, Remember,
  Go, and Agents; the phone handles camera capture, account setup, and detailed
  approvals.
- Keep private content off the idle HUD until the user opts in and the
  installed build passes lock-screen and privacy checks.
