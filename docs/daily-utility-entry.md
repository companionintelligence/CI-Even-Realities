# CI Companion · Daily Utility · Routines

**Device record at 13:30 PST on 16 December 2026.** The [Even Hub publisher](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses/builds) showed 0.6.0 in **Beta**. The 0.5.6 connected package remained private. The [listing](routines-listing.md) showed all seven review items checked, the new screenshots and the saved Routines selection. This records the pre-submission state.

Complete registration, review approval **and public release before 8 AM Pacific on Sunday, 20 December 2026** (21 December at 00:00 GMT+8). The [Daily Utility rules](https://hub.evenrealities.com/challenge#full-rules) allow no grace period. The [campaign terms](https://support.evenrealities.com/hc/en-us/articles/18461680167695-Even-Hub-Developer-Campaign-Terms-and-Conditions) apply to entries by an authorized representative.

## What changed

The [offline release](../ci-glasses-app/routines/app.json) opens a daily departure checklist on G2. Swipe to select an item and tap to check or undo. Checking an item advances to the next unfinished one. Start with Keys, Wallet and Work badge or edit up to eight plain-text labels on the phone. The phone saves progress locally and clears the checks when the local date changes.

After installation the checklist needs a paired phone running the Even Realities app. It requests no plugin permissions and requires no Companion sign-in, Hub, microphone, remote service or subscription. The [connected CES builds](staging-beta-prep.md) use a separate build target. Use the [offline listing and challenge draft](routines-listing.md) for 0.6.0.

Even rejected 0.5.2 over native exit behavior. In [0.6.0](../ci-glasses-app/src/routines/glasses.ts), a root double-tap requests the system exit dialog with `shutDownPageContainer(1)`. The browser test verifies the request. Confirm the actual dialog, cancellation, exit and phone view closure on the paired device.

## Build and test record

The [release source](https://github.com/companionintelligence/CI-Even-Realities/commit/528c7772e1795d64488d44227d8516bf9e4f0c41) produced two matching packages. The signed-in publisher accepted the upload and displayed the version and changelog. The optional CLI account check required its own login and did not run successfully.

| Check | Evidence at the snapshot |
| --- | --- |
| Package | `com.companionintelligence.ciglasses` · 0.6.0 · 92,388 bytes |
| SHA-256 | `c3b8ee39e6ad49121920755c10e0ecf574f5e1a99ffb29e6771276ab8dc4cec9` |
| Tooling | Even Hub CLI 0.3.1 · SDK 0.0.16 · minimum Even App 2.2.10 |
| Automated tests | 405 app tests and six network allowlist tests passed. The allowlist tests cover the connected target. The offline verifier separately checks for an empty permission list and bundled resources. |
| Browser | 320 and 390 CSS pixels passed with a simulated Even host, ring and glasses input, edit validation, local persistence, date change and native exit request. |
| Native Even simulator 0.9.5 | Seven 576 × 288 frames passed. Focus and check states matched at launch, after each of three checks, on swipe, undo and redo. No blank slots or overflow. The final console recorded 36 entries, zero errors and zero failed fetches. |
| Installed iPhone | The owner installed the same 0.6.0 via Developer hub while the build was temporarily private. The phone showed the version, the three default items and no sign-in. Checking Keys changed progress to 1 of 3 and moved selection to Wallet. The publisher then restored Beta. |

The tester table displayed loading and empty states together and the phone
did not display the Beta tab. A Developer hub install cannot establish the
locked-phone Beta behavior. Keep the phone UI evidence separate from wearer
observations and the native simulator.

## Reproduce the offline package

From a clean checkout with Node 22.13+ and read access to the project’s private packages, run the following from the repository root. The `pack:routines` target type-checks, builds, runs [offline bundle checks](../ci-glasses-app/scripts/verify-routines.mjs) and packs the result. The regular `pack:ehpk` script targets the connected build.

```sh
cd ci-glasses-app
npm ci
npm test
npm run pack:routines
wc -c < routines/ci-companion-routines.ehpk
shasum -a 256 routines/ci-companion-routines.ehpk
```

Compare both values with the record above. If the artifact differs, identify the change before attributing results to the Beta package.

### Browser and simulator

The following macOS example keeps the QA tools and screenshots outside the checkout. Run from `ci-glasses-app/` after packaging. The native simulator requires a desktop session and ImageMagick 7 (`magick`). The project’s default simulator dependency is older.

```sh
qa="$(mktemp -d)"
npm install --prefix "$qa" --no-save --no-package-lock playwright@1.64.1 @evenrealities/evenhub-simulator@0.9.5
"$qa/node_modules/.bin/playwright" install chromium
NODE_PATH="$qa/node_modules" ROUTINES_SCREENSHOTS="$qa/phone" node scripts/check-routines-browser.mjs
platform="$(node -p 'process.platform + "-" + process.arch')"
sim="$qa/node_modules/@evenrealities/sim-$platform/bin/evenhub-simulator"
node scripts/check-routines-simulator.mjs "$qa/glasses" "$sim"
printf 'QA captures in %s\n' "$qa"
```

The [browser checks](../ci-glasses-app/scripts/check-routines-browser.mjs) serve bundled resources through Playwright and reject unexpected requests. The [simulator checks](../ci-glasses-app/scripts/check-routines-simulator.mjs) serve the compiled app on loopback, drive the official simulator and stop both processes. The output directory contains black-background PNGs for viewing and transparent originals in `raw/`. Review `01-ready.png`, `02-keys.png`, `04-complete.png` and `06-undo.png` against the live glasses.

## Device verification and submission

1. Confirm an **Active** tester and 0.6.0 in [Beta Testing](https://hub.evenrealities.com/docs/test/beta-testing). Install through the Beta tester section and check the version in the phone footer. Record the phone model, OS, Even App version and G2 firmware.
2. Keep Bluetooth connected. With internet unavailable, launch from the glasses menu. Complete the list, swipe and undo, edit an item on the phone and reopen the app. Check same-day progress and the next local day’s reset. Keep the phone locked for five minutes, including two minutes idle, and test both temple and ring input. Unlock, use another app, lock again and recheck the session.
3. Double-tap, cancel the system dialog and continue. Double-tap again and confirm exit. Verify the phone view closes and Conversate launches without restarting G2. Record the observed results separately from [Even’s review checklist](https://hub.evenrealities.com/docs/ship/app-submission).
4. In [Store listing](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses/store-listing), update the [listing fields and artwork](routines-listing.md). Under **Publish to hub**, select 0.6.0 and choose **Add to submission → Routines**. The single description allows 2,000 characters for the everyday task and substantive changes.
5. Review the terms, choose **Save selection**, then **Submit for review**. Verify the review and challenge records independently. If registration alone fails, retry against the same review. After approval choose **Publish to Even Hub** and confirm public availability before the cutoff.

Judges give user value and usage evidence 30% each. Track fit and usability/reliability receive 20% each. Even measures activity during the entry window. Developer installs and repeat installs add no new users. Insufficient evidence can be marked N/A.
