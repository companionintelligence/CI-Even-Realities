# agent-hub

> Local HTTP service that exposes an OpenAI-compatible SSE surface in front of multiple agents — Claude Code, Codex CLI, OpenClaw, Ollama / vLLM / Hermes. The Even Realities G2 glasses app speaks **one** wire format; the hub is the swap point. The hub also proxies speech-to-text (`/v1/audio/transcriptions` → any Whisper-compatible server), so the glasses need exactly one URL for chat **and** voice.

See [`../architecture.md`](../architecture.md) for the full design.

---

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET`  | `/healthz` | Public liveness and `ci-glasses-agent-hub` service marker; does not verify a credential |
| `GET`  | `/v1/capabilities` | Bearer-authenticated routes available to this credential, default route, and configured STT/Memory flags; `401` for a rejected bearer; never returns a token or account identity |
| `GET`  | `/v1/targets` | Bearer-authenticated `{targets:[{kind,model,label}]}` directory. Hub inference model IDs come from a bounded live `/v1/models` request; unavailable pool models are omitted. |
| `GET`  | `/v1/conversations` | Owner-only recent conversation summaries for cross-client resume; static and anonymous credentials are refused. |
| `GET`  | `/v1/conversations/:id` | Owner-only archived user and assistant messages for one session. |
| `POST` | `/v1/chat/completions` | OpenAI-shaped request. Returns SSE when `stream: true`; returns a single JSON `chat.completion` object when `stream: false` |
| `GET`  | `/v1/chat/completions/stream` | Reattach to a buffered SSE turn by `session_id` and `after` cursor. |
| `POST` | `/v1/audio/transcriptions` | Whisper-compatible STT proxy: forwards multipart audio verbatim to `STT_URL`, injecting `STT_API_KEY` server-side. `501` when `STT_URL` is unset |
| `POST` | `/v1/sessions/:id/approve` | Resolve a `permission_prompt` emitted by a coding-agent adapter |
| `POST` | `/v1/sessions/:id/cancel` | Cancel the principal's in-flight turn. |

### Extended SSE events

Standard chat-completions deltas stream as the default SSE event (no `event:` line). Two named events extend the wire:

```
event: agent_status
data: {"kind":"thinking|executing|awaiting_input|done","label":"…"}

