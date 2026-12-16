# CI Companion · Daily Utility · Routines

**Submitted 16 December 2026 at 1:50 PM Pacific.** The [publisher listing](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses/store-listing)
confirmed **In review** for CI Companion 0.6.0. The Daily Utility panel independently
confirmed **Entry received**, **Routines**, **Entry version v0.6.0**.
Approval and public release remain pending. No replacement was submitted.

All seven [listing](routines-listing.md) checks passed. The first attempt failed
at the challenge status check. After verifying that no review was recorded,
we reloaded the listing, chose 0.6.0 again, restored the Routines selection
and submitted successfully. The Builds view still displayed 0.6.0 as Beta
and 0.5.6 as Private. Use the store listing's review and participation panels
to track this entry. Do not submit a duplicate.

After review approval, choose **Publish to Even Hub** and verify public release
**before 8 AM Pacific on Sunday, 20 December 2026** (21 December at 00:00 GMT+8).
The [Daily Utility rules](https://hub.evenrealities.com/challenge#full-rules) allow
no grace period. The [campaign terms](https://support.evenrealities.com/hc/en-us/articles/18461680167695-Even-Hub-Developer-Campaign-Terms-and-Conditions)
apply to entries by an authorized representative.

## What changed

The [offline release](https://github.com/companionintelligence/CI-Even-Realities/blob/528c7772e1795d64488d44227d8516bf9e4f0c41/ci-glasses-app/routines/app.json) opens a daily departure checklist on G2. Swipe to select an item and tap to check or undo. Checking an item advances to the next unfinished one. Start with Keys, Wallet and Work badge or edit up to eight plain-text labels on the phone. The phone saves progress locally and clears the checks when the local date changes.

After installation the checklist needs a paired phone running the Even Realities app. It requests no plugin permissions and requires no Companion sign-in, Hub, microphone, remote service or subscription. The [connected CES builds](staging-beta-prep.md) use a separate build target. See the [offline listing and challenge text](routines-listing.md) for 0.6.0.

Even rejected 0.5.2 over native exit behavior. In [0.6.0](https://github.com/companionintelligence/CI-Even-Realities/blob/528c7772e1795d64488d44227d8516bf9e4f0c41/ci-glasses-app/src/routines/glasses.ts), a root double-tap requests the system exit dialog with `shutDownPageContainer(1)`. The browser test verifies the request. Confirm the actual dialog, cancellation, exit and phone view closure on the paired device.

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

The wearer reported that the checklist worked on G2 but the exit dialog did
not appear on the **Developer hub** install. The native simulator trace
confirmed that a double-tap sent mode 1 and received an acknowledgment.
Neither of those install paths validates the native exit dialog.

The phone initially lacked the Beta tab. The publisher sent the owner a
fresh invitation. Once accepted, Testing group showed exactly one Active
tester and My plugins displayed Beta again. At 13:38 PST the phone installed
**Beta 0.6.0** through that tab. Reopening the checklist retained both prior
checks, with Work badge selected. Even went into the background at 13:39 PST.
At 13:47 PST the phone reopened on the same 2 of 3 state, with Work badge
selected. This verifies retention across backgrounding and another app.
Mirroring was available during this interval, so this observation alone does
not verify the lock screen, gestures or what appeared on the lenses.

### Separate 0.6.1 candidate

[Source 3ff790d](https://github.com/companionintelligence/CI-Even-Realities/commit/3ff790d0c7fa883085421457e16770440b341014)
adds a retry hint on G2 if the host rejects the native exit request or does
not acknowledge it within three seconds. It handles double taps delivered
as system, list or text events. The phone reports requests without claiming
the wearer saw the dialog. The handler never forces exit or imitates the
system confirmation. All 413 app tests and six network allowlist tests passed.
Both phone widths passed, including cancel and return to the checklist.
Seven simulator frames passed with zero console errors. Lint reported the
existing 15 warnings and no errors.

The local 0.6.1 package is 92,716 bytes with SHA-256
`af76e000cb493a40723d2d15842058f4b94a2b965b58f436a6f1a1c46af7c58c`.
Keep its results separate from 0.6.0.

## Reproduce the offline package

Use the exact **0.6.0 commit 528c777** with Node 22.24.0 and read access to the project’s private packages. Run the following from the repository root. The `pack:routines` target type-checks, builds, runs [offline bundle checks](../ci-glasses-app/scripts/verify-routines.mjs) and packs the result. The regular `pack:ehpk` script targets the connected build.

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
