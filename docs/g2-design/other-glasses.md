# What Companion can borrow from other glasses

**16 December 2026 · 40 workflows across five groups.** The unit is an app or distinct interaction. Some products appear in several roles. Six are independent code projects, two are developer samples and one is a prototype. The other 31 have product, help or launch documentation. This is a desk review. The links describe the interaction, and the tradeoffs and G2 decisions are design judgments. Vendor claims do not establish field reliability, security, current regional availability or approval for Even Hub.

**Start with the task.** Keep the offline list one tap away. When someone asks for help, show the recipient before taking audio, then only the current answer or next step. On the phone show one conversation list with destination, state, last activity and a way back to the same turn. Put long histories, account setup and external actions there.

## Choosing agents and following work · 10

| App and evidence | What works well | Limit and G2 decision |
| --- | --- | --- |
| [Hi Rokid · AI Assistant](https://global.rokid.com/blogs/academy-glasses/3-4-other-ai-features) | Pick a model on the phone. Speak a wake phrase or hold the temple, release, then speak. | Availability varies. List reachable models and show the actual recording gesture. G2 asks the wearer to speak while holding. |
| [hermes-glasses · Meta and AiSee](https://github.com/prasanthsasikumar/hermes-glasses) · independent | Sends speech transcripts directly to a provider or to a Mac running Hermes. Offers selectable answers on supported displays. | A choice can submit text. Distinguish choosing a destination from sending a reply. |
| [Glaz · Brilliant Frame](https://github.com/antono/glaz) · independent | Tilt through apps, tap to reopen the last one, resume phone-held chats and inspect tool use. | Tool colors carry meaning. Use verbs on the monochrome lens, such as “Searching” or “Needs approval”. |
| [VisionClaw · Ray-Ban Meta](https://github.com/Intent-Lab/VisionClaw) · independent | Tap to start Gemini Live. An optional OpenClaw gateway can add a shopping item or send a message. | Handoff can change real accounts. Preview the proposed change and request confirmation for external actions. |
| [Clawed · MentraOS](https://github.com/isaiahb/clawed.chat/blob/prod/glasses-miniapp/README.md) · independent | Spoken requests reach OpenClaw. The phone shows the thread and Mentra Live speaks replies. | Its camera path uses other services. Identify the destination per operation, even for a self-hosted agent. |
| [aiglass · Ray-Ban Meta](https://github.com/CTAGRAM/aiglass) · independent | Gemini Live handles conversation while Hermes performs longer jobs. They share a memory store. | A shared store can mix contexts. Scope recall to the selected conversation and show which agent is working. |
| [TeroGlasses · Ray-Ban Meta](https://github.com/rsantomauro/TeroGlasses) · independent | The project describes local wake detection, transcription and speech output, with a phone model or separate Ollama host. | Local speech can still lead to remote text processing. Show speech and model routes separately. |
| [XRAI · AI Assistant](https://docs.xrai.glass/app/ai-assistant) | Switch providers, including a custom endpoint, for the next spoken question. | The service can receive recent dialogue, name, approximate location and time. Let users review context before a change of recipient. |
| [Snap SPECS · Agent Manager](https://github.com/specs-devs/samples#agent-manager) · sample | One place to manage multiple agents by voice or text. | Sample documentation leaves history isolation unspecified. Bind each chat to one agent and mark every handoff. |
| [Alibaba Quark S1/G1](https://www.alizila.com/alibaba-launches-new-quark-ai-glasses-series-in-china-deeply-integrated-with-qwen/) · [Qwen service agents](https://www.alizila.com/third-party-ai-agents-embed-within-qwen-ai-across-devices/) | Voice or touch connects to Qwen and linked services. Qwen describes explicit agent selection across devices. | Screen controls vary between dual-display S1 and camera-first G1. Show only services authorized for this wearer. |

## Display, navigation and reading · 9

| App and evidence | What works well | Limit and G2 decision |
| --- | --- | --- |
| [Meta AI With Visuals · Ray-Ban Display](https://about.fb.com/news/2025/09/meta-ray-ban-display-ai-glasses-emg-wristband/) | Thumb swipes on Neural Band advance illustrated instructions in a brief side display. | A dense illustration competes with the task. Show one step, its position and a reversible swipe. |
| [Gemini · XREAL AURA on Android XR](https://blog.google/products-and-platforms/platforms/android/xreal-aura/) | Control app windows with a puck. Share the view with Gemini to highlight a detail on a screen or in the room. | A wired workspace has much more room. Send one named result to G2 and keep source windows on the host. |
| [Vuzix Connect · Z100](https://ir.vuzix.com/news-events/press-releases/detail/2104/vuzix-announces-general-availability-of-z100-smart-glasses) | Configure phone notifications, captions and pace readouts. [Vuzix input guidance](https://support.vuzix.com/docs/user-input) explains tap timing. | Adjusting the frame can trigger a tap. Reserve single taps for reversible changes. |
| [Halliday DigiWindow · proactive and reactive AI](https://support.hallidayglobal.com/hc/en-us/articles/54260936129689-What-software-features-do-Halliday-Digiwindow-Glasses-offer) | Users can ask directly or receive suggestions from conversation audio. | Continuous listening changes the privacy expectation. Lead with push-to-talk and give listening a persistent cue. |
| [INMO Global · GO3](https://www.inmo.com/blogs/inmo-insights/inmo-go3-review) | The other speaker’s translated words appear on the lens. The phone presents the wearer’s reply to the other person. | Offline translation needs downloaded packs and a paired phone. Indicate availability before starting. |
| [RayNeo AIOS · X3 Pro](https://www.rayneo.com/products/x3-pro-ai-display-glasses) | Gemini answers in view alongside hands-free task tools, translated audio and text, and route prompts. | A spatial app launcher is a poor fit for a compact lens. Route to one task at a time. |
| [Brilliant Labs · Gemini Voice and Vision](https://github.com/brilliantlabsAR/frame_realtime_gemini_voicevision) · sample | A companion screen shows the images sent to the model and which party interrupted a turn. | Showing input can itself reveal content. Use capture indicators and an optional private preview. |
| [OPPO Air Glass 3 · AndesGPT](https://www.oppo.com/en/newsroom/press/oppo-unveils-new-oppo-air-glass-3/) · prototype | Press the temple for an assistant delivered through the phone app. | The concept relies on a companion. Distinguish “Phone disconnected” from “Hub unreachable”. |
| [Mentra Teleprompter](https://apps.mentraglass.com/app/com.mentra.teleprompter) | Paste a script on the phone, then follow the speaker or advance at a chosen speed. | Automatic pacing may lose a line. Offer pause and manual steps for reading. |

## Audio-first tasks · 8

| App and evidence | What works well | Limit and G2 decision |
| --- | --- | --- |
| [Ray-Ban Meta · reminders](https://www.ray-ban.com/global/c/frequently-asked-questions-ray-ban-meta-smart-glasses) | Set, change or cancel reminders by voice. | Requires Bluetooth, notifications and voice controls. Show the scheduled time and actual delivery status separately. |
| [Oakley Meta Vanguard · Garmin](https://about.fb.com/news/2025/09/oakley-meta-vanguard-performance-ai-glasses-sports/) | Ask about pace or get progress updates during a workout. | Garmin milestones can also trigger video capture. Opt into progress alerts and recording independently. |
| [Google intelligent eyewear · Gemini](https://blog.google/innovation-and-ai/technology/xr-ar/google-intelligent-eyewear-collections-pre-order/) | Tap or speak to check a poster against Calendar or add a visible item to a list. | [Google’s permissions](https://support.google.com/intelligent-eyewear/answer/18888100) distinguish sensors. On G2, offer an explicit phone photo attachment when an image is needed. |
| [Echo Frames 2 · Alexa VIP Filter](https://digprjsurvey.amazon.com/csad/help/node/G9EHHWMRXGSSFD6X) | Allow a notification source with a swipe or dismiss with a tap. | [Muting microphones](https://digprjsurvey.amazon.com/csad/help/node/GN5ZMNVB5CZKJSAR) also suppresses notifications. Keep mic and task alerts independent. |
| [Huawei AI Glasses · Xiaoyi](https://consumer.huawei.com/cn/support/content/zh-cn16096155/) · China | Press to start or stop conversation. Hold to use vision, with light and sound cues. | Requires compatible HarmonyOS phones. Signal capture separately from an ordinary chat. |
| [Xiaomi Glasses · XiaoAI](https://app.mi.com/details?id=com.xiaomi.superhexa) · China | Voice control and visual questions live alongside phone-based file transfer and device management. | The perceived source can be ambiguous. Label phone photos with time and origin. |
| [Solos AirGo A5 · SolosChat](https://solosglasses.com/pages/general-frequently-asked-questions) | Separate tones tell users when to speak, when speech was recognized and when another question can begin. | Repeated sounds are easy to miss. Show “Listening”, “Heard” and “Ready” only after the corresponding events. |
| [INMO Magic AI Glasses J · Translation](https://www.inmo.com/pages/glasses-j-user-guide) | Start a language pair on the phone. Hear the translation and inspect both texts on the phone. | Audio disappears. Keep the last line reachable when the wearer chooses to keep a transcript. |

## Hearing and vision access · 9

| App and evidence | What works well | Limit and G2 decision |
| --- | --- | --- |
| [XRAI captions · XREAL, RayNeo X2 and others](https://docs.xrai.glass/glasses/ar-subtitles) | Adjust caption size and placement. Choose [phone or cloud engines](https://docs.xrai.glass/app/ai-engines) with separate priorities for each task. | Some engines need downloads or paid minutes. Show the active engine and require consent before changing where speech goes. |
| [Mentra Captions](https://apps.mentraglass.com/app/com.mentra.captions) | Choose language and display settings on the phone. The WebView also works without a display. | Transcription requires mic and internet. Detect an unavailable input before starting a session. |
| [Mentra Translation](https://apps.mentraglass.com/app/com.mentra.translation) | Choose a target language and automatically detect the spoken one. | Automatic detection can mislead. Label both languages and make correction easy. |
| [Envision Glasses · Scan Text](https://support.letsenvision.com/hc/en-us/articles/7603550797713-Scan-Text) | Guided capture, offline reading and paragraph-level swipe controls support repeat listening. | G2 lacks the required camera and speaker. Use the phone for capture and accessible playback. |
| [Ask Envision](https://support.letsenvision.com/hc/en-us/articles/14807926041233-Envision-Glasses-Ask-Envision) | A hinge press asks a follow-up about the document already open. The glasses signal processing. | Implicit context is hard to verify. Pin the source name to each follow-up. |
| [Ally Solos](https://support.letsenvision.com/hc/en-us/articles/38089425745809-What-can-I-do-with-Ally-Solos-Glasses) | Ask Ally to read labels or calendar entries, or invoke a [phone assistant](https://support.letsenvision.com/hc/en-us/articles/40012979805329-Can-I-invoke-Siri-or-Gemini-directly-from-Ally-Solos-Glasses). | More than one assistant can respond. Name the recipient before each handoff. |
| [Be My Eyes · Meta glasses](https://support.bemyeyes.com/hc/en-us/articles/29751558947985-Call-a-volunteer-with-Meta-AI-Glasses) | Voice starts a volunteer call. A capture-button double tap changes cameras. A sound confirms the call ended. | A human sees the live view. Make the recipient, shared source and end of sharing unmistakable. |
| [Gemini Guided Vision](https://blog.google/innovation-and-ai/technology/xr-ar/google-intelligent-eyewear-collections-pre-order/) | Conversational descriptions help with small print and finding objects. | Google excludes mobility and safety-critical guidance. Keep uncertain descriptions out of navigation decisions. |
| [Aira Explorer · Google intelligent eyewear](https://blog.google/innovation-and-ai/technology/xr-ar/google-intelligent-eyewear-collections-pre-order/) | A voice request hands a live camera stream to a trained human interpreter. | Launch conditions include a compatible Android phone and possible membership. Show prerequisites and explicit sharing consent. |

## Meeting notes and enterprise work · 4

| App and evidence | What works well | Limit and G2 decision |
| --- | --- | --- |
| [Mentra Notes](https://apps.mentraglass.com/app/com.mentra.notes) | Turns speech into searchable notes. Calendar, location and photos can add context. | The listing describes online processing. Offer selective saving, with calendar and location off by default. |
| [Mentra Merge](https://apps.mentraglass.com/app/com.mentra.merge) | Listens for conversational context and presents short suggestions. | Server-side key storage says little about transcript retention. Show where content goes and provide a stop control. |
| [RealWear AI · incident report](https://support.realwear.com/knowledge/realwear-ai) | Choose a work persona, dictate details, then refine the summary before submission. | Summary errors can alter the record. Offer review and correction before a Hub action. |
| [TeamViewer Frontline · Vision Picking](https://www.teamviewer.com/en/global/support/knowledge-base/teamviewer-frontline/frontline-command-center/vision-picking-workflow/execution-on-smart-glasses/) | Ask which commands are available, postpone an item or pause a whole order. | A long command list is hard to recall. Keep the current step visible and let users skip without marking it complete. |

## Practical tests for Companion

- **Leave home offline.** Open Today, check two items, switch away and resume on the third. A failed Hub connection must never hide local progress.
- **Interrupt a job.** Start an authorized OpenClaw task, ask a pool model an unrelated question, then reopen the job. Verify its recipient, progress and original context. Check that the direct model received none of the earlier chat.
- **Fail visibly.** Unplug the speech route after a hold. Show failure and retry without changing providers. Confirm the user can still edit the list and no recording resumes on its own.

## Coverage limits

Interoperability needs separate testing. No comparable non-Even native OpenCode session browser was verified. Third-party agent projects are self-described. Distribution and account requirements vary, especially for Chinese-market devices. [TCL RayNeo X2](https://www.tcl.com/eu/en/news/tcl-launches-tcl-rayneo-x2-global-developer-program) appears under XRAI. No separate TCL app was independently verified. G2’s [hardware overview](https://hub.evenrealities.com/docs/get-started/overview) rules out onboard capture of images and audio playback. Keep visual assistance on a paired phone with accessible controls. See [Companion routing and privacy](privacy-architecture.md) for the implementation boundaries.
