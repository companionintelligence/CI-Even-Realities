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
routes by a verified Portal owner. A deployment to `er.ci.computer` would
misuse the setup Worker: it has no private Hub route. Reserve and verify a new
origin before placing it in a public EHPK.

### Gateway contract

- **Ingress:** Serve `/healthz`, `/v1/capabilities`,
  `/v1/chat/completions`, `/v1/audio/transcriptions`, and the session action
  paths used by the app over one stable TLS origin. Preserve chat SSE and
  cancellation semantics. Keep `/healthz` a liveness check only.
- **Identity:** Verify each Portal JWT signature against the issuer's JWKS,
  require the exact `ci-even` audience and expiry, and derive the owner key
  from the verified `sub`. Reject missing or invalid tokens before selecting
  an upstream. Do not trust owner IDs, backend URLs, or forwarded identity
  headers supplied by the phone.
- **Pairing:** Store a server-side mapping from that owner key to one enabled
  Hub connection established by a separate owner-authorized pairing flow.
  The Hub initiates or authenticates its private connection; the public
  gateway never accepts a phone-provided target address or acts as an open
  proxy. Disabled or offline pairings fail closed. The Hub still verifies
  the owner token and allowed target kinds before invoking an adapter.
- **WebView and media:** Permit only observed packaged WebView origins in
  CORS, with `Authorization` and `Content-Type` and only required methods.
  Limit speech upload bytes and request rate, bound upstream timeouts, and
  avoid recording access tokens, audio, or chat bodies in gateway logs.
  Keep coding CLI routes excluded from Portal tokens unless the owner
  explicitly enables them with a separate permission policy.
- **Revocation and isolation:** Removing a pairing immediately stops routing
  for that owner. A request cannot fall back to another owner's Hub or to a
  shared development backend. Return a clear unavailable response when the
  paired Hub is offline, without exposing its private address.

Before release, verify DNS, certificate, and all three protected paths from
the phone's Even WebView, then run the preflight with the same exact origin and
an owner token. Test a wrong-owner token, offline/revoked pairing, speech
upload limits, chat SSE, and a named G2 beta build. Keep the browser's
arbitrary-backend setup flow separate from what a packaged app can promise
until this gateway exists.
