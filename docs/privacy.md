# CI Companion for Even G2 — privacy disclosure

This page describes the **CI Companion** Even Hub glasses app, package
`com.companionintelligence.ciglasses`. It supplements the [Companion Intelligence
privacy policy](https://ci.computer/privacy-policy). For help or privacy
questions, use [CI support](https://ci.computer/support).

## Permissions and data flows

- **G2 microphone:** When you start voice capture, the Even Hub SDK delivers
  microphone audio from the glasses to the app on your phone. The default
  Whisper transcription mode sends the recorded audio to the AI backend URL
  you configured, at `/v1/audio/transcriptions`.
- **Network:** The app sends your transcribed or typed prompts and receives
  responses from the backend URL you choose. The default is a local URL; CI-Hub
  presets point to services on the Hub host you enter. If you enable Companion
  Memory, your configured agent-hub can recall and save conversation content
  through its own Companion Memory connection. Retention and handling depend
  on the backend and Memory service you choose.
- **Optional sign-in:** If you choose “Sign in with Companion Intelligence,”
  the app uses OpenID Connect with the issuer you select (by default
  `https://hub.ci.computer/api/auth`). Sign-in exchanges an authorization code
  for tokens; the app stores its token set on the device through Even Hub bridge
  storage (browser or simulator mode uses local storage). It sends an access
  token to the configured backend when that sign-in mode is selected. API-key
  mode instead sends the key configured in Settings (a local placeholder on a
  fresh install).
- **Optional Web Speech mode:** If you select Web Speech instead of the default
  Whisper mode, the phone WebView's speech-recognition provider may process
  phone-microphone audio on its own servers. Availability and handling depend
  on that provider; the app's source notes that Chrome can use Google's speech
  service.

Settings, including the backend URL and any entered API key, persist in the
phone WebView's local storage. Chat history is held in the running app and may
also be retained by the backend you choose. Sign out in the Account section to
remove the stored sign-in token set. The app source contains no analytics or
telemetry client. This disclosure does not make retention promises for a
user-selected backend, the Even Realities host app, or a Web Speech provider.
The general policy also describes other Companion Intelligence products whose
data flows differ from this glasses app.
