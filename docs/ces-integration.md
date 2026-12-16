# CES integration surfaces

The Even Hub Plugin in this repository runs in the Even phone app and renders
the G2 HUD. It sends chat, voice transcription, and session actions to one
Agent Hub endpoint. The phone obtains a Portal PKCE access token for `ci-even`;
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
| Even Terminal | Terminal's own integration and interaction flow | Define owner binding and task permission UX before advertising it as part of this app. |
| [Even App Custom Agent](https://support.evenrealities.com/hc/en-us/articles/18505639031055-Custom-Agent-Setup-Guide) | One bearer-protected `GET /v1/models` and `POST /v1/chat/completions` endpoint; only the current question arrives | Implement the models route, compatible nonstream response, and a persisted session per connection. Even App sends `model: openclaw` and `x-openclaw-agent-id: main`; the current Agent Hub does not provide this full contract. |

The proposed Widget and notifications require their own secure account binding
and lifecycle design. They are not declared by the present EHPK. The Hub
Marketplace bridge catalog must pass `PORTAL_OIDC_SUBJECT` for Portal login to
work; a missing owner subject intentionally denies Portal tokens.
