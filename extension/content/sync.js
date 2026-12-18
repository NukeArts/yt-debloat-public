"use strict";

if (typeof globalThis.YtDebloatRuntimeClient === "undefined" && typeof require === "function") {
  globalThis.YtDebloatRuntimeClient = require("../runtime_client.js");
}

(function initContent_sync(root) {
  const RuntimeClient = root.YtDebloatRuntimeClient;
  function makeSubSyncResult(overrides) {
    return Object.assign(
      {
        ok: false, loggedOut: false, inProgress: false, offline: false, partial: false,
        count: 0, imported: 0, updated: 0, total_subscribed: 0, error: null, message: "",
      },
      overrides && typeof overrides === "object" && !Array.isArray(overrides) ? overrides : {}
    );
  }

  function makeLikedSyncResult(overrides) {
    return Object.assign(
      { ok: false, loggedOut: false, imported: 0, added: 0, total_liked: 0, error: null, message: "" },
      overrides && typeof overrides === "object" && !Array.isArray(overrides) ? overrides : {}
    );
  }

  function register(ctx) {
    const {
      env, win, doc, Helpers, sendRuntimeMessage, apiCall, subExtractor, fetchImpl,
      session, state, api,
    } = ctx;
    let syncDismissTimer = null;
    function clearSyncDismissTimer() {
      if (syncDismissTimer !== null) {
        (win.clearTimeout || clearTimeout)(syncDismissTimer);
        syncDismissTimer = null;
      }
    }
    function setSyncStatus(startGen, tone, text) {
      if (startGen !== state.navGen) return;
      clearSyncDismissTimer();
      const entry = { tone, text };
      state.syncStatus = entry;
      if (tone === "ok" || tone === "warn") {
        syncDismissTimer = (win.setTimeout || setTimeout)(() => {
          syncDismissTimer = null;
          if (state.navGen === startGen && state.syncStatus === entry) {
            state.syncStatus = null;
            api.renderCurrentState();
          }
        }, 8000);
        if (syncDismissTimer && typeof syncDismissTimer.unref === "function") syncDismissTimer.unref();
      }
    }

    function applyFeedApiResponse(route, res, options) {
      const opts = options || {};

      if (res && res.contextInvalidated) {
        session.contextInvalidated = true;
        state.pendingAutoSync = false;
        api.abortMount();
        if (typeof api.clearBootCloak === "function") api.clearBootCloak();
        return { ok: false, items: [], contextInvalidated: true };
      }

      if (!res || !res.ok || !res.data || !Array.isArray(res.data.items)) {
        if (opts.clearAutoSyncOnOffline) {
          state.pendingAutoSync = false;
        }
        state.offline = true;
        state.offlineMessage =
          (res && res.error) || "yt-debloat local engine unavailable \u2014 showing native YouTube.";
        state.items = [];
        state.quotaSummary = null;
        state.hasLoadedRouteKey = route.routeKey;
        api.restoreAllNativeElements();
        api.renderCurrentState(opts.slotOverride);
        return { ok: false, items: [] };
      }

      const filtered = res.data.items.filter(
        (item) => item && !session.ignoredVideoIds.has(item.video_id)
      );
      const nextItems =
        typeof opts.transformItems === "function" ? opts.transformItems(filtered) : filtered;

      state.offline = false;
      state.offlineMessage = "";
      if (typeof res.data.subscribed_channels === "number") {
        session.subscribedChannels = res.data.subscribed_channels;
      }
      state.items = nextItems;
      if (route.page === "home" && typeof api.rememberHomeVideoIds === "function") api.rememberHomeVideoIds(nextItems);
      if (route.page === "watch" && route.videoId && typeof api.rememberWatchVideoIds === "function") api.rememberWatchVideoIds(route.videoId, nextItems);
      if (!opts.keepBucketCache && typeof api.invalidateBucketCache === "function") api.invalidateBucketCache();
      const refillBucket = !opts.keepBucketCache && route.page === "home" && state.activeFilter !== Helpers.FILTER_ALL && typeof api.loadBucketFeed === "function";
      state.quotaSummary = res.data.quota_summary || null;
      state.hasLoadedRouteKey = route.routeKey;
      const canUpdateHeaderOnly = opts.keepBucketCache && route.page === "home" && state.activeFilter !== Helpers.FILTER_ALL && Array.isArray(state.bucketItems[state.activeFilter]) && typeof api.syncLiveHeaderInPlace === "function";
      if (canUpdateHeaderOnly && api.syncLiveHeaderInPlace()) { /* header updated in place */ }
      else if (opts.preserveScroll) api.renderCurrentStatePreservingScroll();
      else api.renderCurrentState(opts.slotOverride);
      if (refillBucket) api.loadBucketFeed(state.activeFilter).catch(() => {});
      return { ok: true, items: nextItems };
    }

    async function refreshActiveFeed(refreshOpts) {
      if (session.nativeMode) return;
      const route = state.currentRoute;
      if (!route || (route.page !== "home" && route.page !== "watch")) return;
      const gen = state.navGen;
      const watchShuffleSuffix =
        route.page === "watch" && session.watchShuffleSeed
          ? `&shuffle=1&seed=${session.watchShuffleSeed}${session.watchShuffleExclude ? `&exclude=${encodeURIComponent(session.watchShuffleExclude)}` : ""}`
          : "";
      const path =
        route.page === "home"
          ? "/api/feed/home?limit=24"
          : `/api/feed/next?video_id=${encodeURIComponent(route.videoId)}&limit=15${watchShuffleSuffix}`;
      const res = await apiCall({ method: "GET", path });
      if (gen !== state.navGen || session.nativeMode) return;
      applyFeedApiResponse(route, res, { preserveScroll: true, keepBucketCache: Boolean(refreshOpts && refreshOpts.keepBucketCache) });
    }

    function validateShufflePreconditions() {
      if (state.shufflingFeed) {
        return { ok: false, inProgress: true, reason: "in_progress", error: "Feed shuffle already in progress." };
      }
      if (session.nativeMode) {
        return { ok: false, reason: "paused", error: "Paused \u2014 resume to shuffle." };
      }
      const route = state.currentRoute || Helpers.parseYouTubeRoute(win.location);
      if (!route || (route.page !== "home" && route.page !== "watch")) {
        return { ok: false, reason: "not_supported_route", error: "Open YouTube Home or Watch to shuffle." };
      }
      return { ok: true, route };
    }

    async function handleShuffleFeed() {
      const check = validateShufflePreconditions();
      if (!check.ok) {
        return check;
      }
      const route = check.route;
      state.currentRoute = route;
      const gen = state.navGen;
      const prevIds = state.items.map((item) =>
        item && item.video_id ? String(item.video_id) : ""
      );
      const isHome = route.page === "home";
      if (
        state.activeFilter !== Helpers.FILTER_ALL &&
        typeof api.handleBucketShuffle === "function"
      ) {
        return api.handleBucketShuffle();
      }
      const excludeParam = prevIds.filter(Boolean).slice(0, 30).join(",");
      const shuffleSeed = Date.now() % 2147483647;
      if (!isHome) {
        session.watchShuffleSeed = shuffleSeed;
        session.watchShuffleExclude = excludeParam || null;
      }
      const path = isHome
        ? Helpers.buildHomeShufflePath(state.items, { limit: 24 })
        : `/api/feed/next?video_id=${encodeURIComponent(route.videoId)}&limit=15&shuffle=1&seed=${shuffleSeed}${excludeParam ? `&exclude=${encodeURIComponent(excludeParam)}` : ""}`;

      const shuffleToken = ++state.shuffleSeq;
      state.shufflingFeed = true;
      api.hideTooltip();
      if (isHome) {
        api.renderCurrentStatePreservingScroll();
      }

      let res;
      try {
        res = await apiCall({ method: "GET", path });
      } catch (_err) {
        res = { ok: false, offline: true, error: "Backend offline \u2014 could not shuffle feed." };
      } finally {
        if (state.shuffleSeq === shuffleToken) {
          state.shufflingFeed = false;
        }
      }

      if (gen !== state.navGen || session.nativeMode) {
        return { ok: false, reason: "cancelled", error: "Feed shuffle cancelled." };
      }

      const applied = applyFeedApiResponse(route, res, {
        preserveScroll: true,
        transformItems: (filtered) => {
          const nextItems = isHome ? filtered : Helpers.shuffleFeedItems(filtered);
          return Helpers.ensureDistinctOrder(nextItems, prevIds);
        },
      });

      if (!applied.ok) {
        return {
          ok: false,
          offline: true,
          error: (res && res.error) || "Backend offline \u2014 could not shuffle feed.",
        };
      }
      return {
        ok: true,
        count: applied.items.length,
        message: applied.items.length > 0 ? "Feed shuffled." : "Feed is empty.",
      };
    }

    function buildSyncStatusBanner(syncStatus) {
      const tone = ["ok", "warn", "error"].includes(syncStatus?.tone) ? syncStatus.tone : "ok";
      const banner = Helpers.createEl(doc, "div", {
        className: `ytd-sync-banner is-${tone}`,
        role: tone === "error" ? "alert" : "status",
        "aria-live": tone === "error" ? "assertive" : "polite",
      });
      const leftGroup = Helpers.createEl(doc, "div", { className: "ytd-sync-banner-left" });
      leftGroup.appendChild(Helpers.createEl(doc, "span", {
        className: "ytd-sync-dot", "aria-hidden": "true",
      }));
      leftGroup.appendChild(Helpers.createEl(doc, "span", { className: "ytd-sync-text" }, String(syncStatus?.text || "")));
      const dismissBtn = Helpers.createEl(doc, "button", {
        type: "button", className: "ytd-icon-btn ytd-btn-sm ytd-sync-dismiss",
        "data-action": "dismiss-sync-status", "aria-label": "Dismiss sync status",
      }, "×");
      dismissBtn.addEventListener("click", () => {
        clearSyncDismissTimer();
        state.syncStatus = null;
        api.renderCurrentState();
      });
      banner.appendChild(leftGroup);
      banner.appendChild(dismissBtn);
      return banner;
    }

    async function consumePendingSubSyncFromBackground() {
      try {
        if (env && typeof env.consumePendingSubSync === "function") {
          return Boolean(await env.consumePendingSubSync());
        }
        const res = await sendRuntimeMessage({ type: "CONSUME_PENDING_SUB_SYNC" });
        return Boolean(res && res.ok && res.shouldSync === true);
      } catch (_err) {
        return false;
      }
    }

    function setSyncStatusIfCurrent(startGen, tone, text) {
      setSyncStatus(startGen, tone, text);
    }

    async function applyCatalogRefreshOutcome(syncRes, startGen, labels, onBeforeRefresh) {
      const formatted = RuntimeClient.formatRefreshOutcome(syncRes, labels);
      let didRefreshFeed = false;
      if (startGen === state.navGen) {
        setSyncStatus(startGen, formatted.tone, formatted.text);
        if (typeof onBeforeRefresh === "function") onBeforeRefresh();
        if (
          !session.nativeMode &&
          state.currentRoute &&
          (state.currentRoute.page === "home" || state.currentRoute.page === "watch")
        ) {
          didRefreshFeed = true;
          await refreshActiveFeed();
        }
      }
      return {
        ok: formatted.ok,
        partial: formatted.partial,
        message: formatted.text,
        tone: formatted.tone,
        didRefreshFeed,
      };
    }

    async function pushSubscriptionsAndRefresh(channels, startGen) {
      const importRes = await apiCall({
        method: "POST", path: "/api/subscriptions/import", body: { channels }, timeoutMs: 30000,
      });
      if (!importRes || !importRes.ok) {
        const errMsg = (importRes && importRes.error) || "Could not reach yt-debloat backend.";
        setSyncStatusIfCurrent(startGen, "error", errMsg);
        if (startGen === state.navGen && importRes && importRes.offline) {
          state.offline = true;
          state.offlineMessage = errMsg;
          api.restoreAllNativeElements();
        }
        return {
          didRefreshFeed: false,
          result: makeSubSyncResult({
            offline: Boolean(importRes && importRes.offline), error: errMsg, message: errMsg,
          }),
        };
      }

      const count = channels.length;
      const noun = count === 1 ? "subscription" : "subscriptions";
      const importData = importRes.data && typeof importRes.data === "object" ? importRes.data : {};
      const totalSubscribed =
        typeof importData.total_subscribed === "number" ? importData.total_subscribed : count;
      if (startGen === state.navGen) session.subscribedChannels = totalSubscribed;

      const syncRes = await apiCall({
        method: "POST", path: "/api/sync", body: { sync_rss: true, sync_related: true }, timeoutMs: 60000,
      });
      const synced = `Synced ${count} ${noun}`;
      const outcome = await applyCatalogRefreshOutcome(
        syncRes,
        startGen,
        {
          subject: synced,
          failedSubject: synced,
          errorText: `${synced} \u2014 feed refresh failed (try again shortly)`,
          preferErrorText: true,
          failedNoRemainingSuffix: ", showing available videos",
          remainingText: (subj, rem) => `${subj} \u2014 ${rem} more will refresh in background`,
          successText: `${synced} \u2014 feed updated`,
        },
        () => { state.syncingSubs = false; }
      );
      const pickNum = (a, b) => (typeof a === "number" ? a : typeof b === "number" ? b : 0);
      return {
        didRefreshFeed: outcome.didRefreshFeed,
        result: makeSubSyncResult({
          ok: true,
          partial: !outcome.ok || outcome.partial,
          count,
          imported: pickNum(importData.imported, importData.channels_added),
          updated: pickNum(importData.updated, importData.channels_updated),
          total_subscribed: totalSubscribed,
          ...(outcome.tone === "error" ? { tone: "error" } : {}),
          message: outcome.message,
        }),
      };
    }

    async function handleRefreshCatalog() {
      if (session.refreshingCatalog || state.syncingSubs || typeof apiCall !== "function") {
        return { ok: false, inProgress: Boolean(session.refreshingCatalog || state.syncingSubs) };
      }
      const startGen = state.navGen;
      session.refreshingCatalog = true;
      if (state.currentRoute && state.currentRoute.page === "home") {
        api.renderCurrentState();
      }
      let didRefreshFeed = false;
      try {
        const res = await apiCall({
          method: "POST",
          path: "/api/refresh",
          body: { sync_rss: true, sync_related: true, forceAll: true },
          timeoutMs: 60000,
        });
        const outcome = await applyCatalogRefreshOutcome(
          res,
          startGen,
          {
            failedSubject: "Refreshed feed",
            remainingText: (subj, rem) => `${subj} \u2014 ${rem} more will refresh in background`,
            successText: "Feed refreshed",
          },
          () => {
            session.refreshingCatalog = false;
          }
        );
        didRefreshFeed = outcome.didRefreshFeed;
        return { ok: outcome.ok, partial: outcome.partial, message: outcome.message };
      } catch (_err) {
        setSyncStatusIfCurrent(startGen, "error", "Catalog refresh failed \u2014 try again shortly");
        return { ok: false, message: "Catalog refresh failed \u2014 try again shortly" };
      } finally {
        session.refreshingCatalog = false;
        if (!didRefreshFeed && state.currentRoute && state.currentRoute.page === "home") {
          api.renderCurrentState();
        }
      }
    }

    async function handleSyncSubscriptions() {
      if (state.syncingSubs) {
        const msg = "Subscription sync already in progress.";
        return makeSubSyncResult({ inProgress: true, error: msg, message: msg });
      }

      if (!subExtractor || typeof subExtractor.extractSubscriptions !== "function") {
        const msg = "Subscription extractor is unavailable.";
        if (state.currentRoute && state.currentRoute.page === "home") {
          state.syncStatus = { tone: "error", text: msg };
          api.renderCurrentState();
        }
        return makeSubSyncResult({ error: msg, message: msg });
      }

      const startGen = state.navGen;
      state.pendingAutoSync = false;
      state.syncingSubs = true;
      state.syncStatus = null;
      if (state.currentRoute && state.currentRoute.page === "home") {
        api.renderCurrentState();
      }

      let didRefreshFeed = false;
      try {
        const extracted = await subExtractor.extractSubscriptions({
          fetch: fetchImpl,
          document: doc,
          location: win.location,
        });

        if (extracted && extracted.loggedOut) {
          const msg = extracted.error || "Sign in to YouTube first to sync subscriptions";
          setSyncStatusIfCurrent(startGen, "warn", msg);
          return makeSubSyncResult({ loggedOut: true, error: msg, message: msg });
        }

        if (!extracted || !extracted.ok) {
          const msg = (extracted && extracted.error) || "Could not read YouTube subscriptions.";
          setSyncStatusIfCurrent(startGen, "error", msg);
          return makeSubSyncResult({ error: msg, message: msg });
        }

        const channels = Array.isArray(extracted.channels) ? extracted.channels : [];
        if (channels.length === 0) {
          const msg = "No subscribed channels found on your YouTube account.";
          setSyncStatusIfCurrent(startGen, "warn", msg);
          return makeSubSyncResult({ ok: true, message: msg });
        }

        const pushed = await pushSubscriptionsAndRefresh(channels, startGen);
        didRefreshFeed = pushed.didRefreshFeed;
        return pushed.result;
      } catch (_err) {
        const msg = "Unexpected error while syncing subscriptions.";
        setSyncStatusIfCurrent(startGen, "error", msg);
        return makeSubSyncResult({ error: msg, message: msg });
      } finally {
        state.syncingSubs = false;
        if (!didRefreshFeed && state.currentRoute && state.currentRoute.page === "home") {
          api.renderCurrentState();
        }
      }
    }

    async function handleSyncLikedVideos() {
      if (!subExtractor || typeof subExtractor.extractLikedVideos !== "function") {
        return makeLikedSyncResult({ error: "Liked videos extractor unavailable." });
      }
      let extracted;
      try {
        extracted = await subExtractor.extractLikedVideos({
          fetch: fetchImpl, document: doc, location: win && win.location ? win.location : null,
        });
      } catch (_err) {
        extracted = { ok: false, error: "Unexpected error while syncing liked videos." };
      }
      const videos = extracted && extracted.ok && Array.isArray(extracted.videos) ? extracted.videos : [];
      if (!extracted || !extracted.ok || videos.length === 0) {
        return makeLikedSyncResult({
          loggedOut: Boolean(extracted && extracted.loggedOut),
          error: (extracted && extracted.error) || (extracted && extracted.ok
            ? "No liked videos found. Open YouTube Liked Videos (youtube.com/playlist?list=LL) while signed in and click Sync Liked again."
            : "Could not read YouTube Liked Videos."),
        });
      }
      const res = await apiCall({ method: "POST", path: "/api/liked/import", body: { videos } });
      if (!res || !res.ok || !res.data) {
        return makeLikedSyncResult({ error: (res && res.error) || "Could not save liked videos to yt-debloat." });
      }
      const d = res.data;
      if (state.currentRoute && state.currentRoute.page === "home" && !session.nativeMode) void refreshActiveFeed();
      return makeLikedSyncResult({
        ok: true, imported: d.imported || 0, added: d.added || 0, total_liked: d.total_liked || 0,
        message: `Synced ${d.imported || 0} liked videos (${d.added || 0} new · ${d.total_liked || 0} total)`,
      });
    }

    Object.assign(api, {
      applyFeedApiResponse, refreshActiveFeed, handleShuffleFeed, buildSyncStatusBanner,
      consumePendingSubSyncFromBackground, handleSyncSubscriptions, handleSyncLikedVideos,
    });
    api.handleRefreshCatalog = handleRefreshCatalog;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["sync"] = register;
  if (typeof module !== "undefined" && module.exports) module.exports = register;
})(typeof globalThis !== "undefined" ? globalThis : this);
