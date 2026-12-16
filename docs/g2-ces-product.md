# Companion G2: one daily front door

Delivery and physical acceptance are tracked in
[CI-Engineering #565](https://github.com/companionintelligence/CI-Engineering/issues/565).

The [December interaction study](g2-design/README.md) refines this proposal
around Today, Chats and Memory. It includes a working offline prototype,
source comparisons and six native simulator frames. It keeps the public
Routines candidate separate from connected development.

## Product decision

Keep **CI Companion** as the single Even Hub app users install. Make its
foreground Plugin the place to ask, recall, navigate, and review actions. Add
one **Today Widget** to the same `.ehpk` for useful information at a glance,
then enable only opted-in, account-bound notifications. Use Even's existing
**Terminal Mode** for live coding sessions. The Terminal is a separate OS mode,
so the Companion app should summarize agent work and help users move into it;
it should not pretend to own Terminal sessions or copy its interaction UI.
The optional native **Even AI Custom Agent** connection is a third OS surface
with its own setup and protocol gate.

This boundary follows the [official Widget package model](https://hub.evenrealities.com/docs/build/widgets),
[Terminal pairing flow](https://www.evenrealities.com/en-IE/terminal), and
[Custom Agent contract](https://support.evenrealities.com/hc/en-us/articles/18505639031055-Custom-Agent-Setup-Guide).
The [community G2 catalog](https://github.com/pangoleen/awesome-even-realities-g2)
shows strong specialized terminal, assistant, dashboard, and navigation apps;
our distinctive value is a single owner-scoped journey through existing
Companion products, with honest device behavior.

## Four moments on the glasses

| Moment | What the G2 shows | What the phone or backend does |
|---|---|---|
| **Today** | One next action, time, and source; no private detail on the idle card by default | Portal signs in; a future account-bound Widget reads a short HTTPS summary |
| **Ask / Remember** | Recording state, a concise answer, and a source label | The phone sends G2 or phone PCM to configured STT; Agent Hub routes a scoped turn and optionally recalls or writes to Memory |
| **Place / Go** | A named Scan result or a Compass next step, with an explicit freshness state | Scan captures on the **phone or another camera** and writes opted-in Place/Thing events to Memory; Compass supplies route data from an authorized client and phone location |
| **Agents** | Running, done, or waiting; one short action request | Hub reports owned task state. Even Terminal handles live Hermes, OpenCode, OpenClaw, Codex, or Claude sessions in its native mode |

The G2 has no camera or speaker. Camera input stays on the phone; optional
spoken replies use the phone audio route. Do not imply that a HUD frame is a
live spatial overlay. See the [Even hardware guide](https://hub.evenrealities.com/docs/guides/networking).

### Interaction shape

- Default to a calm **Today** card. A [contextual menu](https://hub.evenrealities.com/docs/build/contextual-menu)
  should offer `Today`, `Ask`, `Remember`, `Go`, and `Agents`, with stable IDs
  and no more than five Companion actions. The system retains its own display,
  brightness, and close items.
- Keep the central answer as native text with one small glyph/icon region. Use
  one emphasized line, two supporting lines, and a source/freshness footer.
  Long content belongs in the glasses' native scrolling text or on the phone.
- Long press records only on the SDK's long-press events. The system's menu
  foreground enter/exit events are **not** microphone events.
- Tap advances within a safe read-only view. A clear pending prompt may use
  the documented tap/double-tap denial/approval mapping. Sending messages,
  destructive actions, and account changes need explicit review in the phone
  app unless their precise G2 approval path has been tested on hardware.

The visual study in [prototypes/g2-glyph](prototypes/g2-glyph/README.md) uses
[Glyph's stock-firmware edition](https://github.com/gabrielevierti/glyph).
It is a sample-data simulator prototype, not this app's submitted renderer.
Glyph CFW requires community firmware and is outside this release.

## Ownership and data path

```text
Even G2 display + mic
       | BLE
Even phone app: CI Companion Plugin, Today Widget, notifications
       | Portal PKCE token (Plugin) / explicit Widget binding
       v
Owner-scoped Companion glasses gateway / Agent Hub
       |-- Hub: inference, agent routing, task state
       |-- Memory: opted-in recall and conversation/Place writes
       |-- Scan: phone-origin capture and read-only Place summaries
       `-- Compass: route/next-step projection from authorized client data

Even Terminal (separate native mode) <--> paired host agent sessions
```

The existing `ci-even` Portal client and Agent Hub already verify JWT
signature, issuer, audience, and configured owner subject. `/v1/capabilities`
and the phone's Test Connection can now check the authenticated route without
claiming that inference or hardware works. The Agent Hub source now writes
Memory's current `/memory/turn` `messages` shape; delivery still needs a
deployed, owner-scoped bridge and a live Memory check.
The Hub Marketplace bridge remains quarantined until owner-subject injection,
a verified image, and a phone-reachable authenticated route are deployed.
These are source contracts, not a live Hub install.

Scan already has an **opt-in** capture-to-Memory path: it uploads artifacts,
then writes idempotent `capture.scan` events with a Place, Things, geometry,
and notes. Its read-only assist endpoints are off by default and require
appropriate Place viewer access. Do not give the glasses agent broad access to
legacy Scan routes. Compass currently signs into Portal as a client and reads
Memory GraphQL. Its web and Unity navigation state is client-local; the web
map can open a particular Memory pin, but there is no verified remote route
to start navigation from the glasses. Build a narrow `next step` projection
or explicit map-pin handoff before claiming G2 guidance.

### Authentication by surface

| Surface | Credential | Required check |
|---|---|---|
| Foreground Plugin | Portal `ci-even` bearer; legacy local key only in explicit local setup | Gateway verifies issuer, audience, owner, route, and session principal |
| Today Widget | Revocable account binding code saved through Plugin settings, then backend association | Validate the mapped code on each data request; treat `X-EvenHub-Recipient-Id` only as a notification routing key |
| Notifications | Same installed Widget binding; separate HTTPS POST poll | Keep per-owner queue, idempotent ACK, expiry, and sparse on-HUD content |
| Even Terminal | Native paired host token | Keep token and approval flow inside Terminal; correlate summarized agent status only through an authorized Hub event |
| Even AI Custom Agent | Separate strong connection bearer | Implement `GET /v1/models`, nonstream `POST /v1/chat/completions`, and persistent per-connection session before advertising compatibility |

Official [notification delivery](https://hub.evenrealities.com/docs/build/notifications)
uses a recipient ID that is not authentication. The Custom Agent sends only
the latest message, so session persistence is mandatory. A common Portal
identity should never turn a native Terminal token into a general Hub secret.
Map the Widget binding code into an HTTPS POST body rather than a URL query,
and rotate it when the owner unbinds the phone or glasses.

## Release slices

### 1. Verify the 0.5.4 staging beta

The [installed build record](staging-beta-prep.md) tracks this owner’s private
installation and the device checks. The package in that record supersedes
the earlier draft. Its single-Hub configuration is specific to this owner.

1. Build from a reviewed commit that includes the G2 event-capture and menu
   fixes. The old draft predates those fixes. On December 16, 2026, Even Hub
   showed a rejected 0.5.2 and a private 0.5.3 owner display test. Keep that
   test private. It supports local notes and a staging discovery check only.
2. Add the verified HTTPS Bridge origin beside the Portal origin. [Even's
   documented rule](https://hub.evenrealities.com/docs/build/networking)
   requires exact full origins. For a general release, use a stable first-party
   gateway with per-owner routing and a narrow CORS policy.
3. Upload the verified 0.5.4 EHPK to the existing package ID, assign Beta,
   and add an Active tester. Match listing permissions and claims to that build.
4. On the connected phone and G2, verify both microphone paths, sign-in,
   capture and cancel, prompt approval and denial, scrolling, exit and
   relaunch, and a five-minute locked-phone run. Record phone, firmware,
   Even App version, package digest, backend, and actual results. Only then
   request public review.

The [Even build guide](https://hub.evenrealities.com/docs/cli/builds) separates
upload, Beta promotion, review, and publication. A passing pack or simulator
session does not satisfy the packaged hardware gate.

### 2. Ship the everyday loop

Connect the five-action contextual menu to a source-aware Today card and a
typed `next action` response from an owner-scoped gateway. Start with Memory
recall and a **read-only** Scan Place summary; route any capture request to
the phone. Use a single explicit user grant per source and show when each
data item was last refreshed. Make the phone UI the place for complete
history, setup, and review.

### 3. Add glance and agent continuity

Add one Widget with Card (352 x 288) and Expanded (576 x 288) views and a
phone-side binding flow. Widget requests require HTTPS and refresh no faster
than once per 60 seconds; they have no custom tap actions. Add notifications
only after backend ACK/dedup, owner binding, and privacy checks. Install and
test a private build; QR Widget preview cannot prove notification delivery.

Run the current official Even Terminal host with the desired installed
providers and pair it through Even App. Version 0.20.1 documents native
Hermes, OpenCode, and OpenClaw adapters. The Mac's global 0.8.1 is older;
0.20.1 has been staged separately, not installed as the running host. Agent
Hub currently offers Hermes and OpenClaw chat targets plus Codex/Claude CLI,
but no OpenCode target; OpenCode belongs to native Terminal until another
adapter is built and verified.

## Three-minute CES story and acceptance

1. **Before the visitor arrives:** pair a named G2/phone, sign into a demo
   Portal account, seed one consented Scan Place and a simple destination,
   and verify the local network/bridge. No private attendee data on the HUD.
2. **0:00 — Today:** a concise next action appears with a source label. Ask
   about the previous visit through the G2 microphone; answer comes from
   Memory with a visible freshness note.
3. **0:45 — Capture:** use the phone camera in Scan to record one object. Show
   its idempotent Memory event, then ask the glasses what was just captured.
4. **1:30 — Go:** request the next booth and show a Compass-derived next step
   and distance. Verify location source and route data; no simulated live
   wayfinding claim.
5. **2:10 — Act:** Hermes prepares a short follow-up draft. Review on the
   phone; show agent status on G2. Switch to native Terminal Mode to see an
   OpenCode/Codex session and its real approval state.

Each step needs a live success and a rehearsed recovery path: reconnect G2,
phone lock/unlock, LAN outage, STT failure, expired Portal token, or a denied
approval. If Scan/Compass projection is not implemented in time, show the
phone handoff as such and leave that step out of the live claims. The first
live demo may be voice + Memory + Terminal while the cross-product loop is
completed.
