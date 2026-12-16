# Six G2 lens layouts

Verified in the native Even Hub simulator 0.9.5 on 16 December 2026 with SDK 0.0.16. The six frames use synthetic content. No agents, microphone, location, Memory records or staging account are involved. The fixture exercises display and swipe routing only. The listening graphic is static.

![Six unscaled simulator captures in reading order, showing a checklist, completion, memory, direction, a coding task and listening](frames.png)

## What passed

The [fixture](demo.mjs) draws one 144 × 96 [stock Glyph ridge](../prototype/ridge.png) at (36, 94). It keeps that image across the first two frames. The first swipe updates native text, the second swaps the image slot for a text mark, and the remaining swipes use text updates. The three rows stay at x = 208 and y = 76, 124 and 172. Each is 348 × 38 pixels. Only the middle row captures events.

The [capture script](capture.mjs) sent five downward swipes through the simulator’s automation API. Each 576 × 288 frame settled on two identical successive captures and differed from the previous frame. All four slots had visible pixels. The brightest green values for the text rows were 197, 255 and 197 respectively. No visible pixels were detected outside the slots. No simulator console errors were reported. The proof sheet places the native frames on black at original size with narrow gutters.

## Reproduce from the repository root

Use a graphical desktop, Node 22.13 or newer, ImageMagick 7 and the project dependencies already installed in `ci-glasses-app`. The temporary install below keeps the newer simulator separate from the app’s locked dependencies.

```sh
qa="$(mktemp -d)"
npm install --prefix "$qa" --no-save --no-package-lock @evenrealities/evenhub-simulator@0.9.5
platform="$(node -p 'process.platform + "-" + process.arch')"
node docs/g2-design/lens/capture.mjs "$qa/node_modules/@evenrealities/sim-$platform/bin/evenhub-simulator"
```

This regenerates `frames.png` in this folder. The script serves only four fixture resources on loopback, launches its own simulator and closes both processes after capture. The [stock display contract](https://hub.evenrealities.com/docs/build/display) describes the container and image rules. Verify perceived brightness, text readability, actual BLE transfer time and exit on a [physical Beta install](https://hub.evenrealities.com/docs/test/beta-testing) before making hardware claims.
