# G2 package network gate

The packaged Even Hub Plugin uses the phone WebView to call Portal and Agent
Hub. Even's [networking guide](https://hub.evenrealities.com/docs/build/networking)
requires **one exact full origin per `app.json` whitelist entry**; wildcards
are unsupported. CORS is a second independent check. A local simulator,
successful `evenhub pack`, or host-side `curl` cannot prove the packaged phone
path. See [CI-Engineering #564](https://github.com/companionintelligence/CI-Engineering/issues/564).

For a private beta, the dev and staging Portal origins are
`https://hub.companionintelligence.com` and `https://hub.companionintel.com`.
Neither of them nor the production Portal origin counts as the required Bridge
destination; packaging still needs a distinct, verified HTTPS app route.
Select the matching issuer in phone Settings and pair the Bridge's Hub to that
issuer before testing owner authentication.

## CES staging route (2026-12-16)

The [owner package and checks](staging-beta-prep.md) now use the official
Bridge on the paired demo Hub and an exact staging Portal origin. The host
preflight passed for local chat and transcription. Omit `G2_REQUIRE_MEMORY`
for this guest. Use the stricter example below only for a demo that includes
Memory. The [guest recovery guide](ces-g2-guest-recovery.md) covers route
changes after updates. This deployment has no general public gateway.

## Earlier route assessment (2026-12-15)

- The Portal OIDC issuer is `https://hub.ci.computer`; the setup site
  `https://er.ci.computer` is a static Cloudflare Worker. Neither currently
  serves Agent Hub's chat and speech endpoints.
- An existing private HTTPS route is reserved for an Agent Hub loopback port,
  but it returned HTTP 502 on `/healthz`, `/v1/capabilities`,
  `/v1/chat/completions`, and `/v1/audio/transcriptions` when checked. There
  was no listener on port 8787. More importantly, Hub's Private VPN Serve
  traffic bypasses Traefik forward auth, so this direct route cannot enforce
  the required Hub owner-role gate. Do not use or whitelist it for G2.
- The G2 phone's ability to fetch the selected origin while Even App is
  running has not been verified.
- No fixed first-party HTTPS glasses relay was found among deployed Worker
  domains or `ci.computer` DNS records. The connected Cloudflare account also
  has no identifiable Bridge DNS record in its `ci*.pw` Public web zones or
  Companion Intelligence domains. No exact Public web Bridge origin can be
  preflighted yet. The Marketplace bridge is quarantined pending a verified
  image, Hub owner-subject mapping, and a reachable route.
- Hub's current Traefik forward auth accepts verified `ci-even` Portal Bearer
  tokens and checks membership in the paired organization. Its generic
  membership verdict can be cached for 60 seconds; a Bridge-specific,
  per-request owner-role check and its CORS preflight exemption are still
  required before using a Public web Bridge route.
- Portal must issue the G2 `ci-even` **access token** as a JWKS-verifiable,
  expiring JWT with only the `ci-even` audience and matching `client_id`.
  That issuer change is pending; a phone's OIDC ID token or an opaque access
  token is not a substitute for the Bridge's Bearer contract.

## Safe internal CES path

1. Publish and verify the Bridge image, then install it on the owner's Hub as
   a **Public web app with Hub login enabled**. Use its actual, fixed HTTPS
   first-party app hostname for a CES package tailored to that Hub. Confirm
   the route traverses both Traefik entrypoints with forward auth. Do not
   expose a direct host port, use Private VPN Serve, disable Hub login, or
   make Bridge API paths public.
2. Merge and deploy the Portal access-token issuer change and the
   Bridge-specific Traefik forward-auth check first:
   allow only the official Bridge install host, verify each `ci-even` Bearer
   token, and query the paired organization's current owner role on every
   Bridge request. A generic cached member verdict is insufficient. Permit
   unauthenticated `OPTIONS` preflights only for that install host; the real
   request still requires the Bearer and owner-role check.
3. Run Agent Hub in the Bridge container with `PORTAL_OIDC_ENABLED=true`,
   `PORTAL_OIDC_ONLY=true`, `PORTAL_OIDC_AUDIENCE=ci-even`, and the verified
   owner's `PORTAL_OIDC_SUBJECT`. Set `PORTAL_OIDC_ONLY` to a literal `true` in
   the container definition so a stale user environment `HUB_TOKEN` cannot
   restore static access. The service fails startup without valid owner OIDC
   configuration. Keep CLI target kinds excluded. Configure a working
   `STT_URL` and chat target; configure Memory only for an owner-granted demo.
   Supply credentials through a secured host environment; do not paste them
   into a PR or chat.
4. Run the host-side preflight against the **Public web app** origin. It
   requires a mode-0600 file containing an owner `ci-even` access token and
   the actual `G2_WEBVIEW_ORIGIN` observed on the phone. It checks the TLS
   endpoint and authenticated service marker, requires denial of anonymous
   `/healthz`, chat, speech, and capabilities, checks CORS on all four paths,
   and checks owner-scoped capabilities and configured STT. It never prints or
   follows a redirect with the token:

   ```bash
   cd agent-hub
   G2_AGENT_ORIGIN=https://YOUR-VERIFIED-PUBLIC-WEB-APP-HOST \
     G2_PORTAL_TOKEN_FILE=/path/to/private-token-file \
     G2_WEBVIEW_ORIGIN=YOUR-OBSERVED-WEBVIEW-ORIGIN \
     G2_REQUIRE_MEMORY=true npm run check:g2-origin
   ```

   The preflight checks CORS preflights for health, capability, chat, and
   speech routes, plus authenticated health and capability responses. Obtain
   the actual WebView `Origin` header from device evidence; a representative
   origin is only a server-shape check. The preflight does **not** run STT,
   inference, phone networking, or physical G2 display checks.
5. Verify a stale static Bridge token is rejected, a current owner token
   succeeds, and a valid non-owner token fails at Traefik. Test the selected
   origin from the phone's Even WebView. Add **only** that verified Bridge
   origin and the Portal origin to the
   internal package's whitelist. Build a new EHPK and repeat the preflight
   through the package on the phone. Test both microphones, sign-in/refresh,
   chat, lock/unlock, and G2 HUD on a named beta build before store review.

The phone app checks HTTPS before retrieving or sending a Companion sign-in
token for health, capabilities, chat, speech, and session actions. It refuses
redirects on credentialed requests. OIDC discovery also rejects insecure
issuer, token, and userinfo endpoints and requires a matching issuer and
same-origin endpoints before any credential is sent. Saved sessions and
pending callbacks are bound to their issuer and public client; switching
either invalidates the old session. A 401 retry stops when the account or
backend settings change. Sign-out stays in Companion sign-in mode and records
a local logout marker, so an old bridge-storage copy cannot revive on relaunch.
Only an explicit switch enables API key mode for local HTTP development.

## General release path

Dynamic per-Hub addresses cannot fit a single static Even whitelist. A public
CI Companion release needs one stable HTTPS first-party glasses gateway that
routes by a verified Portal owner. A deployment to `er.ci.computer` would
misuse the setup Worker: it has no private Hub route. Reserve and verify a new
origin before placing it in a public EHPK. The CES Public web Bridge hostname
can support one owner-targeted package, but does not by itself solve the
general store package's origin requirement.

### Gateway contract

- **Ingress:** Serve `/healthz`, `/v1/capabilities`,
  `/v1/chat/completions`, `/v1/audio/transcriptions`, and the session action
  paths used by the app over one stable TLS origin. Route an owner's requests
  onward only to that owner's Hub Public web Bridge route through Traefik,
  with Hub login and Bridge-specific owner-role checks enabled. Preserve chat
  SSE and cancellation semantics. Keep `/healthz` a liveness check only.
- **Identity:** Verify each Portal JWT signature against the issuer's JWKS,
  require the exact `ci-even` audience and expiry, and derive the owner key
  from the verified `sub`. Reject missing or invalid tokens before selecting
  an upstream. Do not trust owner IDs, backend URLs, or forwarded identity
  headers supplied by the phone.
- **Pairing:** Store a server-side mapping from that owner key to one enabled
  Hub Public web Bridge origin established by a separate owner-authorized
  pairing flow. The public gateway never accepts a phone-provided target
  address or acts as an open proxy. Disabled or offline pairings fail closed.
  The Hub and Agent Hub still verify the owner token and allowed target kinds
  before invoking an adapter.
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
