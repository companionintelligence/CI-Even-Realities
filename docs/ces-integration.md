# CES integration surfaces

The Even Hub Plugin in this repository runs in the Even phone app and renders
the G2 HUD. It sends chat, voice transcription, and session actions to one
Agent Hub endpoint. After Companion sign-in, the phone obtains a Portal PKCE access token for `ci-even`;
Agent Hub verifies signature, issuer, audience, and the configured owner
subject before granting the registered target kinds allowed to Portal tokens.
The static bridge token remains a separate local administration credential.
Session continuation, approval, and cancellation stay bound to the original
principal. Memory augmentation is explicit (`metadata.use_memory`) and uses a
server-side CI-Server key; the glasses never receive that key.

The authenticated `GET /v1/capabilities` route is the phone's connection
contract. It reports allowed registered kinds, the available default route,
and whether STT and Memory augmentation are configured. It does not run an
inference turn or verify attached hardware. The phone calls it with the same
bearer refresh path as chat. A Portal `401`, forbidden route, or unavailable
requested Memory context makes Test Connection fail visibly. Generic
OpenAI-compatible endpoints continue to use endpoint probes.

Two other native Even surfaces are separate products:

| Surface | Current contract | Work still needed |
|---|---|---|
| [Even Terminal](https://www.npmjs.com/package/@evenrealities/even-terminal) | Even App pairs to the Terminal host and selects an agent from its authenticated provider directory | The Companion home screen now gives an explicit native setup handoff. Shared sessions or cross-app task transfer are not implemented. |
| [Even App Custom Agent](https://support.evenrealities.com/hc/en-us/articles/18505639031055-Custom-Agent-Setup-Guide) | One bearer-protected `GET /v1/models` and `POST /v1/chat/completions` endpoint; only the current question arrives | Implement the models route, compatible nonstream response, and a persisted session per connection. Even App sends `model: openclaw` and `x-openclaw-agent-id: main`; the current Agent Hub does not provide this full contract. |

The proposed Widget and notifications require their own secure account binding
and lifecycle design. They are not declared by the present EHPK. The Hub
Marketplace bridge catalog must pass `PORTAL_OIDC_SUBJECT` for Portal login to
work; a missing owner subject intentionally denies Portal tokens.

## Even Terminal 0.20.1 handoff

Even Terminal 0.20.1 supports Hermes (`hermes`), OpenCode 2 (`opencode`), and
OpenClaw (`openclaw`) alongside its other providers. Its native Even App setup
scans the host's pairing QR, calls bearer-protected `GET /api/providers`, and
lets the user select a passing provider. The directory's CLI/version probe
does not prove agent authentication or model readiness. Terminal sessions and
approval flows remain in Even Terminal; the Companion Ask conversation does
not adopt or control them.

The Companion home screen explains that setup without collecting a Terminal
pairing token or attempting an app-to-app deep link. The official 0.20.1
package documents no such deep-link handoff. `GET /health` proves only that
the Terminal listener is up; it is public and cannot establish agent status.
`GET /api/providers` requires the same pairing bearer that also authorizes
prompt and permission-response routes. Terminal disables browser CORS by
default, and the G2 package's current network whitelist contains only the
Portal origin. A direct browser fetch would therefore need a verified exact
Terminal origin and would put a powerful Terminal credential on the phone.

If a later CES bridge exposes read-only Terminal status, it should hold the
Terminal credential server-side, allowlist only the provider-discovery
operation, and enforce the Hub's current paired-owner grant on every request.
Provider IDs must come from Terminal's response, including an empty list when
none pass. No Terminal task, history, permission, or session control should be
inferred from that discovery result. That proxy is outside this first slice.

![Expanded Even Terminal guide in a 390 px browser preview](ui/even-terminal-setup-browser.png)

The image is a Playwright browser preview of the phone WebView layout, not a
glasses or physical phone capture. At 320, 390, and 600 px widths, the guide
fits without horizontal overflow. Opening it issued no network requests,
changed no browser storage, and exposed no input, form, or navigation link.
These checks do not establish a paired Even Terminal host or on-device behavior.
