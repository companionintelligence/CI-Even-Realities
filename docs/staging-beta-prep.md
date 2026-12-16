# G2 CES staging beta branch

This branch prepares a **private test build** against the isolated Companion
Portal staging issuer. It is intentionally separate from `main`: the public
source keeps the production issuer. A fresh install starts in Companion OIDC
mode with `https://hub.companionintel.com/api/auth`, and the package manifest
currently allows only the staging Portal origin. Existing saved settings can
override defaults; the named beta test must use a fresh app install or inspect
and reset its saved settings.

There is **no EHPK from this branch**. The strict release check currently exits
because a second, verified HTTPS Bridge origin is absent. Do not substitute a
wildcard, a local IP, a guest loopback address, or the future public gateway
hostname before it serves an owner-bound Bridge.

Before packaging:

1. Deploy the staging issuer with an empty `ci-even` subject allowlist, then
   enroll only the named test owner and verify a denied subject stays denied.
2. Pair the isolated CES Hub guest to staging Portal, sync only the approved
   staging Bridge listing, and install its pinned public image. Keep the
   separate staging speech endpoint private and verify the owner-bound Hub
   route, model generation, transcription, and Memory turn before exposing it.
3. Give that installed Bridge one exact public HTTPS origin through Hub's
   authenticated route. Observe a successful phone WebView CORS preflight and
   reject redirects. Then add that origin to `app.json` beside the staging
   Portal origin, and set `baseUrl`/`hubBaseUrl` defaults to the matching
   Bridge route in this branch. Test the changed defaults and origin guard.
4. Build on the validated Node 20.19.0 toolchain with the pinned Even CLI, record
   commit and SHA-256, and upload the **new** package to the existing plugin
   ID. Assign Beta, invite an Active tester, and validate the named packaged
   phone and G2. Only after that should the listing images and public review
   move forward.

Source verification before the Bridge origin exists: 322 app tests and six
allowlist tests pass, and TypeScript/Vite build passes. The strict
`check:allowlist -- --require-bridge` failure is expected and means packaging
has **not** passed. These source checks are not a live staging sign-in or an
on-glasses result.
