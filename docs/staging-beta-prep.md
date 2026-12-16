# G2 CES staging beta

## Owner beta 0.5.6

On 16 December 2026 the [Even publisher](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses)
initially showed 0.5.6 published to Beta, 0.5.5 Private, and one active tester
matching the owner. The installation notes below cover the later channel
change. No invitations or public review requests were sent. The isolated
CES guest runs the matching Bridge through an app-specific image override.
The production Hub and the Marketplace image pin are unchanged.

The [app source](https://github.com/companionintelligence/CI-Even-Realities/commit/ed7dc155df380760e9ca6c0d4557a433b1ff17f9)
and [Bridge source](https://github.com/companionintelligence/CI-Even-Realities/commit/03e93f8e06c6992053a2db800c6749a5f2e568c7)
work together. The older Marketplace Bridge 0.1.1 lacks the new directory
and chat history. With that version, the CES beta offers the known local
Companion route after an authenticated check and keeps chats in the app.

### How to switch

1. Open **Chats**. Tap **+** or the current destination. Search by name,
   filter by **Agents** or **Models**, then select a result to start a new
   conversation. A new chat starts without another agent's messages.
2. On G2, choose **Agents**, swipe to browse and tap a destination. Selection
   alone sends no message. Hold the glasses touchbar to ask and release to
   send. The phone shows when the hold arrives, audio starts and speech
   is being transcribed.
3. Open a chat in **Chats** to continue with its original agent, model and
   Memory setting. Tap a running chat to view its progress. The list checks
   for updates every six seconds while visible. A Hub-backed streaming
   response can continue when switching away. Finish recordings, synchronous
   requests and pending permission decisions before changing destinations.
4. **G2 guide & Even Terminal** opens pairing help. Native Even Terminal and
   sessions started outside this Bridge are separate. The list covers
   owner-authorized Bridge conversations. See [privacy](privacy.md) for
   the one-hour idle limit and [Bridge configuration](../agent-hub/README.md)
   for gateway and model access. OpenCode requires opt-in and currently
   rejects Memory augmentation.

### Evidence on 16 December 2026

- On 0.5.5 the phone showed an empty conversation after a recipient change.
  Test Connection reported the signed-in owner's selected Hermes route as
  unavailable. Transcription was configured. Neither reported voice attempt
  appeared in the watched chat or speech services. This does not identify
  where capture or upload stopped. The earlier Bridge could silently
  substitute its default model for missing Hermes. The new Bridge rejects
  unavailable explicit destinations.
- The isolated guest has no Hermes, OpenClaw or OpenCode gateway. The
  deployed Bridge discovered two model IDs in the actual pool, `ci-companion:latest`
  and `qwen2.5:1.5b`. Both refer to the same model. No agent answers were
  verified on the real guest.
- After the app-only restart the Bridge, Portal signing keys, Hub owner
  check, private speech model and pool directory returned HTTP 200.
  All seven tested API routes accepted the Even WebView preflight with
  HTTP 204 and denied both missing and invalid authorization with HTTP 401.
- The candidate image ran in a disposable container with synthetic owner
  identities and services. It passed access checks, streaming and nonstreaming
  chat, history isolation, and rejection of a changed model on resume.
  The final server suite passed 250 tests, including timer-driven idle
  expiry without subsequent requests and redaction of spoken credential
  patterns in chat titles and replies. See [guest recovery](ces-g2-guest-recovery.md)
  for the active image ID and rollback steps.
- The app passed 377 tests and six network tests. Lint reported 15 warnings
  and no errors. Mobile browser tests with a simulated Even host and sample
  conversations exercised search, live detail, pool selection, agent resume,
  and history isolation at 390 and 320 CSS pixels. These tests used simulated
  gestures and cannot establish physical microphone or display behavior.
- Two packs from the same compiled output matched, 192,753 bytes, minimum
  Even App 2.2.10, SDK 0.0.16, Node 22.24.0.
  SHA-256 `23610b96a244df59d8fde32e53fb338bde2a67fe5dba672f5f9be8964a1cbf0a`.

### Installed 0.5.6 and signed-in checks

Even App 2.5.0 did not show the Beta tab under My plugins. Developer hub
offered the newest private version, 0.5.5. After the publisher temporarily
moved 0.5.6 to **Only me**, the Developer hub update installed 0.5.6 in place.
No plugin was removed. Settings confirmed **Account · CES 0.5.6** and the first
tab read **Chats**. The publisher then restored the same build to Beta.
The group table displayed an empty-state message alongside loading indicators
after restoration. Recheck active membership before relying on Beta access.
The device check used the private install. Verify a separate Beta-channel
install for the glasses menu and locked-phone lifecycle before review.

After signing in again through Portal, the live phone picker showed
Companion selected and the two local IDs listed above. The day-trip shortcut
returned a five-item checklist in chat and the G2 preview. The staging
service returned HTTP 200 for the shortcut in 3.36 seconds. From 12:41:14
through 12:48:54 PST the guest recorded that one chat and zero transcriptions.
The physical microphone and lens display still need a wearer check.
See the [challenge plan](daily-utility-entry.md) for the remaining public
release work.

## Local 0.5.7 candidate

The [client changes](https://github.com/companionintelligence/CI-Even-Realities/commit/31777e724cceeadefd3ee0037b1785c1fb1a6d22)
restore a sign-in action after a failed refresh, clear expired sessions
with no refresh token and wait for the first G2 agent list to load.
The Settings version comes directly from the package manifest.
Tests cover gestures during discovery and cancellation after navigation.
384 client tests and six network tests passed. Type checking and the
production build passed. Lint reported 15 warnings and zero errors.
Browser tests with a simulated Even host exercised selection, chat resume,
session separation and the sign-in action after an intentional HTTP 401.
Two packs from a clean output directory matched at 193,061 bytes,
SHA-256 `ca135ffa96504928babdceb3068e6c86205aa613a10a350c3754089d91521df8`.
This build has not been uploaded, installed or submitted for review.

## Follow-up build 0.5.5

The [Even publisher](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses)
previously listed 0.5.5 as the published **Beta** with a single Active tester,
the project owner. It replaced 0.5.4 in the Beta slot.

The [0.5.5 source](https://github.com/companionintelligence/CI-Even-Realities/commit/234a8a3b0b7eb631b99fa7c3a1a3cee62782d96b)
passed 349 app tests and six network tests. Lint reported 15 warnings and
no errors. Two packages from the same compiled output matched byte for byte.
The Even CLI and live registry agreed on minimum Even App 2.2.10.

- 184,487 bytes, EHPK, Node 20.19.0, SDK 0.0.16
- SHA-256 `b6fb05d698983328f1fd8f6940409cffe4d7dea7b3b69746cf195465fb1a1ed5`
- Ring navigation is unchanged. An identified ring hold or release cannot
  start or end a temple recording. The app waits for the selected microphone’s
  first frame before showing “Listening”. It closes the mic on release, drains
  queued frames for 120 ms, and drops empty or sub-250 ms recordings locally.
- The app no longer dispatches a second, session-wide cancel alongside a new
  streaming request. The Hub already supersedes the prior stream on the same
  session. A stream ending without text now gives a retry hint.
- The Ollama preset uses the installed alias on this Hub. The local model is
  instructed to keep answers short and explain its lack of personal Memory.

### Host verification of the updated client

Using an owner-authorized staging session and the actual 0.5.5
`ApiAdapter` and `WhisperSTT` code from Node, the HTTPS connection and
origin checks passed. An 11-word synthetic sample transcribed successfully.
Six consecutive streamed turns reused one session ID and each yielded the
expected answer. The fifth completed and the sixth correctly reported no
Memory access. A separate app test covers voice release through the UI
and verifies that completed turns do not trigger session cancellation.
These checks exclude the physical microphone, lens display and lock cycle.

### Installed beta check, 16 December 2026

The owner’s iPhone installed 0.5.5 from **My plugins → Beta** in Even App.
The plugin entry and CI Companion Settings both showed 0.5.5. The staging
sign-in survived the update. Ask showed the compact orbit and “Hold to ask”
in the G2 preview.

One shortcut and five typed questions returned answers in the same
conversation, including after returning from another app. The staging Hub
returned HTTP 200 for all six chats. The fifth and sixth completed in
155 ms and 92 ms on the server. Neither stalled or showed an empty answer.

The phone showed each answer in chat and the G2 preview. The app updates
that preview after the [display write](../ci-glasses-app/src/Main.ts#L719)
completes. The Hub received no transcription requests during these six
turns. The wearer still needs to check voice input, repeated spoken
questions and visibility on the lenses on 0.5.5.

## First installed package

[CI Companion 0.5.4](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses)
was uploaded privately on 16 December 2026. The owner updated from 0.5.3 in
Even App’s Developer hub and launched the full app. The Home screen reported
“Even app ready”. Settings showed the paired Bridge, confirmed staging
discovery and opened the Portal sign-in page. The staging owner signed in.
Test Connection verified local chat and speech and showed Memory unavailable.
A day-trip shortcut produced a checklist. The publisher later promoted this
build to Beta with only the verified owner Active.

During the installed 0.5.4 test, the phone displayed a transcription failure
after a ring press. No matching request reached the speech service. Five later
voice requests returned HTTP 200 from speech. The model completed four replies.
The fifth ended in a cancellation and the phone showed a loading placeholder.
A regression test reproduces the client behavior that could cause the race.
The guest logs cannot prove the source microphone or the cause of the first
failed recording. The phone preview is separate from physical lens evidence.

This package is tied to the CES demo Hub and a single registered staging
owner. Keep it off the public channel. Production needs a general gateway and
separate QA. No private token, tester address or subject belongs in the build.

| Item | Value |
| --- | --- |
| Source | `a43c60f42d35af0e7977f371bf247c9f6009a0dc` |
| SHA-256 | `8647a69e2213c33f3e4bd23f4fac382a6f50b4736b932f5af6103a7350973236` |
| Package | `com.companionintelligence.ciglasses`, 183,804 bytes, EHPK |
| Toolchain | Node 20.19.0, Even CLI 0.3.1, SDK 0.0.16, minimum Even App 2.2.10 |
| Checks | 336 app tests and 6 allowlist tests passed. Lint reported 15 warnings and no errors. |
| Staging Portal | [Exact WebView origin change](https://github.com/companionintelligence/CI-Portal/commit/690140de3ec75db6bead0479f719608e235ce6f4) deployed to staging only |

Build from `ci-glasses-app/` at the recorded revision using locked dependencies
and `npm run pack:ehpk`. The optional CLI availability check requires a CLI
login. The signed-in publisher accepted the actual upload. Verify the package
hash before using a local copy. Even builds are immutable. Increment the
version for a replacement.

## Route and identity

The manifest and CSP allow only the staging Portal and the exact installed
Glasses Bridge HTTPS origin. The two URLs are in `ci-glasses-app/app.json`.
Use the shipped defaults for the demo. Existing local settings can override
them. Verify Companion sign-in mode, model `ci-companion`, route `local-llm`,
Chat Completions and the exact Bridge URL with no trailing slash. Speech
uses `Systran/faster-whisper-tiny`. Keep Memory augmentation off. This guest
has no configured Memory or agent gateways. Native Even Terminal is separate.

The paired Hub passed its public health check. The installed Marketplace
Bridge matches the 0.1.1 catalog digest and requires a current staging owner.
On a host, the owner completed authorization code + PKCE. A second exchange
with the observed phone origin and full app scopes also succeeded. The
[network preflight](g2-network-origin.md#safe-internal-ces-path) passed with
Memory disabled. Anonymous calls were denied. Authenticated chat streamed
the correct arithmetic result and a synthetic WAV yielded 11 words. Both
requests passed the WebView origin check. No test token was copied to the phone.

The installed WebView used `http://127.0.0.1:26102` across launches and the
0.5.4 update. If the port changes, check Settings → Staging sign-in diagnostics
again. A new staging deployment can also replace the Portal patch while its
source remains on a topic branch. Never wildcard the loopback port or enable
cookies for the app’s API calls. Follow the [guest recovery guide](ces-g2-guest-recovery.md)
after a Hub or Bridge update.

## Device acceptance

1. Verify the owner is Active and 0.5.6 is the selected build in
   [Even Beta](https://hub.evenrealities.com/docs/test/beta-testing). Install
   from the beta tester section. Check the glasses menu entry and confirm
   **CES 0.5.6** under Account on the phone.
2. Sign in through staging Portal in the installed phone app. Confirm the
   signed-in account, run Test Connection and send a short typed question.
3. Hold the G2 touchbar, speak a question and release. Check transcription,
   the physical lenses and a second turn. Verify the phone microphone with a
   separate deliberate recording. Exercise pause, exit, relaunch, refresh
   and a five-minute phone lock. Record failures by build and surface.
4. Keep public review separate. Confirm denial of a valid non-owner token
   and complete the reviewer account, listing and public gateway work first.

## Owner display check

On 2026-12-16 the [Even publisher](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses)
listed **0.5.3 Private** alongside **0.5.2 Rejected**. The 0.5.3 build came
from the separate `preview/` target at `ca0fed362eacaee657ce39d8402e3d0e785b59b3`.
It is 160,054 bytes with SHA-256
`2daf9909f9e90068fbae337dcd5f9ed62b830f4344cb2f7335728fa7ab15b560`.
Keep this diagnostic private. It uses the same package ID as the full app.
There is no recording, sign-in, agent request, or note upload. Its single
network permission allows the user to test staging discovery without cookies.

To reproduce the upload, use that exact revision and run the following from
`ci-glasses-app/` after installing the locked dependencies.

```sh
./node_modules/.bin/tsc -p preview/tsconfig.json
./node_modules/.bin/vite build preview
cd preview
../node_modules/.bin/evenhub pack app.json dist --sdk-ver 0.0.16 --output CI-Companion-Private-Display-0.5.3.ehpk
shasum -a 256 CI-Companion-Private-Display-0.5.3.ehpk
```

In Even App, open **My plugins → Developer hub → CI Companion**. Confirm the
installed page shows **Private 0.5.3**. The original package uses the full
app's “Hold to ask” graphic to test the display. A hold only reports a
gesture on the phone. Send a sample note and clear it, then check the lenses.
Under **Staging connection**, record the origin and discovery result without
copying any credentials. Discovery alone cannot prove the sign-in callback
or token exchange. Never grant a wildcard or opaque origin access to tokens.

Later source revisions use “Send a note” in the diagnostic, wait for image
acknowledgment before showing the orbit on the phone, and guard repeat taps
and clear retries. These changes are **not in the uploaded 0.5.3 package**.
