"use strict";

/**
 * Compact live Feed Mix sliders for extension/popup.html.
 * Auto-balances the 4 buckets to 100% and persists debounced PATCH /api/mix-config
 * updates so open YouTube tabs re-mix live behind the popup.
 */
if (typeof globalThis.YtDebloatDomain === "undefined" && typeof require === "function") {
  globalThis.YtDebloatDomain = require("./domain_shared.js");
}

(function initPopupMix(root) {
  const Domain = root.YtDebloatDomain;
  const MIX_KEYS = Domain.MIX_KEYS;
  const clampPct = Domain.clampMixPercentage;
  const KEYBOARD_SETTLE_MS = 450;

  function rebalanceMix(current, changedKey, nextValue) {
    return Domain.rebalanceMixPercentages(current, changedKey, nextValue);
  }

  function createPopupMixController(ctx) {
    const { doc, sendApi, onPreviewMix } = ctx;
    const card = doc.getElementById("popup-mix-card");
    if (!card) return null;

    const sliders = {
      subscription_pct: doc.getElementById("popup-mix-sub"),
      related_pct: doc.getElementById("popup-mix-rel"),
      serendipity_pct: doc.getElementById("popup-mix-ser"),
      seeds_pct: doc.getElementById("popup-mix-seeds"),
    };
    const vals = {
      subscription_pct: doc.getElementById("popup-mix-sub-val"),
      related_pct: doc.getElementById("popup-mix-rel-val"),
      serendipity_pct: doc.getElementById("popup-mix-ser-val"),
      seeds_pct: doc.getElementById("popup-mix-seeds-val"),
    };
    const segs = {
      subscription_pct: doc.getElementById("popup-mix-seg-sub"),
      related_pct: doc.getElementById("popup-mix-seg-rel"),
      serendipity_pct: doc.getElementById("popup-mix-seg-ser"),
      seeds_pct: doc.getElementById("popup-mix-seg-seeds"),
    };
    const resetBtn = doc.getElementById("popup-mix-reset");

    let revision = 0;
    let debounceTimer = null;
    let pendingWrite = null;
    let dirty = false;

    function readSliders() {
      return {
        subscription_pct: clampPct(Number(sliders.subscription_pct ? sliders.subscription_pct.value : 35)),
        related_pct: clampPct(Number(sliders.related_pct ? sliders.related_pct.value : 40)),
        serendipity_pct: clampPct(Number(sliders.serendipity_pct ? sliders.serendipity_pct.value : 25)),
        seeds_pct: clampPct(Number(sliders.seeds_pct ? sliders.seeds_pct.value : 0)),
      };
    }

    function syncVisuals() {
      const cur = readSliders();
      const total = cur.subscription_pct + cur.related_pct + cur.serendipity_pct + cur.seeds_pct;
      const denom = total > 0 ? total : 100;
      for (const key of MIX_KEYS) {
        const pct = cur[key];
        if (vals[key]) vals[key].textContent = `${pct}%`;
        if (sliders[key] && sliders[key].style && typeof sliders[key].style.setProperty === "function") {
          sliders[key].style.setProperty("--range-pct", `${pct}%`);
        }
        if (segs[key] && segs[key].style) {
          segs[key].style.width = `${(pct / denom) * 100}%`;
        }
      }
    }

    function applyConfig(cfg) {
      if (!cfg || typeof cfg !== "object") return;
      for (const key of MIX_KEYS) {
        if (sliders[key] && typeof cfg[key] === "number") {
          sliders[key].value = String(clampPct(cfg[key]));
        }
      }
      syncVisuals();
    }

    function enqueueWrite(method, body) {
      const rev = ++revision;
      const run = async () => {
        try {
          return await sendApi({ method, path: "/api/mix-config", body });
        } catch (_err) {
          return null;
        }
      };
      const write = pendingWrite ? pendingWrite.then(run) : run();
      pendingWrite = write;
      return write.then((res) => {
        if (pendingWrite === write) pendingWrite = null;
        if (rev === revision && res && res.ok && res.data) {
          applyConfig(res.data);
        }
        return res;
      });
    }

    function flushSave() {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (!dirty) return;
      dirty = false;
      const body = readSliders();
      const total = body.subscription_pct + body.related_pct + body.serendipity_pct + body.seeds_pct;
      if (total !== 100) return;
      enqueueWrite("PATCH", body).catch(() => {});
    }

    function onSliderInput(changedKey) {
      const cur = readSliders();
      const balanced = rebalanceMix(cur, changedKey, cur[changedKey]);
      for (const key of MIX_KEYS) {
        if (key !== changedKey && sliders[key]) sliders[key].value = String(balanced[key]);
      }
      syncVisuals();
      if (typeof onPreviewMix === "function") {
        onPreviewMix({
          sub: balanced.subscription_pct,
          rel: balanced.related_pct,
          disc: balanced.serendipity_pct,
          seeds: balanced.seeds_pct,
        });
      }
      revision += 1;
      dirty = true;
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(flushSave, KEYBOARD_SETTLE_MS);
    }

    async function load() {
      if (pendingWrite) return;
      const rev = revision;
      const res = await sendApi({ method: "GET", path: "/api/mix-config" });
      if (rev === revision && res && res.ok && res.data) {
        applyConfig(res.data);
      }
    }

    function setState({ hidden, disabled }) {
      card.classList.toggle("is-hidden", Boolean(hidden));
      card.classList.toggle("is-disabled", Boolean(disabled));
      for (const key of MIX_KEYS) {
        if (sliders[key]) sliders[key].disabled = Boolean(disabled);
      }
      if (resetBtn) resetBtn.disabled = Boolean(disabled);
    }

    for (const key of MIX_KEYS) {
      const el = sliders[key];
      if (!el) continue;
      el.step = "1";
      el.addEventListener("input", () => onSliderInput(key));
      el.addEventListener("change", flushSave);
    }
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (debounceTimer !== null) {
          clearTimeout(debounceTimer);
          debounceTimer = null;
        }
        dirty = false;
        enqueueWrite("POST", { reset: true }).catch(() => {});
      });
    }

    syncVisuals();
    return { load, setState, flushSave };
  }

  const exported = { createPopupMixController, rebalanceMix };
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  root.YtDebloatPopupMix = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
