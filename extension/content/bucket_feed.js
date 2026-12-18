"use strict";

// Bucket-filtered feed: a pill click fetches a full page of that bucket
// (`/api/feed/home?limit=24&bucket=<key>`) while `state.items` keeps the cached
// blended "All" feed so returning to All is instant.
(function initContent_bucket_feed(root) {
  function register(ctx) {
    const { Helpers, apiCall, session, state, api } = ctx;
    const PAGE_LIMIT = 24;

    function isBucketActive() {
      return state.activeFilter !== Helpers.FILTER_ALL;
    }

    function notIgnored(item) {
      return Boolean(item) && !session.ignoredVideoIds.has(item.video_id);
    }

    // Defensive: never show cards from other buckets even if a server ignores `bucket`.
    function onlyBucket(items, bucketKey) {
      return Helpers.filterFeedItems(items.filter(notIgnored), bucketKey);
    }

    // Items for the active filter: fetched bucket page when present, else cached matches.
    function getVisibleItems() {
      if (!isBucketActive()) {
        return Helpers.filterFeedItems(state.items, state.activeFilter);
      }
      const fetched = state.bucketItems[state.activeFilter];
      if (Array.isArray(fetched)) {
        return fetched.filter(notIgnored);
      }
      return Helpers.filterFeedItems(state.items, state.activeFilter);
    }

    // Count for the active pill (null for All so the blended count is used).
    function getActiveCount() {
      return isBucketActive() ? getVisibleItems().length : null;
    }

    function invalidateBucketCache() {
      state.bucketItems = {};
      state.bucketSeq += 1;
      state.bucketLoading = false;
    }

    function dropFromBucketCache(predicate) {
      // Also cancel any in-flight bucket fetch: it may still contain the removed cards.
      state.bucketSeq += 1;
      state.bucketLoading = false;
      for (const key of Object.keys(state.bucketItems)) {
        state.bucketItems[key] = state.bucketItems[key].filter((item) => !predicate(item));
      }
    }

    function pageLimitFor(route) {
      return route && route.page === "watch" ? 15 : PAGE_LIMIT;
    }

    function pinAnchorFirst(items, anchorCard, limit) {
      const cap = typeof limit === "number" && limit > 0 ? limit : PAGE_LIMIT;
      if (!anchorCard || !anchorCard.video_id || !notIgnored(anchorCard)) {
        return items.slice(0, cap);
      }
      const rest = items.filter((item) => item && item.video_id !== anchorCard.video_id);
      return [anchorCard].concat(rest).slice(0, cap);
    }

    function buildBucketPath(route, bucketKey, prevItems) {
      const isWatch = route && route.page === "watch" && route.videoId;
      const limit = pageLimitFor(route);
      if (isWatch) {
        const excludeIds = (prevItems || [])
          .map((item) => (item && item.video_id ? String(item.video_id) : ""))
          .filter(Boolean)
          .slice(0, 30)
          .join(",");
        const seed = Date.now() % 2147483647;
        return `/api/feed/next?video_id=${encodeURIComponent(route.videoId)}&limit=${limit}&shuffle=1&seed=${seed}${excludeIds ? `&exclude=${encodeURIComponent(excludeIds)}` : ""}&bucket=${encodeURIComponent(bucketKey)}`;
      }
      if (typeof Helpers.buildHomeShufflePath === "function") {
        const base = Helpers.buildHomeShufflePath(prevItems || [], { limit });
        return `${base}&bucket=${encodeURIComponent(bucketKey)}`;
      }
      return `/api/feed/home?limit=${limit}&shuffle=1&seed=${Date.now() % 2147483647}&bucket=${encodeURIComponent(bucketKey)}`;
    }

    function bucketLabel(key) {
      const def = (Helpers.FILTER_DEFS || []).find((d) => d.key === key);
      return def ? def.label : key;
    }

    async function loadBucketFeed(bucketKey, anchorCard) {
      const route = state.currentRoute;
      if (!route || (route.page !== "home" && route.page !== "watch") || session.nativeMode) {
        return { ok: false, skipped: true };
      }
      const limit = pageLimitFor(route);
      const prevItems = Array.isArray(state.bucketItems[bucketKey]) ? state.bucketItems[bucketKey] : [];
      if (anchorCard && anchorCard.video_id) {
        const cached = Helpers.filterFeedItems(state.items, bucketKey);
        state.bucketItems[bucketKey] = pinAnchorFirst(cached, anchorCard, limit);
      }
      const seq = ++state.bucketSeq;
      const gen = state.navGen;
      state.bucketLoading = true;
      api.renderCurrentStatePreservingScroll();
      let res;
      try {
        res = await apiCall({ method: "GET", path: buildBucketPath(route, bucketKey, prevItems) });
      } catch (_err) {
        res = null;
      }
      // Last click wins: ignore stale responses.
      if (seq !== state.bucketSeq || gen !== state.navGen || state.activeFilter !== bucketKey) {
        return { ok: false, stale: true };
      }
      state.bucketLoading = false;
      if (res && res.ok && res.data && Array.isArray(res.data.items)) {
        const filtered = onlyBucket(res.data.items, bucketKey);
        state.bucketItems[bucketKey] = pinAnchorFirst(filtered, anchorCard, limit);
        api.renderCurrentStatePreservingScroll();
        return { ok: true, items: state.bucketItems[bucketKey] };
      }
      api.renderCurrentStatePreservingScroll();
      api.showUndoFeedback(
        `Could not load more ${bucketLabel(bucketKey)} videos \u2014 showing cached matches.`
      );
      return { ok: false, error: (res && res.error) || "bucket fetch failed" };
    }

    // Called by setCategoryFilter after the instant render of cached matches.
    function onFilterChanged(anchorCard) {
      if (!isBucketActive()) {
        state.bucketSeq += 1; // cancel any in-flight bucket fetch
        if (state.bucketLoading) {
          state.bucketLoading = false;
          api.renderCurrentState();
        }
        return;
      }
      if (
        state.activeFilter === "neutral_related" &&
        state.currentRoute &&
        state.currentRoute.page === "watch" &&
        session.liveRelatedVideoId !== state.currentRoute.videoId &&
        typeof api.fetchLiveRelatedForCurrentWatch === "function"
      ) {
        api.fetchLiveRelatedForCurrentWatch(state.currentRoute, state.navGen).catch(() => {});
      }
      loadBucketFeed(state.activeFilter, anchorCard || null).catch(() => {});
    }

    async function handleBucketShuffle() {
      const route = state.currentRoute;
      const bucketKey = state.activeFilter;
      const visible = getVisibleItems();
      const prevIds = visible.map((item) => String(item.video_id));
      const seq = ++state.bucketSeq;
      state.bucketLoading = false; // supersedes any in-flight bucket page fetch
      const shuffleToken = ++state.shuffleSeq;
      const gen = state.navGen;
      const path = buildBucketPath(route, bucketKey, visible);
      state.shufflingFeed = true;
      api.hideTooltip();
      api.renderCurrentStatePreservingScroll();
      let res;
      try {
        res = await apiCall({ method: "GET", path });
      } catch (_err) {
        res = null;
      }
      if (state.shuffleSeq === shuffleToken) {
        state.shufflingFeed = false;
      }
      if (
        state.shuffleSeq !== shuffleToken ||
        gen !== state.navGen ||
        seq !== state.bucketSeq ||
        state.activeFilter !== bucketKey
      ) {
        api.renderCurrentStatePreservingScroll();
        return { ok: false, error: "Feed shuffle cancelled." };
      }
      if (!res || !res.ok || !res.data || !Array.isArray(res.data.items)) {
        api.renderCurrentStatePreservingScroll();
        return {
          ok: false,
          offline: true,
          error: (res && res.error) || "Backend offline \u2014 could not shuffle feed.",
        };
      }
      const next = Helpers.ensureDistinctOrder(onlyBucket(res.data.items, bucketKey), prevIds);
      state.bucketItems[bucketKey] = next;
      api.renderCurrentStatePreservingScroll();
      return {
        ok: true,
        count: next.length,
        message: next.length > 0 ? "Feed shuffled." : "Feed is empty.",
      };
    }

    api.getVisibleItems = getVisibleItems;
    api.getActiveCount = getActiveCount;
    api.invalidateBucketCache = invalidateBucketCache;
    api.dropFromBucketCache = dropFromBucketCache;
    api.loadBucketFeed = loadBucketFeed;
    api.onFilterChanged = onFilterChanged;
    api.handleBucketShuffle = handleBucketShuffle;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["bucket_feed"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
