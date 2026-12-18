# Changelog

## [0.2.15] — 2026-12-18

### Added
- **`04 Hidden` Videos Tab in Settings:** Added a dedicated `04 Hidden` tab after `03 Seeds` listing all hidden/blocked videos with titles, channel names, 1-click **Restore**, and **Restore All**.
- **`02 Channels` Status Filters & Weight Badges:** Added `All`, `Weighted`, `Snoozed`, and `Blocked` filter pills with live counts plus visible custom weight chips (`25%`, `50%`, `150%`, `200%`) and snooze chips so you can spot and reset tuned, snoozed, or blocked channels in 1 click.

## [0.2.14] — 2026-12-18

### Changed
- **Codebase Modularity & Deduplication Cleanup:**
  - Decomposed `fetchCategoryFeed` into focused helpers (`buildCategoryResponse`, `shouldFallbackToRss`, `executeCategoryFetch`) and simplified `handleCategoriesRoute` to take a single context object.
  - Consolidated the duplicated hardware slide-switch CSS (`.toggle-switch`, `.toggle-thumb`) from Popup and Settings into shared `tokens.css`.
  - Consolidated duplicated Feed Mix rebalancing into `domain_shared.js` and duplicated catalog refresh status formatting into `runtime_client.js`.

### Removed
- **Retired Legacy Remote-Backend Validators:** Removed ~220 lines of unreachable remote-backend URL, token, SHA-256, and proxy path/method validators from `dom_helpers_core.js` and `domain_shared.js`.

## [0.2.13] — 2026-12-18

### Changed
- **2-Second Progressive First-Paint Bootstrap:** Fresh installs now fetch an initial fast batch of 8 channels (~2 seconds instead of ~21 seconds for 60 channels) behind a balanced 10-card skeleton grid with live header progress bar, display your full 24-card Home feed immediately, and quietly finish syncing remaining channels in the background.
- **Zero Manual Sync Buttons (Fully Automatic Subscription Sync):** Removed the manual `Sync Subscriptions` buttons from Settings and the toolbar Popup, removed the popup onboarding card, and enabled automatic 30-minute silent background subscription refresh when signed in to YouTube.

### Fixed
- **Clear `Topics:` Label in `WHY?` Popover:** Prefixed extracted topic pills inside the `WHY?` card popover with a muted `Topics:` label so video topic keywords are never mistaken for subscribed channel names.
- **Silent Self-Unmount on Extension Uninstall / Update:** Orphaned content scripts in open YouTube tabs now detect `Extension context invalidated` / missing `chrome.runtime.id` and silently unmount and restore native YouTube instead of showing a `Failed to contact extension worker.` banner.
- **Security Hardening:** Added pre-request `www.youtube.com` origin validation to `fetchYouTubeText`, timeouts, size caps, and post-redirect origin checks to credentialed subscription/liked fetches, sanitized `sessionStorage` reload video IDs, strict `version_override` validation in CI, and fail-closed sender checks under live extension runtimes.

## [0.2.12] — 2026-12-18

### Removed
- **Full Legacy Dead-Code Purge:** Removed all remaining Watch Music-mode engine internals and all legacy remote-server proxy, backend URL/token storage, and update-banner code so the entire extension and test suite are 100% lean standalone browser code.

## [0.2.11] — 2026-12-18

### Changed
- **Removed Watch Music-Mode Override:** Removed the `Music: ON / OFF` toggle and automatic Music-mode override from Watch Up Next so Up Next and Autoplay always follow your Feed Mix (while keeping Neutral Live Related search active).
- **Watch Up Next `F5` Reload Shuffle:** Reloading a Watch page (`F5`) now shuffles Up Next with a fresh seed while excluding the previous Up Next cards — matching Home's `F5` fresh-mix behavior.

## [0.2.10] — 2026-12-18

### Fixed
- **Rock-Solid Explore Categories (Official YouTube RSS Fallback):** Added curated public YouTube RSS feeds across all 8 Explore categories as an automatic fallback whenever YouTube blocks or redirects unauthenticated `/results` HTML requests in Chrome (such as EU consent or burst-throttle redirects), paired with a 10-minute cooldown so switching categories stays instant (~100ms) and reliable.

## [0.2.9] — 2026-12-18

### Changed
- **Zero-Friction Auto-Start & Silent Auth-Aware Sync:** On first open, `yt-debloat` automatically detects whether you are signed in to YouTube — silently syncing subscriptions in the background when signed in (falling back smoothly to Random Discovery if you have zero subscriptions), and skipping subscription sync completely when signed out to load a neutral Discovery feed behind a calm loading grid with zero onboarding prompts.
- **Cleaner Home Toolbar:** Removed the redundant `SYNC SUBS` button from the Home bar (manual re-sync remains in Settings), hid the `SUBSCRIPTIONS 0` pill when signed out, and clarified the Explore bar caption to `Neutral · Unpersonalized · Separate from Feed Mix`.

### Fixed
- **Resilient Explore Categories:** Added 30-minute local category caching (isolated from your Feed Mix), in-flight request deduplication, per-category fallback queries with automatic silent retry on transient hiccups, stale-cache fallback, and clearer rate-limit feedback when YouTube throttles rapid back-to-back category switches.

## [0.2.8] — 2026-12-18

