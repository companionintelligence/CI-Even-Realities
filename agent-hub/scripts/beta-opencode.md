# OpenCode for the private G2 beta

Use [beta-opencode.sh](beta-opencode.sh) on the isolated Linux x86-64 owner
host. It provisions the pinned OpenCode 2.5.1 image with one primary agent,
an empty read-only working directory and a private tmpfs for state. It has
no host mounts, published ports or default route. The Marketplace service,
native OpenCode workspace and Routines application remain separate.

## Provision

Run the operations below as root on the owner host. Keep shell tracing off.

1. Run `bash beta-opencode.sh credentials` once. The command refuses to
   replace existing files. It writes two fresh root-only mode 0600 files
   to `/run`. Read each as a single line without its trailing newline.
2. Use the dedicated internal Docker network `ci-g2-private` and its
   private relay. Bind `/run/ci-g2-opencode-model` to a separate Bearer
   credential on that relay. It must allow only `POST` to
   `http://ci-g2-private-relay:8740/api/inference/pool/v1/chat/completions`
   for the owner's `qwen4:35b-a3b`, with current owner authorization.
   Block tools, cloud fallback and unverified serving headers. Strip client
   tracking headers and regenerate a text-only SSE response. OpenCode adds
   a synthetic final assistant instruction on the single step. The relay
   can remove that final prefill after the user's message and preserve the
   previous completed turns.
3. Run `bash beta-opencode.sh start`. The service gets its two credentials
   over a private pipe. It starts without project files or inherited host
   configuration. The only agent has a one-step limit and a final wildcard
   deny rule. The relay independently rejects tool calls in both directions.
4. Run `bash beta-opencode.sh smoke`. This requires the companion container
   `ci-g2-private-beta` and its compiled adapter. The command checks network,
   mounts, visible agents, model and effective permissions. It sends a single
   synthetic arithmetic prompt directly through that adapter. The test
   leaves the owner's existing phone pairing intact. A cold server can
   advertise default agents briefly before applying its profile.
5. Enable the isolated Bridge route only after verifying it. Include
   `opencode` in `PORTAL_OIDC_ALLOWED_KINDS`. Set
   `OPENCODE_SERVER_URL=http://ci-g2-private-opencode:4096` and pin
   `G2_BETA_OPENCODE_AGENT=g2` for discovery and dispatch. Supply
   `OPENCODE_SERVER_PASSWORD` privately from `/run/ci-g2-opencode-access`.
   The agent sees only reviewed turns. Disconnecting the phone or clearing
   a chat drops the Bridge's reference. OpenCode's separate temporary
   session database can retain its own copy until this service stops.

## Stop and reprovision

Remove the agent from the isolated Bridge and revoke its relay route before
retiring it. Run `bash beta-opencode.sh stop` to remove only the labeled beta
container and its temporary state. Run `bash beta-opencode.sh retire` to
remove both credential files after the route is retired. A host reboot
clears the credentials. If a stopped container remains, run `stop` before
creating fresh credentials and repeating the setup. An agent restart
erases its native sessions. Existing Bridge chats cannot resume those turns.
