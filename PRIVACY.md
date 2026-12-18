# Privacy Policy — yt-debloat

**Effective Date:** 2026-12-17

`yt-debloat` is designed to be **100% local-first and private**.

## What Data Is Used
When you use the `yt-debloat` browser extension on `www.youtube.com`, it processes only the data needed to build your anti-bubble Home and Up Next feeds locally in your browser:
- **Synced Subscriptions (user-initiated):** Channel IDs and titles read from your active YouTube session only when you click **Sync Subscriptions**.
- **Synced Liked Videos (user-initiated):** Video IDs and titles read from your YouTube Liked Videos playlist only when you click **Sync Liked**.
- **Public Video Metadata:** Public upload feeds (Atom RSS) and unauthenticated public search/discovery pages fetched from `www.youtube.com` without cookies (`credentials: "omit"`).
- **Local Preferences & Feed Rules:** Your Feed Mix sliders, channel rules (Boost / Snooze / Block), hidden videos, explicit seed videos, and local watch-variety state.

## Where Data Is Stored
- **Chrome Web Store Build (Standalone):** All data is stored **exclusively inside your browser's local storage (`chrome.storage.local` and `IndexedDB`)**. Nothing is ever sent to any developer server, analytics endpoint, or third party.
- Removing the extension clears all locally stored extension data immediately.

## Zero Tracking, Zero Telemetry, Zero Ads
- `yt-debloat` contains **no analytics**, **no tracking pixels**, **no crash telemetry**, and **no external font or script CDNs**.
- `yt-debloat` never sells, shares, or transfers user data to any external party.
- `yt-debloat` does **not** block ads, download video streams, or bypass paywalls/DRM.

## Trademark & Non-Affiliation Notice
`yt-debloat` is an independent open-source project and is **not affiliated with, endorsed by, or sponsored by YouTube or Google LLC**. YouTube™ is a trademark of Google LLC.

## Contact
Privacy questions, feedback, or support requests can be submitted via GitHub Issues:
https://github.com/NukeArts/yt-debloat-public/issues
