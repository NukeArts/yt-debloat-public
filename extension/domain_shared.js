"use strict";

/**
 * Shared pure domain logic for the standalone yt-debloat Chrome extension.
 *
 * Zero DOM or browser-API dependencies; safe in browsers, service workers,
 * isolated VMs, and Node CommonJS.
 */
(function initYtDebloatDomain(root) {
  const WEIGHT_STEPS = Object.freeze([0.25, 0.5, 1.0, 1.5, 2.0]);
  const WEIGHT_EPS = 1e-6;
  const WEIGHT_STEP_EPS = 1e-4;
  const CHANNEL_TUNED_SUFFIX_RE = /\s*\u00b7\s*Channel tuned to \d+%/g;

  const BUCKET_LABELS = Object.freeze({
    subscription: "Subscription",
    neutral_related: "Related",
    serendipity: "Random Discovery",
    seeds: "Seeds",
  });

  const BUCKET_KEYS = Object.freeze(Object.keys(BUCKET_LABELS));
  const SER_BUCKET = BUCKET_KEYS[2];

  const MIX_KEYS = Object.freeze([
    "subscription_pct",
    "related_pct",
    "serendipity_pct",
    "seeds_pct",
  ]);

  function clampMixPercentage(value) {
    return Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
  }

  function rebalanceMixPercentages(current, changedKey, nextValue) {
    const src = current && typeof current === "object" ? current : {};
    const changedValue = clampMixPercentage(nextValue);
    const remaining = 100 - changedValue;
    const siblings = MIX_KEYS.filter((key) => key !== changedKey);
    const weights = siblings.map((key) => clampMixPercentage(src[key]));
    const otherSum = weights.reduce((sum, weight) => sum + weight, 0);
    const denominator = otherSum || siblings.length;
    const mix = { [changedKey]: changedValue };
    let pointsLeft = remaining;

    const remainders = siblings.map((key, index) => {
      const numerator = remaining * (otherSum === 0 ? 1 : weights[index]);
      mix[key] = Math.floor(numerator / denominator);
      pointsLeft -= mix[key];
      return { key, remainder: numerator % denominator };
    });

    // Stable sort breaks ties in slider order using exact integer remainders.
    remainders.sort((a, b) => b.remainder - a.remainder);
    for (const { key } of remainders.slice(0, pointsLeft)) {
      mix[key] += 1;
    }

    return mix;
  }

  function sanitizeVideoId(rawId) {
    if (typeof rawId !== "string") {
      return null;
    }
    const trimmed = rawId.trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(trimmed)) {
      return null;
    }
    return trimmed;
  }

  function sanitizeThumbnailUrl(rawUrl) {
    if (typeof rawUrl !== "string") {
      return null;
    }
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      return null;
    }
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_err) {
      return null;
    }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      return null;
    }
    const host = (parsed.hostname || "").toLowerCase();
    if (!host || host.startsWith(".")) {
      return null;
    }
    const allowedThumbHost =
      host === "i.ytimg.com" ||
      host === "img.youtube.com" ||
      host.endsWith(".ytimg.com") ||
      host.endsWith(".ggpht.com");
    if (!allowedThumbHost) {
      return null;
    }
    return parsed.href;
  }

  function formatDuration(seconds) {
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
      return "";
    }
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if (hrs > 0) {
      return `${hrs}:${pad(mins)}:${pad(secs)}`;
    }
    return `${mins}:${pad(secs)}`;
  }

  function formatPublishedAge(publishedAt, nowMs) {
    if (typeof publishedAt !== "string" || !publishedAt.trim()) {
      return "";
    }
    const ts = Date.parse(publishedAt.trim());
    if (!Number.isFinite(ts)) {
      return "";
    }
    const now = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
    const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
    if (diffSec < 3600) {
      const mins = Math.max(1, Math.floor(diffSec / 60));
      return diffSec < 90 ? "Just now" : `${mins}m ago`;
    }
    if (diffSec < 86400) {
      return `${Math.floor(diffSec / 3600)}h ago`;
    }
    const days = Math.floor(diffSec / 86400);
    if (days < 7) {
      return `${days}d ago`;
    }
    if (days < 30) {
      return `${Math.floor(days / 7)}w ago`;
    }
    if (days < 365) {
      return `${Math.floor(days / 30)}mo ago`;
    }
    return `${Math.floor(days / 365)}y ago`;
  }

  const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function formatPublishedDate(publishedAt) {
    if (typeof publishedAt !== "string" || !publishedAt.trim()) return "";
    const ts = Date.parse(publishedAt.trim());
    if (!Number.isFinite(ts)) return "";
    const d = new Date(ts);
    return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  }

  function formatViewCount(rawViews) {
    if (typeof rawViews !== "number" || !Number.isFinite(rawViews) || rawViews < 0) return "";
    const n = Math.floor(rawViews);
    if (n >= 1000000) return `${(n / 1000000).toFixed(n >= 10000000 ? 0 : 1)}M views`;
    if (n >= 1000) return `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}K views`;
    return `${n} views`;
  }

  function normalizeViewMode(val) {
    return val === "list" ? "list" : "grid";
  }

  function normalizeSortBy(val) {
    return val === "date" || val === "views" || val === "duration" || val === "channel" ? val : "default";
  }

  function normalizeSortDir(val, sortBy) {
    if (val === "asc" || val === "desc") return val;
    return sortBy === "channel" ? "asc" : "desc";
  }

  function sortFeedItems(items, sortBy, sortDir) {
    const list = Array.isArray(items) ? items.slice() : [];
    const key = normalizeSortBy(sortBy);
    if (key === "default" || list.length <= 1) return list;
    const dir = normalizeSortDir(sortDir, key);
    const mult = dir === "asc" ? 1 : -1;
    return list
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => {
        const ia = a.item || {};
        const ib = b.item || {};
        if (key === "date") {
          const ta = typeof ia.published_at === "string" ? Date.parse(ia.published_at) : NaN;
          const tb = typeof ib.published_at === "string" ? Date.parse(ib.published_at) : NaN;
          const fa = Number.isFinite(ta);
          const fb = Number.isFinite(tb);
          if (fa !== fb) return fa ? -1 : 1;
          if (fa && ta !== tb) return (ta - tb) * mult;
          return a.idx - b.idx;
        }
        if (key === "views" || key === "duration") {
          const field = key === "views" ? "view_count" : "duration_seconds";
          const da = typeof ia[field] === "number" && Number.isFinite(ia[field]) ? ia[field] : NaN;
          const db = typeof ib[field] === "number" && Number.isFinite(ib[field]) ? ib[field] : NaN;
          const fa = Number.isFinite(da);
          const fb = Number.isFinite(db);
          if (fa !== fb) return fa ? -1 : 1;
          if (fa && da !== db) return (da - db) * mult;
          return a.idx - b.idx;
        }
        const ca = String(ia.channel_title || ia.channel_id || "").trim().toLowerCase();
        const cb = String(ib.channel_title || ib.channel_id || "").trim().toLowerCase();
        if (ca !== cb) return ca.localeCompare(cb) * mult;
        return a.idx - b.idx;
      })
      .map((entry) => entry.item);
  }

  function normalizeBucket(rawBucket) {
    if (
      typeof rawBucket === "string" &&
      Object.prototype.hasOwnProperty.call(BUCKET_LABELS, rawBucket)
    ) {
      return rawBucket;
    }
    return "neutral_related";
  }

  function normalizeChannelWeight(raw) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw;
    }
    return 1.0;
  }

  function isDefaultChannelWeight(weight) {
    return Math.abs(normalizeChannelWeight(weight) - 1.0) <= WEIGHT_EPS;
  }

  function formatWeightPercent(weight) {
    return `${Math.round(normalizeChannelWeight(weight) * 100)}%`;
  }

  function computeNextWeightStep(currentWeight, direction) {
    const w = normalizeChannelWeight(currentWeight);
    if (direction === "less") {
      let best = null;
      for (const step of WEIGHT_STEPS) {
        if (step < w - WEIGHT_STEP_EPS) {
          best = step;
        }
      }
      return best;
    }
    if (direction === "more") {
      for (const step of WEIGHT_STEPS) {
        if (step > w + WEIGHT_STEP_EPS) {
          return step;
        }
      }
      return null;
    }
    return null;
  }

  function applyWeightToCard(card, newWeight) {
    if (!card || typeof card !== "object") {
      return;
    }
    const w = normalizeChannelWeight(newWeight);
    if (!card.why || typeof card.why !== "object") {
      card.why = {};
    }
    card.why.channel_weight = w;
    if (typeof card.why.explanation === "string" && card.why.explanation.trim()) {
      const base = card.why.explanation
        .replace(/\s*\u00b7\s*Channel tuned to \d+%/g, "")
        .trim();
      card.why.explanation = isDefaultChannelWeight(w)
        ? base
        : `${base} \u00b7 Channel tuned to ${Math.round(w * 100)}%`;
    }
  }

  function computeWeightStepperState(weight, channelId, channelLabel, isPending) {
    const normalizedId = typeof channelId === "string" ? channelId.trim() : "";
    const hasChannel = Boolean(normalizedId);
    const label = channelLabel || normalizedId || "this channel";
    const w = normalizeChannelWeight(weight);
    const isDefault = isDefaultChannelWeight(w);
    const isDown = !isDefault && w < 1.0;
    const isUp = !isDefault && w > 1.0;
    const pctText = formatWeightPercent(w);
    const nextLess = hasChannel ? computeNextWeightStep(w, "less") : null;
    const nextMore = hasChannel ? computeNextWeightStep(w, "more") : null;
    const pending = Boolean(isPending);

    const lessTooltip = !hasChannel
      ? "Channel tuning unavailable without channel ID"
      : nextLess === null
        ? `${label} is at minimum (25%)`
        : `Show less from ${label} (${formatWeightPercent(nextLess)})`;

    const moreTooltip = !hasChannel
      ? "Channel tuning unavailable without channel ID"
      : nextMore === null
        ? `${label} is at maximum (200%)`
        : `Show more from ${label} (${formatWeightPercent(nextMore)})`;

    return {
      hasChannel,
      weight: w,
      isDefault,
      isDown,
      isUp,
      pctText,
      readoutText: isDefault ? "" : pctText,
      readoutHidden: isDefault,
      nextLess,
      nextMore,
      lessDisabled: !hasChannel || pending || nextLess === null,
      moreDisabled: !hasChannel || pending || nextMore === null,
      lessTooltip,
      moreTooltip,
    };
  }

  function hasSplitDecay(why) {
    return Boolean(
      why &&
        typeof why === "object" &&
        typeof why.topic_decay === "number" &&
        Number.isFinite(why.topic_decay) &&
        why.topic_decay >= 0 &&
        typeof why.channel_decay === "number" &&
        Number.isFinite(why.channel_decay) &&
        why.channel_decay >= 0
    );
  }

  function formatDecayMeta(why) {
    const rawDecay =
      why &&
      typeof why === "object" &&
      typeof why.decay_factor === "number" &&
      Number.isFinite(why.decay_factor) &&
      why.decay_factor >= 0
        ? why.decay_factor === 0
          ? 0
          : why.decay_factor
        : 1.0;
    const decayVal = rawDecay.toFixed(2);
    const rawMatches =
      why &&
      typeof why === "object" &&
      typeof why.recent_matches === "number" &&
      Number.isFinite(why.recent_matches)
        ? Math.max(0, Math.floor(why.recent_matches))
        : 0;
    const matches = rawMatches === 0 ? 0 : rawMatches;
    const noun = matches === 1 ? "recent match" : "recent matches";
    return `Decay \u00d7${decayVal} \u00b7 ${matches} ${noun}`;
  }

  function describeDecayRow(why) {
    const w = why && typeof why === "object" ? why : {};
    const split = hasSplitDecay(w);

    let isFresh = false;
    let freshText = "";
    let topicCooled = false;
    let channelCooled = false;
    let topicText = "";
    let channelText = "";
    let fallbackText = "";

    if (split) {
      const topicVal = w.topic_decay === 0 ? 0 : w.topic_decay;
      const channelVal = w.channel_decay === 0 ? 0 : w.channel_decay;
      topicCooled = topicVal < 0.995;
      channelCooled = channelVal < 0.995;
      topicText = `${topicVal.toFixed(2)}\u00d7`;
      channelText = `${channelVal.toFixed(2)}\u00d7`;
      isFresh = !topicCooled && !channelCooled;
      freshText = `Fresh \u00b7 Topic ${topicText} \u00b7 Channel ${channelText}`;
    } else {
      fallbackText = formatDecayMeta(w);
    }

    const hasCustomWeight = Boolean(
      typeof w.channel_weight === "number" &&
        Number.isFinite(w.channel_weight) &&
        w.channel_weight > 0 &&
        !isDefaultChannelWeight(w.channel_weight)
    );
    const weightDirection = hasCustomWeight ? (w.channel_weight < 1.0 ? "down" : "up") : null;
    const weightText = hasCustomWeight ? formatWeightPercent(w.channel_weight) : "";

    return {
      mode: split ? "split" : "legacy",
      isFresh,
      freshText,
      topicCooled,
      channelCooled,
      topicText,
      channelText,
      fallbackText,
      hasCustomWeight,
      weightDirection,
      weightText,
    };
  }

  function generateShuffleSeed(rng) {
    if (
      typeof rng !== "function" &&
      typeof crypto !== "undefined" &&
      crypto &&
      typeof crypto.getRandomValues === "function" &&
      typeof Uint32Array === "function"
    ) {
      try {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        const val = buf[0] & 0x7fffffff;
        return val > 0 ? val : 1;
      } catch (_err) {
        // fall through to Math.random fallback
      }
    }
    const randFn = typeof rng === "function" ? rng : Math.random;
    let r = 0;
    try {
      r = Number(randFn());
    } catch (_err) {
      r = 0;
    }
    if (!Number.isFinite(r) || r < 0) {
      r = 0;
    } else if (r >= 1) {
      r = 0.999999999999;
    }
    return Math.floor(r * 0x7ffffffe) + 1;
  }

  function buildExcludeParam(items) {
    if (!Array.isArray(items) || items.length === 0) {
      return "";
    }
    const maxIds = 200;
    const maxLen = 4096;
    const seen = new Set();
    const out = [];
    let totalLen = 0;
    for (const item of items) {
      const rawId =
        typeof item === "string"
          ? item
          : item && typeof item.video_id === "string"
            ? item.video_id
            : "";
      const safeId = sanitizeVideoId(rawId);
      if (!safeId || seen.has(safeId)) {
        continue;
      }
      const nextLen = totalLen + (out.length > 0 ? 1 : 0) + safeId.length;
      if (nextLen > maxLen) {
        break;
      }
      seen.add(safeId);
      out.push(safeId);
      totalLen = nextLen;
      if (out.length >= maxIds) {
        break;
      }
    }
    return out.join(",");
  }

  function computeLiveBucketCounts(items) {
    let sub = 0;
    let rel = 0;
    let ser = 0;
    let seeds = 0;
    if (Array.isArray(items)) {
      for (const item of items) {
        const b = normalizeBucket(item && item.why && item.why.bucket);
        if (b === "subscription") {
          sub += 1;
        } else if (b === "serendipity") {
          ser += 1;
        } else if (b === "seeds") {
          seeds += 1;
        } else {
          rel += 1;
        }
      }
    }
    const total = sub + rel + ser + seeds;
    const subPct = total > 0 ? Math.round((sub / total) * 100) : 0;
    const relPct = total > 0 ? Math.round((rel / total) * 100) : 0;
    const seedsPct = total > 0 ? Math.round((seeds / total) * 100) : 0;
    const serPct = total > 0 ? Math.max(0, 100 - subPct - relPct - seedsPct) : 0;
    return {
      all: total,
      sub,
      rel,
      ser,
      seeds,
      total,
      subPct,
      relPct,
      serPct,
      seedsPct,
      byBucket: {
        all: total,
        subscription: sub,
        neutral_related: rel,
        [SER_BUCKET]: ser,
        seeds,
      },
    };
  }

  const exported = Object.freeze({
    WEIGHT_STEPS,
    WEIGHT_EPS,
    WEIGHT_STEP_EPS,
    CHANNEL_TUNED_SUFFIX_RE,
    BUCKET_LABELS,
    BUCKET_KEYS,
    SER_BUCKET,
    MIX_KEYS,
    clampMixPercentage,
    rebalanceMixPercentages,
    sanitizeVideoId,
    sanitizeThumbnailUrl,
    formatDuration,
    formatPublishedAge,
    formatPublishedDate,
    formatViewCount,
    normalizeViewMode,
    normalizeSortBy,
    normalizeSortDir,
    sortFeedItems,
    normalizeBucket,
    normalizeChannelWeight,
    isDefaultChannelWeight,
    formatWeightPercent,
    computeNextWeightStep,
    applyWeightToCard,
    computeWeightStepperState,
    hasSplitDecay,
    formatDecayMeta,
    describeDecayRow,
    generateShuffleSeed,
    buildExcludeParam,
    computeLiveBucketCounts,
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  if (root && typeof root === "object") {
    root.YtDebloatDomain = exported;
  }
  if (typeof window !== "undefined" && window && window !== root) {
    window.YtDebloatDomain = exported;
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
