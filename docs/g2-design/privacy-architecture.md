# G2 privacy and routing

**Open straight into Today.** A checklist tap or typed note should work immediately in airplane mode. Only Ask needs a Hub. Keep the last verified destination beside the microphone. Put chats, pairing and permissions on the phone.

Source audit, 16 December 2026. References use CI-Even-Realities `91b441f` with **App** under `ci-glasses-app/src` and **Bridge** under `agent-hub/src`. **Hub** means Companion-Hub `ffd3f7265` under `packages/backend/src/modules`. **Memory** means CI-Memory `a9b97d23e` under `backend/apps/api/src/domains/agent`. These are local code paths. Deployment and device behavior need separate verification.

## What happens on each action

| Action | Current boundary | Next design |
| --- | --- | --- |
| Check an item | The offline variant requests zero permissions. WebView and Even storage hold the list, selection, checks and date. The next local day resets checks. Upgrades under the same package ID can leave earlier data in place. | Render locally before sign-in or discovery. Keep the offline package independently buildable. Offer a reset that clears both copies and reports failures. Never attach the list to a prompt automatically. |
| Show a note | The preview sends typed text to the display and handles phone and lens clearing separately. | Reuse that path for a temporary note. Clear on exit, expire the lens page and retry failed clears on reconnect. Voice dictation goes through speech recognition and needs a separate disclosure. |
| Ask | A temple hold or phone button selects one mic. On release the WebView sends WAV to the Bridge, which buffers it and forwards it to configured speech recognition. The transcript automatically enters chat with previous messages. Optional speech synthesis reads the full reply aloud. | Show the mic source and transcription destination before recording. Preserve first-frame feedback. Add Cancel, a capture limit, upload byte limits, timeout and disconnect handling. Drop unsent audio on interruption. Keep spoken replies off by default. |
| Switch chats | The inbox combines running-app threads and owner-scoped Bridge history. Selecting a destination starts a separate thread. | Show destination, activity and age first. Fetch text only on opening a chat. Keep context bound to owner, destination and Memory choice. Label coverage “Chats through this Bridge”. Native Even Terminal and independent agent sessions need their own integrations. |

Evidence in App `routines/main.ts:19–60,220–235`, `Main.ts:385–432,490–564,893–1019,1207–1210`, `ai/ChatCompletions.ts:124–143`, `../preview/index.ts:78–105`, Bridge `stt.ts:39–70` and [privacy disclosure](../privacy.md).

**Fast path.** Load targets and chat summaries in parallel on opening Chats. Keep polling limited to visible, active chats. Avoid waiting for each lens update in the phone's streaming loop. Coalesce pending display writes and discard stale frames on owner change. Measure first usable checklist, release to first answer and successful display clear. See App `Main.ts:401–407,457–482,1134–1137`.

## Three requirements for connected release

1. **Verify the route before sending.** Connected 0.5.7 defaults to the staging Portal and one demo Bridge. Correct the local URL and production issuer claims in [privacy](../privacy.md). Hide host, key and protocol fields in the packaged UI. Settings persist entered keys in WebView storage and tokens use Even or browser storage. Pair through [one approved HTTPS gateway](../g2-network-origin.md#general-release-path), using Portal PKCE, verified owner and revocable Hub mapping. Disclose that the gateway handles content. Bundle assets locally. Keep secrets off the glasses.

   Discovery discards model provenance and can label every result `local-llm`. Hub supports peer routing and opt-in cloud fallback. Require the server to enforce **This Hub** or **My approved Hubs** for speech, model, agent tools and recall. Fail closed on unknown routes. Require a separate choice for external processing. Use served-by metadata to verify the result. A configured agent URL alone cannot prove availability. The [demo](../staging-beta-prep.md#owner-beta-056) lacks agent gateways and Memory.

   App `config/Settings.ts:104–138,179–195`, `auth/StoragePort.ts:16–61`, `../app.json:10–24`. Bridge `auth.ts:69–94`, `targets.ts:83–100,154–182`. Hub `inference/inference-router.service.ts:759–791,901–925`, `hub-pool/hub-pool-proxy.service.ts:508–544`.

2. **Separate Recall once from Save.** The direct Memory target streams results to the lenses. The optional augmentation switch adds recalled material to the chosen model's input and attempts a durable write of question and reply even when recall returns nothing. OpenCode rejects augmentation. Use a read-only scoped key for recall. Show results privately on the phone and let the user select excerpts before sharing with a named destination. Exclude recalled text from subsequent context and archives by default. Save only selected text with explicit confirmation, owner-bound write access, stable message IDs and a checked receipt. Memory records retrieval metadata including user ID, counts and latency.

   Bridge `adapters/memory.ts:40–115`, `middleware/memory.ts:89–194`, `router.ts:434–467`. Memory `controllers/MemoryController.ts:149–161,243–334`, `services/RecallService.ts:196–244`.

3. **Make clear and expiry effective.** The Bridge archive limits history to 32 chats, 12 turns and one idle hour. The phone keeps 24 threads of 40 messages each. Separate replay buffers retain up to 200 events per session without timed eviction. Session bindings also persist. “Server-side context” only controls the Responses API. Add a shared expiry and owner-scoped delete across phone, archive, replay and adapter sessions. Distinguish clearing the display, deleting Bridge history and removing saved Memory. Providers may retain independent copies.

   App `companion/Conversations.ts:84–115`, `ui/SettingsView.ts:149–156`. Bridge `conversations.ts:45–49,94–113`, `streamBuffer.ts:24–58,105–137`, `sessions.ts:17–45`.

**Safety check before a demo.** Double-tap currently doubles as exit and approval of a truncated tool request. Option order can determine the action. Reserve double-tap for exit. Require explicit action IDs and full review on the unlocked phone. Show “Review on phone” on G2 and mask sensitive previews. Test accidental ring taps, a dropped mic release, owner change mid-stream, failed display clear, disabled cloud fallback, denied Memory writes and replay after expiry. See App `Main.ts:783–805,1094–1106,1138–1176` and `glasses/GlassesRenderer.ts:423–442`.
