# Companion for Even G2

**Product proposal · 16 December 2026**
One app for the thing you are doing now. On the glasses, see the next step. Hold to ask a question, release to send it to the selected destination, then tap to return exactly where you were.

[Try the interaction study](prototype/index.html) · [See six native simulator frames](lens/frames.png) · [Compare Even apps](even-apps.md) · [Read the 83 AI profiles](even-ai-matrix.md) · [Compare other glasses](other-glasses.md) · [Read the privacy audit](privacy-architecture.md)

The [public 0.6.0 release](https://hub.evenrealities.com/catalogue/com.companionintelligence.ciglasses) is the [offline checklist](../daily-utility-entry.md). This interactive design uses fictional devices and sessions. It makes no network calls, invokes no models and installs nothing. The first screen shows a paired sample in mid-routine. Choose **Offline** for the proposed first run. Reset restores the sample.

![Six native simulator frames. Heading out, all set, parking recall, directions, a running build and listening](lens/frames.png)

## The decision

A person leaving the house wants to see **Wallet**. They should never have to choose a model before checking their bag. Today works without an account. Optional Hub pairing adds voice and conversations. Memory opens only on a deliberate request. The wearer can walk away from the network at any point and still finish the checklist.

The competitive advantage is being able to **return to a specific task**. Ask a direct model a question while following directions. Dismiss the answer and see the same turn. Check on one of two OpenCode jobs on the same computer without joining the wrong one. Recall a parking spot without forwarding it to a model. The phone handles the choices that deserve more than a glance.

| Candidate | Strength | Cost for this wearer | Decision |
| --- | --- | --- | --- |
| Voice assistant on launch | Fast for a single question | Starts with a mic decision, depends on the speech path and obscures the last task | Hold anywhere once paired |
| Agent and model grid | Easy discovery | Keeps infrastructure on the lenses, grows with every Hub and loses the task when providers change | Searchable picker under New chat |
| Continuous conversation assistant | Helpful for long meetings | Captures bystanders and can introduce implicit history or remote inference | Keep the mic off between holds |
| Current task with a single inbox | Instant offline value, reliable return point, compatible with many destinations | Needs a clear gesture for switching and precise isolation between threads | **Build this** |

### Evidence behind the decisions

The [56 public listings](even-catalogue.md) changed the emphasis of this design. [Agent Home](https://hub.evenrealities.com/catalogue/com.evenrealities.agenthome) already lists multiple backends, custom agents and session resume. [Local LLM](https://hub.evenrealities.com/catalogue/com.alexc.localllm) offers voice shortcuts to a self-hosted model pool. [Hermes Lens](https://hub.evenrealities.com/catalogue/com.pb208.evenhermes) can carry desktop sessions onto G2. Treat those as expectations. Lead the demo with a private everyday task that survives interruptions.

The field guide separates 24 Even comparisons, some grouping related projects, from 40 other glasses workflows. A separate discovery index contains 205 links, including the 83 entries under AI in [Pangoleen's list](https://github.com/pangoleen/awesome-even-realities-g2). These sources overlap and cover products, samples, bridges and forks. No complete global registry exists in the sources we could verify. Public descriptions cannot establish current installability, latency or privacy. See [scope and limits](even-apps.md#scope).

| Reference | Borrow | Change for Companion |
| --- | --- | --- |
| [Even AI](https://support.evenrealities.com/hc/en-us/articles/14274515708559-Even-AI) and [Custom agent](https://support.evenrealities.com/hc/en-us/articles/18505639031055-Custom-Agent-Setup-Guide) | Familiar hold and release, quick agent selection | Native AI has a main session. Keep actual task selection in Companion. A future native endpoint must be bound to one named target and disclose the Even transcription path. |
| [Even Terminal](https://www.evenrealities.com/en-IE/terminal), [OcuClaw](https://ocuclaw.com/) and [OpenClaw G2 node](https://github.com/solavrc/openclaw-even-g2-node) | Task state, small answers and ready-to-resume sessions | Native Terminal owns its own pairing and shell interactions. Import only sessions exposed by authorized Hub adapters. Show **Review on phone** for sensitive decisions in Companion. |
| [Glaz](https://github.com/antono/glaz), [hermes-glasses](https://github.com/prasanthsasikumar/hermes-glasses) and [MentraOS](https://mentraglass.com/os) | Resumable work and a choice of direct inference or delegated work | Keep a separate return position, destination and context per conversation. Use words for states on a monochrome display. |
| [xangi](https://github.com/karaage0703/xangi-even-g2) and [Genesis G2](https://github.com/rickndanger-ctrl/genesis-g2) | Separate quick voice and thread browsing, distinguish work on several computers | Keep the host beside the task name. Swiping previews a task and tapping selects it. Neither sends a message. |
| [XRAI](https://docs.xrai.glass/app/ai-assistant) and [Even personalization](https://support.evenrealities.com/hc/en-us/articles/16944220979471-Privacy-Notice-for-AI-Personalization-Features) | Useful context and retrieval | Speech, text, prior chat, tools and saved memories have different recipients. Show each separately. Never attach location, recent speech or the checklist automatically. |
| [Be My Eyes](https://support.bemyeyes.com/hc/en-us/articles/29751558947985-Call-a-volunteer-with-Meta-AI-Glasses) and [RealWear](https://support.realwear.com/knowledge/realwear-ai) | A clear end to sharing and an editable result before committing | Make mic stop obvious. A saved excerpt or action requires its own review. |

## Three tabs on the phone

| Tab | First use | Paired use | What stays off the lenses |
| --- | --- | --- | --- |
| **Today** | Check and edit 1–8 departure items immediately. Preserve daily reset and undo. | Continue the current task, ask the named target, or start a Compass cue. Tap the lock to inspect or disconnect the active Hubs. | Host configuration, sign-in, tokens and full route details |
| **Chats** | Explain the benefit of optional pairing. | Search by task, host or provider. Filter Review, Running and Done. Tap a thread to resume it. **+ → Agents / Models** starts with no previous messages. Disabled and unreachable destinations explain why. | Full histories, tool arguments, prompts used as titles, long answers and action approvals |
| **Memory** | Keep the local checklist usable while unpaired. | Review a phone note, a selected Scan result or a single answer excerpt. Save once, recall directly, pin one note for this session or forget the saved copy. | Unselected search results, full records, raw scans, edits, deletion and sharing decisions |

Only paired sessions explicitly shared by a Hub belong in this inbox. Identify each by owner, Hub, provider, workspace, session ID and route policy. Display human-readable names. Never infer identity from the provider, task title or display alias. Multiple sessions on the same agent stay distinct. Show the last update and a stale state for disconnected jobs. Lock a resume to the original target. Choosing a different target creates an empty chat. A provider without session enumeration can show only threads created through Companion. A partial outage must not remove other Hubs' conversations.

## G2 interaction contract

One small image or native mark and three short native rows. The middle line is brightest. Do not repeat the app name, readiness, help and mode above the answer. The sunrise rises as the phone checklist advances. The [144 × 96 Glyph artwork](prototype/ridge.png) is static on stock glasses. The first usable frame must be text. Use a wide text fallback when a label needs the space. Separate full replies into measured pages or move them to the phone. Test actual font coverage, multilingual width and brightness against the [display guidelines](https://hub.evenrealities.com/docs/build/design-guidelines).

| Context | Tap | Swipe | Hold, then release |
| --- | --- | --- | --- |
| Today | Check or undo, auto-advance to the next unfinished item. After completion, review before changing anything. | Select an item without changing it | Ask the verified selected destination |
| Answer | Clear it immediately and resume | Page through longer answers when available | Ask a follow-up in that thread |
| Chats | Resume highlighted session | Move between sessions without sending anything | After selecting, continue that session |
| Memory | Dismiss the temporary excerpt | Full history remains on the phone | The selected model receives no excerpt implicitly |
| Go | End or return from guidance | Preview a step | Ask and return to the same step |
| Review | Bring up the full request on the phone | No effect on approval | No approval |

Use Even's [contextual menu](https://hub.evenrealities.com/docs/build/contextual-menu) for Today, Chats, Ask, Recall and Go. Offline, show only Today and Pair on phone. Root double-tap always requests Even's native exit confirmation. Never infer an approval from a double-tap or button position. A host acknowledgment does not prove the dialog appeared. The interactive study simulates system UI and controls. Physical Beta exit, hold/release, R1 behavior and legibility in sunlight still require wearer testing.

### Everyday walkthrough

**The CES sequence.** In the study choose **Recall → Pin for this session → Walk to West Hall**. Swipe down to the second step. Choose **Recall pinned note**. The glasses show where the car is parked, with Scan and its timestamp. Tap to resume the exact walking cue. Hold to ask the sample arithmetic question. Tap to return again. Open **Chats → Quick questions** and verify the absence of the parking details. A real demonstration requires the owner-controlled data path described below.

1. **Leave.** Tap Wallet, then Work badge. The phone and G2 agree on All set. Lose the Hub and edit the list anyway.
2. **Walk.** Choose Go. While Compass shows a turn, hold and release to ask “What's six plus seven?” See 13 and tap back to the same cue. In production only a fresh approved phone route should drive the display. When stale, hide the instruction and prompt the wearer to check the phone.
3. **Find the car.** From Memory, review the Scan finding and tap Recall once. G2 shows “Level 2, row B12” and a source and time. Tap to clear. Pin one item to repeat the display using Menu → Recall during this session. The [G2 hardware](https://hub.evenrealities.com/docs/get-started/overview) has no onboard camera or speaker. Scan runs on a camera-equipped device.
4. **Check work.** Select Chats, swipe to OpenCode on Studio, tap Demo build and return later to Lens layout. Use the phone's plus button for a direct model or another agent. Hermes can request an action. The phone shows its full effect and recipient. Decline, then check that the original OpenCode job is intact.
5. **Stop.** Choose My Hubs → Switch to phone only. Clear the session and lenses, keep local checklist progress, and reject late replies. Saved Memory requires its own deletion. Disconnect does not erase independent provider history.

## Private by default

**Promise only what can be demonstrated.** The proposed offline mode needs the paired phone and Even host. The current challenge package requests no plugin permissions. A connected package would declare additional capabilities. Local processing by Companion cannot independently certify the host app, firmware, platform telemetry, transport metadata or outside providers.

- Pair through Portal only on request. Show owner, approved Hubs, speech destination, target, tools and retention before the first hold. Use short-lived owner grants and a revocation path. The [fixed origin constraint](../g2-network-origin.md) means network discovery alone cannot create arbitrary trusted WebView routes. If an intermediary sees content, disclose it and keep it outside a strict owner-only mode. Verify a direct connection or an end-to-end protected path before enabling that mode.
- Resolve a short-lived processing plan on the server. Validate all speech, model, agent, tool, Memory and fallback processors at dispatch and on receipt. An unverified route, expired proof, offline target or unsupported privacy policy blocks that turn. Never reroute silently. No third-party model or tool in the private path.
- Capture only while held. Identify the mic source and destination. Show Listening after the first audio frame. Release closes the mic before sending. Zero frames means “No audio. Try again.” A transcription failure gets its own message. Stop on interruption, backgrounding, disconnect, stale owner, cancellation or the proposed 15-second cap. Drop unsent audio. No automatic retries, spoken output or raw-content logs.
- Recall, show on lenses, share an excerpt and save are separate permissions. Direct recall bypasses the model. A pinned display is a revocable local display grant for a preselected excerpt. A write needs an editable preview, exact destination and receipt. Sharing to a model would require a fresh confirmation for a single excerpt and destination. Sharing is deliberately absent from the interactive study.
- Clear sensitive lens content after 12 seconds or on tap. On reconnect clear before presenting new content. The proposed default keeps transient chat state in memory for the active session. Provider history is independent. Do not claim deletion until the phone, archive, replay, bindings and adapter receipts agree. The [policy example](policy/README.md) tests these dispatch boundaries. It cannot prove server or device enforcement.

## What to ship first

| Order | Change | Validation before rollout |
| --- | --- | --- |
| 1 | Keep the [offline release](../daily-utility-entry.md) independent. Try the new image and text slots in a separate owner build. | On physical G2, confirm text before art, undo, all eight labels, day rollover, resume, double-tap, cancel and real exit through Beta. |
| 2 | Remove accidental approvals and implicit Memory writes. Require a trusted owner route before voice. | Deny expired grants, unknown processors, cloud fallback, replay after expiry and callbacks arriving after sign-out. Confirm no audio upload without frames. |
| 3 | Ship the inbox and direct model picker with explicit session scopes. | Two Hubs, two simultaneous OpenCode tasks, Hermes, OpenClaw, two genuinely different direct models. Disable a route mid-turn and verify isolation. Check a fast second switch while the first answer is still streaming. |
| 4 | Add read-only direct Memory, then reviewed save and forget. Add opt-in Scan excerpts and fresh Compass handoff. | Check one-shot consent, provenance, refusal, stale data, removal and display clearing on physical hardware. |
| 5 | Optional widget, notifications and native agent connection | Keep private content off idle displays by default. Show only a count or next authorized action. Keep Terminal and native AI configuration distinct. |

The [staging record](../staging-beta-prep.md) documents working speech and two aliases of the same model. The demo lacked the three agent gateways and working Memory. The paired mockup intentionally shows the intended experience. Its synthetic replies, device list, route, notes and calendar action are not a deployment.

**Proposed speed goals.** Measure 30 cold starts and 30 warm turns on a named phone, G2 firmware, Hub and network. Target p95 under 1 second from plugin open to first actionable local text, under 250 ms for tap feedback, under 350 ms for cached thread selection and under 3 seconds from release to first useful text on a warm local model. Time mic frames, speech, inference and display independently. Permit no stale responses, unrequested writes or invisible fallback. These are acceptance targets, not observed times. Use counters and timings without prompt content.

## Reproduce the study

Verified on 16 December 2026 with synthetic data. Offline Chromium passed the phone and glasses interaction suite, including cancellation, route disclosure, losing a Hub during capture, preserving checklist edits, returning to guidance, clearing a pinned excerpt after exit, denying an action, and layout checks at widths of 320, 390, 768, 930 and 1280 CSS pixels. No external requests or browser storage entries were observed. Eight independent policy tests passed. The simulator exercises six representative layouts and five transitions. It does not validate the full phone flow or physical hardware.

Open [prototype/index.html](prototype/index.html) locally. It works with system fonts if the app dependencies are absent. For a portable copy with bundled Manrope, run from this repository after installing the app dependencies. Use Node 24 for the policy tests. The browser test uses Playwright and its Chromium binary from the test environment.

```sh
out="$(mktemp -d)"
node docs/g2-design/prototype/build.mjs "$out/Companion-G2.html"
node docs/g2-design/catalog.mjs "$out/guide.html"
node docs/g2-design/prototype/check.cjs "$out/Companion-G2.html" "$out"
node --test docs/g2-design/policy/policy.test.ts
```

See the [simulator procedure](lens/README.md) for separate native rendering evidence. To regenerate the sunrise asset, install the pinned dependencies under [g2-glyph](../prototypes/g2-glyph/README.md) and run `node docs/g2-design/prototype/art.mjs`. The prototype makes no external requests, opens no microphone and stores no data after reload. The comparison guide includes external links which open only when followed.
