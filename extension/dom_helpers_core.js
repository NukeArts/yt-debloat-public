"use strict";

if (typeof globalThis.YtDebloatDomain === "undefined" && typeof require === "function") {
  globalThis.YtDebloatDomain = require("./domain_shared.js");
}

(function initYtDebloatHelpersCore(root) {
  const Domain = root.YtDebloatDomain;
  const STORAGE_KEY_ENABLED = "enabled";
  const STORAGE_KEY_EXPLORE_ENABLED = "exploreEnabled";
  const IGNORED_HASH_MARKER = "yt_debloat_ignored=1";
  const NEUTRAL_HASH_MARKER = "yt_debloat_neutral=1";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const FILTER_ALL = "all";
  const {
    WEIGHT_STEPS,
    WEIGHT_EPS,
    WEIGHT_STEP_EPS,
    CHANNEL_TUNED_SUFFIX_RE,
    BUCKET_LABELS,
    BUCKET_KEYS,
    SER_BUCKET,
    sanitizeVideoId,
    sanitizeThumbnailUrl,
    normalizeBucket,
    generateShuffleSeed,
    buildExcludeParam,
    computeLiveBucketCounts,
  } = Domain;

  const BUCKET_CLASSES = Object.freeze({
    subscription: "badge-sub",
    neutral_related: "badge-rel",
    serendipity: "badge-ser",
    seeds: "badge-seeds",
  });

  const FILTER_DEFS = Object.freeze([
    { key: FILTER_ALL, label: "All", dotClass: "" },
    { key: "subscription", label: "Subscriptions", dotClass: "dot-sub" },
    { key: "neutral_related", label: "Related", dotClass: "dot-rel" },
    { key: SER_BUCKET, label: "Random Discovery", dotClass: "dot-ser" },
    { key: "seeds", label: "Seeds", dotClass: "dot-seeds" },
  ]);

  function buildSafeWatchUrl(videoId, options) {
    const safeId = sanitizeVideoId(videoId);
    if (!safeId) {
      return null;
    }
    const base = `https://www.youtube.com/watch?v=${encodeURIComponent(safeId)}`;
    if (options && options.neutral) {
      return `${base}#${NEUTRAL_HASH_MARKER}`;
    }
    if (options && options.ignored) {
      return `${base}#${IGNORED_HASH_MARKER}`;
    }
    return base;
  }

  function formatBucketLabel(bucket) {
    if (typeof bucket === "string" && Object.prototype.hasOwnProperty.call(BUCKET_LABELS, bucket)) {
      return BUCKET_LABELS[bucket];
    }
    return "Discovery";
  }

  function formatBucketClass(bucket) {
    if (typeof bucket === "string" && Object.prototype.hasOwnProperty.call(BUCKET_CLASSES, bucket)) {
      return BUCKET_CLASSES[bucket];
    }
    return "badge-rel";
  }

  function normalizeEnabledState(value) {
    return typeof value === "boolean" ? value : true;
  }

  function normalizeExploreEnabled(value) {
    return typeof value === "boolean" ? value : true;
  }

  function ensureDistinctOrder(items, prevIds) {
    if (!Array.isArray(items)) {
      return [];
    }
    const out = items.slice();
    if (
      out.length >= 2 &&
      Array.isArray(prevIds) &&
      out.length === prevIds.length &&
      out.every((item, idx) => {
        const key = item && item.video_id ? String(item.video_id) : "";
        return key === prevIds[idx];
      })
    ) {
      out.push(out.shift());
    }
    return out;
  }

  function shuffleFeedItems(items, rng) {
    if (!Array.isArray(items)) {
      return [];
    }
    const out = items.slice();
    if (out.length <= 1) {
      return out;
    }
    const randFn = typeof rng === "function" ? rng : Math.random;
    const origKeys = out.map((item) => (item && item.video_id ? String(item.video_id) : ""));

    for (let i = out.length - 1; i > 0; i -= 1) {
      let r = Number(randFn());
      if (!Number.isFinite(r) || r < 0) {
        r = 0;
      } else if (r >= 1) {
        r = 0.999999999999;
      }
      const j = Math.floor(r * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }

    return ensureDistinctOrder(out, origKeys);
  }

  function buildHomeShufflePath(currentItems, options) {
    const opts = options || {};
    const rawLimit = Number(opts.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1 && rawLimit <= 100
        ? Math.floor(rawLimit)
        : 24;
    const rawSeed = opts.seed;
    const seed =
      typeof rawSeed === "number" && Number.isSafeInteger(rawSeed)
        ? rawSeed
        : generateShuffleSeed(opts.rng);
    const excludeStr = buildExcludeParam(currentItems);

    let path = `/api/feed/home?limit=${limit}&shuffle=1&seed=${seed}`;
    if (excludeStr) {
      path += `&exclude=${excludeStr}`;
    }
    return path;
  }

  function normalizeFilterKey(filterKey) {
    if (filterKey === FILTER_ALL) {
      return FILTER_ALL;
    }
    if (typeof filterKey === "string" && Object.prototype.hasOwnProperty.call(BUCKET_LABELS, filterKey)) {
      return filterKey;
    }
    return FILTER_ALL;
  }

  function toggleBucketFilter(currentFilter, clickedKey) {
    if (clickedKey === FILTER_ALL) {
      return FILTER_ALL;
    }
    const target = normalizeBucket(clickedKey);
    return normalizeFilterKey(currentFilter) === target ? FILTER_ALL : target;
  }

  function filterFeedItems(items, activeFilter) {
    if (!Array.isArray(items)) {
      return [];
    }
    const key = normalizeFilterKey(activeFilter);
    if (key === FILTER_ALL) {
      return items.slice();
    }
    return items.filter(
      (item) => normalizeBucket(item && item.why && item.why.bucket) === key
    );
  }

  function formatEmptyFilterTitle(activeFilter) {
    const key = normalizeFilterKey(activeFilter);
    if (key === FILTER_ALL) {
      return "No videos in this feed";
    }
    return `No ${formatBucketLabel(key)} videos in this feed`;
  }


  const exported = {
    STORAGE_KEY_ENABLED,
    STORAGE_KEY_EXPLORE_ENABLED,
    IGNORED_HASH_MARKER,
    NEUTRAL_HASH_MARKER,
    SVG_NS,
    FILTER_ALL,
    WEIGHT_STEPS,
    WEIGHT_EPS,
    WEIGHT_STEP_EPS,
    CHANNEL_TUNED_SUFFIX_RE,
    BUCKET_LABELS,
    BUCKET_CLASSES,
    BUCKET_KEYS,
    SER_BUCKET,
    FILTER_DEFS,
    sanitizeVideoId,
    buildSafeWatchUrl,
    sanitizeThumbnailUrl,
    formatBucketLabel,
    formatBucketClass,
    normalizeEnabledState,
    normalizeExploreEnabled,
    ensureDistinctOrder,
    shuffleFeedItems,
    generateShuffleSeed,
    buildExcludeParam,
    buildHomeShufflePath,
    normalizeBucket,
    normalizeFilterKey,
    toggleBucketFilter,
    computeLiveBucketCounts,
    filterFeedItems,
    formatEmptyFilterTitle,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatHelpersCore = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