event: permission_prompt
data: {"id":"p-…","tool":"Bash","summary":"rm tmp/","options":[{"id":"approve","label":"Approve"},{"id":"deny","label":"Deny"}]}
```

The glasses app's `StreamParser` dispatches on these; OpenAI clients that don't know them simply ignore them.

The phone's **Test Connection** first reads `/healthz` to identify this bridge,
then calls `/v1/capabilities` with the same bearer and refresh path used for
chat. The capability response is credential-scoped: a Portal owner token does
not see CLI routes unless explicitly allowed, while the static token sees all
registered routes. A successful check proves authentication and route
registration, not downstream inference, microphone, or glasses hardware health.
`defaultRoute` is `null` when the configured fallback is forbidden to that
credential. Explicit `auto` intents are still checked when each chat request
is routed.

An explicit `metadata.agent_kind` must name a registered target; unknown
values return `400`. An `auto` utterance that explicitly addresses an
unavailable agent returns `404` instead of being sent to another target.
Discovery includes only principal-allowed routes. A configured Hermes,
OpenClaw, or Memory entry is selectable; its label is not a downstream health
guarantee. OpenCode agents and pool models are listed only when their bounded
upstream discovery succeeds.

Owner conversation history is an in-memory, per-process convenience for the
current G2 session. It keeps at most 32 conversations, 12 turns each, and
expires idle entries after one hour. It does not persist across Bridge restarts
or replicas. It excludes tool events and request credentials and redacts common
credential patterns in conversation text. Reuse the returned
session ID with the same agent kind, model, and Memory setting to continue a
turn; changing any of those starts a new session ID.

---

## Run

```bash
npm install
AGENT_KIND=openai DOWNSTREAM_URL=https://api.openai.com DOWNSTREAM_API_KEY=sk-... npm run dev
```

| Env var | Default | What it does |
|---|---|---|
| `HUB_PORT` | `8787` | Bind port |
| `HUB_BIND` | `127.0.0.1` (no usable static token) / `0.0.0.0` (static token set) | Interface to bind on. Portal-only mode defaults to loopback even if a stale `HUB_TOKEN` is present. Set an explicit bind only after configuring authentication and a protected ingress. |
| `HUB_TOKEN` | *(empty)* | Static bearer token; ignored when `PORTAL_OIDC_ONLY=true`. Empty with OIDC disabled permits local development requests. |
| `AGENT_KIND` | `openai` | **Default** target when a request omits `metadata.agent_kind`. The hub multiplexes configured targets; OpenCode is opt-in. |
| `DOWNSTREAM_URL` | `http://localhost:11434` | Used by `openai` / `local-llm`. Falls back to `CI_LLM_BASE_URL` (trailing `/v1` stripped). |
| `DOWNSTREAM_API_KEY` | *(empty)* | Used by `openai` / `local-llm`. Falls back to `CI_LLM_API_KEY`. |
| `CI_LLM_BASE_URL` | *(unset)* | Canonical CI-Hub inference URL (`${ollama}/v1`); aliased into `DOWNSTREAM_URL`. |
| `CI_LLM_API_KEY` | *(unset)* | Canonical CI-Hub inference key (`ollama`); aliased into `DOWNSTREAM_API_KEY`. |
| `CLAUDE_BIN` | `claude` | Binary spawned by `claude-cli` adapter |
| `CODEX_BIN` | `codex` | Binary spawned by `codex-cli` adapter |
| `OPENCLAW_GATEWAY_URL` | *(empty)* | Endpoint for `openclaw` adapter |
| `OPENCLAW_TOKEN` | *(empty)* | Bearer for the Gateway |
| `OPENCODE_SERVER_URL` | *(empty)* | Explicit OpenCode v2 server base URL. Registers the native `opencode` adapter only when a password is also configured. |
| `OPENCODE_SERVER_PASSWORD` | *(empty)* | OpenCode server HTTP Basic password, held only in the Bridge. Never returned by discovery or forwarded from the phone. |
| `AGENT_CWD` | `process.cwd()` | Working directory for coding-agent subprocesses |
| `PORTAL_OIDC_ENABLED` | `false` | When `true`, accept CI-Portal-issued JWTs (verified via JWKS). Static `HUB_TOKEN` also works unless Portal-only mode is enabled. |
| `PORTAL_OIDC_ONLY` | `false` | When `true`, reject static and anonymous requests even if `HUB_TOKEN` is set. Startup requires enabled OIDC, a nonempty owner subject, and exactly the `ci-even` audience. Verification also requires an expiring EdDSA access token with only the `ci-even` audience and matching `client_id`. Set this to a literal `true` in the protected Bridge container environment. |
| `PORTAL_OIDC_ISSUER` | `https://hub.ci.computer` (or `CI_CLOUD_URL`) | Expected `iss` claim. |
| `PORTAL_OIDC_JWKS_URI` | `${issuer}/api/auth/jwks` | JWKS endpoint used to verify EdDSA signatures. |
| `PORTAL_OIDC_AUDIENCE` | `ci-even` | Allowed `aud` for glasses tokens (CI-Portal sets `aud === client_id`). Keep other clients out unless explicitly needed. |
| `PORTAL_OIDC_SUBJECT` | *(empty; OIDC denied)* | The owner account's Portal JWT `sub`. Required for Portal token access; another account's valid token is rejected. |
| `PORTAL_OIDC_ALLOWED_KINDS` | `openai,local-llm,memory,hermes,openclaw` | Targets an owner-issued Portal token may select. OpenCode and coding CLIs require explicit opt-in. `auto` is checked after it resolves to a real target; memory augmentation requires `memory`. |
| `HERMES_GATEWAY_URL` | *(unset)* | Hermes agent gateway base URL (OpenAI-compatible, e.g. `http://<hub>:8642`). Registers the `hermes` target. |
| `HERMES_APP_SEED` | *(unset)* | Hermes gateway bearer token. |
| `CI_SERVER_URL` | *(unset)* | CI-Server ("Companion Memory") base URL (e.g. `http://<hub>:3030`). Registers the `memory` target. |
| `CI_SERVER_API_KEY` | *(unset)* | Memory-scoped CI-Server API key (sent as `x-api-key`). |
| `CI_SERVER_MEMORY_PATH` | `/memory/recall` | Recall path; `/api/memory/recall` when fronting via the Hub/Traefik proxy. |
| `CI_SERVER_TURN_PATH` | `/memory/turn` | Turn write-back path used by memory augmentation (`metadata.use_memory`). |
| `CI_SERVER_TIMEOUT_MS` | `8000` | Abort a CI-Server recall/turn-write-back call after this long — a hung or unreachable CI-Server can't stall a chat turn on recall, or leak a socket on the fire-and-forget write-back. |
| `STT_URL` | *(empty)* | Base URL of any Whisper-compatible transcription server — faster-whisper-server, speaches, LocalAI, or OpenAI. Enables `POST /v1/audio/transcriptions`; unset → `501`. |
| `STT_API_KEY` | *(empty)* | Bearer token for the STT upstream, injected server-side (never shipped to the glasses). |

