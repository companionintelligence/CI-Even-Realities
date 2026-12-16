# Publishing — Even Hub App Store

End-to-end guide for packaging `ci-glasses-app`, testing a beta on G2, and submitting it to Even Hub. The companion `agent-hub` is a separate Node service users run on their LAN.

**0.5.4 release gate:** `ci-glasses-app/app.json` currently lists only the
verified CI-Portal HTTPS origin. [Even Hub's networking guide](https://hub.evenrealities.com/docs/build/networking#declaring-the-whitelist)
requires full origins and says wildcards are unsupported. A phone-reachable
HTTPS Agent Hub origin is still missing, so the release workflow refuses to
attach a new draft asset. Its check establishes only that a second full HTTPS
origin is present; it cannot verify who owns or serves it. Add the exact
origin only after the separate authenticated service and CORS preflight in
[Agent Hub PR #69](https://github.com/companionintelligence/CI-Even-Realities/pull/69)
and a phone-network check; then test
the packaged beta on a phone and G2 before portal upload or review. Arbitrary
user-entered backend origins require a supported fixed relay or a package
built for those exact origins.
Track the remediation in [CI-Engineering #564](https://github.com/companionintelligence/CI-Engineering/issues/564).

---

## Release runbook (macOS)

Run these commands on your Mac. The project locks `evenhub-cli` 0.1.13 for
reproducible packaging. Its CLI has no `upload` command. The verified 0.3.1 CLI
supports account checks, app creation, upload, beta assignment, and tester
management. Use that version separately for distribution; public review and
publishing still happen in the developer portal. CLI upload has not been tested
with our publisher account.

**Prerequisites:** Node 20.19+ (what CI uses), `gh` logged in (`gh auth status`) —
`@companionintelligence/*` packages come from the private GitHub Packages
registry — and an Even Realities developer account.

### 1. Get the release commit

```bash
git checkout main && git pull --ff-only
cd ci-glasses-app
```

### 2. Install (private registry auth)

`.npmrc` reads `NODE_AUTH_TOKEN` for `npm.pkg.github.com`; your `gh` token works:

```bash
export NODE_AUTH_TOKEN="$(gh auth token)"
npm ci
```

A `401`/`403` on install means the token lacks package access:
`gh auth refresh -s read:packages`, then re-export and retry.

### 3. Verify

```bash
npm test && npm run typecheck && npm run lint && npm run lint:canon
```

All four must pass. `lint:canon` prints a few non-blocking "used but never
defined" warnings for `--primary`, `--destructive`, `--radius-*` etc.: the gate
does not follow the `@import` of the token package, and
`src/ui/__tests__/theme-tokens.test.ts` is what actually checks those names.

### 4. Sign in to the publisher account

```bash
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub login -e you@example.com
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub self-check
```

Use the account signed in to the Even Realities phone app and follow the login
prompts. `self-check` confirms the publisher identity and role. Then inspect
whether this package already exists on that account:

```bash
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub ls com.companionintelligence.ciglasses --verbose
```

An existing app takes the `upload` path in step 7. A missing app takes `create`.
Do not create a duplicate under another publisher account.

### 5. Check the package ID (optional)

```bash
npm run pack:check
```

This builds, then asks whether `com.companionintelligence.ciglasses` is
available. A taken ID is expected if this publisher already owns the app; use
the authenticated `ls` result above to select `upload` or `create`.

### 6. Build the package

```bash
rm -f ci-companion.ehpk
npm run pack:ehpk
ls -lh ci-companion.ehpk      # around 165 KB; gitignored on purpose
open -R ci-companion.ehpk     # reveal it in Finder
```

`ci-companion.ehpk` is a binary with an `EHPK` magic header, not a zip.
`evenhub pack` exits 0 even when it rejects `app.json` or cannot pack, so go by
whether the file is there, not by the exit code.

#### Or let GitHub build it

[`release-ehpk.yml`](.github/workflows/release-ehpk.yml) runs the step 3 checks
and this step on a GitHub-hosted runner. It needs no repository secrets.

```bash
# Dry run (the default): the .ehpk is a workflow artifact, no release is touched
gh workflow run release-ehpk.yml --repo companionintelligence/CI-Even-Realities --ref main

# Also attach it to a draft release v<app.json version> after the bridge origin
# is verified and included in app.json (bump the version first)
gh workflow run release-ehpk.yml --repo companionintelligence/CI-Even-Realities --ref main \
  -f attach_to_draft_release=true
```

Attaching works only from `main` or from the tag `v<app.json version>`; a dry
run works from any branch. If the draft already holds a different `.ehpk`, the
run stops. Add `-f replace_asset=true` to replace it; the run summary and the
draft notes keep the old digest and target.

**Do not attach again while a version is in Even Hub review.** Confirm the
publisher portal has no uploaded/in-review build of this version before using
`replace_asset=true`; a GitHub draft alone does not answer that. The draft must
keep the file you submitted and the commit it was built from.

Download `ci-companion.ehpk` from the draft release (or, after a dry run,
`gh run download <run-id> --repo companionintelligence/CI-Even-Realities --name ci-companion-ehpk`)
and carry on with step 7. Check its SHA-256 against the release asset digest,
its four-byte `EHPK` header, and the release target commit. `ci.yml` uploads
the same artifact on every run. The
repository is public, so any signed-in GitHub user can download these artifacts.

### 7. Upload, assign beta, and prepare the listing

```bash
# Existing app: copy the 0.5.4 release notes into a changelog of at most 500 characters.
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub upload ci-companion.ehpk -m "<0.5.4 changelog>"

# First app only: create the initial draft, then finish the listing in the portal.
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub create ci-companion.ehpk \
  --name "CI Companion" --tagline "Your Companion AI on Even G2"

# A new upload starts Private. Assign the packaged build to beta.
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub promote 0.5.4 --to beta
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub ls com.companionintelligence.ciglasses --verbose
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub testers
```

When `create` omits `--icon`, the CLI uses a placeholder. Replace it in the
portal and add the description from [`docs/store-listing.md`](docs/store-listing.md)
before review. If supplying an icon with the CLI, `assets/icons/icon-1024.png`
is unsuitable: the CLI requires a PNG no larger than 1 MB, exactly 24×24
pixels, with only transparent or opaque `#F4F4F4` pixels and visible pixels
in complete 2×2 blocks. The portal provides an icon canvas for this asset.

A beta install requires **both** a build assigned to beta and an **Active**
tester membership for the account used by the phone app. If the roster lacks
that account, invite it with `evenhub testers add phone@example.com`, accept
the emailed invitation, and confirm `evenhub testers` reports `Active`. Run the
invitation with the same 0.3.1 CLI:

```bash
npm exec --yes --package=@evenrealities/evenhub-cli@0.3.1 -- evenhub testers add phone@example.com
```

Replace `phone@example.com` with the account email shown in the phone app.

In the [developer portal](https://hub.evenrealities.com/hub), fill or review
the listing from [`docs/store-listing.md`](docs/store-listing.md): six
screenshots from `ci-glasses-app/assets/screenshots/` in order, icon artwork,
developer contact, privacy policy URL, permission details, and release notes.
An approved, published, or in-review listing may require the portal's review
flow for edits. Do not request public review until packaged beta QA passes.

Before requesting public review, complete [Even Hub's packaged Beta Testing](https://hub.evenrealities.com/docs/test)
on the actual phone and G2. QR Local Testing does not establish locked-phone
behavior or reviewer parity. Lock the phone for five minutes; exercise both
microphones, G2 reply text, optional phone speech, and cancellation. Verify
root double-tap opens the system exit confirmation, cancel it, then verify G2
microphone and HUD recovery. Deny each declared permission, relaunch after
exiting to a first-party app, and check the boot console for errors. Confirm
the listing screenshots against the packaged build.
Record the tested phone, G2 firmware, Even Hub version, package digest, and
results. No G2 beta run has been recorded for 0.5.4; public review submission
must wait for this evidence and publisher account sign-in. See the
[Even Hub submission guidelines](https://hub.evenrealities.com/docs/ship/app-submission).

### 8. After the portal accepts it

If the release workflow made a draft, publish that draft (GitHub → Releases →
the draft → **Publish release**); publishing creates the tag at the commit the
file was built from. The draft is marked pre-release; untick that if this one
should show as a full release. Otherwise tag by hand:

```bash
git tag v0.5.4 -m "CI Companion 0.5.4"
git push --tags
```

### 9. Verify the release on real hardware / phone

1. Install the **CI Companion packaged beta** from Even Hub on the phone using
   an Active tester account. QR preview is for local iteration only.
2. Open it: the screen should be the dark teal-navy Companion look with outlined
   quick-prompt chips and a sage accent — not near-black.
3. Settings → **Sign in with Companion Intelligence** → log in at
   `hub.ci.computer` → you land back in the app showing your identity.
4. Settings → CI-Hub → enter your Hub host → tap a **Quick connect** preset.
5. Long-press the G2 touchbar, ask something, and watch the answer stream onto
   the HUD.
6. Run the browser-side check as well: [er-connect → Test sign-in end to
   end](er-connect/README.md#test-sign-in-end-to-end).

---

## Pre-flight checklist

- [ ] `npm test` passes
- [ ] `npm run typecheck` clean
- [ ] `npm run build` produces `dist/` with `index.html`, JS, CSS
- [ ] `app.json` version bumped (semver) — currently `0.5.4`
- [ ] Backend URL field in Settings defaults to a phone-reachable origin (today: `http://localhost:8080` points at the phone, not a host on its LAN)
- [ ] Add the verified phone-reachable Agent Hub HTTPS origin beside `https://hub.ci.computer` in `permissions.network.whitelist`; verify egress and CORS on a packaged phone build
- [ ] "Sign in with Companion Intelligence" (CI-Portal OIDC) reaches the packaged Portal issuer and authenticates the owner to the Bridge; the catalog Bridge runs in Portal-only mode, so signed-out/static API-key requests must fail
- [ ] CI-Hub quick-connect fills a valid Ollama/Hermes/OpenClaw backend from a Hub base URL
- [ ] Manually smoke-tested in the Even Hub simulator against at least one live backend (recommend Ollama)
- [x] Recapture phone screenshots `01`, `03`, and `06` from the 0.5.4 production Vite build in the simulator; compare HUD frames `02`, `04`, and `05` against fresh simulator captures
- [ ] Compare all six listing screenshots with the packaged beta before public review, including `04` after the prompt HUD fix
- [ ] Privacy policy URL and all portal listing fields accepted by the publisher portal
- [ ] Root double-tap shows Even Hub's system exit confirmation on G2; active permission prompt still approves
- [ ] 0.5.4 packaged beta checks and screenshot review recorded with package digest, phone, G2 firmware and Even Hub version
- [ ] On packaged beta, verify G2 and phone mic capture, G2 reply display and optional phone TTS after phone lock/unlock and another app relaunch; QR local testing is not evidence for locked-phone behavior
- [ ] After canceling the root exit confirmation, verify G2 mic reopens and both HUD text and image updates still work

---

## App manifest (`app.json`) reference

The portal validates `app.json` against a fixed schema. The current file is:

```json
{
  "package_id": "com.companionintelligence.ciglasses",
  "edition": "202601",
  "name": "CI Companion",
  "version": "0.5.4",
  "min_app_version": "2.2.10",
  "min_sdk_version": "0.0.16",
  "entrypoint": "index.html",
  "permissions": [
    { "name": "g2-microphone", "desc": "Capture voice queries from the G2 glasses for STT." },
    { "name": "phone-microphone", "desc": "Capture voice queries when you tap the phone microphone button." },
    { "name": "network", "desc": "Sign in with Companion Intelligence. Chat and voice require a separately declared Agent Hub origin in the package.", "whitelist": ["https://hub.ci.computer"] }
  ],
  "supported_languages": ["en"]
}
```

### Field constraints (verified against `evenhub-cli@0.1.13`)

| Field | Rule |
|---|---|
| `package_id` | Reverse-DNS. **Each segment must start with a lowercase letter and contain only `[a-z0-9]`** — no hyphens, no underscores. |
| `edition` | Must be exactly `"202601"` (the manifest spec edition, not a release date). |
| `version` | Semver. Bump on every portal upload. |
| `min_app_version` | Minimum Even Hub mobile app version. `2.2.10` is the current floor — set by `@evenrealities/even_hub_sdk`'s own declared `minAppVersion`; bump alongside `min_sdk_version` on every SDK upgrade. |
| `min_sdk_version` | Minimum `@evenrealities/even_hub_sdk` version your code requires. Match your `dependencies` entry. |
| `entrypoint` | Must exist inside the packed `dist/` folder. |
| `permissions[].name` | One of: `g2-microphone`, `phone-microphone`, `album`, `location`, `network`, `camera`. |
| `permissions[].desc` | ≤ 300 chars; user-visible justification. |
| `permissions[].whitelist` | Network only. Full origins such as `https://api.example.com`; bare hosts and wildcards are unsupported. The packaged WebView also enforces CORS. The current Portal-only list is insufficient for a working agent beta. |
| `supported_languages` | ISO codes. We only ship English right now. |

The phone button uses the declared `phone-microphone` permission through the Even Hub SDK; the G2 touchbar uses `g2-microphone`. Re-pack after changing either permission.

---

## Authentication & CI-Hub connection (new in 0.4.0)

**Sign in with Companion Intelligence (CI-Portal OIDC).** The Account section in
Settings runs an Authorization-Code + PKCE flow against the CI-Portal Better-Auth
IdP (public client, no secret). Because the Even Hub SDK cannot open an external
browser, the flow redirects the phone WebView to the Portal and completes the
code exchange when the app reloads at the redirect URI; a manual code-paste
fallback is provided for WebViews that can't round-trip the redirect. The
resulting access token becomes the `Authorization: Bearer` for backend calls,
replacing the static API key. Tokens persist through device-backed bridge storage
(localStorage in simulator/browser) and auto-refresh.

- Issuer / client id / scope are configurable (Account → Advanced). Defaults:
  issuer `https://hub.ci.computer/api/auth`, client `ci-even`, scope
  `openid email profile offline_access`.
- API-key mode remains in the general client for standalone development, but
  the packaged private-beta catalog Bridge is Portal owner bearer only. The
  client currently defaults to API-key mode on a fresh install, so sign in
  before testing the Bridge; that default still needs a beta UX review.
- The companion `agent-hub` can verify these tokens (`PORTAL_OIDC_ENABLED=true`) —
  see `agent-hub/README.md`.

**CI-Hub quick-connect.** Enter your Hub base host once; one tap fills the
standardized backend URL / kind / model for **Ollama** (`:11434/v1`, `local-llm`),
**Hermes** (Ollama `/v1` with a Hermes model), or **OpenClaw** (`:8787` via
agent-hub). See `ci-glasses-app/src/config/HubPresets.ts`.

---

## Build & pack

```bash
# From ci-glasses-app, after the live Bridge HTTPS origin is in app.json:
rm -rf dist ci-companion.ehpk
npm ci
npm run pack:ehpk
```

`pack:ehpk` checks the exact Portal and Bridge network origins before building
or invoking the packer. It stops without an EHPK while the Bridge origin is
missing. Do not invoke `evenhub pack` directly for a release package.

`evenhub pack` writes a custom binary format (magic header `EHPK`). It is not a zip — don't try to unzip it. A clean build today packs to ~165 KB (0.5.2: 47 KB gzip JS, 8 KB gzip CSS, ~72 KB of self-hosted Manrope `.woff2` files, icons).

---

## Develop against the real device (no upload)

The fastest inner loop uses the **Even Hub mobile app's dev mode** with a QR code:

```bash
# Terminal 1
npm run dev          # vite on http://0.0.0.0:5173

# Terminal 2
npm run qr           # evenhub qr --port 5173
```

Scan the QR with the Even Hub mobile app → it loads your local Vite server in dev mode → hot-reload works end-to-end into the G2. No upload, no .ehpk.

The Even Hub simulator (`evenhub-simulator http://<LAN-IP>:5173`) covers the same loop in a browser when you don't have glasses in front of you.

---

## Distribution paths

See [Release runbook (macOS)](#release-runbook-macos), steps 4–7. Keep the
project's locked 0.1.13 packer for the EHPK and use CLI 0.3.1 to upload and
assign beta once the publisher account is signed in. Use the portal for store
artwork, privacy information, public review, and publishing.

---

## Store listing copy

Use [`docs/store-listing.md`](docs/store-listing.md) for the current 0.5.4
name, tagline, description, categories, permissions, release notes, and privacy
policy URL. The previous text in this runbook predates sign-in, Memory, and the
phone microphone and exceeds the current CLI tagline limit.

**Icon assets** (in `ci-glasses-app/assets/icons/`):
- `icon-1024.png` — App Store / portal master
- `icon-512.png`, `icon-192.png`, `icon-128.png`, `icon-64.png` — derived sizes
- `icon-512.png` is also bundled inside the `.ehpk` at `dist/icon.png`

**Screenshots** (in `ci-glasses-app/assets/screenshots/`) — phone frames
`01`, `03`, and `06` were recaptured 2026-12-15 from the 0.5.4 production Vite
build in Even Hub simulator 0.7.3. Fresh HUD captures `02`, `04`, and `05`
matched the existing RGBA files pixel for pixel in that build and were retained.
`06` streams a fixed answer from a local deterministic OpenAI-compatible mock;
it is not a live backend result. These screenshots are simulator evidence only,
not packaged beta or G2 hardware evidence. The old `07-beta1-settings.png` is
gone because it showed a private Tailscale address. Preview HUD PNGs against a
dark background or inspect their alpha channel; transparent pixels can
otherwise appear as a solid green frame.

| File | What it shows | Source |
|---|---|---|
| `01-empty-quick-actions.png` | Empty Chat tab — CI mark, "Ready when you are" hero, quick-action chips, "Connected to Even G2" pill, GLASSES DISPLAY pane, mic dock | simulator webview |
| `02-hud-ready.png` | G2 HUD showing "CI Companion ready" startup status | simulator glasses |
| `03-settings.png` | Settings tab — Account ("Sign in with Companion Intelligence") and CI-Hub quick-connect (Assistant / Ollama / Hermes / OpenClaw / Memory) | simulator webview |
| `04-hud-prompt.png` | Permission-prompt card on the HUD — tool name, summary, tap/double-tap footer | simulator glasses |
| `05-hud-stream.png` | A streamed answer paginated on the HUD | simulator glasses |
| `06-chat-with-response.png` | Full webview after a streamed answer: user bubble, assistant bubble, live GLASSES DISPLAY preview | simulator webview |

To recapture, run the simulator against a built app (`npm run build && npm run preview -- --port 5173`) with `--automation-port 9898` and fetch `/api/screenshot/{glasses,webview}` (one fresh simulator launch per shot; the webview snapshot only works while the window is frontmost). Sizes are 1200×1544 (webview) and 576×288 (glasses). **Give each webview shot a long settle (15–22 s after launch).** The splash is dismissed by a CSS animation, and with the window backgrounded the WebView throttles it, so a shorter wait can capture the splash mid cross-fade (seen while producing this set). Also look at every image before committing it: a screenshot of an unstyled page still looks like "a screenshot".

**Optional extras** (capture only if you want extra polish):
- agent-hub terminal output (for the developer story)
- Real glasses photo (out-of-app context for the hero image)

### How the screenshots were captured

The app supports three URL-param **demo bootstraps** wired into [Main.ts](ci-glasses-app/src/Main.ts) — used only for screenshot capture and dev, no production overhead:

| URL | Effect |
|---|---|
| `?screen=settings` | Open the Settings tab on load |
| `?screen=prompt` | Render a synthetic permission-prompt card on the HUD on load |
| `?screen=stream&q=<text>&baseUrl=<url>&model=<name>` | Fire a real chat request through the configured backend on load |

Repro the full simulator setup:

```bash
# 1) Ollama (if not running):  ollama serve  &&  ollama pull qwen2.5:0.5b
# 2) Hub:
cd agent-hub && AGENT_KIND=local-llm DOWNSTREAM_URL=http://localhost:11434 npm run dev
# 3) Glasses app dev server:
cd ci-glasses-app && npm run dev
# 4) Simulator with automation:
node_modules/@evenrealities/sim-darwin-arm64/bin/evenhub-simulator \
  --automation-port 9898 \
  "http://localhost:5173/?screen=stream&q=Hello&baseUrl=http://<LAN-IP>:8787&model=qwen2.5:0.5b"
# 5) Capture screenshots:
curl -o glasses.png http://localhost:9898/api/screenshot/glasses
curl -o webview.png http://localhost:9898/api/screenshot/webview
```

**Note on networking**: with simulator 0.7.3 the Tauri webview reaches the host's `localhost` fine (verified streaming through `http://localhost:8787`), so `baseUrl=http://localhost:8787` works. If a future simulator build blocks loopback, use your machine's LAN IP (`192.168.x.y:8787`) instead — the hub binds loopback only by default, so that also needs `HUB_BIND=0.0.0.0` + `HUB_TOKEN`. The agent-hub sends permissive CORS headers so the webview's preflight passes.

**Support URL:** <https://ci.computer/support>

---

## Versioning policy

| Change type | Action |
|---|---|
| Bug fix / docs | Patch (`0.2.0` → `0.2.1`) |
| New backend kind / SSE event / settings option | Minor (`0.2.0` → `0.3.0`) |
| Permission set changes | Bump the app version, update disclosures, and validate the permission prompt in packaged beta |

After the portal accepts a build, publish the draft release if the release
workflow made one ([step 8](#8-after-the-portal-accepts-it)); publishing creates
the `v<version>` tag. Tag by hand only when there is no draft, on the commit the
uploaded file was built from:

```bash
git tag v0.2.0 -m "CI Companion 0.2.0 — pluggable agent-hub backends"
git push --tags
```

---

## Rollback

The portal keeps previous versions; revert in the dashboard. There is no CLI rollback. If a release breaks production, immediately:

1. Roll back via portal.
2. File a `notes/incident-<date>.md` describing what shipped, what broke, and the fix.
3. Add a regression test before shipping the fix.

---

## What we explicitly do **not** ship through the portal

- `agent-hub/` — Node service users run themselves. Published as source on GitHub.
- Backend secrets — never bundled. The packaged private-beta Bridge uses a
  Portal owner bearer; API-key mode remains a standalone development path.
- Telemetry — none. The app does not phone home.