### Fixed
- **Live YouTube Search Compatibility (`Start Without Subscriptions`, `Explore`, `Live Related`):** Raised the YouTube `/results` HTML size cap to `6 MiB` (live YouTube search pages now exceed `2 MiB`) and added support for YouTube's compact relative timestamps (`7mo ago`, `1mo ago`, `8y ago`, `3d ago`, `5h ago`, `2w ago`, `10m ago`, `45s ago`, `Streamed 1mo ago`). Zero-subscription onboarding, Explore Categories, and Watch Live Related now load real videos immediately on first click.

## [0.2.7] — 2026-12-18

### Added
- **Neutral Live Related & Music-Aware Up Next:** Watch pages now run a logged-out (`credentials: "omit"`), cached live YouTube search to populate Up Next `Related`, automatically detect Music playback (`<meta itemprop="genre" content="Music">`), and add a reversible fixed-width `Music: ON / OFF` Watch header toggle that keeps Up Next & Autoplay music-focused.
- **Unaffiliated Main Category Feeds (`Explore`):** Browse 8 neutral, logged-out broad categories (**News**, **World News**, **Science**, **Music**, **Documentaries**, **History**, **Technology**, **Sports**) directly from the Home toolbar with 1-click return to your Personal Feed — 100% isolated from your Feed Mix, subscriptions, and watch history (toggleable in Settings).
- **1-Click Zero-Subscription Onboarding:** New users with zero YouTube subscriptions (or signed out) can click **Start Without Subscriptions** (loads 3 diverse neutral Wildcard Discovery topics) or **Explore Categories** directly on YouTube Home without being bounced to Settings.

### Fixed
- **Phrase-Aware TF-IDF Matching:** Bigram phrase boosting and ambiguous single-word rejection stop homonyms like `"White House"` from cross-matching `"Deep House"` / `"new house build"`, and first-time Watch videos are now properly indexed on initial load.
- **Unsubscribed-First Random Discovery:** Genuinely unsubscribed discovery channels now rank strictly ahead of dormant subscriptions (both default and shuffled, excluding subscriptions completely when `Subs: 0%`), backed by 3 rotating wildcard topics per refresh.
- **Consent & No-Channel Subscription Sync:** Replaced cryptic parse errors on EU cookie-consent redirects and channel-less Google accounts (`/create_channel`) with clear cookie guidance and clean `0`-subscription handling.

## [0.2.6] — 2026-12-17

### Added
- **Live Feed Mix Sliders in Toolbar Popup:** Compact auto-balanced sliders (`Subs`, `Related`, `Discovery`, `Seeds`) with 60fps live LED bar preview on YouTube tabs, plus a precision mechanical `I / O` hardware slide switch in both the popup and Settings.
- **Home List View & Zero-Shift Sorting:** Responsive 2-column List View showing real video descriptions and view counts alongside Grid View, plus locked-width Sort controls (`Sort: Mix`, `Release Date`, `Views`, `Channel`) with compact direction toggle and `F5` fresh-mix rotation.
- **1-Click `+ Seed` / `Seeded` Card Toggle:** Pin or unpin any video directly from Home or Watch Up Next to steer your Seeds bucket (automatically allocates a 20% Seeds share when starting from 0%).
- **Anchored & Randomized Bucket Filtering:** Clicking a category badge on a card keeps that video anchored at slot 1 while randomizing the rest of the bucket on both Home (24 slots) and Watch Up Next (15 slots).
- **Pre-Paint Skeleton Cloak:** Lightweight `document_start` script prevents YouTube's gray loading skeleton from flashing before `yt-debloat` mounts.

### Fixed
- **Full Standalone Ranking Parity:** Added on-device TF-IDF fallbacks so `Related` and `Seeds` populate on both Home and Watch without any external server, balanced Watch Up Next across all Feed Mix quotas, wired real Watch `↻` shuffling, and connected Home `↻` to live YouTube RSS catalog refreshes.
- **Channel Rules, Snooze Expiry & Watch Signals:** Non-subscribed Discovery channels now appear in Settings → Channels when blocked or snoozed, 30-day snoozes expire cleanly back to Normal, and external watch events preserve titles and channel IDs for anti-bubble decay.
- **Background Catch-Up & Catalog Hygiene:** Added 15-minute catch-up alarms for large subscription lists, expanded wildcard discovery to 16 topics, bounded catalog retention to 4,000 videos (protecting explicit seeds), clamped YouTube's `#frosted-glass` overlay dynamically, and dismissed `WHY?` popovers on scroll/resize.

## [0.2.5] — 2026-12-17

### Highlights
- **100% Standalone Manifest V3 Extension:** Runs completely locally in your browser using `IndexedDB` and `chrome.storage.local` with minimal permissions (`storage`, `alarms`, `https://www.youtube.com/*`).
- **Optical Starliner Console UI:** Light and dark themes with self-hosted `.woff2` typography (`Chakra Petch`, `Space Grotesk`, `JetBrains Mono`), chamfered tabs (`01 Feed Mix`, `02 Channels`, `03 Seeds`), segmented Feed Mix meters, and crisp full-bleed toolbar icons.
- **Readable Video Cards:** Full-width channel names, relative publish age (`5h ago`, `2d ago`, `3w ago`), color-coded source badges, plain-English `WHY?` explanations, channel weight `−` / `+` controls, and 1-click `HIDE`, `SNOOZE 30D`, and `BLOCK` actions with tooltips and inline Undo.
- **Privacy & Open-Source Compliance:** MIT license, bundled SIL OFL 1.1 font notices, zero telemetry, zero external servers, and explicit YouTube™ non-affiliation notice.