---

## Run as a CI-Hub app / Docker

The hub ships as a CI-Hub marketplace app — **Companion Glasses Bridge** (`ci-glasses-bridge` in CI-Marketplace) — so a Hub owner installs it with one click instead of exporting the table above by hand. The manifest declares `hub_integration.inference` and `hub_integration.memory`, and CI-Hub injects the canonical env at install time:

| Injected by CI-Hub | Read by the hub as | Enables |
|---|---|---|
| `CI_LLM_BASE_URL` | `DOWNSTREAM_URL` alias (trailing `/v1` stripped) | `openai` / `local-llm` chat against the Hub's Ollama |
| `CI_LLM_API_KEY` | `DOWNSTREAM_API_KEY` alias | — |
| `CI_SERVER_URL` | `memory` target base URL | Companion Memory recall |
| `CI_SERVER_TOKEN` | `CI_SERVER_API_KEY` alias | — |

Inference and Memory endpoints are injected automatically. Portal sign-in also needs `PORTAL_OIDC_SUBJECT` set to the owning account's JWT `sub`; without it, Portal tokens are denied. Optional extras remain opt-in via the app's install form (or plain env when running the image by hand): `HERMES_GATEWAY_URL` / `HERMES_APP_SEED` for the `hermes` target and `OPENCLAW_GATEWAY_URL` / `OPENCLAW_TOKEN` for `openclaw`. Standalone clients may use `HUB_TOKEN`; the protected glasses deployment should set `PORTAL_OIDC_ONLY=true` so a stale static token cannot override owner-scoped access. Voice transcription through this bridge needs `STT_URL` configured; without it the endpoint returns `501`.

To enable OpenCode, run its v2 server with `OPENCODE_PASSWORD` and configure the
Bridge with its internal `OPENCODE_SERVER_URL` plus the matching
`OPENCODE_SERVER_PASSWORD`. Add `opencode` to
`PORTAL_OIDC_ALLOWED_KINDS` for the paired owner. The Bridge reads the server's
visible primary agents from `/api/agent`, returns `opencode/<agent-id>` in
`/v1/targets`, and rechecks an agent on every turn. It creates native sessions
itself; client-supplied OpenCode session IDs, directories, permissions, and
tool responses are never accepted. Existing OpenCode permission prompts stay
in OpenCode and are not approved by the glasses.

The same image runs standalone:

```bash
docker build -t ghcr.io/companionintelligence/ci-glasses-bridge:0.1.0 agent-hub/
docker run -p 8787:8787 \
  -e CI_LLM_BASE_URL=http://host.docker.internal:11434/v1 \
  -e HUB_TOKEN=change-me \
  ghcr.io/companionintelligence/ci-glasses-bridge:0.1.0
```

The image compiles `src/` → `dist/` in a build stage and runs `node dist/server.js` on `node:22-alpine` with production deps only (no `tsx`). It sets `HUB_PORT=8787` and `HUB_BIND=0.0.0.0` (containers must bind beyond loopback; auth still gates every request) and carries a `/healthz` Docker `HEALTHCHECK`.

### Build and publish the Bridge image

The manual [image workflow](../.github/workflows/publish-agent-hub.yml) tests,
typechecks, and builds the Dockerfile with no registry write by default:

```bash
gh workflow run publish-agent-hub.yml --repo companionintelligence/CI-Even-Realities --ref main
```

After the reviewed Agent Hub auth changes are merged to `main`, dispatch with
`-f publish=true`. That job alone receives `packages: write` and pushes an
unique `sha-<commit>-run-<id>-<attempt>` tag for amd64 and arm64. Its summary records the
digest. The job also checks that an anonymous client can inspect the GHCR
manifest. GHCR container packages may be private when first created; if that
check fails, set public visibility in the package settings or configure and
verify a Hub pull credential. Keep the Marketplace listing quarantined until
the exact digest is pinned and an installed Hub can pull it. Publishing an
image does not establish an owner-gated Public web route or a working G2 beta.

---

## Adapters

