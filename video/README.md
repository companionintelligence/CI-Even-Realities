# CI Companion for Even Realities G2: product video storyboard

> **Private & Confidential, Property of Lifescope Inc. Do not distribute.**

`storyboard.json` is the whole film. Both cuts (16:9 and 9:16) are built from it with the `ci-video`
kit (video-kit 0.35.0). Videos are build output and are not committed.

## Footage honesty

- The existing film plates under `video/assets/plates/` were made from earlier
  phone WebView simulator captures. They predate the current Home and typed Ask
  UI and must be regenerated before the film is used for this release. Every frame carries the pill
  "Phone app captures. No glasses footage."
- **Hardware-footage gaps, stated plainly:**
  1. No footage of G2 glasses or of the HUD. The "ask" and "approve" scenes are type cards backed by
     `docs/store-listing.md` and the README, not by a picture.
  2. The simulator's direct HUD capture still produces a solid green frame.
     Those unusable assets have been removed from the store screenshot set;
     the new store set uses phone WebView captures and labels previews as such.
  3. `03-settings.png` was left out of the film: its Quick-connect cards print `localhost:8787` endpoints where a
     product address belongs. Re-shoot with a real Hub host before using it.
- Copy comes from `README.md` and `docs/store-listing.md`. The app is not published, so the film does not
  say it is in the Even Hub store.
