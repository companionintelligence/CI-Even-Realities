# CI Companion Beta

This build is a separate owner project for Even G2. The public checklist and
the earlier staging build share an older identifier. Leave both where they are.

| Build | Package | Version | Distribution |
| --- | --- | --- | --- |
| Private | `com.companionintelligence.cibeta` | 0.7.0 | Only the publisher's own account |
| Routines | `com.companionintelligence.ciglasses` | 0.6.0 live | No changes from beta work |

## Build

Install the existing dependencies in `ci-glasses-app`. From that directory,
supply the exact private HTTPS origin on your tailnet, including the port,
in `G2_OWNER_ORIGIN`. The [Bridge setup](../../agent-hub/BETA.md) describes
the single-owner service and its operator approval command. Do not put
credentials in this variable. The hostname is readable by anyone with the
package, including the distribution service.

```sh
npm run typecheck
npm test
npm run lint
npm run pack:beta
shasum -a 256 beta/ci-companion-beta.ehpk
```

The packer uses the dedicated entrypoint under `beta/`, emits a separate
manifest and a restrictive content security policy, and includes the font
and SDK licenses. The generated manifest, distribution and private package
stay out of source control. The phone icon depicts a sunrise. Use
`beta/menu.png` for the monochrome 24-pixel app menu icon. Keep private
builds out of the public project and its release channels.

## Run

1. Today works immediately. Tap an item, swipe to select or tap a completed
   item to undo. After All set, tap to review first. The local day resets the
   checks. The beta has a separate storage key for its own list.
2. Connect the iPhone to the private network. In the beta choose Pair a Hub,
   then Get pairing code. Confirm that the WebView origin shown there matches
   the Bridge's configured origin exactly. A new app may receive a different
   port. Change only the beta Bridge origin if necessary.
3. On the owner host, use the local [approval command](../../agent-hub/BETA.md)
   with the exact code from that screen within two minutes. Keep the code off
   command lines and out of logs. Check the processor list and choose Use this
   Hub. The single session lasts at most an hour. New pairing revokes it.
4. On Today hold the phone button or the glasses touchbar, speak and release.
   Wait for Listening. The mic closes before upload. A lost release reaches
   the 15-second limit and discards audio. Tap an answer to return. Chats shows
   longer answers. Double-tap requests the native Even exit confirmation.
5. Open Chats and use + to start with a model or an agent. A new destination
   gets a blank thread. An agent needs a separate phone confirmation on every
   turn. Continue in Chats lets a running reply finish while you work on
   something else. Only conversations opened through this beta are listed.
   Existing terminal sessions and the owner's working directories stay separate.
6. Search Memory directly if authorized. Select one result, then Show once
   or Pin. Only a deliberate recall places a note on G2. The pin lasts until
   disconnect or exit. Saving a reviewed excerpt requires a separate write grant.
   Forget is unavailable on the current Memory API. Scan text and short Compass
   cues are supplied manually on the phone. Cues expire after five minutes.
7. Open the lock control and choose Switch to phone only. This clears the
   session and requests revocation. An interrupted request may finish at the
   provider. Closing the app cannot guarantee server revocation if the phone
   is offline. The beta keeps only the checklist in local storage.

## Verification

Run `node scripts/check-beta.cjs` with Playwright and Chromium available
through Node resolution. The script builds in a temporary directory. It
simulates the Even host and Hub with all network calls intercepted, exercises
voice and review on the bundled SDK, checks mobile layouts and asserts
storage isolation. To capture fixture views set `G2_BETA_SCREENSHOTS` to an
existing private directory.

For physical acceptance, install only the separate beta, verify the package
name and version, check Today on the lenses, test temple hold and release,
ring clicks and the native exit confirmation. Compare an answer with the
phone, then verify that dismissal restores the previous step. Simulator
frames cannot establish that the wearer saw a physical prompt.
