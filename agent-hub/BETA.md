# G2 owner beta Bridge

Use the dedicated `Dockerfile.beta` or compile with `npm run build` and run
`node dist/beta.js`. The Marketplace server and Routines package do not
invoke this entrypoint. The beta has no public listening address by default.
It requires an isolated private TLS route. Never forward these paths to the
public internet, enable a public tunnel, or publish an unrestricted host port.

## Run and verify

- Set `G2_BETA_ENABLED=true`, the exact installed `G2_WEBVIEW_ORIGIN` including
  the loopback port, and `PORTAL_OIDC_ALLOWED_KINDS`. Choose only inspected
  backends from `local-llm,hermes,openclaw,opencode,memory`.
- The listener defaults to `127.0.0.1:8788`. A container on a dedicated network
  can set `G2_BETA_BIND=0.0.0.0` with host forwarding limited to loopback.
  `G2_BETA_PORT` sets the container port. Run as the image's non-root user and
  provide a private writable tmpfs at `/tmp` in device mode.
- `npm run typecheck`, `npm test -- src/__tests__/beta.test.ts` and
  `npm test` exercise the server without any real Hub, device or credentials.
- Anonymous `GET /beta/v1/status` must be 401. This is the container health
  check. Verify genuine Hub connectivity separately after pairing. A correct
  preflight from the exact WebView origin returns 204. Never enable cookies,
  reflect arbitrary origins or accept an unobserved loopback port.

## Authenticate as the owner

Select only one mode at process startup. A legacy `HUB_TOKEN` grants no access.

**Device mode** uses `G2_BETA_AUTH=device` on a private owner-only listener.
Pin `G2_BETA_OWNER_ID` to a 64-character lowercase SHA-256 fingerprint of the
verified paired owner. Set `G2_BETA_OWNER_FILE=/run/g2-owner/current` and
mount its parent directory read-only. A separate trusted host service must
re-verify Hub ownership and atomically write the file as root, readable by
the app, without group or other write access. It contains a JSON object with
matching `ownerId` and `expiresAt` in Unix milliseconds, at most 120 seconds
ahead. Missing, stale or changed ownership denies access and revokes the
device session on the next protected request.

1. On the phone, request a pairing code. The client posts an empty JSON
   object to `/beta/v1/pair/start` and keeps the resulting secret in RAM.
2. Verify the eight digits on that phone. On the owner host, pipe them over
   standard input to `docker exec -i CONTAINER node dist/beta-approve.js`.
   Use hidden input and keep codes out of command arguments, history,
   screenshots and logs. Approval is local to this container.
3. The phone posts its secret to `/beta/v1/pair/check` about every two seconds.
   Only a matching approval within 120 seconds issues a single bearer grant.
   Pair requests are rate-limited. Only one device session can be active.
4. Successful re-pairing, restart, one-hour token expiry or authenticated
   `DELETE /beta/v1/pair` clears Bridge chats and ends the prior device session.
   A lost phone connection alone cannot revoke an issued grant immediately.

**Portal mode** requires `G2_BETA_AUTH=portal`, `PORTAL_OIDC_ENABLED=true`,
`PORTAL_OIDC_ONLY=true`, a pinned `PORTAL_OIDC_SUBJECT` and the exact
`ci-even` access-token audience. Only the production Portal issuer and JWKS
are accepted. Use an ingress with current paired-owner authorization on
every request. Device pairing endpoints are absent in this mode.

## Private connections

Credentials belong solely on the server. Configure only verified internal
services or an owner-scoped private relay. Upstream hosts must be private
IPv4, loopback, or single-label container service names. All data requests
reject redirects. Enforce network isolation and upstream processing policy
separately. A private endpoint alone cannot guarantee an agent's privacy.

