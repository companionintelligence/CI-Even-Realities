# CI Companion for Even G2 — privacy disclosure

This page describes the **CI Companion** Even Hub glasses app, package
`com.companionintelligence.ciglasses`. It supplements the [Companion Intelligence
privacy policy](https://ci.computer/privacy-policy). For help or privacy
questions, use [CI support](https://ci.computer/support).

## Permissions and data flows

- **G2 and phone microphones:** A G2 touchbar long-press captures from the
  glasses; the microphone button in the phone app captures from the phone.
  Even Hub delivers the selected microphone's PCM audio to the app on your
  phone. The app sends the recorded audio to the AI backend URL you configured
  for Whisper-compatible transcription at `/v1/audio/transcriptions`.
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
- **Optional spoken replies:** If you enable Audio TTS, the phone WebView asks
  its speech synthesis engine to speak the reply through the phone's audio
  route. Voice handling and playback depend on the phone and Even Hub host;
  spoken output after phone lock has not been verified for this package.
- **Recent chats in the 0.5.6 beta** are available to the signed-in owner on
  devices using the same Bridge. The updated Bridge keeps the latest 12 turns
  of up to 32 conversations in memory. This includes typed questions, voice
  transcripts, replies, destination names and timestamps. Entries expire
  after one hour of inactivity and disappear on Bridge restart. The recent
  chat list excludes recordings, system prompts and tool events. Separate
  agents and model providers may retain their own copies.

Settings, including the backend URL and any entered API key, persist in the
phone WebView's local storage. The phone keeps recent chats in the running app.
Signing out clears that view and the sign-in tokens. Bridge history expires
separately. The app source contains no analytics or
telemetry client. This disclosure does not make retention promises for a
user-selected backend or the Even Realities host app.
The general policy also describes other Companion Intelligence products whose
data flows differ from this glasses app.
