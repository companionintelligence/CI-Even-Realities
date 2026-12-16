# G2 package network gate

The packaged Even Hub Plugin uses the phone WebView to call Portal and Agent
Hub. Even's [networking guide](https://hub.evenrealities.com/docs/build/networking)
requires **one exact full origin per `app.json` whitelist entry**; wildcards
are unsupported. CORS is a second independent check. A local simulator,
successful `evenhub pack`, or host-side `curl` cannot prove the packaged phone
path. See [CI-Engineering #564](https://github.com/companionintelligence/CI-Engineering/issues/564).

## Current route status (2026-12-15)

- The Portal OIDC issuer is `https://hub.ci.computer`; the setup site
  `https://er.ci.computer` is a static Cloudflare Worker. Neither currently
  serves Agent Hub's chat and speech endpoints.
- An existing private HTTPS route is reserved for an Agent Hub loopback port,
  but it returned HTTP 502 on `/healthz`, `/v1/capabilities`,
  `/v1/chat/completions`, and `/v1/audio/transcriptions` when checked. There
  was no listener on port 8787. Do not whitelist or advertise it as live yet.
- The G2 phone's ability to fetch the selected origin while Even App is
  running has not been verified.
- No fixed first-party HTTPS glasses relay was found among deployed Worker
  domains or `ci.computer` DNS records. The Marketplace bridge is quarantined
  pending a verified image, Hub owner-subject mapping, and a reachable route.

## Safe internal CES path

1. Use a **verified exact HTTPS Tailscale Serve origin**, including its port,
   for a package tailored to that owner setup. Confirm the phone is on the
   same tailnet and can reach the origin. Do not add a guessed private URL to
   a public EHPK.
2. Run Agent Hub on `127.0.0.1:8787` with
   `PORTAL_OIDC_ENABLED=true`, `PORTAL_OIDC_AUDIENCE=ci-even`, and the verified
   owner's `PORTAL_OIDC_SUBJECT`. Leave `HUB_TOKEN` empty for the phone flow;
   keep CLI target kinds excluded. Configure a working `STT_URL` and the
   selected chat target. Configure Memory server/key only for an owner-granted
   Memory demo. Supply credentials through a secured host environment; do not
   paste or print them in a PR or chat.
3. **Do not start with Agent Hub defaults behind Tailscale Serve.** With no
   static token and OIDC disabled, the router permits anonymous local-dev
   requests. A loopback listener is still reachable through the existing
   reverse proxy.
4. Run the host-side preflight. It requires a mode-0600 file containing an
   owner `ci-even` access token, checks the real TLS endpoint and service
   marker, requires anonymous `401` on chat/speech/capabilities, and checks
   owner-scoped capabilities and configured STT. It never prints the token:

   ```bash
   cd agent-hub
   G2_AGENT_ORIGIN=https://YOUR-VERIFIED-TAILNET-HOST:PORT \
     G2_PORTAL_TOKEN_FILE=/path/to/private-token-file \
     G2_REQUIRE_MEMORY=true npm run check:g2-origin
   ```

   The optional `G2_WEBVIEW_ORIGIN` checks CORS preflights for capability,
   chat, and speech routes, plus the capability response. Obtain the actual
   WebView `Origin` header from device evidence; using a representative origin
   is only a server-shape check. The preflight does **not** run STT, inference,
   phone networking, or physical G2 display checks.
5. Add **only** that verified Agent Hub origin and the Portal origin to the
   internal package's whitelist. Build a new EHPK and repeat the preflight
   through the package on the phone. Test both microphones, sign-in/refresh,
   chat, lock/unlock, and G2 HUD on a named beta build before store review.

## General release path

Dynamic per-Hub addresses cannot fit a single static Even whitelist. A public
CI Companion release needs one stable HTTPS first-party glasses gateway that
routes by a verified Portal owner, with per-owner Hub pairing, scoped upstream
access, WebView CORS, audio size/rate limits, and revocation. A deployment to
`er.ci.computer` would misuse the setup Worker: it has no private Hub route.
Reserve DNS, build and verify that gateway, then whitelist its exact origin in
the public EHPK. Keep the existing browser's arbitrary-backend setup flow
separate from what a packaged app can promise until this gateway exists.