| Flow | Configuration and behavior |
| --- | --- |
| Direct model | `CI_LLM_BASE_URL` must end in `/api/inference/pool/v1`. Use a scoped `CI_LLM_API_KEY`. Keep cloud fallback off. Discovery omits auto-routing, known non-chat, cloud and context-tier aliases. Every turn rechecks the selected model and requires matching Hub serving headers. |
| Agents | `HERMES_GATEWAY_URL` + `HERMES_TOKEN`, `OPENCLAW_GATEWAY_URL` + `OPENCLAW_TOKEN`, or `OPENCODE_SERVER_URL` + `OPENCODE_SERVER_PASSWORD`. Only enable independently verified, restricted local profiles. Set `G2_BETA_HERMES_PROFILE=private` or `G2_BETA_OPENCLAW_PROFILE=private` exclusively for an isolated, no-tools instance. Pin `G2_BETA_OPENCODE_AGENT=g2` on a restricted OpenCode instance to exclude all other agents at discovery and dispatch. These labels do not grant permissions or attest agent policy. Agents can retain data or execute tools under their own policies. Discovery requires live model or primary-agent listings. Every agent turn must send `confirmed: true`. No tool-approval route exists. |
| Speech | `STT_URL`, optional `STT_API_KEY`, and `G2_BETA_STT_MODEL` set to a locally installed Whisper model. The upload limit is 2 MiB including multipart data. Only the WAV file, server-selected model and JSON output format are forwarded. No audio enters chat history. |
| Memory | `G2_BETA_MEMORY_URL` ends in `/memory` directly or `/api/memory` through the gateway. Use an owner-bound memory-scoped read-only `G2_BETA_MEMORY_READ_KEY`. Recall is explicit and does not seed chat. Omit `G2_BETA_MEMORY_WRITE_KEY` for read-only use. A separately provisioned write key enables only explicit confirmed saves. This API has no supported deletion route for stored Memory items. |

The phone reads `/beta/v1/status` for available targets and configured speech
and Memory capabilities. Actual speech and Memory requests verify service
availability. Chat lists and details cover this Bridge only. At most 32
chats, 12 turns per chat and one idle hour are kept in RAM. Clearing a chat
removes its Bridge copy and interrupts outstanding work. Independent upstream
copies, agent records and saved Memory follow those services' policies.

## Operator checks for an isolated instance

Only run the end-to-end check before the first phone pairing or after the
owner has disconnected. **The test replaces an existing pairing** and revokes
its own grant on completion. It sends two arithmetic prompts to a discovered
pool model, verifies resume and deletion, and never prompts an agent.

```sh
docker exec -i -e G2_BETA_SMOKE_UNPAIRED=true CONTAINER node --input-type=module \
  < scripts/check-g2-beta.mjs
```

Add `-e G2_BETA_SMOKE_RECALL=true` for a read-only synthetic query. To check
recognition, generate a WAV of “What is the capital of France?” locally,
copy it to the disposable container's `/tmp/g2-synthetic-voice.wav` and add
`-e G2_BETA_SMOKE_SPEECH=true`. The checker prints HTTP codes, timing, counts
and pass conditions. Keep the host and container logs free of credentials,
transcripts and returned Memory content.

For private OpenClaw, use the owner-only operator pack's
`private-g2-openclaw.py` on the owner Hub. Keep the existing OpenClaw
workspace and gateway outside this route.

1. Run the `keys` operation as root. It creates separate gateway and relay
   credentials in `/run` with mode 0600. Pass the first key only to the
   dedicated agent and Bridge. The second grants the agent access to an
   internal relay restricted to the designated local model and chat route.
   Reject tool definitions and responses, cloud fallback and unverified routes.
2. After the internal network and relay are configured, run `start`. The
   pinned image has a read-only root, no host mounts, no published ports and
   only a private tmpfs for state. The gateway has a separate identity, all
   tool names denied and plugins disabled. Wait for the gateway to start.
3. Run `verify` before enabling the Bridge profile. It checks container
   isolation, authentication, tool rejection and independent resumption of
   two synthetic agent chats. These records remain in the agent's temporary
   store until agent cleanup or shutdown. Clearing a Bridge chat does not
   purge the external agent's state.
4. To retire the route, first remove the agent from the isolated Bridge
   and relay. Use `stop` for the dedicated container and `drop-keys` for
   the two temporary credentials. A host reboot requires fresh setup.
