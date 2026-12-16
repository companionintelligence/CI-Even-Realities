# G2 policy reference

This standalone TypeScript example accompanies the [privacy audit](../privacy-architecture.md). It is disconnected from the app and has no network or storage calls. Run from the repository root with Node 24.

```sh
node --test docs/g2-design/policy/policy.test.ts
```

## Contract for an implementation

- **Route.** A trusted pairing service must verify the owner and a short-lived processing plan. Supply a deeply frozen snapshot and return that same object from `current()` until anything changes. Replace it on sign-out, destination change, consent change or revocation. Use a fresh opaque binding each time. Convert lease expiry conservatively to a local `performance.now()` deadline. Return `null` when uncertain.
- **Enforcement.** `approvedHubs` comes from the owner's selection. Each leg lists every possible processor, including agent tools and fallbacks. `pinned` means the server restricts that leg to those processors. `noAutoSave` excludes automatic history, replay retention and Memory writes. An explicit save is separate. The server must enforce these promises on every request. Existing Bridge discovery and a “local” model label provide insufficient evidence. External processing stays disabled.
- **Voice.** Start one guard before opening the requested mic. Count each PCM frame before copying it. On disconnect, backgrounding, account change or cancellation call `cancel()` immediately. The host owns stopping the mic, removing listeners and discarding pending audio. Only call `release` on explicit release after confirmed stop and final frames. Recheck the same route before sending the transcript. Enforce timeouts and upload limits independently on the server. The proposed 15-second ceiling and 30-second consent window are adjustable design choices.
- **Memory.** Call `confirmMemory` only after explicit phone confirmation. Independently hash the exact canonical preview and outgoing operation, including destination and selected text. Redeem once at dispatch. Recall returns to the phone, sharing forwards the selected excerpt, and saving needs owner-scoped write access plus a receipt. Never use `canAsk` to bypass those decisions. This guard cannot authenticate a gesture, verify a signature, clear physical pixels or erase downstream copies.
