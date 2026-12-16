# Connected build listing — CI Companion 0.5.x

For 0.6.0 use the [offline Routines listing](routines-listing.md).

Source of truth for the Even Hub portal listing. Copy these fields into the
portal's **Apps → New / Update** form. Keep in sync with `app.json` on every
release. See [`../PUBLISHING.md`](../PUBLISHING.md) for the upload workflow.

---

## Identity

| Field | Value |
|---|---|
| **App name** | CI Companion |
| **Package id** | `com.companionintelligence.ciglasses` |
| **Version** | `0.5.4` |
| **Categories** | Productivity · Developer Tools |
| **Supported languages** | English (`en`) |
| **Support URL** | <https://ci.computer/support> |
| **Privacy policy URL** | <https://github.com/companionintelligence/CI-Even-Realities/blob/main/docs/privacy.md> |

## Short name / tagline

- **Short name:** CI Companion
- **Tagline:** Your Companion AI on Even G2

## Description

> CI Companion turns your Even Realities G2 into a voice-driven front-end for a
> configured Companion Agent Hub. Long-press the G2 touchbar or tap the phone microphone
> button to ask a question, then watch the
> answer stream onto the MicroLED display. When the connected agent supplies
> an approval prompt, a deliberate double-tap approves and a single tap denies.
>
> **Sign in with Companion Intelligence.** Authenticate once against your
> CI-Portal identity (OpenID Connect) — no API keys to paste, and your session
> refreshes itself. This packaged Bridge accepts the signed-in owner's Portal
> bearer; standalone development can use a separately configured static key.
>
> **CI-Hub connection.** When your installed build includes your Hub's HTTPS
> origin, pick Ollama, Hermes, or OpenClaw to fill in the backend kind and model.
>
> The Agent Hub can route to supported targets when configured there, including
> local LLMs, Hermes, OpenClaw, Claude Code, and Codex CLI. Direct arbitrary
> backend URLs are outside this packaged private beta.
>
> Your prompts go to the packaged Agent Hub origin; optional Companion Memory
> sends conversation content to the Memory service connected to that Hub.
> Sign-in uses CI-Portal in this build. Source-available (PolyForm Noncommercial);
> the glasses app includes no analytics or telemetry client.

## Permissions (user-visible justifications)

| Permission | Justification |
|---|---|
| `g2-microphone` | Capture voice queries from the G2 glasses for speech-to-text transcription. |
| `phone-microphone` | Capture voice queries when you tap the phone microphone button. |
| `network` | Sign in with Companion Intelligence and contact the approved Companion Agent Hub for voice transcription and chat. |

