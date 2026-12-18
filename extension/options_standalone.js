"use strict";

/**
 * Standalone Controls controller for extension/options.html.
 * Manages the 3-tab Settings card (Feed Mix, Channels, Seeds)
 * and the catalog refresh icon action against the in-browser engine router.
 */
if (typeof globalThis.YtDebloatDomain === "undefined" && typeof require === "function") {
  globalThis.YtDebloatDomain = require("./domain_shared.js");
}
if (typeof globalThis.YtDebloatRuntimeClient === "undefined" && typeof require === "function") {
  globalThis.YtDebloatRuntimeClient = require("./runtime_client.js");
}
if (typeof globalThis.YtDebloatOptionsHidden === "undefined" && typeof require === "function") {
  globalThis.YtDebloatOptionsHidden = require("./options_hidden.js");
}

(function initOptionsStandalone(root) {
  const Domain = root.YtDebloatDomain;
  const RuntimeClient = root.YtDebloatRuntimeClient;
  const OptionsHidden = root.YtDebloatOptionsHidden;
  const MIX_KEYS = Domain.MIX_KEYS;
  const PAGE_SIZE = 20;
  const RULE_OPTIONS = Object.freeze([
    { key: "normal", label: "Normal" },
    { key: "boost", label: "Boost" },
    { key: "quarantine", label: "Quarantine" },
    { key: "mute", label: "Mute" },
  ]);

  function rebalanceMixPercentages(current, changedKey, nextValue) {
    return Domain.rebalanceMixPercentages(current, changedKey, nextValue);
  }

  function createStandaloneController(ctx) {
    const { Helpers, doc, sendApi, onCatalogChanged, onRefreshStateChange, setSyncFeedback } = ctx;

    const els = {
      card: doc.getElementById("standalone-controls-card"),
      tabBtns: Array.from(doc.querySelectorAll("[data-standalone-tab]")),
      tabPanels: Array.from(doc.querySelectorAll("[data-standalone-panel]")),
      refreshNowBtn: doc.getElementById("refresh-now-btn"),

      // Mix tab
      mixForm: doc.getElementById("mix-form"),
      mixSub: doc.getElementById("mix-sub"),
      mixRel: doc.getElementById("mix-rel"),
      mixSer: doc.getElementById("mix-ser"),
      mixSeeds: doc.getElementById("mix-seeds"),
      mixSubVal: doc.getElementById("mix-sub-val"),
      mixRelVal: doc.getElementById("mix-rel-val"),
      mixSerVal: doc.getElementById("mix-ser-val"),
      mixSeedsVal: doc.getElementById("mix-seeds-val"),
      legendSubVal: doc.getElementById("legend-sub-val"),
      legendRelVal: doc.getElementById("legend-rel-val"),
      legendSerVal: doc.getElementById("legend-ser-val"),
      legendSeedsVal: doc.getElementById("legend-seeds-val"),
      mixSegSub: doc.getElementById("mix-seg-sub"),
      mixSegRel: doc.getElementById("mix-seg-rel"),
      mixSegSer: doc.getElementById("mix-seg-ser"),
      mixSegSeeds: doc.getElementById("mix-seg-seeds"),
      mixTotalBadge: doc.getElementById("mix-total-badge"),
      mixLikedSeeds: doc.getElementById("mix-liked-seeds"),
      exploreEnabledToggle: doc.getElementById("explore-enabled-toggle"),
      mixSaveBtn: doc.getElementById("mix-save-btn"),
      mixResetBtn: doc.getElementById("mix-reset-btn"),
      mixFeedback: doc.getElementById("mix-feedback"),

      // Channels tab
      rulesSearch: doc.getElementById("rules-search-input"),
      rulesFilterBtns: Array.from(doc.querySelectorAll("[data-rules-filter]")),
      rulesCountEls: Array.from(doc.querySelectorAll("[data-rules-count]")),
      rulesList: doc.getElementById("rules-list"),
      rulesMoreBtn: doc.getElementById("rules-more-btn"),
      rulesFeedback: doc.getElementById("rules-feedback"),

      // Seeds tab
      seedForm: doc.getElementById("seed-form"),
      seedInput: doc.getElementById("seed-video-input"),
      seedTitleInput: doc.getElementById("seed-title-input"),
      seedAddBtn: doc.getElementById("seed-add-btn"),
      seedsList: doc.getElementById("seeds-list"),
      seedsFeedback: doc.getElementById("seeds-feedback"),
    };

    const mixSliders = {
      subscription_pct: els.mixSub,
      related_pct: els.mixRel,
      serendipity_pct: els.mixSer,
      seeds_pct: els.mixSeeds,
    };

    const state = {
      activeTab: "mix",
      channels: [],
      rulesQuery: "",
      rulesFilter: "all",
      rulesVisibleCount: PAGE_SIZE,
      seeds: [],
      refreshing: false,
      useLikedAsSeeds: true,
      exploreEnabled: true,
    };
    let mixRevision = 0;
    let pendingMixWrite = null;

    function setSlotFeedback(el, text, tone) {
      if (!el) return;
      el.textContent = text || "";
      el.classList.remove("is-ok", "is-warn", "is-error");
      el.setAttribute("role", tone === "error" ? "alert" : "status");
      if (tone === "ok") el.classList.add("is-ok");
      else if (tone === "warn") el.classList.add("is-warn");
      else if (tone === "error") el.classList.add("is-error");
    }

    function setActiveTab(tabKey) {
      state.activeTab = tabKey;
      for (const btn of els.tabBtns) {
        const active = btn.getAttribute("data-standalone-tab") === tabKey;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
      }
      for (const panel of els.tabPanels) {
        const active = panel.getAttribute("data-standalone-panel") === tabKey;
        panel.classList.toggle("is-hidden", !active);
      }
    }

    function readLikedSeedsSwitch() {
      if (!els.mixLikedSeeds) return state.useLikedAsSeeds;
      const ariaChecked =
        typeof els.mixLikedSeeds.getAttribute === "function"
          ? els.mixLikedSeeds.getAttribute("aria-checked")
          : null;
      if (ariaChecked === "true" || ariaChecked === "false") {
        return ariaChecked === "true";
      }
      return Boolean(els.mixLikedSeeds.checked);
    }

    function setLikedSeedsSwitch(enabled) {
      const isOn = Boolean(enabled);
      state.useLikedAsSeeds = isOn;
      if (!els.mixLikedSeeds) return;
      els.mixLikedSeeds.setAttribute("aria-checked", isOn ? "true" : "false");
      els.mixLikedSeeds.classList.toggle("is-on", isOn);
      if ("checked" in els.mixLikedSeeds) {
        els.mixLikedSeeds.checked = isOn;
      }
    }

    function setExploreEnabledSwitch(enabled) {
      const isOn = Boolean(enabled);
      state.exploreEnabled = isOn;
      if (!els.exploreEnabledToggle) return;
      els.exploreEnabledToggle.setAttribute("aria-checked", isOn ? "true" : "false");
      els.exploreEnabledToggle.classList.toggle("is-on", isOn);
      if ("checked" in els.exploreEnabledToggle) {
        els.exploreEnabledToggle.checked = isOn;
      }
    }

    async function loadExplorePreference() {
      const storageKey = (Helpers && Helpers.STORAGE_KEY_EXPLORE_ENABLED) || "exploreEnabled";
      const storageLocal =
        (ctx && ctx.storage && ctx.storage.local) ||
        (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local ? chrome.storage.local : null);
      if (storageLocal && typeof storageLocal.get === "function") {
        try {
          const stored = await storageLocal.get([storageKey]);
          if (stored && typeof stored[storageKey] === "boolean") {
            setExploreEnabledSwitch(stored[storageKey]);
            return;
          }
        } catch (_err) {
          // fall back to router setting below
        }
      }
      const res = await sendApi({ method: "GET", path: "/api/categories" });
      if (res && res.ok && res.data && typeof res.data.enabled === "boolean") {
        setExploreEnabledSwitch(res.data.enabled);
      }
    }

    async function handleToggleExploreEnabled() {
      const next = !state.exploreEnabled;
      setExploreEnabledSwitch(next);
      const storageKey = (Helpers && Helpers.STORAGE_KEY_EXPLORE_ENABLED) || "exploreEnabled";
      const storageLocal =
        (ctx && ctx.storage && ctx.storage.local) ||
        (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local ? chrome.storage.local : null);
      if (storageLocal && typeof storageLocal.set === "function") {
        try {
          await storageLocal.set({ [storageKey]: next });
        } catch (_err) {
          // ignore local storage write failures
        }
      }
      await sendApi({ method: "PATCH", path: "/api/categories/settings", body: { enabled: next } }).catch(() => {});
    }

    function updateSliderFill(slider, value) {
      if (!slider || !slider.style || typeof slider.style.setProperty !== "function") return;
      const pct = Math.max(0, Math.min(100, Number(value) || 0));
      slider.style.setProperty("--range-pct", `${pct}%`);
    }

    function readMixSliders() {
      const sub = Number(els.mixSub ? els.mixSub.value : 35);
      const rel = Number(els.mixRel ? els.mixRel.value : 40);
      const ser = Number(els.mixSer ? els.mixSer.value : 25);
      const seeds = Number(els.mixSeeds ? els.mixSeeds.value : 0);
      return {
        subscription_pct: Number.isFinite(sub) ? Math.round(sub) : 0,
        related_pct: Number.isFinite(rel) ? Math.round(rel) : 0,
        serendipity_pct: Number.isFinite(ser) ? Math.round(ser) : 0,
        seeds_pct: Number.isFinite(seeds) ? Math.round(seeds) : 0,
        use_liked_as_seeds: readLikedSeedsSwitch(),
      };
    }

    function syncMixPreview() {
      const vals = readMixSliders();
      const total =
        vals.subscription_pct + vals.related_pct + vals.serendipity_pct + vals.seeds_pct;

      if (els.mixSubVal) els.mixSubVal.textContent = `${vals.subscription_pct}%`;
      if (els.mixRelVal) els.mixRelVal.textContent = `${vals.related_pct}%`;
      if (els.mixSerVal) els.mixSerVal.textContent = `${vals.serendipity_pct}%`;
      if (els.mixSeedsVal) els.mixSeedsVal.textContent = `${vals.seeds_pct}%`;

      if (els.legendSubVal) els.legendSubVal.textContent = `${vals.subscription_pct}%`;
      if (els.legendRelVal) els.legendRelVal.textContent = `${vals.related_pct}%`;
      if (els.legendSerVal) els.legendSerVal.textContent = `${vals.serendipity_pct}%`;
      if (els.legendSeedsVal) els.legendSeedsVal.textContent = `${vals.seeds_pct}%`;

      updateSliderFill(els.mixSub, vals.subscription_pct);
      updateSliderFill(els.mixRel, vals.related_pct);
      updateSliderFill(els.mixSer, vals.serendipity_pct);
      updateSliderFill(els.mixSeeds, vals.seeds_pct);

      const denom = total > 0 ? total : 100;
      if (els.mixSegSub) els.mixSegSub.style.width = `${(vals.subscription_pct / denom) * 100}%`;
      if (els.mixSegRel) els.mixSegRel.style.width = `${(vals.related_pct / denom) * 100}%`;
      if (els.mixSegSer) els.mixSegSer.style.width = `${(vals.serendipity_pct / denom) * 100}%`;
      if (els.mixSegSeeds) els.mixSegSeeds.style.width = `${(vals.seeds_pct / denom) * 100}%`;

      if (els.mixTotalBadge) {
        els.mixTotalBadge.textContent =
          total === 100 ? "Auto-balanced \u00b7 100%" : `Total \u00b7 ${total}% (must equal 100%)`;
        els.mixTotalBadge.classList.toggle("is-invalid", total !== 100);
      }
      if (els.mixSaveBtn) {
        els.mixSaveBtn.disabled = total !== 100;
      }
      if (total !== 100) {
        setSlotFeedback(
          els.mixFeedback,
          `Percentages must sum to 100% (currently ${total}%).`,
          "warn"
        );
      } else if (els.mixFeedback && els.mixFeedback.classList.contains("is-warn")) {
        setSlotFeedback(els.mixFeedback, "", null);
      }
    }

    function handleMixInput(changedKey) {
      const current = readMixSliders();
      const mix = rebalanceMixPercentages(current, changedKey, current[changedKey]);
      for (const key of MIX_KEYS) {
        if (key !== changedKey && mixSliders[key]) mixSliders[key].value = String(mix[key]);
      }
      markMixEdited();
      syncMixPreview();
    }

    function markMixEdited() {
      mixRevision += 1;
      if (els.mixFeedback && els.mixFeedback.classList.contains("is-ok")) {
        setSlotFeedback(els.mixFeedback, "", null);
      }
    }

    function applyMixConfigToInputs(cfg) {
      if (!cfg || typeof cfg !== "object") return;
      if (els.mixSub && typeof cfg.subscription_pct === "number") {
        els.mixSub.value = String(cfg.subscription_pct);
      }
      if (els.mixRel && typeof cfg.related_pct === "number") {
        els.mixRel.value = String(cfg.related_pct);
      }
      if (els.mixSer && typeof cfg.serendipity_pct === "number") {
        els.mixSer.value = String(cfg.serendipity_pct);
      }
      if (els.mixSeeds && typeof cfg.seeds_pct === "number") {
        els.mixSeeds.value = String(cfg.seeds_pct);
      }
      if (typeof cfg.use_liked_as_seeds === "boolean") {
        setLikedSeedsSwitch(cfg.use_liked_as_seeds);
      }
      syncMixPreview();
    }

    async function loadMixConfig() {
      if (pendingMixWrite) return;
      const revision = mixRevision;
      const res = await sendApi({ method: "GET", path: "/api/mix-config" });
      if (revision === mixRevision && res && res.ok && res.data) {
        applyMixConfigToInputs(res.data);
      }
    }

    async function writeMixConfig(method, body, successMessage, errorMessage) {
      const revision = ++mixRevision;
      // Run saves and resets in the order submitted, even when requests are slow.
      async function sendWrite() {
        try {
          return await sendApi({ method, path: "/api/mix-config", body });
        } catch (_err) {
          return null;
        }
      }
      const write = pendingMixWrite ? pendingMixWrite.then(sendWrite) : sendWrite();
      pendingMixWrite = write;
      const res = await write;
      if (pendingMixWrite !== write) return;
      pendingMixWrite = null;
      if (!res || !res.ok || !res.data) {
        setSlotFeedback(els.mixFeedback, (res && res.error) || errorMessage, "error");
      } else if (revision === mixRevision) {
        applyMixConfigToInputs(res.data);
        setSlotFeedback(els.mixFeedback, successMessage, "ok");
      } else {
        setSlotFeedback(els.mixFeedback, "Newer changes are unsaved.", null);
      }
    }

    async function handleSaveMix(evt) {
      if (evt) evt.preventDefault();
      const body = readMixSliders();
      const total =
        body.subscription_pct + body.related_pct + body.serendipity_pct + body.seeds_pct;
      if (total !== 100) {
        setSlotFeedback(els.mixFeedback, `Percentages must sum to 100% (got ${total}%).`, "error");
        return;
      }
      await writeMixConfig("PATCH", body, "Feed mix saved.", "Could not save feed mix.");
    }

    async function handleResetMix() {
      await writeMixConfig(
        "POST", { reset: true }, "Feed mix reset to defaults.", "Could not reset feed mix."
      );
    }

    function syncChannelFilterCounts() {
      const counts = OptionsHidden.computeChannelFilterCounts(state.channels);
      for (const el of els.rulesCountEls) {
        const key = el.getAttribute("data-rules-count");
        if (key && Object.prototype.hasOwnProperty.call(counts, key)) {
          el.textContent = String(counts[key]);
        }
      }
      for (const btn of els.rulesFilterBtns) {
        const active = btn.getAttribute("data-rules-filter") === state.rulesFilter;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      }
    }

    function renderChannelRulesList() {
      syncChannelFilterCounts();
      if (!els.rulesList) return;
      Helpers.clearChildren(els.rulesList);
      const q = state.rulesQuery.trim().toLowerCase();
      const filtered = state.channels.filter((ch) => {
        if (!OptionsHidden.matchesChannelFilter(ch, state.rulesFilter)) return false;
        if (!q) return true;
        const title = String(ch.title || "").toLowerCase();
        const id = String(ch.channel_id || "").toLowerCase();
        return title.includes(q) || id.includes(q);
      });

      if (filtered.length === 0) {
        const emptyByFilter = {
          weighted: "No channels with custom weights yet. Use − / + on video cards to tune channels.",
          snoozed: "No snoozed channels right now.",
          blocked: "No blocked or quarantined channels.",
        };
        els.rulesList.appendChild(
          Helpers.createEl(
            doc,
            "p",
            { className: "empty-list-msg" },
            state.channels.length === 0
              ? "No channels synced yet. Sign in to YouTube to auto-sync your channels."
              : !q && emptyByFilter[state.rulesFilter]
                ? emptyByFilter[state.rulesFilter]
                : "No channels match your filter."
          )
        );
        if (els.rulesMoreBtn) els.rulesMoreBtn.classList.add("is-hidden");
        return;
      }

      const visible = filtered.slice(0, state.rulesVisibleCount);
      for (const ch of visible) {
        const row = Helpers.createEl(doc, "div", {
          className: "compact-row",
          "data-channel-id": ch.channel_id,
        });
        const info = Helpers.createEl(doc, "div", { className: "row-info" });
        const titleRow = Helpers.createEl(doc, "div", { className: "row-title-line" });
        titleRow.appendChild(
          Helpers.createEl(doc, "span", { className: "row-title" }, ch.title || ch.channel_id)
        );
        const weightBadge = OptionsHidden.describeChannelWeight(ch.weight);
        if (weightBadge) {
          titleRow.appendChild(
            Helpers.createEl(
              doc,
              "span",
              { className: `status-chip weight-chip is-${weightBadge.direction}` },
              weightBadge.text
            )
          );
        }
        if (ch.snoozed_until) {
          const untilDate = Helpers.formatPublishedDate ? Helpers.formatPublishedDate(ch.snoozed_until) : "";
          titleRow.appendChild(
            Helpers.createEl(
              doc,
              "span",
              { className: "status-chip snooze-chip" },
              untilDate ? `Snoozed · ${untilDate}` : "Snoozed"
            )
          );
        }
        info.appendChild(titleRow);
        const metaParts = [ch.channel_id];
        if (ch.subscribed === false) metaParts.push("Discovery");
        info.appendChild(Helpers.createEl(doc, "span", { className: "row-meta" }, metaParts.join(" \u00b7 ")));
        row.appendChild(info);

        const group = Helpers.createEl(doc, "div", { className: "rule-btn-group", role: "group" });
        const currentAction = ch.snoozed_until && (ch.rule_action || "normal") === "normal" ? "snoozed" : (ch.rule_action || "normal");
        for (const opt of RULE_OPTIONS) {
          const btn = Helpers.createEl(
            doc,
            "button",
            {
              type: "button",
              className: currentAction === opt.key ? "rule-btn is-active" : "rule-btn",
              "data-rule": opt.key,
              "aria-pressed": currentAction === opt.key ? "true" : "false",
            },
            opt.label
          );
          btn.addEventListener("click", () => {
            handleSetChannelRule(ch.channel_id, opt.key).catch(() => {});
          });
          group.appendChild(btn);
        }
        row.appendChild(group);
        els.rulesList.appendChild(row);
      }

      for (const btn of els.rulesFilterBtns) {
        btn.addEventListener("click", () => {
          state.rulesFilter = btn.getAttribute("data-rules-filter") || "all";
          state.rulesVisibleCount = PAGE_SIZE;
          renderChannelRulesList();
        });
      }
      if (els.rulesMoreBtn) {
        const remaining = filtered.length - visible.length;
        els.rulesMoreBtn.classList.toggle("is-hidden", remaining <= 0);
        if (remaining > 0) {
          els.rulesMoreBtn.textContent = `Show more (${remaining} remaining)`;
        }
      }
    }

    async function loadChannels() {
      const res = await sendApi({ method: "GET", path: "/api/channels" });
      if (res && res.ok && res.data && Array.isArray(res.data.items)) {
        state.channels = res.data.items;
      }
      renderChannelRulesList();
    }

    async function handleSetChannelRule(channelId, action) {
      const res =
        action === "normal"
          ? await sendApi({ method: "DELETE", path: `/api/rules/${encodeURIComponent(channelId)}` })
          : await sendApi({ method: "POST", path: "/api/rules", body: { channel_id: channelId, action } });

      if (res && res.ok) {
        for (const ch of state.channels) {
          if (ch.channel_id === channelId) {
            ch.rule_action = action;
            if (action === "normal") {
              ch.snoozed_until = null;
              ch.weight = 1.0;
            } else if (res.data && typeof res.data.weight === "number") {
              ch.weight = res.data.weight;
            }
          }
        }
        renderChannelRulesList();
        setSlotFeedback(
          els.rulesFeedback,
          action === "normal" ? "Cleared channel rule & snooze." : `Updated channel rule to ${action}.`,
          "ok"
        );
        if (typeof onCatalogChanged === "function") onCatalogChanged();
      } else {
        setSlotFeedback(
          els.rulesFeedback,
          (res && res.error) || "Could not update channel rule.",
          "error"
        );
      }
    }

    function renderSeedsList() {
      if (!els.seedsList) return;
      Helpers.clearChildren(els.seedsList);
      if (state.seeds.length === 0) {
        els.seedsList.appendChild(
          Helpers.createEl(
            doc,
            "p",
            { className: "empty-list-msg" },
            "No explicit seeds yet. Paste a YouTube video URL or ID above to steer your Seeds bucket."
          )
        );
        return;
      }
      for (const seed of state.seeds) {
        const row = Helpers.createEl(doc, "div", {
          className: "compact-row",
          "data-seed-id": seed.video_id,
        });
        const info = Helpers.createEl(doc, "div", { className: "row-info" });
        info.appendChild(
          Helpers.createEl(doc, "span", { className: "row-title" }, seed.title || seed.video_id)
        );
        info.appendChild(Helpers.createEl(doc, "span", { className: "row-meta" }, seed.video_id));
        row.appendChild(info);

        const rmBtn = Helpers.createEl(
          doc,
          "button",
          { type: "button", className: "rule-btn", "data-action": "remove-seed" },
          "Remove"
        );
        rmBtn.addEventListener("click", () => {
          handleRemoveSeed(seed.video_id).catch(() => {});
        });
        row.appendChild(rmBtn);
        els.seedsList.appendChild(row);
      }
    }

    async function loadSeeds() {
      const res = await sendApi({ method: "GET", path: "/api/seeds" });
      if (res && res.ok && res.data && Array.isArray(res.data.items)) {
        state.seeds = res.data.items;
      }
      renderSeedsList();
    }

    async function handleAddSeed(evt) {
      if (evt) evt.preventDefault();
      const rawVideo = els.seedInput ? els.seedInput.value.trim() : "";
      const rawTitle = els.seedTitleInput ? els.seedTitleInput.value.trim() : "";
      if (!rawVideo) {
        setSlotFeedback(els.seedsFeedback, "Enter a YouTube video URL or ID.", "error");
        return;
      }
      const res = await sendApi({
        method: "POST",
        path: "/api/seeds",
        body: { video_id: rawVideo, title: rawTitle },
      });
      if (res && res.ok) {
        if (els.seedInput) els.seedInput.value = "";
        if (els.seedTitleInput) els.seedTitleInput.value = "";
        await loadSeeds();
        let seedNote = "Seed added.";
        const curMix = readMixSliders();
        if (curMix.seeds_pct === 0) {
          const autoPct = state.channels.length === 0 ? 50 : 20;
          const nextMix = Object.assign({}, curMix, rebalanceMixPercentages(curMix, "seeds_pct", autoPct));
          const mixRes = await sendApi({ method: "PATCH", path: "/api/mix-config", body: nextMix });
          if (mixRes && mixRes.ok && mixRes.data) {
            applyMixConfigToInputs(mixRes.data);
            seedNote = `Seed added (Feed Mix Seeds set to ${mixRes.data.seeds_pct}%).`;
          }
        }
        setSlotFeedback(els.seedsFeedback, seedNote, "ok");
        if (typeof onCatalogChanged === "function") onCatalogChanged();
      } else {
        setSlotFeedback(els.seedsFeedback, (res && res.error) || "Could not add seed.", "error");
      }
    }

    async function handleRemoveSeed(videoId) {
      const res = await sendApi({
        method: "DELETE",
        path: `/api/seeds/${encodeURIComponent(videoId)}`,
      });
      if (res && res.ok) {
        state.seeds = state.seeds.filter((s) => s.video_id !== videoId);
        renderSeedsList();
        setSlotFeedback(els.seedsFeedback, "Seed removed.", "ok");
        if (typeof onCatalogChanged === "function") onCatalogChanged();
      } else {
        setSlotFeedback(els.seedsFeedback, (res && res.error) || "Could not remove seed.", "error");
      }
    }

    async function handleRefreshNow() {
      if (state.refreshing) return;
      state.refreshing = true;
      if (els.refreshNowBtn) {
        els.refreshNowBtn.disabled = true;
        els.refreshNowBtn.classList.add("is-spinning");
      }
      onRefreshStateChange?.(true);
      try {
        const res = await sendApi({ method: "POST", path: "/api/refresh", body: { forceAll: true } });
        const videos = (res && res.data && res.data.addedOrUpdated) || 0;
        const refreshedVideos = `Refreshed ${videos} video${videos === 1 ? "" : "s"}`;
        const outcome = RuntimeClient.formatRefreshOutcome(res, {
          failedSubject: refreshedVideos,
          successText: `${refreshedVideos}.`,
          trailingPeriod: true,
        });
        setSyncFeedback?.(outcome.text, outcome.tone);
        if (outcome.ok) {
          onCatalogChanged?.();
          await refreshAll();
        }
      } catch {
        setSyncFeedback?.("Catalog refresh failed — try again shortly.", "error");
      } finally {
        onRefreshStateChange?.(false);
        state.refreshing = false;
        if (els.refreshNowBtn) {
          els.refreshNowBtn.disabled = false;
          els.refreshNowBtn.classList.remove("is-spinning");
        }
      }
    }

    const hiddenCtrl = OptionsHidden.createHiddenTabController({
      Helpers,
      doc,
      sendApi,
      setSlotFeedback,
      onCatalogChanged,
    });

    async function refreshAll() {
      await Promise.all([
        loadMixConfig(),
        loadExplorePreference(),
        loadChannels(),
        loadSeeds(),
        hiddenCtrl.loadHiddenVideos(),
      ]);
    }

    function bindEvents() {
      for (const btn of els.tabBtns) {
        btn.addEventListener("click", () => {
          setActiveTab(btn.getAttribute("data-standalone-tab") || "mix");
        });
      }
      for (const [key, slider] of Object.entries(mixSliders)) {
        if (!slider) continue;
        // Range inputs snap assigned values to their step, including during config hydration.
        slider.step = "1";
        slider.addEventListener("input", () => handleMixInput(key));
      }
      if (els.mixLikedSeeds) {
        els.mixLikedSeeds.addEventListener("click", () => {
          setLikedSeedsSwitch(!readLikedSeedsSwitch());
          markMixEdited();
        });
        els.mixLikedSeeds.addEventListener("change", markMixEdited);
      }
      if (els.exploreEnabledToggle) {
        els.exploreEnabledToggle.addEventListener("click", () => {
          handleToggleExploreEnabled().catch(() => {});
        });
      }
      if (els.mixForm) els.mixForm.addEventListener("submit", handleSaveMix);
      if (els.mixResetBtn) els.mixResetBtn.addEventListener("click", handleResetMix);
      if (els.rulesSearch) {
        els.rulesSearch.addEventListener("input", () => {
          state.rulesQuery = els.rulesSearch.value || "";
          state.rulesVisibleCount = PAGE_SIZE;
          renderChannelRulesList();
        });
      }
      for (const btn of els.rulesFilterBtns) {
        btn.addEventListener("click", () => {
          state.rulesFilter = btn.getAttribute("data-rules-filter") || "all";
          state.rulesVisibleCount = PAGE_SIZE;
          renderChannelRulesList();
        });
      }
      if (els.rulesMoreBtn) {
        els.rulesMoreBtn.addEventListener("click", () => {
          state.rulesVisibleCount += PAGE_SIZE;
          renderChannelRulesList();
        });
      }
      if (els.seedForm) els.seedForm.addEventListener("submit", handleAddSeed);
      if (els.refreshNowBtn) {
        els.refreshNowBtn.addEventListener("click", () => {
          handleRefreshNow().catch(() => {});
        });
      }
    }

    bindEvents();
    setActiveTab("mix");
    syncMixPreview();

    return {
      refreshAll,
      setActiveTab,
      handleRefreshNow,
    };
  }

  const exported = { createStandaloneController, rebalanceMixPercentages };
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  root.YtDebloatOptionsStandalone = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
