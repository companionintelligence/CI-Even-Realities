# G2 CES staging beta branch

This branch prepares a **private test build** against the isolated Companion
Portal staging issuer. It is intentionally separate from `main`: the public
source keeps the production issuer. A fresh install starts in Companion OIDC
mode with `https://hub.companionintel.com/api/auth`, and the package manifest
currently allows only the staging Portal origin. Existing saved settings can
override defaults; the named beta test must use a fresh app install or inspect
and reset its saved settings.

The **full 0.5.4 beta** has no package from this branch. The strict release check exits
because a second, verified HTTPS Bridge origin is absent. Do not substitute a
wildcard, a local IP, a guest loopback address, or the future public gateway
hostname before it serves an owner-bound Bridge.

## Owner display check

On 2026-12-16 the [Even publisher](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses/builds)
listed **0.5.3 Private** alongside **0.5.2 Rejected**. The 0.5.3 build came
from the separate `preview/` target at `ca0fed362eacaee657ce39d8402e3d0e785b59b3`.
It is 160,054 bytes with SHA-256
`2daf9909f9e90068fbae337dcd5f9ed62b830f4344cb2f7335728fa7ab15b560`.
Keep this diagnostic private. It uses the same package ID as the full app.
There is no recording, sign-in, agent request, or note upload. Its single
network permission allows the user to test staging discovery without cookies.

To reproduce the upload, use that exact revision and run the following from
`ci-glasses-app/` after installing the locked dependencies.

```sh
./node_modules/.bin/tsc -p preview/tsconfig.json
./node_modules/.bin/vite build preview
cd preview
../node_modules/.bin/evenhub pack app.json dist --sdk-ver 0.0.16 --output CI-Companion-Private-Display-0.5.3.ehpk
shasum -a 256 CI-Companion-Private-Display-0.5.3.ehpk
```

In Even App, open **My plugins → Developer hub → CI Companion**. Confirm the
installed page shows **Private 0.5.3**. The original package uses the full
app's “Hold to ask” graphic to test the display. A hold only reports a
gesture on the phone. Send a sample note and clear it, then check the lenses.
Under **Staging connection**, record the origin and discovery result without
copying any credentials. Discovery alone cannot prove the sign-in callback
or token exchange. Never grant a wildcard or opaque origin access to tokens.

Later source revisions use “Send a note” in the diagnostic, wait for image
acknowledgment before showing the orbit on the phone, and guard repeat taps
and clear retries. These changes are **not in the uploaded 0.5.3 package**.

## Full beta checklist

1. The staging issuer is deployed and the test owner is enrolled. Confirm
   the installed origin, verify the owner's sign-in, and check that an
   unenrolled subject stays denied.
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

The strict `check:allowlist -- --require-bridge` failure means full beta
packaging has **not** passed. Keep the installed owner preview, local source
checks and beta acceptance results separate.
