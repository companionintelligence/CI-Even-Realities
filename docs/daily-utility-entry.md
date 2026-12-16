# CI Companion · Daily Utility entry plan

Internal draft, 16 December 2026. **No challenge entry, review or public release was submitted.**

**Finish before Sunday, 20 December 2026 at 8 AM in Los Angeles (PST)**, equivalent to 21 December at 00:00 GMT+8. Registration, review approval and public release must all finish by then. There is no grace period. See the [Daily Utility rules](https://hub.evenrealities.com/challenge) and [campaign terms](https://support.evenrealities.com/hc/en-us/articles/18461680167695-Even-Hub-Developer-Campaign-Terms-and-Conditions).

## Recommended track · Routines

Even accepts substantive updates. Choose one track per app. Lead with a short
pre-departure check. We exercised **Pack for a day trip** with the owner
account on 0.5.6. The live Hub returned five items. The phone displayed the
reply in chat and in its G2 preview. Verify actual lens output and resuming a
chat on the final public candidate before using these claims.

**Draft for the connected flow, pending public access and device verification**

> Before I leave for the day, I ask CI Companion for a short packing list. I
> can check it on G2 while putting things in my bag, then ask a follow-up
> about the trip. This update brings the conversation back to the phone’s
> Chats list. I can return to it while getting ready, even after switching
> to another Hub conversation. Connected answers require Companion sign-in
> and a compatible Hub. Voice also requires speech transcription.

**Optional improvement for a public build**

Provide a repeatable offline version so reviewers and new users can finish
the task without setting up the Hub. This is a product recommendation.
The rules allow dependencies when disclosed. Use this alternative copy only
after implementing and verifying every step on G2.

> CI Companion adds a daily departure checklist to your glasses. Before leaving home, swipe through keys, wallet and work badge. Tap to check each item, see what remains and start fresh the next day. The checklist works offline with your phone locked.

## Release gates

- [0.5.6](staging-beta-prep.md) is an owner-only staging beta. Local 0.5.7 addresses sign-in and agent selection. Neither includes an offline checklist. Replace the private demo dependency with a reviewer-accessible flow. Explain all accounts, services and costs.
- Validate the package. Confirm the exact beta version on the phone and record the G2 firmware. Test first launch, denied permissions and five minutes with the phone locked. Verify G2 and ring controls, system exit on double-tap and launch of Conversate afterward. For the offline option, verify completion without a network and next-day reset.
- Follow [Even’s review checklist](https://hub.evenrealities.com/docs/ship/app-submission). Refresh screenshots, grayscale artwork, release notes, developer details and privacy disclosures. Use synthetic examples. Exclude credentials and personal data.

## Enter through the developer portal

We opened the live entry form for CI Companion using 0.5.6 to preview the
controls. The challenge appears only after selecting a build. The form offered
Transit, Finance and Routines, with one required description of up to 2,000
characters. It asked for the everyday task and changes in this release. We
canceled the preview and verified that the listing returned to **Select build**.

1. In [Store listing](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses/store-listing), open **Publish to hub**, select the tested build, then choose **Add to submission** and **Routines**.
2. Describe the task and substantive changes. Read the rules and choose **Save selection**. An authorized representative must then choose **Submit for review**.
3. Verify the review and campaign records separately. Retry a failed registration against the same review. After approval, choose **Publish to Even Hub** and verify public availability before the deadline.

Judges weight user value and usage evidence at 30% each, track fit and usability/reliability at 20% each. Even measures installs, launches, foreground time and retention during the entry window. Developer installs and repeat installs add no new users. Insufficient evidence can be marked N/A.
