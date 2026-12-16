# Companion G2 Glyph concept

This is a **sample-data visual prototype**, not the submitted Even Hub plugin.
It tests a compact HUD treatment for Today, Scan/Memory, Compass, and Agents
using the stock-firmware, MIT-licensed edition of
[Glyph](https://github.com/gabrielevierti/glyph). The dependency is pinned to
the source commit used for the preview. It does not use Glyph CFW or require
flashing the glasses.

```bash
npm install
npm run build
npm run dev
```

Open the address printed by Vite. The preview shows immediate output beside a
simulated Bluetooth delivery. Scroll or press the arrow keys to switch cards.
The content and progress bars are illustrative. No Scan, Memory, Compass,
Portal, Hub, or Terminal API is called.

The [Today](preview.png), [Go](preview-go.png), and
[Agents](preview-agents.png) previews were captured from the Glyph browser
simulator after the simulated Bluetooth delivery settled. They are not an
Even Hub beta or physical G2 screenshot. The production app still
uses its existing Even SDK renderer until its event, permission, network, and
on-device acceptance gates pass.

Design constraints to carry into the app:

- Use one small icon region and native text for fast updates over BLE.
- Fit each card into the 576 x 288 HUD with no overflow; use brightness and
  spacing for hierarchy on the G2's monochrome display.
- Keep actions explicit. A contextual menu can jump to Today, Ask, Remember,
  Go, and Agents; the phone handles camera capture, account setup, and detailed
  approvals.
- Keep private content off the idle HUD until the user opts in and the
  installed build passes lock-screen and privacy checks.
