# yt-debloat

**100% local, private anti-bubble Home and Up Next feed extension for YouTube, running directly in your browser.**

`yt-debloat` replaces algorithmic recommendation rabbit holes on `www.youtube.com` with a transparent, user-controlled feed ranked entirely inside Chrome using local `IndexedDB` and `chrome.storage.local` — with zero external servers, zero accounts, and zero tracking.

![yt-debloat Anti-Bubble Feed Grid and Why? Popover](docs/screenshots/anti-bubble-feed.png)

## Screenshots

| Feed Mix Controls (`01 Feed Mix`) | Live Popup Mixer & Channel Rules (`02 Channels`) |
|---|---|
| ![Feed Mix Controls](docs/screenshots/feed-mix-controls.png) | ![Live Popup Mixer and Channel Rules](docs/screenshots/popup-and-channel-rules.png) |

| Neutral Explore Categories (`Explore`) | Extension Off vs. On & 100% Local Privacy |
|---|---|
| ![Neutral Explore Categories](docs/screenshots/explore-categories.png) | ![Extension Off vs. On and 100% Local Privacy](docs/screenshots/off-vs-on-privacy.png) |

---

## Features

- **Custom Feed Mix Ratios & Live Popup Sliders:** Dial in your exact balance across **Subscriptions**, **Related Videos**, **Random Discovery**, and **Seeds** (including optional synced Liked Videos) right from the toolbar popup or Settings. Adjusting any slider rebalances the rest automatically so the mix always sums to `100%`.
- **Neutral Live Related & Shuffled Up Next:** On Watch pages, `yt-debloat` runs a logged-out (`credentials: "omit"`) live YouTube search cached per video to populate Up Next `Related`, and reloads (`F5`) shuffle Up Next cleanly without repeating the previous set.
- **Unaffiliated Main Category Feeds (`Explore`):** Optionally browse logged-out (`credentials: "omit"`) broad categories (**News**, **World News**, **Science**, **Music**, **Documentaries**, **History**, **Technology**, **Sports**) directly from the Home bar with 1-click return to your Personal Feed — completely isolated from your Feed Mix, subscriptions, and watch history (toggleable in Settings).
- **Plain-English `WHY?` Transparency:** Click **`WHY?`** on any video card to see why that video was selected, complete with clearly labeled **`Topics:`** keywords.
- **1-Click Feed Hygiene & Transparency Controls:**
  - **`HIDE`** — dismiss an individual video from your feed (with inline Undo and a dedicated **`04 Hidden`** tab in Settings to restore hidden videos anytime).
  - **`SNOOZE 30D`** — pause a noisy channel for 30 days.
  - **`BLOCK`** — permanently block a channel.
  - **`+ SEED`** & **`−` / `+` Weight Controls** — seed similar discoveries or tune how often favorite channels appear (`25%`–`200%`), with instant **`All / Weighted / Snoozed / Blocked`** filters in `02 Channels`.
- **Readable Optical Starliner Console UI:** Grid & List views, instant sort (`Mix`, `Date`, `Views`, `Duration`, `Channel`), full-width channel names, relative publish age, and light/dark themes built with self-hosted `.woff2` fonts (`Chakra Petch`, `Space Grotesk`, `JetBrains Mono`) and zero external CDNs.
- **Instant Reversible Hardware Toggle:** Flip the machined `I / O` switch in the toolbar popup (or `Show Native YouTube` in the feed bar) anytime to jump straight back to the native YouTube homepage. Your YouTube account is never modified.
- **Zero-Friction Automatic Local Sync:** When signed in to YouTube, `yt-debloat` progressively bootstraps your first feed in ~2 seconds and quietly keeps subscriptions & public Atom RSS feeds updated in the background (with optional `Sync Liked` in Settings). Signed-out users start immediately with Random Discovery and Explore Categories.

---

## Privacy & Minimal Permissions

- **100% In-Browser Storage:** All synced channels, liked seeds, channel rules, and feed preferences stay exclusively in `chrome.storage.local` and `IndexedDB` on your device.
- **Zero Tracking, Zero Telemetry, Zero Servers:** No backend server, no analytics, no tracking pixels, no API keys, and no third-party CDNs.
- **Minimal MV3 Permissions (`extension/manifest.cws.json`):**
  - `storage` — stores local feed preferences and rules.
  - `alarms` — schedules periodic local refreshes of public channel RSS feeds.
  - `https://www.youtube.com/*` — renders the anti-bubble feed on Home/Up Next and fetches public upload feeds / unauthenticated discovery lookups (`credentials: "omit"`).
- Does **not** block ads, download videos, or bypass paywalls/DRM.

Read the full privacy policy in [PRIVACY.md](PRIVACY.md).

---

## Installation

### Option 1: Chrome Web Store *(Recommended)*
Install directly from the [Chrome Web Store](https://chromewebstore.google.com/detail/bjjbknaocdcehkjbbebdnpfjoejcpflj) for automatic signed updates on Chrome, Brave, Edge, and Opera.

### Option 2: Direct ZIP Download (No Chrome Web Store Required)
1. Download the latest pre-packaged ZIP from **[GitHub Releases](https://github.com/NukeArts/yt-debloat-public/releases/latest)**.
2. Extract the `.zip` into a permanent folder on your computer.
3. Open your browser's Extensions page (`chrome://extensions`, `brave://extensions`, `edge://extensions`, or `vivaldi://extensions`).
4. Enable **Developer mode** (top-right).
5. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).
6. Open `https://www.youtube.com/` — `yt-debloat` starts automatically, syncing your subscriptions quietly in the background if signed in (or starting right away with Random Discovery & Explore Categories if signed out).

### Option 3: Load Directly from Source
Clone this repository and select the `extension/` folder via **Load unpacked** in Developer mode. Everything inside `extension/` is plain, unminified Manifest V3 JavaScript, HTML, and CSS with zero build step and zero external runtime dependencies.

---

## License, Bundled Fonts & Non-Affiliation

- **License:** MIT (see [LICENSE](LICENSE)).
- **Bundled Fonts:** Self-hosted WOFF2 subsets of *Chakra Petch*, *Space Grotesk*, and *JetBrains Mono* are bundled under the SIL Open Font License 1.1 (see [extension/fonts/OFL-LICENSES.txt](extension/fonts/OFL-LICENSES.txt)).
- **Non-Affiliation:** `yt-debloat` is an independent open-source project and is **not affiliated with, endorsed by, or sponsored by YouTube or Google LLC**. YouTube™ is a trademark of Google LLC.
