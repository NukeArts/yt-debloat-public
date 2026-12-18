"use strict";

(function initShadowStylesBase(root) {
  function buildShadowFontFaceCss(getUrlFn) {
    const resolveUrl =
      typeof getUrlFn === "function"
        ? getUrlFn
        : typeof chrome !== "undefined" &&
            chrome &&
            chrome.runtime &&
            typeof chrome.runtime.getURL === "function"
          ? (p) => chrome.runtime.getURL(p)
          : null;
    if (!resolveUrl) {
      return "";
    }
    const faces = [
      ["Chakra Petch", 600, "fonts/chakra-petch-600.woff2"],
      ["Chakra Petch", 700, "fonts/chakra-petch-700.woff2"],
      ["Space Grotesk", 400, "fonts/space-grotesk-400.woff2"],
      ["Space Grotesk", 500, "fonts/space-grotesk-500.woff2"],
      ["Space Grotesk", 600, "fonts/space-grotesk-600.woff2"],
      ["JetBrains Mono", 500, "fonts/jetbrains-mono-500.woff2"],
      ["JetBrains Mono", 600, "fonts/jetbrains-mono-600.woff2"],
    ];
    return faces
      .map(([family, weight, relPath]) => {
        let url = "";
        try {
          url = resolveUrl(relPath);
        } catch (_err) {
          return "";
        }
        if (typeof url !== "string" || !url) {
          return "";
        }
        return `@font-face{font-family:"${family}";src:url("${url}") format("woff2");font-weight:${weight};font-style:normal;font-display:swap;}`;
      })
      .filter(Boolean)
      .join("\n");
  }

  const part = `
:host {
  /* Deep-Space Optical Deck (Dark) */
  --bg-canvas: #111418;
  --bg-panel: #181c22;
  --bg-card: #0b0e11;
  --bg-recessed: #0b0e11;
  --bg-elevated: #222831;
  --border: #2d343e;
  --border-strong: #434d5b;
  --recess-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.45);
  --panel-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 1px 3px rgba(0, 0, 0, 0.35);

  --optical-bay: #0b0e11;
  --optical-card: #151920;
  --optical-card-panel: #10141a;
  --optical-border: #272f3a;
  --optical-border-strong: #3e4858;
  --optical-ink: #f2f4f7;
  --optical-muted: #a9b1bc;
  --reticle-color: rgba(236, 236, 230, 0.28);

  --text-primary: #eef1f4;
  --text-secondary: #b9c1cb;
  --text-muted: #9aa3ae;

  --accent-strong: #d93e12;
  --accent-hover: #bf340d;
  --accent-hi: #ff6a3d;
  --on-accent: #ffffff;
  --focus-ring: #ff6a3d;

  --sub-bg: #0c2d38;
  --sub-border: #008fb0;
  --sub-text: #8ce4f8;
  --sub-bar: #008fb0;

  --rel-bg: #362408;
  --rel-border: #c98200;
  --rel-text: #ffd67a;
  --rel-bar: #c98200;

  --ser-bg: #3b160c;
  --ser-border: #d93e12;
  --ser-text: #ffb49e;
  --ser-bar: #d93e12;

  --seeds-bg: #0f2e23;
  --seeds-border: #1b7f5c;
  --seeds-text: #8ce8c6;
  --seeds-bar: #1b7f5c;

  --ok-bg: #112a20;
  --ok-border: #255a44;
  --ok-text: #7ee2b0;
  --warn-bg: #302310;
  --warn-border: #6b4c1e;
  --warn-text: #f5c26b;
  --danger-bg: #35171d;
  --danger-border: #702d3a;
  --danger-text: #ff9aa8;

  --stepper-bg: var(--optical-card-panel);
  --stepper-border: var(--optical-border);
  --weight-down: var(--warn-text);
  --weight-up: var(--ok-text);

  --font-display: "Chakra Petch", "Space Grotesk", system-ui, -apple-system, sans-serif;
  --font-sans: "Space Grotesk", system-ui, -apple-system, "Segoe UI", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

  display: block;
  width: 100%;
  box-sizing: border-box;
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.45;
  color: var(--text-primary);
  color-scheme: dark;
}

:host([data-yt-theme="light"]) {
  /* Ceramic Starliner Console (Light) */
  --bg-canvas: #ecece6;
  --bg-panel: #f5f4ef;
  --bg-card: #e2e1d9;
  --bg-recessed: #e2e1d9;
  --bg-elevated: #dad8cf;
  --border: #c9c7bd;
  --border-strong: #a7a498;
  --recess-shadow: inset 0 1px 3px rgba(22, 25, 29, 0.08);
  --panel-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65), 0 1px 2px rgba(22, 25, 29, 0.06);

  --optical-bay: #16191d;
  --optical-card: #1d2228;
  --optical-card-panel: #14181d;
  --optical-border: #2e3540;
  --optical-border-strong: #465060;
  --optical-ink: #f2f4f7;
  --optical-muted: #a9b1bc;
  --reticle-color: rgba(236, 236, 230, 0.28);

  --text-primary: #16191d;
  --text-secondary: #3a3f47;
  --text-muted: #52565c;

  --accent-strong: #d93e12;
  --accent-hover: #bf340d;
  --accent-hi: #ff5322;
  --on-accent: #ffffff;
  --focus-ring: #d93e12;

  --sub-bg: #006f8a;
  --sub-border: #00a8cf;
  --sub-text: #ffffff;
  --sub-bar: #008fb0;

  --rel-bg: #8c5a00;
  --rel-border: #e09a14;
  --rel-text: #ffffff;
  --rel-bar: #c98200;

  --ser-bg: #c4360f;
  --ser-border: #ff6a3d;
  --ser-text: #ffffff;
  --ser-bar: #d93e12;

  --seeds-bg: #156b4c;
  --seeds-border: #2ca87c;
  --seeds-text: #ffffff;
  --seeds-bar: #1b7f5c;

  --ok-bg: #e4f3ec;
  --ok-border: #8ec9ae;
  --ok-text: #156e4c;
  --warn-bg: #faf0da;
  --warn-border: #dfb764;
  --warn-text: #8a5100;
  --danger-bg: #fceaea;
  --danger-border: #e5a3a0;
  --danger-text: #b42318;

  --weight-down: #f5c26b;
  --weight-up: #7ee2b0;
  color-scheme: light;
}

*, *::before, *::after {
  box-sizing: border-box;
}

a {
  color: inherit;
  text-decoration: none;
}

button {
  font-family: inherit;
  color: inherit;
}

:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.is-hidden {
  display: none !important;
}

.ytd-shell {
  width: 100%;
  margin: 0 0 16px;
  color: var(--text-primary);
}

.ytd-shell-home {
  padding: calc(12px + var(--ytd-home-top-offset, 0px)) 24px 20px;
}

.ytd-shell-watch {
  padding: 0 0 12px;
}

/* Ceramic Starliner Utility Header Bar */
.ytd-bar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  min-height: 44px;
  padding: 7px 12px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 4px;
  box-shadow: var(--panel-shadow);
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.ytd-bar-watch { padding: 6px 10px; gap: 6px 8px; margin-bottom: 10px; }
.ytd-bar-watch .ytd-bar-right { max-width: 100%; margin-left: 0; gap: 5px; }
.ytd-bar-watch .ytd-bar-right > * { flex: 0 0 auto; }
.ytd-bar-watch .ytd-btn-primary, .ytd-bar-watch .ytd-btn-quiet, .ytd-bar-watch .ytd-autoplay-toggle {
  min-height: 28px; padding: 0 8px; font-size: 10.5px;
}
.ytd-bar-watch .ytd-icon-btn { min-height: 28px; width: 28px; }

.ytd-bar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex-wrap: wrap;
}

.ytd-brand {
  font-family: var(--font-display);
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-primary);
  white-space: nowrap;
}

.ytd-subtitle {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  cursor: default;
  user-select: none;
}

/* Segmented Glass-Block Quota Bar */
.ytd-quota-bar {
  position: relative;
  width: 92px;
  height: 8px;
  border-radius: 2px;
  border: 1px solid var(--border-strong);
  background-color: var(--bg-recessed);
  overflow: hidden;
  display: flex;
  flex-shrink: 0;
}

.ytd-quota-bar::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: repeating-linear-gradient(
    90deg,
    transparent 0 8px,
    var(--bg-recessed) 8px 10px
  );
  opacity: 0.75;
}

.ytd-quota-seg {
  display: block;
  height: 100%;
}

.ytd-seg-sub { background-color: var(--sub-bar); }
.ytd-seg-rel { background-color: var(--rel-bar); }
.ytd-seg-ser { background-color: var(--ser-bar); }
.ytd-seg-seeds { background-color: var(--seeds-bar); }

.ytd-filter-bar {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  min-width: 0;
}

.ytd-filter-bar-watch {
  flex-basis: 100%;
  width: 100%;
  gap: 5px;
}

.ytd-filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 0 9px;
  border-radius: 3px;
  background-color: var(--bg-recessed);
  border: 1px solid var(--border);
  box-shadow: var(--recess-shadow);
  color: var(--text-secondary);
  font-family: var(--font-display);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  line-height: 1.2;
  cursor: pointer;
  flex: 0 0 auto;
  white-space: nowrap;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.ytd-filter-bar-watch .ytd-filter-pill {
  min-height: 26px;
  padding: 0 6px;
  font-size: 10.5px;
  gap: 4px;
}

.ytd-filter-pill:hover:not(.is-active) {
  background-color: var(--bg-elevated);
  border-color: var(--border-strong);
  color: var(--text-primary);
}

.ytd-filter-pill.is-zero:not(.is-active) {
  background-color: var(--bg-canvas);
  border-color: var(--border);
  color: var(--text-muted);
}

.ytd-filter-pill.is-zero:not(.is-active):hover {
  background-color: var(--bg-recessed);
  border-color: var(--border-strong);
  color: var(--text-secondary);
}

.ytd-filter-pill.is-active {
  background-color: var(--accent-strong);
  border-color: var(--accent-strong);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
  color: var(--on-accent);
}

.ytd-filter-pill.is-active:hover {
  background-color: var(--accent-hover);
  border-color: var(--accent-hover);
  color: var(--on-accent);
}

.ytd-filter-dot {
  width: 6px;
  height: 6px;
  border-radius: 1px;
  flex-shrink: 0;
}

.ytd-filter-bar-watch .ytd-filter-dot {
  width: 5px;
  height: 5px;
}

.ytd-filter-dot.dot-sub { background-color: var(--sub-bar); }
.ytd-filter-dot.dot-rel { background-color: var(--rel-bar); }
.ytd-filter-dot.dot-ser { background-color: var(--ser-bar); }
.ytd-filter-dot.dot-seeds { background-color: var(--seeds-bar); }

.ytd-filter-pill.is-active .ytd-filter-dot {
  background-color: #ffffff;
}

.ytd-filter-count {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  min-width: 2ch;
  text-align: right;
  color: var(--text-muted);
}

.ytd-filter-bar-watch .ytd-filter-count {
  font-size: 10px;
}

.ytd-filter-pill:hover:not(.is-active) .ytd-filter-count {
  color: var(--text-secondary);
}

.ytd-filter-pill.is-active .ytd-filter-count {
  color: var(--on-accent);
}

.ytd-bar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  flex-wrap: wrap;
}

.ytd-progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  overflow: hidden;
  border-radius: 0 0 4px 4px;
  pointer-events: none;
}

.ytd-progress.is-loading::after {
  content: "";
  display: block;
  width: 35%;
  height: 100%;
  background-color: var(--accent-strong);
  animation: ytd-slide 1.1s ease-in-out infinite;
}

@keyframes ytd-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(380%); }
}

/* Machined Hardware Buttons */
.ytd-btn-primary,
.ytd-btn-quiet,
.ytd-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 10px;
  border-radius: 4px;
  font-family: var(--font-display);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  cursor: pointer;
  white-space: nowrap;
  border: 1px solid transparent;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.ytd-btn-primary {
  background-color: var(--accent-strong);
  border-color: var(--accent-strong);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
  color: var(--on-accent);
}

.ytd-autoplay-toggle {
  min-width: 96px; min-height: 28px; padding: 0 9px; flex: 0 0 auto; text-align: center;
  border-radius: 3px; border: 1px solid var(--border-strong);
  background-color: var(--bg-recessed); color: var(--text-secondary);
  font-family: var(--font-mono); font-size: 11px; font-weight: 600;
  font-variant-numeric: tabular-nums; cursor: pointer; user-select: none; white-space: nowrap;
}

.ytd-autoplay-toggle.is-on {
  background-color: var(--ok-bg);
  border-color: var(--ok-border);
  color: var(--ok-text);
}

.ytd-card-upnext {
  border-color: var(--sub-border);
}

.ytd-btn-primary:hover:not(:disabled) {
  background-color: var(--accent-hover);
  border-color: var(--accent-hover);
}

.ytd-btn-quiet {
  background-color: var(--bg-recessed);
  border-color: var(--border-strong);
  box-shadow: var(--recess-shadow);
  color: var(--text-primary);
}

.ytd-btn-quiet:hover:not(:disabled) {
  background-color: var(--bg-elevated);
  border-color: var(--text-muted);
}

.ytd-icon-btn {
  width: 32px;
  padding: 0;
  background-color: var(--bg-recessed);
  border-color: var(--border);
  color: var(--text-secondary);
  font-family: var(--font-sans);
  font-size: 14px;
  letter-spacing: 0;
}

.ytd-icon-btn:hover:not(:disabled) {
  background-color: var(--bg-elevated);
  border-color: var(--border-strong);
  color: var(--text-primary);
}

.ytd-btn-primary:disabled,
.ytd-btn-quiet:disabled,
.ytd-icon-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.ytd-btn-sm {
  min-height: 28px;
  padding: 0 8px;
  font-size: 11px;
}

.ytd-shuffle-btn {
  min-width: 110px;
}
`;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = part;
  }
  root.YtDebloatShadowStylesBase = part;
  root.YtDebloatBuildShadowFontFaceCss = buildShadowFontFaceCss;
})(typeof globalThis !== "undefined" ? globalThis : this);
