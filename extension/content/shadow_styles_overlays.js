"use strict";

(function initShadowStylesOverlays(root) {
  const part = `

/* Autoplay Nudge & Countdown */
.ytd-autoplay-nudge,
.ytd-autoplay-countdown {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  margin-bottom: 10px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.35;
}

.ytd-autoplay-nudge {
  background-color: var(--warn-bg);
  border: 1px solid var(--warn-border);
  color: var(--warn-text);
}

.ytd-autoplay-countdown {
  background-color: var(--sub-bg);
  border: 1px solid var(--sub-border);
  color: var(--sub-text);
}

.ytd-autoplay-countdown-copy {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.ytd-autoplay-countdown-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* Inline Subscription Sync Status Banner */
.ytd-sync-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 38px;
  padding: 7px 12px;
  border-radius: 4px;
  margin-bottom: 12px;
  font-size: 13px;
  line-height: 1.4;
  border: 1px solid var(--border);
  background-color: var(--bg-panel);
  color: var(--text-primary);
}

.ytd-sync-banner.is-ok {
  background-color: var(--ok-bg);
  border-color: var(--ok-border);
  color: var(--ok-text);
}

.ytd-sync-banner.is-warn {
  background-color: var(--warn-bg);
  border-color: var(--warn-border);
  color: var(--warn-text);
}

.ytd-sync-banner.is-error {
  background-color: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-text);
}

.ytd-sync-banner-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.ytd-sync-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background-color: currentColor;
}

.ytd-sync-text {
  min-width: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}

.ytd-sync-dismiss {
  width: 28px;
  flex-shrink: 0;
  color: inherit;
  border-color: transparent;
  background-color: transparent;
  font-size: 15px;
}

.ytd-sync-dismiss:hover:not(:disabled) {
  background-color: rgba(255, 255, 255, 0.08);
  border-color: currentColor;
  color: inherit;
}

/* Offline Notice Strip */
.ytd-offline-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 40px;
  max-height: 52px;
  padding: 6px 12px;
  background-color: var(--bg-panel);
  border: 1px solid var(--warn-border);
  border-radius: 4px;
  margin-bottom: 10px;
}

.ytd-offline-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ytd-offline-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--warn-text);
  flex-shrink: 0;
}

.ytd-offline-text {
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ytd-offline-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* Tooltip */
.ytd-tooltip {
  position: fixed;
  z-index: 2147483002;
  max-width: 260px;
  padding: 6px 9px;
  border-radius: 4px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-strong);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.4;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
  pointer-events: none;
}

/* Why Popover */
.ytd-why-popover {
  position: fixed;
  z-index: 2147483000;
  width: min(320px, calc(100vw - 24px));
  max-height: calc(100vh - 24px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px;
  border-radius: 4px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-strong);
  color: var(--text-primary);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ytd-why-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ytd-why-close {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 16px;
  cursor: pointer;
}

.ytd-why-close:hover {
  background-color: var(--bg-card);
  color: var(--text-primary);
}

.ytd-why-reason {
  margin: 0;
  font-size: 13px;
  color: var(--text-primary);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.ytd-why-seed {
  margin: 0;
  font-size: 12px;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}

.ytd-why-topics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.ytd-why-topics-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-right: 2px;
}

.ytd-why-topic-tag {
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 11px;
  font-family: var(--font-mono);
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ytd-why-meta {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.ytd-why-decay-row {
  padding-top: 7px;
  border-top: 1px solid var(--border);
}

.ytd-why-decay-cooled {
  color: var(--warn-text);
  font-weight: 600;
}

.ytd-why-weight-down {
  color: var(--weight-down);
  font-weight: 600;
}

.ytd-why-weight-up {
  color: var(--weight-up);
  font-weight: 600;
}

/* Toast / Inline Undo */
.ytd-toast {
  position: fixed;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  z-index: 2147483001;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100vw - 32px);
  padding: 8px 14px;
  border-radius: 4px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-strong);
  color: var(--text-primary);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
  font-size: 13px;
}

.ytd-sidebar-undo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  margin-bottom: 10px;
  border-radius: 4px;
  background-color: var(--bg-panel);
  border: 1px solid var(--border-strong);
  color: var(--text-primary);
  font-size: 12px;
}

.ytd-undo-btn {
  min-height: 28px;
  padding: 0 10px;
  border-radius: 3px;
  border: 1px solid var(--accent-strong);
  background-color: var(--accent-strong);
  color: var(--on-accent);
  font-family: var(--font-display);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  cursor: pointer;
  white-space: nowrap;
}

.ytd-undo-btn:hover {
  background-color: var(--accent-hover);
  color: var(--on-accent);
}

/* Home View Toggle & Sort Controls */
.ytd-view-toggle, .ytd-sort-group {
  display: inline-flex; align-items: center; border: 1px solid var(--border-strong);
  border-radius: 3px; background-color: var(--bg-recessed); overflow: hidden; flex-shrink: 0;
}
.ytd-view-btn, .ytd-sort-dir-btn {
  min-height: 28px; padding: 0 9px; border: 0; background: transparent; color: var(--text-secondary);
  font-family: var(--font-mono); font-size: 11px; font-weight: 600; letter-spacing: 0.04em;
  text-transform: uppercase; cursor: pointer; white-space: nowrap; user-select: none;
}
.ytd-view-btn + .ytd-view-btn, .ytd-sort-dir-btn { border-left: 1px solid var(--border-strong); }
.ytd-sort-dir-btn { width: 28px; padding: 0; text-align: center; font-size: 13px; }
.ytd-sort-dir-btn.is-idle { opacity: 0.45; cursor: default; }
.ytd-view-btn:hover, .ytd-sort-dir-btn:hover:not(:disabled) { background-color: var(--bg-elevated); color: var(--text-primary); }
.ytd-view-btn.is-active { background-color: var(--accent-strong); color: var(--on-accent); }
.ytd-sort-select {
  width: 118px; min-height: 28px; padding: 0 6px; border: 0; background-color: var(--bg-recessed);
  color: var(--text-secondary); font-family: var(--font-mono); font-size: 11px;
  font-weight: 600; letter-spacing: 0.03em; text-transform: uppercase; cursor: pointer;
}
.ytd-sort-select.is-active { color: var(--text-primary); }
.ytd-sort-select option { background-color: var(--bg-panel); color: var(--text-primary); }

/* Home List View Layout */
.ytd-list-home {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(600px, 1fr)); gap: 10px;
  padding: 12px; border-radius: 4px; background-color: var(--optical-bay);
  border: 1px solid var(--optical-border); box-shadow: var(--recess-shadow);
}
.ytd-card-list { display: grid; grid-template-columns: 228px minmax(0, 1fr); align-items: start; }
.ytd-card-list .ytd-thumb-shell {
  width: 216px; height: auto; aspect-ratio: 16 / 9; margin: 10px 0 10px 10px;
  border-radius: 3px; border: 1px solid var(--optical-border);
}
.ytd-card-list-right { display: flex; flex-direction: column; justify-content: space-between; min-width: 0; min-height: 142px; }
.ytd-card-list .ytd-card-body { padding: 10px 12px 6px; gap: 4px; }
.ytd-card-list .ytd-title { font-size: 14.5px; -webkit-line-clamp: 2; }
.ytd-list-desc {
  margin: 3px 0 0; font-size: 12px; line-height: 1.42; color: var(--optical-ink); opacity: 0.86;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.ytd-list-why {
  margin: 2px 0 0; font-size: 11px; line-height: 1.35; color: var(--optical-muted);
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
}
.ytd-list-footer {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: nowrap; padding: 6px 12px 10px;
}
.ytd-list-topics {
  display: flex; flex-wrap: nowrap; gap: 4px; flex: 1 1 0; min-width: 0; overflow: hidden;
  -webkit-mask-image: linear-gradient(90deg, #000 88%, transparent); mask-image: linear-gradient(90deg, #000 88%, transparent);
}
.ytd-card-list .ytd-card-actions {
  display: flex; align-items: center; gap: 5px; border-top: 0; background: transparent; padding: 0; flex: 0 0 auto;
}
.ytd-card-list .ytd-action-btn {
  min-height: 26px; padding: 0 9px; border: 1px solid var(--optical-border);
  border-radius: 3px; background-color: var(--optical-card-panel); flex: 0 0 auto;
}
@media (max-width: 700px) {
  .ytd-list-home { grid-template-columns: 1fr; }
  .ytd-card-list { grid-template-columns: 1fr; }
  .ytd-card-list .ytd-thumb-shell { width: auto; margin: 10px 10px 0; }
  .ytd-card-list-right { min-height: 0; }
  .ytd-list-footer { flex-wrap: wrap; }
}

/* Unaffiliated Main Categories (Explore) Sub-Strip, Neutral Badge & Skeleton */
.ytd-bar-divider {
  display: inline-block; width: 1px; height: 18px; background-color: var(--border-strong); flex-shrink: 0;
}
.ytd-explore-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap;
  padding: 6px 10px; margin-bottom: 10px; background-color: var(--bg-panel);
  border: 1px solid var(--border); border-radius: 4px; box-shadow: var(--panel-shadow);
}
.ytd-explore-chips {
  display: flex; align-items: center; gap: 5px; flex-wrap: wrap; flex: 1 1 auto; min-width: 0;
}
.ytd-explore-meta {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 0 0 auto; margin-left: auto;
}
.ytd-explore-status {
  font-family: var(--font-mono); font-size: 11px; color: var(--text-muted);
  cursor: default; user-select: none; white-space: nowrap;
}
.ytd-explore-return { flex: 0 0 auto; }
.ytd-thumb-badge.badge-neutral {
  background-color: rgba(11, 14, 17, 0.88); border-color: var(--optical-border-strong);
  color: var(--optical-ink); cursor: default; user-select: none;
}
.ytd-thumb-badge.badge-neutral:hover { filter: none; }
.ytd-card-skeleton { pointer-events: none; }
.ytd-skeleton-thumb { width: 100%; aspect-ratio: 16 / 9; background-color: var(--optical-card-panel); }
.ytd-skeleton-line { height: 12px; border-radius: 2px; background-color: var(--optical-border); }
.ytd-skeleton-line.is-wide { width: 88%; }
.ytd-skeleton-line.is-short { width: 54%; }
@media (max-width: 640px) {
  .ytd-explore-chip { min-height: 32px; }
  .ytd-explore-meta { margin-left: 0; width: 100%; justify-content: space-between; }
  .ytd-explore-status { white-space: normal; }
}
`;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = part;
  }
  root.YtDebloatShadowStylesOverlays = part;
})(typeof globalThis !== "undefined" ? globalThis : this);
