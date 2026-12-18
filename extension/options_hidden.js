"use strict";

if (typeof globalThis.YtDebloatDomain === "undefined" && typeof require === "function") {
  globalThis.YtDebloatDomain = require("./domain_shared.js");
}

/**
 * Channel filter/weight helpers for 02 Channels and controller for the 04 Hidden Videos tab.
 */
(function initOptionsHidden(root) {
  const Domain = root.YtDebloatDomain;
  const CHANNEL_FILTERS = Object.freeze(["all", "weighted", "snoozed", "blocked"]);

  function isChannelWeighted(ch) {
    return Boolean(ch && !Domain.isDefaultChannelWeight(ch.weight));
  }

  function isChannelSnoozed(ch) {
    return Boolean(ch && typeof ch.snoozed_until === "string" && ch.snoozed_until.trim());
  }

  function isChannelBlocked(ch) {
    const action = ch && typeof ch.rule_action === "string" ? ch.rule_action : "normal";
    return action === "mute" || action === "quarantine";
  }

  function matchesChannelFilter(ch, filterKey) {
    if (filterKey === "weighted") return isChannelWeighted(ch);
    if (filterKey === "snoozed") return isChannelSnoozed(ch);
    if (filterKey === "blocked") return isChannelBlocked(ch);
    return true;
  }

  function computeChannelFilterCounts(channels) {
    const list = Array.isArray(channels) ? channels : [];
    const counts = { all: list.length, weighted: 0, snoozed: 0, blocked: 0 };
    for (const ch of list) {
      if (isChannelWeighted(ch)) counts.weighted += 1;
      if (isChannelSnoozed(ch)) counts.snoozed += 1;
      if (isChannelBlocked(ch)) counts.blocked += 1;
    }
    return counts;
  }

  function describeChannelWeight(weight) {
    const w = Domain.normalizeChannelWeight(weight);
    if (Domain.isDefaultChannelWeight(w)) return null;
    return {
      text: Domain.formatWeightPercent(w),
      direction: w > 1.0 ? "up" : "down",
    };
  }

  function createHiddenTabController(ctx) {
    const { Helpers, doc, sendApi, setSlotFeedback, onCatalogChanged } = ctx;
    const summaryEl = doc.getElementById("hidden-summary-text");
    const clearAllBtn = doc.getElementById("hidden-clear-btn");
    const listEl = doc.getElementById("hidden-list");
    const feedbackEl = doc.getElementById("hidden-feedback");
    let items = [];

    function renderHiddenList() {
      if (summaryEl) {
        const n = items.length;
        summaryEl.textContent =
          n === 0 ? "No hidden videos" : `${n} hidden video${n === 1 ? "" : "s"}`;
      }
      if (clearAllBtn) {
        clearAllBtn.classList.toggle("is-hidden", items.length < 2);
      }
      if (!listEl) return;
      Helpers.clearChildren(listEl);

      if (items.length === 0) {
        listEl.appendChild(
          Helpers.createEl(
            doc,
            "p",
            { className: "empty-list-msg" },
            "No hidden videos. Use HIDE on any video card in your feed to remove it here."
          )
        );
        return;
      }

      for (const item of items) {
        const row = Helpers.createEl(doc, "div", {
          className: "compact-row",
          "data-hidden-video-id": item.video_id,
        });
        const info = Helpers.createEl(doc, "div", { className: "row-info" });
        info.appendChild(
          Helpers.createEl(doc, "span", { className: "row-title" }, item.title || item.video_id)
        );
        const metaParts = [];
        if (item.channel_title) metaParts.push(item.channel_title);
        metaParts.push(item.video_id);
        info.appendChild(
          Helpers.createEl(doc, "span", { className: "row-meta" }, metaParts.join(" \u00b7 "))
        );
        row.appendChild(info);

        const restoreBtn = Helpers.createEl(
          doc,
          "button",
          {
            type: "button",
            className: "btn btn-quiet btn-sm",
            "data-restore-video-id": item.video_id,
          },
          "Restore"
        );
        restoreBtn.addEventListener("click", () => {
          handleRestoreVideo(item.video_id).catch(() => {});
        });
        row.appendChild(restoreBtn);
        listEl.appendChild(row);
      }
    }

    async function loadHiddenVideos() {
      const res = await sendApi({ method: "GET", path: "/api/quarantine" });
      if (res && res.ok && res.data && Array.isArray(res.data.items)) {
        items = res.data.items;
      }
      renderHiddenList();
    }

    async function handleRestoreVideo(videoId) {
      const res = await sendApi({
        method: "DELETE",
        path: `/api/quarantine/${encodeURIComponent(videoId)}`,
      });
      if (res && res.ok) {
        items = items.filter((item) => item.video_id !== videoId);
        renderHiddenList();
        setSlotFeedback(feedbackEl, "Video restored to your feed.", "ok");
        if (typeof onCatalogChanged === "function") onCatalogChanged();
      } else {
        setSlotFeedback(
          feedbackEl,
          (res && res.error) || "Could not restore hidden video.",
          "error"
        );
      }
    }

    async function handleRestoreAll() {
      const prevCount = items.length;
      if (prevCount === 0) return;
      const res = await sendApi({ method: "DELETE", path: "/api/quarantine" });
      if (res && res.ok) {
        items = [];
        renderHiddenList();
        const noun = prevCount === 1 ? "video" : "videos";
        setSlotFeedback(feedbackEl, `Restored ${prevCount} hidden ${noun}.`, "ok");
        if (typeof onCatalogChanged === "function") onCatalogChanged();
      } else {
        setSlotFeedback(
          feedbackEl,
          (res && res.error) || "Could not restore hidden videos.",
          "error"
        );
      }
    }

    if (clearAllBtn) {
      clearAllBtn.addEventListener("click", () => {
        handleRestoreAll().catch(() => {});
      });
    }

    return {
      loadHiddenVideos,
      renderHiddenList,
      handleRestoreVideo,
      handleRestoreAll,
      getItems: () => items.slice(),
    };
  }

  const exported = Object.freeze({
    CHANNEL_FILTERS,
    isChannelWeighted,
    isChannelSnoozed,
    isChannelBlocked,
    matchesChannelFilter,
    computeChannelFilterCounts,
    describeChannelWeight,
    createHiddenTabController,
  });
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  root.YtDebloatOptionsHidden = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
