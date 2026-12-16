# Store listing — CI Companion (Even Hub App Store)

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

> CI Companion turns your Even Realities G2 into a voice-driven front-end for the
> AI agent of your choice. Long-press the G2 touchbar or tap the phone microphone
> button to ask a question, then watch the
> answer stream onto the MicroLED display. When the connected agent supplies
> an approval prompt, a deliberate double-tap approves and a single tap denies.
>
> **Sign in with Companion Intelligence.** Authenticate once against your
> CI-Portal identity (OpenID Connect) — no API keys to paste, and your session
> refreshes itself. Prefer to bring your own key? API-key mode still works.
>
> **One-tap CI-Hub connection.** Point at your CI-Hub and pick a service — Ollama,
> Hermes, or OpenClaw — and the backend URL, kind, and model are filled in for you.
>
> Connect to a backend supported by the installed build:
> • **OpenAI / Claude / Gemini** via a configured OpenAI-compatible endpoint
> • **Local LLMs** through Ollama, vLLM, llama.cpp (Hermes, Llama, Qwen…)
> • **Coding agents** — Claude Code or Codex CLI, via the source-available `agent-hub`
> • **OpenClaw** Gateway
>
> Your prompts go to the backend you configure; optional Companion Memory also
> sends conversation content to the Memory service connected to that backend.
> Sign-in goes to the issuer you set. Source-available (PolyForm Noncommercial);
> the glasses app includes no analytics or telemetry client.

## Permissions (user-visible justifications)

| Permission | Justification |
|---|---|
| `g2-microphone` | Capture voice queries from the G2 glasses for speech-to-text transcription. |
| `phone-microphone` | Capture voice queries when you tap the phone microphone button. |
| `network` | Sign in with Companion Intelligence (CI-Portal OIDC) and send transcribed prompts to your configured AI backend (CI-Hub Ollama/Hermes/OpenClaw, agent-hub on LAN, OpenAI, or any OpenAI-compatible URL) and stream the response. |

**Release gate:** this copy is prepared for the portal, but 0.5.4 is not ready
for upload. Its current manifest uses `network.whitelist: ["*"]`, while
[Even Hub requires full origins and does not support wildcards](https://hub.evenrealities.com/docs/build/networking#declaring-the-whitelist).
The packaged backend destinations and CI-Portal origin must be covered by a
supported allowlist or fixed relay, then verified on a phone and G2. Revise
the network justification above to the actual reachable services before
submitting the listing.
The implementation gate is tracked in [CI-Engineering #564](https://github.com/companionintelligence/CI-Engineering/issues/564).

Both microphone paths use the Even Hub SDK and send the captured audio to the
configured Whisper-compatible backend. The [app privacy disclosure](privacy.md)
explains this and the configured backend and Memory data flows.

## Icon assets (`ci-glasses-app/assets/icons/`)

- `icon-1024.png` — App Store / portal master
- `icon-512.png`, `icon-192.png`, `icon-128.png`, `icon-64.png` — derived sizes
- `icon-512.png` is also bundled inside the `.ehpk` at `dist/icon.png`

## Screenshots (`ci-glasses-app/assets/screenshots/`)

Phone screenshots `01`, `03`, and `06` were recaptured on 2026-12-15 from the
0.5.4 production Vite build in Even Hub simulator 0.7.3. `06` used a local,
deterministic OpenAI-compatible response; it does not show a live backend.
Fresh simulator captures of HUD frames `02` and `05` matched the existing files
pixel for pixel, so those files were retained. HUD frame `04` was recaptured
after replacing its unsupported warning glyph with `ACTION REQUEST`. These are
simulator screenshots, not evidence that the packaged beta works on a phone and G2.
See [`../PUBLISHING.md`](../PUBLISHING.md#how-the-screenshots-were-captured)
for the capture procedure. The HUD PNGs use RGBA transparency: preview them
against a dark background or inspect their alpha channel before judging the
display content.

| File | What it shows |
|---|---|
| `01-empty-quick-actions.png` | Empty Chat tab — hero, quick-action chips, mic button |
| `02-hud-ready.png` | G2 HUD "CI Companion ready" |
| `03-settings.png` | Settings — Account sign-in and CI-Hub quick-connect |
| `04-hud-prompt.png` | Permission-prompt card on the HUD |
| `05-hud-stream.png` | Streamed answer paginated on the HUD |
| `06-chat-with-response.png` | Full webview after a streamed answer, with glasses preview |

Before store review, install the packaged build through the **Beta** channel
with an **Active tester invitation** and record the package digest, phone,
G2 firmware, Even Hub version, and a clean boot console. Test G2 and phone
microphone permission denial and recovery; keep the phone locked for five
minutes while checking capture, G2 reply text, and optional phone audio;
cancel the exit dialog and reopen the G2 mic; then exit and relaunch the
first-party app and confirm HUD text and image updates. QR Local Testing and
these simulator screenshots do not establish those beta results.

## Release notes — 0.5.4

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
