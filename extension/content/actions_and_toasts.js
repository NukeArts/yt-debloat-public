"use strict";

(function initContent_actions_and_toasts(root) {
  function register(ctx) {
    const { win, doc, Helpers, TOAST_DURATION_MS, apiCall, session, state, api } = ctx;

    function clearShadowBody(container) {
      const children = Array.from(container.childNodes || []);
      for (const child of children) {
        if (child.tagName && child.tagName.toLowerCase() === "style") {
          continue;
        }
        container.removeChild(child);
      }
      state.whyPopoverEl = null;
      state.tooltipEl = null;
      state.toastEl = null;
      state.sidebarUndoEl = null;
    }

    function hideTooltip() {
      if (state.tooltipEl) {
        state.tooltipEl.classList.add("is-hidden");
        state.tooltipEl.textContent = "";
      }
    }

    function positionFloatingPanel(panel, anchorEl, offsetY, pad) {
      if (
        !panel ||
        !anchorEl ||
        typeof anchorEl.getBoundingClientRect !== "function" ||
        typeof panel.getBoundingClientRect !== "function"
      ) {
        return;
      }
      const rect = anchorEl.getBoundingClientRect();
      const pRect = panel.getBoundingClientRect();
      const vw = win.innerWidth || 1280;
      const vh = win.innerHeight || 800;
      const margin = typeof pad === "number" ? pad : 10;
      const gap = typeof offsetY === "number" ? offsetY : 8;
      let left = rect.left + rect.width / 2 - pRect.width / 2;
      left = Math.max(margin, Math.min(left, vw - pRect.width - margin));
      let top = rect.bottom + gap;
      if (top + pRect.height + margin > vh) {
        top = rect.top - pRect.height - gap;
      }
      top = Math.max(margin, Math.min(top, vh - pRect.height - margin));
      panel.style.left = `${Math.round(left)}px`;
      panel.style.top = `${Math.round(top)}px`;
    }

    function showTooltip(anchorEl) {
      if (!state.tooltipEl || !anchorEl || typeof anchorEl.getAttribute !== "function") {
        return;
      }
      if (state.whyPopoverEl && !state.whyPopoverEl.classList.contains("is-hidden")) {
        return;
      }
      const text = anchorEl.getAttribute("data-tooltip");
      if (!text) {
        return;
      }
      state.tooltipEl.textContent = text;
      state.tooltipEl.classList.remove("is-hidden");
      positionFloatingPanel(state.tooltipEl, anchorEl, 6, 10);
    }

    function setCategoryFilter(clickedKey, toggleIfSame, anchorCard) {
      hideTooltip();
      closeWhyPopover(false);
      const wasExplore = typeof api.isExploreMode === "function" && api.isExploreMode();
      if (wasExplore && typeof api.resetExploreState === "function") {
        api.resetExploreState();
      }
      if (clickedKey === Helpers.FILTER_ALL) {
        state.activeFilter = Helpers.FILTER_ALL;
      } else if (toggleIfSame && !wasExplore) {
        state.activeFilter = Helpers.toggleBucketFilter(state.activeFilter, clickedKey);
      } else {
        state.activeFilter = Helpers.normalizeFilterKey(clickedKey);
      }
      api.renderCurrentState();
      if (typeof api.onFilterChanged === "function") {
        api.onFilterChanged(anchorCard || null);
      }
    }

    function closeWhyPopover(restoreFocus) {
      if (state.whyPopoverEl) {
        state.whyPopoverEl.classList.add("is-hidden");
        Helpers.clearChildren(state.whyPopoverEl);
      }
      if (state.activeWhyTrigger) {
        state.activeWhyTrigger.setAttribute("aria-expanded", "false");
        if (restoreFocus && typeof state.activeWhyTrigger.focus === "function") {
          state.activeWhyTrigger.focus();
        }
        state.activeWhyTrigger = null;
      }
    }

    function openWhyPopover(card, triggerBtn) {
      if (!state.whyPopoverEl) {
        return;
      }
      if (state.activeWhyTrigger === triggerBtn && !state.whyPopoverEl.classList.contains("is-hidden")) {
        closeWhyPopover(false);
        return;
      }
      closeWhyPopover(false);
      hideTooltip();
      state.activeWhyTrigger = triggerBtn;
      triggerBtn.setAttribute("aria-expanded", "true");
      Helpers.clearChildren(state.whyPopoverEl);
      state.whyPopoverEl.appendChild(
        Helpers.buildWhyPopoverContent(doc, card, () => closeWhyPopover(true))
      );
      state.whyPopoverEl.classList.remove("is-hidden");
      positionFloatingPanel(state.whyPopoverEl, triggerBtn, 8, 12);
    }

    function clearToast() {
      if (state.toastTimer !== null) {
        win.clearTimeout(state.toastTimer);
        state.toastTimer = null;
      }
      state.undoHandler = null;
      if (state.toastEl) {
        state.toastEl.classList.add("is-hidden");
        Helpers.clearChildren(state.toastEl);
      }
      if (state.sidebarUndoEl) {
        state.sidebarUndoEl.classList.add("is-hidden");
        Helpers.clearChildren(state.sidebarUndoEl);
      }
    }

    function showUndoFeedback(message, undoFn) {
      clearToast();
      state.undoHandler = typeof undoFn === "function" ? undoFn : null;
      const isWatch = state.currentRoute && state.currentRoute.page === "watch";
      const target = isWatch ? state.sidebarUndoEl : state.toastEl;
      if (!target) {
        return;
      }
      target.appendChild(Helpers.createEl(doc, "span", { className: "ytd-toast-msg" }, message));
      if (state.undoHandler) {
        const undoBtn = Helpers.createEl(doc, "button", { type: "button", className: "ytd-undo-btn" }, "Undo");
        undoBtn.addEventListener("click", async () => {
          const fn = state.undoHandler;
          clearToast();
          if (fn) {
            await fn();
          }
        });
        target.appendChild(undoBtn);
      }
      target.classList.remove("is-hidden");
      state.toastTimer = win.setTimeout(() => {
        clearToast();
      }, TOAST_DURATION_MS);
    }

    function removeCardsByFilter(predicate) {
      state.items = state.items.filter((item) => !predicate(item));
      if (typeof api.dropFromBucketCache === "function") {
        api.dropFromBucketCache(predicate);
      }
      if (state.quotaSummary) {
        state.quotaSummary = null;
      }
    }

    function restoreScrollY(savedY) {
      if (
        typeof savedY === "number" &&
        Number.isFinite(savedY) &&
        win &&
        typeof win.scrollTo === "function"
      ) {
        try {
          win.scrollTo({ top: savedY, behavior: "instant" });
        } catch (_err) {
          // ignore scrollTo restrictions in minimal test DOMs
        }
      }
    }

    function renderCurrentStatePreservingScroll() {
      const savedY =
        win && typeof win.scrollY === "number" && Number.isFinite(win.scrollY) ? win.scrollY : null;
      const mounted = api.renderCurrentState();
      restoreScrollY(savedY);
      return mounted;
    }

    async function handleIgnoreCard(card) {
      const videoId = Helpers.sanitizeVideoId(card && card.video_id);
      if (!videoId) {
        return;
      }
      // Immediately record in local session ignored set to enforce quarantine continuity
      session.ignoredVideoIds.add(videoId);
      removeCardsByFilter((item) => item && item.video_id === videoId);
      renderCurrentStatePreservingScroll();

      const res = await apiCall({
        method: "POST",
        path: "/api/events/watch",
        body: {
          video_id: videoId,
          ignored: true,
          title: card.title || null,
          channel_id: card.channel_id || null,
          channel_title: card.channel_title || null,
          source: "extension_ignore",
        },
      });

      if (!res || !res.ok) {
        showUndoFeedback("Could not sync ignore click to backend.", null);
        return;
      }

      showUndoFeedback("Video ignored & quarantined.", async () => {
        const undoRes = await apiCall({
          method: "DELETE",
          path: `/api/quarantine/${encodeURIComponent(videoId)}`,
        });
        if (undoRes && undoRes.ok) {
          session.ignoredVideoIds.delete(videoId);
          await api.refreshActiveFeed();
        }
      });
    }

    function showWeightToast(message) {
      clearToast();
      const target = state.toastEl || state.sidebarUndoEl;
      if (!target) {
        return;
      }
      target.appendChild(Helpers.createEl(doc, "span", { className: "ytd-toast-msg" }, message));
      target.classList.remove("is-hidden");
      state.toastTimer = win.setTimeout(() => {
        clearToast();
      }, TOAST_DURATION_MS);
    }

    function syncChannelWeightInPlace(channelId, weight, channelLabel) {
      if (!channelId) {
        return;
      }
      const w = Helpers.normalizeChannelWeight(weight);
      const isPending = state.pendingWeightChannels.has(channelId);
      for (const item of state.items) {
        if (item && item.channel_id === channelId) {
          Helpers.applyWeightToCard(item, w);
        }
      }
      const rootEl = state.shadowRoot || state.hostEl;
      if (rootEl) {
        const steppers = api.queryAllSafe(rootEl, ".ytd-weight-stepper");
        for (const stepperEl of steppers) {
          const cid =
            typeof stepperEl.getAttribute === "function"
              ? stepperEl.getAttribute("data-channel-id")
              : "";
          if (cid === channelId) {
            const label =
              channelLabel ||
              (typeof stepperEl.getAttribute === "function"
                ? stepperEl.getAttribute("data-channel-label")
                : "") ||
              channelId;
            Helpers.syncWeightStepperElement(stepperEl, w, channelId, label, isPending);
          }
        }
      }
    }

    async function handleChannelWeightStep(card, direction) {
      const channelId = card && typeof card.channel_id === "string" ? card.channel_id.trim() : "";
      if (!channelId || state.pendingWeightChannels.has(channelId)) {
        return { ok: false, skipped: true };
      }
      const prevWeight = Helpers.normalizeChannelWeight(card && card.why && card.why.channel_weight);
      const nextWeight = Helpers.computeNextWeightStep(prevWeight, direction);
      if (nextWeight === null) {
        return { ok: false, clamped: true };
      }
      const channelLabel = ((card && card.channel_title) || channelId).trim();
      const savedY =
        win && typeof win.scrollY === "number" && Number.isFinite(win.scrollY) ? win.scrollY : null;
      closeWhyPopover(false);
      hideTooltip();

      state.pendingWeightChannels.add(channelId);
      syncChannelWeightInPlace(channelId, nextWeight, channelLabel);

      let res;
      try {
        try {
          res = await apiCall({
            method: "POST",
            path: "/api/rules/channel",
            body: {
              channel_id: channelId,
              channel_title: card.channel_title || null,
              action: "weight",
              weight: nextWeight,
            },
          });
        } catch (_err) {
          res = { ok: false, error: "Could not save channel weight to backend." };
        } finally {
          state.pendingWeightChannels.delete(channelId);
        }

        if (!res || !res.ok) {
          syncChannelWeightInPlace(channelId, prevWeight, channelLabel);
          showWeightToast("Could not save channel weight to backend.");
          return { ok: false, weight: prevWeight };
        }

        const finalWeight =
          res.data && typeof res.data.weight === "number" && Number.isFinite(res.data.weight)
            ? res.data.weight
            : nextWeight;
        syncChannelWeightInPlace(channelId, finalWeight, channelLabel);
        const pctText = Helpers.formatWeightPercent(finalWeight);
        const verb = direction === "less" ? "Showing less from" : "Showing more from";
        showWeightToast(`${verb} ${channelLabel} (${pctText})`);
        return { ok: true, weight: finalWeight };
      } finally {
        restoreScrollY(savedY);
      }
    }

    async function handleChannelRule(card, action) {
      const channelId = card && typeof card.channel_id === "string" ? card.channel_id.trim() : "";
      if (!channelId) {
        return;
      }
      const channelLabel = (card.channel_title || channelId).trim();
      removeCardsByFilter((item) => item && item.channel_id === channelId);
      renderCurrentStatePreservingScroll();

      const body = {
        channel_id: channelId,
        channel_title: card.channel_title || null,
        action,
      };
      if (action === "snooze") {
        body.snooze_days = 30;
      }

      const res = await apiCall({
        method: "POST",
        path: "/api/rules/channel",
        body,
      });

      if (!res || !res.ok) {
        showUndoFeedback("Could not save channel rule to backend.", null);
        return;
      }

      const label =
        action === "snooze"
          ? `Snoozed ${channelLabel} for 30 days.`
          : `Blocked ${channelLabel}.`;
      showUndoFeedback(label, async () => {
        const clearRes = await apiCall({
          method: "POST",
          path: "/api/rules/channel",
          body: {
            channel_id: channelId,
            channel_title: card.channel_title || null,
            action: "clear",
          },
        });
        if (clearRes && clearRes.ok) {
          await api.refreshActiveFeed();
        }
      });
    }

    async function handleToggleSeed(card, triggerBtn) {
      const videoId = Helpers.sanitizeVideoId(card && card.video_id);
      if (!videoId) return;
      const nextSeeded = !Boolean(card && card.is_seed);
      const applyLocal = (seeded) => {
        if (card) card.is_seed = seeded;
        for (const item of state.items) {
          if (item && item.video_id === videoId) item.is_seed = seeded;
        }
        if (triggerBtn) {
          triggerBtn.textContent = seeded ? "Seeded" : "+ Seed";
          triggerBtn.setAttribute("aria-pressed", seeded ? "true" : "false");
          triggerBtn.setAttribute(
            "data-tooltip",
            seeded ? "Pinned as Seed \u2014 click to remove" : "Add as Seed to steer your Seeds bucket"
          );
          if (triggerBtn.classList) triggerBtn.classList.toggle("is-seeded", seeded);
        }
      };

      applyLocal(nextSeeded);
      const res = await apiCall({
        method: "POST",
        path: "/api/card/seed",
        body: {
          video_id: videoId,
          title: card && card.title ? card.title : "",
          channel_id: card && card.channel_id ? card.channel_id : null,
          seeded: nextSeeded,
        },
      });
      if (!res || !res.ok) {
        applyLocal(!nextSeeded);
        showUndoFeedback("Could not update Seed right now.", null);
        return;
      }
      if (typeof api.invalidateBucketCache === "function") api.invalidateBucketCache();
      if (typeof api.refreshActiveFeed === "function") api.refreshActiveFeed({ keepBucketCache: true });
      const msg = nextSeeded
        ? res.data && res.data.auto_bumped
          ? `Added to Seeds (Seeds mix set to ${res.data.seeds_pct || 20}%).`
          : "Added to Seeds."
        : "Removed from Seeds.";
      showUndoFeedback(msg, async () => {
        const undoRes = await apiCall({
          method: "POST",
          path: "/api/card/seed",
          body: {
            video_id: videoId,
            title: card && card.title ? card.title : "",
            channel_id: card && card.channel_id ? card.channel_id : null,
            seeded: !nextSeeded,
          },
        });
        if (undoRes && undoRes.ok) {
          applyLocal(!nextSeeded);
          if (typeof api.invalidateBucketCache === "function") api.invalidateBucketCache();
          if (typeof api.refreshActiveFeed === "function") api.refreshActiveFeed({ keepBucketCache: true });
        }
      });
    }

    function readWatchMetadataFromDom(expectedVideoId) {
      const targetId = expectedVideoId ? Helpers.sanitizeVideoId(expectedVideoId) : null;
      let domVideoId = null;
      let title = null;
      let channelTitle = null;
      let channelId = null;
      try {
        const metaVid = doc.querySelector('meta[itemprop="videoId"]');
        const rawMetaVid = metaVid && typeof metaVid.getAttribute === "function" ? metaVid.getAttribute("content") : "";
        const flexy = !rawMetaVid ? doc.querySelector("ytd-watch-flexy[video-id]") : null;
        const rawFlexyVid = flexy && typeof flexy.getAttribute === "function" ? flexy.getAttribute("video-id") : "";
        domVideoId = Helpers.sanitizeVideoId(rawMetaVid || rawFlexyVid || "");
        if (targetId && domVideoId && domVideoId !== targetId) {
          return {
            videoId: targetId,
            title: null,
            channelTitle: null,
            channelId: null,
            stale: true,
          };
        }
        const titleEl =
          doc.querySelector("ytd-watch-metadata h1 yt-formatted-string") ||
          doc.querySelector("h1.ytd-watch-metadata");
        if (titleEl && titleEl.textContent && titleEl.textContent.trim()) {
          title = titleEl.textContent.trim().slice(0, 500);
        } else if (typeof doc.title === "string" && doc.title.trim()) {
          const cleaned = doc.title.replace(/\s*-\s*YouTube\s*$/i, "").replace(/^\(\d+\)\s*/, "").trim();
          if (cleaned && cleaned.toLowerCase() !== "youtube") {
            title = cleaned.slice(0, 500);
          }
        }
        const chEl = doc.querySelector("ytd-watch-metadata ytd-channel-name a");
        if (chEl && chEl.textContent && chEl.textContent.trim()) {
          channelTitle = chEl.textContent.trim().slice(0, 300);
        }
        const chHref = chEl && typeof chEl.getAttribute === "function" ? chEl.getAttribute("href") : "";
        const hrefMatch = typeof chHref === "string" ? chHref.match(/\/channel\/(UC[A-Za-z0-9_-]{3,60})/) : null;
        if (hrefMatch) {
          channelId = hrefMatch[1];
        } else {
          const metaCh = doc.querySelector('meta[itemprop="channelId"]');
          const contentId = metaCh && typeof metaCh.getAttribute === "function" ? metaCh.getAttribute("content") : "";
          if (typeof contentId === "string" && /^UC[A-Za-z0-9_-]{3,60}$/.test(contentId.trim())) {
            channelId = contentId.trim();
          }
        }
      } catch (_err) {
        // best-effort metadata extraction
      }
      return {
        videoId: targetId || domVideoId || null,
        title,
        channelTitle,
        channelId,
        stale: false,
      };
    }

    function syncWatchProgressHairline() {
      if (!state.shadowRoot || typeof state.shadowRoot.querySelector !== "function") return;
      const bar = state.shadowRoot.querySelector(".ytd-bar-watch .ytd-progress");
      if (!bar || !bar.classList) return;
      bar.classList.toggle("is-loading", Boolean(session.loadingLiveRelated));
    }

    function syncWatchMeta(route) {
      const activeRoute = route || state.currentRoute;
      if (!activeRoute || activeRoute.page !== "watch" || !activeRoute.videoId) {
        return { videoId: null, title: null, channelTitle: null, channelId: null, stale: false };
      }
      const meta = readWatchMetadataFromDom(activeRoute.videoId);
      session.watchMeta = meta;
      return meta;
    }

    async function fetchLiveRelatedForCurrentWatch(route, expectedGen) {
      const activeRoute = route || state.currentRoute;
      const gen = typeof expectedGen === "number" ? expectedGen : state.navGen;
      if (
        session.nativeMode ||
        !activeRoute ||
        activeRoute.page !== "watch" ||
        !activeRoute.videoId ||
        gen !== state.navGen
      ) {
        return { ok: false, skipped: true };
      }
      const meta = syncWatchMeta(activeRoute);
      if (meta.stale || (!meta.title && !meta.channelTitle)) {
        return { ok: false, skipped: true, stale: Boolean(meta.stale) };
      }
      const reqSeq = ++session.liveRelatedSeq;
      session.loadingLiveRelated = true;
      syncWatchProgressHairline();
      let res = null;
      try {
        res = await apiCall({
          method: "POST",
          path: "/api/feed/related/live",
          body: {
            video_id: activeRoute.videoId,
            title: meta.title || "",
            channel_title: meta.channelTitle || "",
          },
          timeoutMs: 10000,
        });
      } catch (_err) {
        res = null;
      } finally {
        if (reqSeq === session.liveRelatedSeq) {
          session.loadingLiveRelated = false;
          syncWatchProgressHairline();
        }
      }
      if (gen !== state.navGen || session.nativeMode || reqSeq !== session.liveRelatedSeq) {
        return { ok: false, stale: true };
      }
      if (res && res.ok && res.data && Number(res.data.count) > 0) {
        session.liveRelatedVideoId = activeRoute.videoId;
        if (!res.data.cached) {
          if (typeof api.invalidateBucketCache === "function") {
            api.invalidateBucketCache();
          }
          if (typeof api.refreshActiveFeed === "function") {
            await api.refreshActiveFeed();
          }
          if (state.activeFilter === "neutral_related" && typeof api.loadBucketFeed === "function") {
            api.loadBucketFeed("neutral_related").catch(() => {});
          }
        }
        return { ok: true, count: res.data.count, cached: Boolean(res.data.cached) };
      }
      return { ok: false, count: 0 };
    }

    async function maybeLogWatchEvent(route) {
      if (session.nativeMode) {
        return false;
      }
      if (!route || route.page !== "watch" || !route.videoId) {
        return false;
      }
      if (route.ignoredMarker) {
        session.ignoredVideoIds.add(route.videoId);
        return false;
      }
      if (route.neutralMarker) {
        return false;
      }
      if (!Helpers.shouldLogWatchEvent(route, session)) {
        return false;
      }
      session.lastLoggedRouteKey = route.routeKey;
      const meta = readWatchMetadataFromDom(route.videoId);
      await apiCall({
        method: "POST",
        path: "/api/events/watch",
        body: {
          video_id: route.videoId,
          ignored: false,
          title: meta.title,
          channel_id: meta.channelId,
          channel_title: meta.channelTitle,
          source: "extension",
        },
      });
      return true;
    }


    api.clearShadowBody = clearShadowBody;
    api.positionFloatingPanel = positionFloatingPanel;
    api.hideTooltip = hideTooltip;
    api.showTooltip = showTooltip;
    api.setCategoryFilter = setCategoryFilter;
    api.closeWhyPopover = closeWhyPopover;
    api.openWhyPopover = openWhyPopover;
    api.clearToast = clearToast;
    api.showUndoFeedback = showUndoFeedback;
    api.removeCardsByFilter = removeCardsByFilter;
    api.restoreScrollY = restoreScrollY;
    api.renderCurrentStatePreservingScroll = renderCurrentStatePreservingScroll;
    api.handleIgnoreCard = handleIgnoreCard;
    api.showWeightToast = showWeightToast;
    api.syncChannelWeightInPlace = syncChannelWeightInPlace;
    api.handleChannelWeightStep = handleChannelWeightStep;
    api.handleChannelRule = handleChannelRule;
    api.handleToggleSeed = handleToggleSeed;
    api.readWatchMetadataFromDom = readWatchMetadataFromDom;
    api.syncWatchProgressHairline = syncWatchProgressHairline;
    api.syncWatchMeta = syncWatchMeta;
    api.fetchLiveRelatedForCurrentWatch = fetchLiveRelatedForCurrentWatch;
    api.maybeLogWatchEvent = maybeLogWatchEvent;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["actions_and_toasts"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
