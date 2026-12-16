# CI Companion 0.6.0 · Daily Utility

The [Store listing](https://hub.evenrealities.com/hub/com.companionintelligence.ciglasses/store-listing) uses this **offline checklist** copy. The [earlier listing](store-listing.md) describes the connected app. See the [build record and QA steps](daily-utility-entry.md) for the package digest, test results and previous native exit rejection.

## Store fields

| Field | Value |
| --- | --- |
| Display name | CI Companion |
| Package ID | `com.companionintelligence.ciglasses` |
| Version and language | 0.6.0 · English |
| Category | Productivity |
| Tags | productivity, companion, routines, checklist, packing |
| Companion account required | No |
| Personal backend or API key required | No |
| Paid services required | No |
| Plugin permissions | None |
| Support | [ci.computer/support](https://ci.computer/support) |
| Privacy | [Companion Intelligence policy](https://ci.computer/privacy-policy) |

The listing uses Even's built-in Home background and transparent simulator
captures of [launch](ui/routines-060/01-ready.png), [one item packed](ui/routines-060/02-keys.png)
and [completion](ui/routines-060/04-complete.png). Use the files in `raw/`
when regenerating these. The black-background copies are for local viewing.
The portal generated its policy using the existing developer contact details,
no requested permissions, no location or AI use, and no external service.
The local data disclosure covers the item labels, checks, selection and date.

### Tagline

Check your essentials before you head out

### Description

Keys in your pocket? Wallet in your bag? Open CI Companion on G2 and check each item as you pack. Swipe to select an item and tap to check it off. The next unfinished item comes into view. To undo a check, swipe back to the item and tap again.

Start with Keys, Wallet and Work badge, or edit the list on your phone. Choose up to eight items with labels of up to 24 characters. Your list stays in place and the checks clear each new day, based on your phone’s local date.

You need G2 paired with a phone running the Even Realities app. Once installed, the checklist works offline without a Companion account, server or subscription. The plugin saves your list and progress locally on the phone. It requests no network or microphone access.

### English release notes

Check off your essentials on G2, even offline. Customize up to eight items on your phone.
Each day starts with the same list and all items unchecked.

### Reviewer notes

Launch CI Companion on G2 with the paired phone nearby. No Companion login, server, API key or subscription is needed. On a fresh install, tap Keys to check it. Wallet becomes selected. Swipe back to Keys and tap again to undo. Finish the list, reopen it the same day to see progress, then edit a label on the phone. Double-tap on G2 to open the system exit dialog. The next local date clears checks and keeps the labels.

### Daily Utility · Routines

You’re at the door, bag in hand. Did you pack your work badge? A glance at G2 shows what’s left on your checklist. Tap as you pack each item. The next unchecked item comes into view. Swipe back and tap to correct a mistake, all with your phone in your pocket.

This update adds a daily departure checklist that opens directly on the glasses. It starts with Keys, Wallet and Work badge. You can tailor the list on your phone for a commute, school run or gym visit. The phone saves progress locally so you can pick up where you left off that day. On the next local day the checks clear and your list is ready to use again. The routine works offline after installation, with no Companion account or backend required.

## Preflight

1. Match the selected build to the [0.6.0 package record](daily-utility-entry.md#build-and-test-record). Clear the previous account and backend requirements. Omit the private CES app’s voice, chat and sign-in features from this listing.
2. Check developer information and privacy details. The public company policy is general. Keep the app-specific local storage and permission disclosure in the listing. The earlier [voice privacy disclosure](privacy.md) describes connected builds.
3. Use a legible monochrome icon with foreground and background. Compare the 576 × 288 simulator screenshots against the installed build. For the wide slots, use `01-ready.png`, `02-keys.png` and `04-complete.png` to show the progression. `06-undo.png` shows a correction. Exclude personal labels and account details.
4. Follow the [physical Beta checklist](daily-utility-entry.md#device-verification-and-submission), including the five-minute lock and native exit checks. The 0.5.2 rejection makes exit especially important. Verify that double-tap opens the system dialog and that exit closes the phone view. This build requests no microphone or network permissions.
5. On the selected build, use **Add to submission → Routines**, paste the challenge text, review the campaign terms and choose **Save selection**. **Submit for review** initiates both review and registration. Verify both statuses. If registration fails after review submission, retry it against that review. When approved, **Publish to Even Hub** and confirm public availability before **Sunday, 20 December 2026 at 8 AM Pacific** (21 December at 00:00 GMT+8).

## References

- [Even submission and reviewer checklist](https://hub.evenrealities.com/docs/ship/app-submission) and [Beta Testing](https://hub.evenrealities.com/docs/test/beta-testing) describe device checks and evidence.
- [CLI listing limits](https://hub.evenrealities.com/docs/cli/apps) allow 20 characters for the name, 50 for the tagline, 2,000 for the description and 500 for the changelog. A CLI icon is a 24 × 24 PNG up to 1 MB. Each visible block is 2 × 2 opaque `#F4F4F4` pixels, with transparency elsewhere.
- [Daily Utility rules](https://hub.evenrealities.com/challenge#full-rules) and [campaign terms](https://support.evenrealities.com/hc/en-us/articles/18461680167695-Even-Hub-Developer-Campaign-Terms-and-Conditions) govern entry. Campaign registration, review approval and public availability must all precede the cutoff.
