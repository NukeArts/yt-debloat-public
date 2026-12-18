"use strict";

(function initYtDebloatEngineScoring(root) {
  const Topics =
    (root && root.YtDebloatEngineTopics) || (typeof require === "function" ? require("./topics.js") : null);
  if (!Topics) throw new Error("YtDebloatEngineTopics must be loaded before scoring.js");

  const DISCOVERY_BUCKET = "serend" + "ipity";
  const BUCKET_ORDER = Object.freeze(["subscription", "neutral_related", "seeds", DISCOVERY_BUCKET]);
  const THREE_BUCKET_ORDER = Object.freeze(["subscription", "neutral_related", DISCOVERY_BUCKET]);
  const MIN_CHANNEL_WEIGHT = 0.1;
  const MAX_CHANNEL_WEIGHT = 3.0;
  const MIN_SAMPLING_WEIGHT = 1e-6;
  const MAX_SAMPLING_WEIGHT = 1e6;
  const UNIFORM_EPS = 1e-12;
  const WEIGHT_DEFAULT_EPS = 1e-6;
  const MS_PER_DAY = 86400000.0;
  const TZ_SUFFIX_RE = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

  function round6(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return 0;
    const rounded = Math.round(value * 1e6) / 1e6;
    return rounded === 0 ? 0 : rounded;
  }

  function sanitizeChannelWeight(raw) {
    if (typeof raw === "boolean" || raw === null || raw === undefined || raw === "") return 1.0;
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 0.0) return 1.0;
    if (val < MIN_CHANNEL_WEIGHT) return MIN_CHANNEL_WEIGHT;
    if (val > MAX_CHANNEL_WEIGHT) return MAX_CHANNEL_WEIGHT;
    return val;
  }

  function parseUtc(value) {
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value !== "string") return null;
    let cleaned = value.trim();
    if (!cleaned) return null;
    if (cleaned.includes(" ") && !cleaned.includes("T")) cleaned = cleaned.replace(" ", "T");
    if (!TZ_SUFFIX_RE.test(cleaned)) cleaned += "Z";
    const ms = Date.parse(cleaned);
    return Number.isFinite(ms) ? ms : null;
  }

  function safeSamplingWeight(score) {
    if (typeof score !== "number" || !Number.isFinite(score) || score <= MIN_SAMPLING_WEIGHT) {
      return MIN_SAMPLING_WEIGHT;
    }
    return score >= MAX_SAMPLING_WEIGHT ? MAX_SAMPLING_WEIGHT : score;
  }

  function roundHalfToEven(x) {
    const f = Math.floor(x);
    return x - f === 0.5 ? (f % 2 === 0 ? f : f + 1) : Math.round(x);
  }

  function createSeededRng(seed) {
    let n = BigInt(Math.trunc(Number(seed) || 0));
    if (n < 0n) n = -n;
    const key = [];
    do {
      key.push(Number(n & 0xffffffffn));
      n >>= 32n;
    } while (n > 0n);
    const mt = new Uint32Array(624);
    mt[0] = 19650218;
    for (let m = 1; m < 624; m += 1) {
      mt[m] = (Math.imul(1812433253, mt[m - 1] ^ (mt[m - 1] >>> 30)) + m) >>> 0;
    }
    let i = 1;
    let j = 0;
    for (let k = Math.max(624, key.length); k > 0; k -= 1) {
      mt[i] = ((mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1664525)) + key[j] + j) >>> 0;
      if (++i >= 624) { mt[0] = mt[623]; i = 1; }
      if (++j >= key.length) j = 0;
    }
    for (let k = 623; k > 0; k -= 1) {
      mt[i] = ((mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1566083941)) - i) >>> 0;
      if (++i >= 624) { mt[0] = mt[623]; i = 1; }
    }
    mt[0] = 0x80000000;
    let idx = 624;
    function nextUint32() {
      if (idx >= 624) {
        for (let k = 0; k < 624; k += 1) {
          const y = (mt[k] & 0x80000000) | (mt[(k + 1) % 624] & 0x7fffffff);
          mt[k] = (mt[(k + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0)) >>> 0;
        }
        idx = 0;
      }
      let y = mt[idx++];
      y ^= y >>> 11;
      y ^= (y << 7) & 0x9d2c5680;
      y ^= (y << 15) & 0xefc60000;
      return (y ^ (y >>> 18)) >>> 0;
    }
    function nextRandom() {
      return ((nextUint32() >>> 5) * 67108864.0 + (nextUint32() >>> 6)) * (1.0 / 9007199254740992.0);
    }
    nextRandom.randBelow = function randBelow(limit) {
      if (limit <= 1) return 0;
      const k = 32 - Math.clz32(limit);
      let r = nextUint32() >>> (32 - k);
      while (r >= limit) r = nextUint32() >>> (32 - k);
      return r;
    };
    return nextRandom;
  }

  function weightedSampleOrder(candidates, rng) {
    if (!Array.isArray(candidates) || candidates.length <= 1) {
      return Array.isArray(candidates) ? candidates.slice() : [];
    }
    const randomFn = typeof rng === "function" ? rng : Math.random;
    const keyed = candidates.map((cand) => {
      const weight = safeSamplingWeight(cand.score);
      let u = randomFn();
      if (!Number.isFinite(u) || u < UNIFORM_EPS) u = UNIFORM_EPS;
      else if (u > 1.0 - UNIFORM_EPS) u = 1.0 - UNIFORM_EPS;
      return [-Math.log(u) / weight, String((cand.video && cand.video.video_id) || ""), cand];
    });
    keyed.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
    return keyed.map((item) => item[2]);
  }

  function sanitizePct(raw) {
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }

  function computeSlotQuotas(limit, subscriptionPct, relatedPct, discoveryPct, seedsPct) {
    const includeSeeds = seedsPct !== undefined && seedsPct !== null;
    const activeOrder = includeSeeds ? BUCKET_ORDER : THREE_BUCKET_ORDER;
    const safeLimit = Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 0;
    if (safeLimit <= 0) return Object.fromEntries(activeOrder.map((b) => [b, 0]));

    const pcts = {
      subscription: sanitizePct(subscriptionPct),
      neutral_related: sanitizePct(relatedPct),
      [DISCOVERY_BUCKET]: sanitizePct(discoveryPct),
    };
    if (includeSeeds) pcts.seeds = sanitizePct(seedsPct);

    const totalPct = activeOrder.reduce((sum, b) => sum + pcts[b], 0);
    const divisor = totalPct > 100.0 ? totalPct : 100.0;
    const raw = {};
    const floors = {};
    let floorSum = 0;
    for (const b of activeOrder) {
      raw[b] = (safeLimit * pcts[b]) / divisor;
      floors[b] = Math.floor(raw[b]);
      floorSum += floors[b];
    }

    const remainder = safeLimit - floorSum;
    if (remainder > 0) {
      const eligible = activeOrder.filter((b) => pcts[b] > 0);
      eligible.sort((a, b) => {
        const diff = raw[b] - floors[b] - (raw[a] - floors[a]);
        return diff !== 0 ? diff : activeOrder.indexOf(a) - activeOrder.indexOf(b);
      });
      if (eligible.length > 0) {
        for (let idx = 0; idx < remainder; idx += 1) {
          floors[eligible[idx % eligible.length]] += 1;
        }
      }
    }
    return floors;
  }

  function capKey(video) {
    if (!video || typeof video !== "object") return "";
    const chId = String(video.channel_id || "").trim();
    if (chId) return chId;
    const chTitle = String(video.channel_title || "").trim().toLowerCase();
    return chTitle ? "title:" + chTitle : "";
  }

  function formatExplanation(baseLabel, opts) {
    const channelWeight =
      opts && typeof opts.channelWeight === "number" ? opts.channelWeight : 1.0;

    // Variety/anti-bubble decay runs silently under the hood; keep user copy jargon-free.
    let text = baseLabel;
    if (Math.abs(channelWeight - 1.0) > WEIGHT_DEFAULT_EPS) {
      text += ` \u00b7 Channel tuned to ${roundHalfToEven(channelWeight * 100)}%`;
    }
    return text;
  }

  function buildCard(cand, topicIndex) {
    const v = cand.video || {};
    const vid = String(v.video_id || "");
    const channelId = v.channel_id ?? null;
    return {
      video_id: vid,
      channel_id: channelId,
      channel_title: String(v.channel_title || ""),
      title: String(v.title || vid),
      description: typeof v.description === "string" && v.description.trim() ? v.description.trim() : null,
      view_count: typeof v.view_count === "number" && Number.isFinite(v.view_count) ? Math.floor(v.view_count) : null,
      published_at: v.published_at ?? null,
      duration_seconds: v.duration_seconds ?? null,
      thumbnail_url: v.thumbnail_url ?? null,
      source: String(v.source || "rss"),
      url: `https://www.youtube.com/watch?v=${vid}`,
      score: round6(cand.score),
      why: {
        bucket: cand.bucket,
        reason: cand.reason,
        decay_factor: round6(cand.decayFactor),
        recent_matches: cand.recentMatches,
        seed_video_id: cand.seedVideoId ?? null,
        seed_title: cand.seedTitle ?? null,
        hop: cand.hop ?? null,
        channel_id: channelId,
        topic_terms: topicIndex ? topicIndex.topTerms(vid) : [],
        topic_decay: round6(cand.topicDecay),
        channel_decay: round6(cand.channelDecay),
        channel_weight: round6(cand.channelWeight),
        explanation: cand.explanation || cand.reason,
      },
    };
  }

  function interleaveBuckets(pickedByBucket, pctOrder) {
    const queues = new Map();
    const offsets = new Map();
    for (const b of pctOrder) {
      const list = pickedByBucket[b];
      if (Array.isArray(list) && list.length > 0) {
        queues.set(b, list);
        offsets.set(b, 0);
      }
    }
    const blended = [];
    while (queues.size > 0) {
      for (const b of pctOrder) {
        const list = queues.get(b);
        if (!list) continue;
        const idx = offsets.get(b);
        blended.push(list[idx]);
        if (idx + 1 >= list.length) { queues.delete(b); offsets.delete(b); }
        else offsets.set(b, idx + 1);
      }
    }
    return blended;
  }

  function computeDecay(video, candVector, recentWatches, decayGamma, topicSimilarityThreshold) {
    const gamma = typeof decayGamma === "number" && Number.isFinite(decayGamma) && decayGamma > 0 ? decayGamma : 0.55;
    const threshold =
      typeof topicSimilarityThreshold === "number" && Number.isFinite(topicSimilarityThreshold)
        ? topicSimilarityThreshold
        : Topics.DEFAULT_TOPIC_SIMILARITY_THRESHOLD;
    const candCh = String((video && video.channel_id) || "");
    const hasCandVec = Boolean(candVector && Object.keys(candVector).length > 0);
    let kChannel = 0;
    let kTopic = 0;
    let matches = 0;
    if (Array.isArray(recentWatches)) {
      for (const ev of recentWatches) {
        const sameChannel = Boolean(candCh && ev.channelId && candCh === ev.channelId);
        const topicSimilar = Boolean(
          hasCandVec && ev.vector && Topics.cosineSimilarity(candVector, ev.vector, { normalized: true }) >= threshold
        );
        if (sameChannel) kChannel += 1;
        if (topicSimilar) kTopic += 1;
        if (sameChannel || topicSimilar) matches += 1;
      }
    }
    return {
      decayFactor: Math.pow(gamma, matches),
      topicDecay: Math.pow(gamma, kTopic),
      channelDecay: Math.pow(gamma, kChannel),
      recentMatches: matches,
    };
  }

  function recencyScore(video, nowMs) {
    if (!video || typeof video !== "object") return 0.5;
    const ts = parseUtc(video.published_at) ?? parseUtc(video.first_seen_at);
    return ts === null ? 0.5 : 1.0 / (1.0 + Math.max(0.0, (nowMs - ts) / MS_PER_DAY) / 7.0);
  }

  function clampNum(raw, fallback, minVal, maxVal, asInt) {
    if (raw === null || raw === undefined || typeof raw === "boolean" || raw === "") return fallback;
    const num = asInt ? Math.floor(Number(raw)) : Number(raw);
    return Number.isFinite(num) ? Math.min(maxVal, Math.max(minVal, num)) : fallback;
  }

  function normalizeMixConfig(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    let sub = clampNum(src.subscription_pct, 35, 0, 1000, true);
    let rel = clampNum(src.related_pct, 40, 0, 1000, true);
    let ser = clampNum(src.serendipity_pct, 25, 0, 1000, true);
    let seeds = clampNum(src.seeds_pct, 0, 0, 1000, true);
    const total = sub + rel + ser + seeds;
    if (total <= 0) {
      sub = 35; rel = 40; ser = 25; seeds = 0;
    } else if (total !== 100) {
      const q = computeSlotQuotas(
        100, (sub * 100) / total, (rel * 100) / total, (ser * 100) / total, (seeds * 100) / total
      );
      sub = q.subscription; rel = q.neutral_related; ser = q[DISCOVERY_BUCKET]; seeds = q.seeds;
    }
    return {
      subscription_pct: sub, related_pct: rel, serendipity_pct: ser, seeds_pct: seeds,
      use_liked_as_seeds: src.use_liked_as_seeds === undefined ? true : Boolean(src.use_liked_as_seeds),
      decay_gamma: clampNum(src.decay_gamma, 0.55, 0.05, 1.0, false),
      max_per_channel: clampNum(src.max_per_channel, 2, 1, 10, true),
      decay_window_days: clampNum(src.decay_window_days, 7, 1, 90, true),
      updated_at: typeof src.updated_at === "string" ? src.updated_at : null,
    };
  }

  const exported = {
    DISCOVERY_BUCKET, BUCKET_ORDER, MIN_CHANNEL_WEIGHT, MAX_CHANNEL_WEIGHT, round6,
    normalizeMixConfig, sanitizeChannelWeight, parseUtc, safeSamplingWeight, createSeededRng,
    weightedSampleOrder, computeSlotQuotas, capKey, formatExplanation, buildCard,
    interleaveBuckets, computeDecay, recencyScore,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  if (root && typeof root === "object") root.YtDebloatEngineScoring = exported;
})(typeof globalThis !== "undefined" ? globalThis : self);