**Release gate:** this copy is prepared for the portal, but 0.5.4 is not ready
for upload. Its current manifest includes only the CI-Portal origin.
[Even Hub requires full origins and does not support wildcards](https://hub.evenrealities.com/docs/build/networking#declaring-the-whitelist).
After separately verifying a phone-reachable Agent Hub HTTPS origin, add it to
the manifest, then verify sign-in, transcription, chat, and CORS on a packaged
phone and G2. The release script checks origin syntax and presence only; the
[Agent Hub preflight in PR #69](https://github.com/companionintelligence/CI-Even-Realities/pull/69)
checks the service/auth contract. Confirm the network
justification matches the final packaged destinations before submitting.
The implementation gate is tracked in [CI-Engineering #564](https://github.com/companionintelligence/CI-Engineering/issues/564).

Both microphone paths use the Even Hub SDK and send the captured audio to the
configured Whisper-compatible backend. The [app privacy disclosure](privacy.md)
explains this and the configured backend and Memory data flows.

## Icon assets (`ci-glasses-app/assets/icons/`)

- `icon-1024.png` — App Store / portal master
- `icon-512.png`, `icon-192.png`, `icon-128.png`, `icon-64.png` — derived sizes
- `icon-512.png` is also bundled inside the `.ehpk` at `dist/icon.png`

## Screenshots (`ci-glasses-app/assets/screenshots/`)

The four earlier phone WebView screenshots were captured on 2026-12-16
in Even Hub simulator 0.7.3. They predate the new [Ask layout](ui/g2-orbit-ask-simulator-095.png)
and [G2 startup screen](ui/g2-orbit-simulator-095.png). They show what the app
renders in the simulator; they do not prove live backend, packaged beta, or
physical G2 behavior. The direct glasses screenshot endpoint produced a solid
green frame, so its old unusable PNGs were removed. `04` shows a synthetic
action request in the phone preview and cannot authorize a real tool call.
See [`../PUBLISHING.md`](../PUBLISHING.md#how-the-screenshots-were-captured).

| File | What it shows |
|---|---|
| `01-home.png` | Home front door with current and planned states |
| `02-ask.png` | Ask with typed fallback, mic, and phone HUD preview |
| `03-settings.png` | Account sign-in and local Hub setup |
| `04-action-review.png` | Illustrative permission card in the phone HUD preview |

The publisher's wide image slot requires fresh 2:1 captures. Use the tested
full beta for the listing. Keep the 0.5.3 private display test out of review.

Before store review, install the packaged build through the **Beta** channel
with an **Active tester invitation** and record the package digest, phone,
G2 firmware, Even Hub version, and a clean boot console. Test G2 and phone
microphone permission denial and recovery; keep the phone locked for five
minutes while checking capture, G2 reply text, and optional phone audio;
cancel the exit dialog and reopen the G2 mic; then exit and relaunch the
first-party app and confirm HUD text and image updates. QR Local Testing and
these simulator screenshots do not establish those beta results.

## Release notes — 0.5.4

- The G2 opens with a single voice cue. Replies use five lines, with the
  page number beside the target. The phone's Ask tab has four shortcuts and
  puts voice and text in the same composer.

- The phone microphone button now captures from the phone through Even Hub;
  long-press on G2 still captures from the glasses. Both use the configured
  Whisper-compatible backend.
- Removed the Web Speech choice because it started phone recognition only after
  discarding a G2 recording.
- Declared phone microphone permission, and corrected permission-prompt HUD
  text and feedback so approval and denial are clear.
- Fixed G2 text-page gesture capture and routing: tap denies an active prompt,
  double-tap approves it or opens the root exit confirmation, and scrolling
  changes pages. Opening the system menu no longer starts the microphone.
- Both mics, gesture handling, exit and relaunch, G2 replies, and optional
  spoken output after phone lock still require packaged beta testing.

## Release notes — 0.5.3 (previous)

- Fixed microphone cleanup after a failed stop or cancellation.
- Isolated development backend overrides from saved API keys and Portal sign-in tokens.
- A double-tap on the main glasses screen now opens Even Hub's system exit
  confirmation. When an agent permission prompt is showing, double-tap still
  approves that prompt.

## Release notes — 0.5.2 (previous)

- Redesigned to the Companion Intelligence look: the phone screen now uses the shared Companion teal-navy palette, Manrope type, raised cards, outlined quick-prompt chips and the sage accent, instead of a generic near-black theme.
- Refreshed store screenshots to match.

## Release notes — 0.5.1 (previous)

- Fixed: pointing the app at a self-hosted or OpenAI-compatible server that has no Responses API (an `agent-hub`, or many local servers) no longer fails with "Responses API error 404" — the app now falls back to Chat Completions automatically.
- Native G2 touchbar long-press now starts and stops recording directly (Even Hub SDK 0.0.16).
- More resilient streaming, HUD writes, and CI-Server memory calls: a slow or unreachable backend can no longer stall a turn indefinitely.
- Refreshed store screenshots to match the current design.

## Release notes — 0.4.0 (previous)

- Added "Sign in with Companion Intelligence" (CI-Portal OIDC, Authorization-Code + PKCE).
- Added CI-Hub quick-connect presets (Ollama / Hermes / OpenClaw).
- Backend requests now carry the OIDC access token and auto-refresh on expiry.
- `agent-hub` can verify CI-Portal JWTs (`PORTAL_OIDC_ENABLED`).