| Kind | Streams text | Permission prompts | Notes |
|---|---|---|---|
| `openai` | ✅ | ❌ | Forwards to any OpenAI-compatible URL. |
| `local-llm` | ✅ | ❌ | Same shape; convention for Ollama / vLLM on the Hub. |
| `hermes` | ✅ | ❌ | Forwards to the Hermes agent gateway (OpenAI-shaped); token held server-side. |
| `openclaw` | ✅ | ❌ | Forwards to an OpenClaw Gateway; strips code blocks and link clutter for the HUD. |
| `opencode` | ✅ | ❌ | Uses a configured OpenCode v2 server and its own Bridge-created native sessions. Discovers visible primary agents; never grants native permissions. |
| `memory` | ✅ | ❌ | Recalls from CI-Server ("Companion Memory") and streams the block back; api-key held server-side. |
| `claude-cli` | ✅ | ✅ | Spawns `claude -p --input-format stream-json --output-format stream-json --session-id <id>`. |
| `codex-cli` | ✅ | ❌ | Spawns read-only `codex exec --json -`, then `codex exec resume --json <thread-id> -`. Current exec mode has no interactive approval channel. |

### Memory augmentation (`metadata.use_memory`)

Memory is also a *layer*, not just a target. Any chat request carrying

```json
"metadata": { "use_memory": true }
```

is augmented when `CI_SERVER_URL` is configured (and the selected target isn't `memory` itself — recall-around-recall is meaningless):

The native `opencode` route currently rejects `use_memory` with `422` because
it sends the latest user prompt to its own session and does not consume the
middleware's added system message. This prevents a false claim that recall
reached OpenCode.

1. **Recall** — the last user message is POSTed to `${CI_SERVER_URL}${CI_SERVER_MEMORY_PATH}` (`x-api-key` auth); a non-empty memory block is prepended to the conversation as a system message (`Relevant memories about the user (from Companion Memory): …`).
2. **Chat** — the selected adapter runs unchanged; every event streams through as-is.
3. **Write-back** — once the stream completes with text (and no error event), the turn `{sessionId, platform: "even-g2", messages: [{role: "user", content: ...}, {role: "assistant", content: ...}]}` is POSTed fire-and-forget to `${CI_SERVER_URL}${CI_SERVER_TURN_PATH}`. This matches Companion Memory's `/memory/turn` schema; the memory-scoped API key continues to determine the owner.

Recall and write-back are strictly best-effort: a CI-Server failure logs a warning and never blocks or fails the chat.

### How `approve` works (`claude-cli`)

```mermaid
sequenceDiagram
    participant H as agent-hub
    participant C as claude CLI
    H->>C: spawn --session-id sess-1
    C-->>H: {"type":"permission_request","request_id":"r9","tool_name":"Bash",...}
    Note over H: enqueue permission_prompt<br/>map p-<uuid> -> r9
    H-->>Caller: event: permission_prompt
    Caller->>H: POST /v1/sessions/sess-1/approve {prompt_id:"p-…",option_id:"approve"}
    H->>C: {"type":"permission_response","request_id":"r9","approved":true}
    C-->>H: more deltas + done
```

The hub never invents an option id — it forwards exactly what the prompt declared. The router validates the session id and that the adapter actually implements `approve`.

---

## Security

- Hub binds to `127.0.0.1` by default when no usable static token is configured. A reverse proxy can still make that listener reachable to other devices. Enable owner-scoped Portal OIDC or a static token before connecting any proxy; a packaged G2 Bridge also needs the Hub's Public web Traefik owner-role gate.
- Pair with Tailscale (or equivalent) for off-LAN access. Never expose to the public internet without TLS.
- The `claude-cli` adapter runs with the hub process's permissions. The Codex exec adapter explicitly uses a read-only sandbox. Run the hub as an unprivileged user.

For an Even Hub package, verify the exact HTTPS origin, anonymous denial, and owner route using the [G2 network gate](../docs/g2-network-origin.md) before adding it to `app.json`.

### CI-Portal OIDC (optional)

Set `PORTAL_OIDC_ENABLED=true` and `PORTAL_OIDC_SUBJECT=<owner-sub>` to accept Portal JWTs from the owning account. The verifier checks signature, issuer, the dedicated `ci-even` audience, and `sub`. A valid token from another account is refused. Portal-authenticated requests can reach only `PORTAL_OIDC_ALLOWED_KINDS`; CLI targets are excluded by default. Set `PORTAL_OIDC_ONLY=true` for a glasses Bridge deployment: it ignores any `HUB_TOKEN`, refuses anonymous access, and fails startup without the owner configuration. Without that flag, the static token retains local administration for standalone use. Session ids are bound to the authenticating principal, so another principal cannot resume, approve, cancel, or replace a turn.

---

## Tests

```bash
npm test
```

The router test exercises the full SSE flow, approval routing, and auth.
