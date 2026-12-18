"use strict";

(function initShadowStylesCards(root) {
  const part = `

/* Recessed Deep-Charcoal Optical Media Bay (Home Grid & Watch List) */
.ytd-grid-home {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 14px;
  padding: 14px;
  border-radius: 4px;
  background-color: var(--optical-bay);
  border: 1px solid var(--border-strong);
  box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.38);
}

.ytd-list-watch {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
  border-radius: 4px;
  background-color: var(--optical-bay);
  border: 1px solid var(--border-strong);
  box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.35);
}

/* Optical Bay Video Cards */
.ytd-card {
  display: flex;
  flex-direction: column;
  background-color: var(--optical-card);
  border: 1px solid var(--optical-border);
  border-radius: 4px;
  color: var(--optical-ink);
  overflow: hidden;
  transition: border-color 0.12s ease;
}

.ytd-card:hover {
  border-color: var(--optical-border-strong);
}

.ytd-card-top-home {
  display: flex;
  flex-direction: column;
  flex: 1;
}

.ytd-card-top-watch {
  display: flex;
  flex-direction: row;
  align-items: stretch;
  gap: 10px;
  padding: 8px 8px 6px;
}

/* Pure-CSS 8px x 8px 1px Optical L-Bracket Corner Reticles */
.ytd-thumb-box {
  position: relative;
  flex-shrink: 0;
}

.ytd-thumb-box::after {
  content: "";
  position: absolute;
  inset: 4px;
  z-index: 1;
  pointer-events: none;
  background-repeat: no-repeat;
  background-image:
    linear-gradient(var(--reticle-color), var(--reticle-color)),
    linear-gradient(var(--reticle-color), var(--reticle-color)),
    linear-gradient(var(--reticle-color), var(--reticle-color)),
    linear-gradient(var(--reticle-color), var(--reticle-color)),
    linear-gradient(var(--reticle-color), var(--reticle-color)),
    linear-gradient(var(--reticle-color), var(--reticle-color)),
    linear-gradient(var(--reticle-color), var(--reticle-color)),
    linear-gradient(var(--reticle-color), var(--reticle-color));
  background-size:
    8px 1px, 1px 8px,
    8px 1px, 1px 8px,
    8px 1px, 1px 8px,
    8px 1px, 1px 8px;
  background-position:
    top left, top left,
    top right, top right,
    bottom left, bottom left,
    bottom right, bottom right;
}

.ytd-card-home .ytd-thumb-box {
  width: 100%;
}

.ytd-card-watch .ytd-thumb-box {
  width: 148px;
  height: 83px;
}

.ytd-thumb-wrap {
  position: relative;
  display: block;
  background-color: var(--optical-card-panel);
  overflow: hidden;
  flex-shrink: 0;
}

.ytd-card-home .ytd-thumb-wrap {
  width: 100%;
  aspect-ratio: 16 / 9;
}

.ytd-card-watch .ytd-thumb-wrap {
  width: 148px;
  height: 83px;
  border-radius: 3px;
}

.ytd-thumb-img,
.ytd-thumb-placeholder {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.ytd-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 3px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  line-height: 1.3;
  border: 1px solid transparent;
}

.ytd-thumb-badge {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
  cursor: pointer;
  transition: border-color 0.12s ease, box-shadow 0.12s ease, filter 0.12s ease;
}

.ytd-thumb-badge:hover {
  filter: brightness(1.1);
}

.ytd-thumb-badge.is-active {
  box-shadow: 0 0 0 1px #ffffff;
}

.ytd-card-watch .ytd-thumb-badge {
  top: 5px;
  left: 5px;
  padding: 1px 5px;
  font-size: 10px;
  line-height: 1.25;
  white-space: nowrap;
}

.badge-sub {
  background-color: var(--sub-bg);
  border-color: var(--sub-border);
  color: var(--sub-text);
}

.ytd-thumb-badge.badge-sub:hover {
  border-color: var(--sub-text);
}

.badge-rel {
  background-color: var(--rel-bg);
  border-color: var(--rel-border);
  color: var(--rel-text);
}

.ytd-thumb-badge.badge-rel:hover {
  border-color: var(--rel-text);
}

.badge-ser {
  background-color: var(--ser-bg);
  border-color: var(--ser-border);
  color: var(--ser-text);
}

.ytd-thumb-badge.badge-ser:hover {
  border-color: var(--ser-text);
}

.badge-seeds {
  background-color: var(--seeds-bg);
  border-color: var(--seeds-border);
  color: var(--seeds-text);
}

.ytd-thumb-badge.badge-seeds:hover {
  border-color: var(--seeds-text);
}

.ytd-duration {
  position: absolute;
  right: 8px;
  bottom: 8px;
  z-index: 4;
  padding: 1px 5px;
  border-radius: 2px;
  background-color: rgba(11, 14, 17, 0.92);
  border: 1px solid var(--optical-border);
  color: var(--optical-ink);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.ytd-card-body {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 5px;
  min-width: 0;
  flex: 1;
}

.ytd-card-home .ytd-card-body {
  padding: 10px 12px 8px;
}

.ytd-card-watch .ytd-card-body {
  padding: 0;
}

.ytd-card-title {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--optical-ink);
}

.ytd-card-home .ytd-card-title {
  font-size: 13.5px;
  min-height: 2.7em;
}

.ytd-card-title:hover {
  color: var(--accent-hi);
}

.ytd-channel-name { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 12px; line-height: 1.35; color: var(--optical-muted); word-break: break-word; }
.ytd-card-meta { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 28px; }
.ytd-published-age { flex: 1; min-width: 0; font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; color: var(--optical-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; user-select: none; cursor: default; }

.ytd-weight-stepper {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  background-color: var(--stepper-bg);
  border: 1px solid var(--stepper-border);
  border-radius: 3px;
  overflow: hidden;
  transition: border-color 0.12s ease;
}

.ytd-weight-stepper.is-down {
  border-color: var(--warn-border);
}

.ytd-weight-stepper.is-up {
  border-color: var(--ok-border);
}

.ytd-weight-stepper.is-disabled {
  opacity: 0.65;
}

.ytd-weight-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 26px;
  min-height: 26px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--optical-muted);
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.ytd-weight-btn:hover:not(:disabled) {
  background-color: var(--optical-border);
  color: var(--optical-ink);
}

.ytd-weight-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.ytd-weight-btn:focus-visible {
  outline-offset: -2px;
}

.ytd-weight-readout {
  padding: 0 3px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: var(--optical-muted);
  white-space: nowrap;
  user-select: none;
}

.ytd-weight-stepper.is-down .ytd-weight-readout {
  color: var(--weight-down);
}

.ytd-weight-stepper.is-up .ytd-weight-readout {
  color: var(--weight-up);
}

/* Recessed Membrane WHY? Key (Active = International Orange) */
.ytd-why-btn {
  flex-shrink: 0;
  min-height: 26px;
  padding: 0 7px;
  border-radius: 3px;
  border: 1px solid var(--optical-border);
  background-color: var(--optical-card-panel);
  color: var(--optical-muted);
  font-family: var(--font-display);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.ytd-why-btn:hover {
  color: var(--optical-ink);
  background-color: var(--optical-border);
  border-color: var(--optical-border-strong);
}

.ytd-why-btn[aria-expanded="true"] {
  background-color: var(--accent-strong);
  border-color: var(--accent-strong);
  color: var(--on-accent);
}

/* Recessed Membrane Card Action Strip */
.ytd-card-actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--optical-border);
  background-color: var(--optical-card-panel);
}

.ytd-card-watch .ytd-card-actions {
  display: flex;
  align-items: stretch;
}

.ytd-card-watch .ytd-action-btn {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0 5px;
}

.ytd-weight-stepper-watch {
  flex-shrink: 0;
  border: none;
  border-right: 1px solid var(--optical-border);
  border-radius: 0;
  background-color: transparent;
}

.ytd-weight-stepper-watch.is-down {
  border-right-color: var(--warn-border);
}

.ytd-weight-stepper-watch.is-up {
  border-right-color: var(--ok-border);
}

.ytd-weight-stepper-watch .ytd-weight-btn {
  min-width: 26px;
  min-height: 32px;
}

.ytd-action-btn {
  min-height: 32px;
  padding: 0 4px;
  border: none;
  border-right: 1px solid var(--optical-border);
  background: transparent;
  color: var(--optical-muted);
  font-family: var(--font-display);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.ytd-card-home .ytd-action-btn {
  min-height: 34px;
  font-size: 11px;
}

.ytd-action-btn:last-child {
  border-right: none;
}

.ytd-action-btn:hover:not(:disabled) {
  background-color: var(--optical-border);
  color: var(--optical-ink);
}

.ytd-action-btn.is-danger:hover:not(:disabled) {
  background-color: #35171d;
  color: #ff9aa8;
}

.ytd-action-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* Empty State inside Starliner Console */
.ytd-empty {
  max-width: 520px;
  margin: 24px auto;
  padding: 24px 22px;
  text-align: center;
  background-color: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 4px;
  box-shadow: var(--panel-shadow);
}

.ytd-shell-watch .ytd-empty {
  max-width: none;
  margin: 8px 0;
  padding: 14px;
  text-align: left;
}

.ytd-empty-title {
  margin: 0 0 6px;
  font-family: var(--font-display);
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-primary);
}

.ytd-empty-desc {
  max-width: 44ch;
  margin: 0 auto 16px;
  font-size: 13px;
  color: var(--text-secondary);
}

.ytd-shell-watch .ytd-empty-desc {
  max-width: none;
  margin: 0 0 14px;
}

.ytd-empty-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ytd-empty-actions .ytd-btn-primary {
  min-height: 36px;
  padding: 0 14px;
}

.ytd-empty-actions .ytd-btn-quiet {
  min-height: 36px;
  padding: 0 12px;
}

.ytd-shell-watch .ytd-empty-actions {
  justify-content: flex-start;
}

@media (max-width: 560px) {
  .ytd-shell-home {
    padding: 10px 12px 16px;
  }

  .ytd-grid-home {
    padding: 10px;
    gap: 10px;
  }

  .ytd-bar {
    padding: 8px 10px;
    gap: 8px;
  }

  .ytd-bar-left {
    width: 100%;
  }

  .ytd-filter-bar {
    width: 100%;
    gap: 6px;
  }

  .ytd-filter-pill {
    min-height: 36px;
    padding: 0 10px;
    font-size: 11.5px;
    white-space: normal;
  }

  .ytd-bar-right {
    width: 100%;
    margin-left: 0;
    justify-content: flex-start;
    gap: 6px;
  }

  .ytd-btn-primary,
  .ytd-btn-quiet,
  .ytd-icon-btn {
    min-height: 36px;
  }

  .ytd-empty {
    margin: 12px auto;
    padding: 18px 16px;
  }

  .ytd-empty-actions {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  .ytd-empty-actions .ytd-btn-primary,
  .ytd-empty-actions .ytd-btn-quiet {
    width: 100%;
    min-height: 38px;
  }

  .ytd-card-home .ytd-weight-btn {
    min-width: 34px;
    min-height: 34px;
  }
}

.ytd-seed-btn {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 26px; padding: 0 6px; border-radius: 3px;
  border: 1px solid var(--optical-border); background-color: var(--optical-card-panel); color: var(--optical-muted);
  font-family: var(--font-display); font-size: 10px; font-weight: 700; letter-spacing: 0.04em;
  text-transform: uppercase; cursor: pointer; white-space: nowrap; flex-shrink: 0; transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.ytd-seed-btn:hover { background-color: var(--optical-border); border-color: var(--optical-border-strong); color: var(--optical-ink); }
.ytd-seed-btn.is-seeded { background-color: var(--seeds-bg); border-color: var(--seeds-border); color: var(--seeds-text); }
.ytd-card-home .ytd-card-meta { gap: 4px; }
.ytd-card-home .ytd-why-btn { padding: 0 6px; font-size: 10px; }
`;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = part;
  }
  root.YtDebloatShadowStylesCards = part;
})(typeof globalThis !== "undefined" ? globalThis : this);
