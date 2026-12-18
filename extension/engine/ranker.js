"use strict";

(function initYtDebloatEngineRanker(root) {
  function resolveDeps() {
    const Scoring =
      (root && root.YtDebloatEngineScoring) ||
      (typeof require === "function" ? require("./scoring.js") : null);
    const Pools =
      (root && root.YtDebloatEnginePools) ||
      (typeof require === "function" ? require("./pools.js") : null);
    if (!Scoring || !Pools) {
      throw new Error("YtDebloatEngineScoring and YtDebloatEnginePools must load before ranker.js");
    }
    return { Scoring, Pools };
  }

  const { Scoring, Pools } = resolveDeps();
  const BUCKET_ORDER = Scoring.BUCKET_ORDER;
  const DISCOVERY_BUCKET = Scoring.DISCOVERY_BUCKET;

  const BUCKET_ALIASES = { discovery: DISCOVERY_BUCKET };

  function normalizeBucket(raw) {
    if (raw === undefined || raw === null) {
      return null;
    }
    let key = String(raw).trim().toLowerCase();
    if (!key) {
      return null;
    }
    key = BUCKET_ALIASES[key] || key;
    if (BUCKET_ORDER.indexOf(key) < 0) {
      throw new Error("Unknown bucket: " + String(raw));
    }
    return key;
  }

  function reclassifyExplicitSeeds(relPoolAll, explicitSeedIds, seedsPct) {
    if (seedsPct <= 0 || explicitSeedIds.size === 0) {
      return { seedsPool: [], relPool: relPoolAll };
    }
    const seedsPool = [];
    const relPool = [];
    for (let i = 0; i < relPoolAll.length; i += 1) {
      const cand = relPoolAll[i];
      if (cand.seedVideoId && explicitSeedIds.has(cand.seedVideoId)) {
        const seedLbl = cand.seedTitle || cand.seedVideoId || "your seed";
        const reason = 'Seeded from "' + seedLbl + '"';
        seedsPool.push({
          ...cand,
          bucket: "seeds",
          reason,
          explanation: Scoring.formatExplanation(reason, {
            topicDecay: cand.topicDecay,
            channelDecay: cand.channelDecay,
            recentMatches: cand.recentMatches,
            channelWeight: cand.channelWeight,
          }),
        });
      } else {
        relPool.push(cand);
      }
    }
    return { seedsPool, relPool };
  }

  function partitionAndShufflePools(pools, excludeVideoIds, rng) {
    const excludeSet = new Set();
    if (excludeVideoIds && typeof excludeVideoIds[Symbol.iterator] === "function") {
      for (const token of excludeVideoIds) {
        if (typeof token === "string" && token.trim()) {
          excludeSet.add(token.trim());
        }
      }
    }
    const freshPools = {};
    const deprioPools = {};
    for (let i = 0; i < BUCKET_ORDER.length; i += 1) {
      const bucket = BUCKET_ORDER[i];
      const freshCands = [];
      const deprioCands = [];
      const list = pools[bucket] || [];
      for (let j = 0; j < list.length; j += 1) {
        const cand = list[j];
        if (excludeSet.has(String(cand.video.video_id))) {
          deprioCands.push(cand);
        } else {
          freshCands.push(cand);
        }
      }
      if (bucket === DISCOVERY_BUCKET) {
        const sampleTiered = (items) => {
          const primary = items.filter((c) => (c.discoveryTier ?? 0) < 2);
          const secondary = items.filter((c) => (c.discoveryTier ?? 0) >= 2);
          return Scoring.weightedSampleOrder(primary, rng).concat(Scoring.weightedSampleOrder(secondary, rng));
        };
        freshPools[bucket] = sampleTiered(freshCands);
        deprioPools[bucket] = sampleTiered(deprioCands);
      } else {
        freshPools[bucket] = Scoring.weightedSampleOrder(freshCands, rng);
        deprioPools[bucket] = Scoring.weightedSampleOrder(deprioCands, rng);
      }
    }
    return [freshPools, deprioPools];
  }

  function shuffleInPlace(arr, rng) {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j =
        typeof rng.randBelow === "function" ? rng.randBelow(i + 1) : Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function fillBucketQuotas(orderedPools, targets, pickedByBucket, canPick, accept) {
    for (let bIdx = 0; bIdx < BUCKET_ORDER.length; bIdx += 1) {
      const bucket = BUCKET_ORDER[bIdx];
      const goal = targets[bucket] || 0;
      if (goal <= 0) {
        continue;
      }
      for (let t = 0; t < orderedPools.length; t += 1) {
        const list = orderedPools[t][bucket] || [];
        for (let i = 0; i < list.length; i += 1) {
          if (pickedByBucket[bucket].length >= goal) {
            break;
          }
          const cand = list[i];
          if (canPick(cand)) {
            accept(cand);
          }
        }
        if (pickedByBucket[bucket].length >= goal) {
          break;
        }
      }
    }
  }

  function backfillRemaining(orderedPools, backfillOrder, limit, selectedIds, canPick, accept) {
    for (let t = 0; t < orderedPools.length; t += 1) {
      if (selectedIds.size >= limit) {
        break;
      }
      for (let bIdx = 0; bIdx < backfillOrder.length; bIdx += 1) {
        const bucket = backfillOrder[bIdx];
        const list = orderedPools[t][bucket] || [];
        for (let i = 0; i < list.length; i += 1) {
          if (selectedIds.size >= limit) {
            break;
          }
          const cand = list[i];
          if (canPick(cand)) {
            accept(cand);
          }
        }
        if (selectedIds.size >= limit) {
          break;
        }
      }
    }
  }

  function buildQuotaSummary(limit, returned, targets, pickedByBucket) {
    return {
      requested: limit,
      returned,
      subscription_target: targets.subscription || 0,
      related_target: targets.neutral_related || 0,
      serendipity_target: targets[DISCOVERY_BUCKET] || 0,
      seeds_target: targets.seeds || 0,
      subscription_actual: pickedByBucket.subscription.length,
      related_actual: pickedByBucket.neutral_related.length,
      serendipity_actual: pickedByBucket[DISCOVERY_BUCKET].length,
      seeds_actual: pickedByBucket.seeds.length,
    };
  }

  function resolveExplicitSeedIds(storeData, quarantinedIds) {
    const ids = new Set();
    if (
      storeData &&
      Array.isArray(storeData.explicit_seed_ids) &&
      storeData.explicit_seed_ids.length > 0
    ) {
      for (let i = 0; i < storeData.explicit_seed_ids.length; i += 1) {
        const sid = String(storeData.explicit_seed_ids[i] || "").trim();
        if (sid && !quarantinedIds.has(sid)) {
          ids.add(sid);
        }
      }
      return ids;
    }
    if (storeData && Array.isArray(storeData.videos)) {
      for (let i = 0; i < storeData.videos.length; i += 1) {
        const v = storeData.videos[i];
        if (v && v.video_id && String(v.source || "") === "seed") {
          const vid = String(v.video_id);
          if (!quarantinedIds.has(vid)) {
            ids.add(vid);
          }
        }
      }
    }
    return ids;
  }

  function buildStandaloneSeedsFallback(ctx, explicitSeedIds, existingIds) {
    if (ctx.edgesBySeed.size > 0 || explicitSeedIds.size === 0) return [];
    const seedEntries = [];
    for (const sid of explicitSeedIds) {
      const sv = ctx.videosById.get(sid);
      seedEntries.push({
        id: sid,
        title: sv && sv.title ? String(sv.title) : sid,
        channelId: sv && sv.channel_id ? String(sv.channel_id) : null,
      });
    }
    const out = [];
    for (const [vid, video] of ctx.eligibleVideos.entries()) {
      if (existingIds.has(vid)) continue;
      let bestSim = 0;
      let bestSeed = null;
      let sameChSeed = null;
      for (const se of seedEntries) {
        if (se.id === vid) {
          bestSeed = se;
          bestSim = 1;
          break;
        }
        const sim = ctx.topicIndex.relatedSimilarity(se.id, vid);
        if (sim > bestSim) {
          bestSim = sim;
          bestSeed = se;
        }
        if (!sameChSeed && se.channelId && video.channel_id && String(video.channel_id) === se.channelId) {
          sameChSeed = se;
        }
      }
      const isSeedSrc = video.source_bucket === "seeds" || String(video.source || "") === "seed";
      if (!isSeedSrc && bestSim < 0.1 && !sameChSeed) continue;
      const chosen = bestSim >= 0.1 ? bestSeed : sameChSeed || seedEntries[0];
      const decayRes = Scoring.computeDecay(
        video, ctx.topicIndex.vectorFor(vid), ctx.recentWatches, ctx.mix.decay_gamma, ctx.topicSimilarityThreshold
      );
      const chW = ctx.channelWeights.get(String(video.channel_id || "")) ?? 1.0;
      const reason = bestSim >= 0.1
        ? `From your seed "${chosen.title}"`
        : isSeedSrc ? "From your Seeds list" : `Same channel as seed "${chosen.title}"`;
      const base = isSeedSrc ? 0.9 + bestSim : bestSim >= 0.1 ? 0.65 + bestSim : 0.5;
      out.push({
        video, bucket: "seeds", score: base * chW * decayRes.decayFactor,
        decayFactor: decayRes.decayFactor, recentMatches: decayRes.recentMatches, reason,
        topicDecay: decayRes.topicDecay, channelDecay: decayRes.channelDecay, channelWeight: chW,
        explanation: Scoring.formatExplanation(reason, { ...decayRes, channelWeight: chW }),
        seedVideoId: chosen ? chosen.id : null, seedTitle: chosen ? chosen.title : null, hop: 1,
      });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  function buildHomeRelatedFallback(ctx, existingIds) {
    if (ctx.edgesBySeed.size > 0) return [];
    const out = [];
    for (const [vid, video] of ctx.eligibleVideos.entries()) {
      if (existingIds.has(vid)) continue;
      const isRelSrc = video.source_bucket === "neutral_related";
      let bestSim = 0;
      let bestWatchTitle = null;
      let bestWatchId = null;
      for (const rw of ctx.recentWatches) {
        if (rw.videoId === vid) continue;
        const sim = ctx.topicIndex.relatedSimilarity(rw.videoId, vid);
        if (sim > bestSim) {
          bestSim = sim;
          bestWatchId = rw.videoId;
          const rv = ctx.videosById.get(rw.videoId);
          bestWatchTitle = rv && rv.title ? String(rv.title) : null;
        }
      }
      if (!isRelSrc && bestSim < 0.1) continue;
      const decayRes = Scoring.computeDecay(
        video, ctx.topicIndex.vectorFor(vid), ctx.recentWatches, ctx.mix.decay_gamma, ctx.topicSimilarityThreshold
      );
      const chW = ctx.channelWeights.get(String(video.channel_id || "")) ?? 1.0;
      const reason = bestSim >= 0.1 && bestWatchTitle
        ? `Topic-related to "${bestWatchTitle}"`
        : "Related to your channels";
      const base = (isRelSrc ? 0.72 : 0.55) + bestSim;
      out.push({
        video, bucket: "neutral_related", score: base * chW * decayRes.decayFactor,
        decayFactor: decayRes.decayFactor, recentMatches: decayRes.recentMatches, reason,
        topicDecay: decayRes.topicDecay, channelDecay: decayRes.channelDecay, channelWeight: chW,
        explanation: Scoring.formatExplanation(reason, { ...decayRes, channelWeight: chW }),
        seedVideoId: bestWatchId, seedTitle: bestWatchTitle, hop: 1,
      });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  function buildCandidatePools(ctx, storeData, limit, onlyBucket) {
    const mix = ctx.mix;
    const subPool = Pools.buildSubscriptionPool(ctx);
    const explicitSeedIds = resolveExplicitSeedIds(storeData, ctx.quarantinedIds);

    const combinedSeeds = ctx.activeSeeds.slice();
    const combinedSet = new Set(combinedSeeds);
    const sortedExplicit = Array.from(explicitSeedIds).sort();
    for (let i = 0; i < sortedExplicit.length; i += 1) {
      const sid = sortedExplicit[i];
      if (!combinedSet.has(sid)) {
        combinedSet.add(sid);
        combinedSeeds.push(sid);
      }
    }

    const { relatedPool: relPoolAll, twoHopBridges } = Pools.buildRelatedPool(ctx, combinedSeeds);
    const reclassified = reclassifyExplicitSeeds(
      relPoolAll,
      explicitSeedIds,
      mix.seeds_pct
    );
    const seedExisting = new Set(reclassified.seedsPool.map((c) => String(c.video.video_id)));
    const seedsPool = mix.seeds_pct > 0 || onlyBucket === "seeds"
      ? reclassified.seedsPool.concat(buildStandaloneSeedsFallback(ctx, explicitSeedIds, seedExisting))
      : reclassified.seedsPool;
    const relExisting = new Set(reclassified.relPool.map((c) => String(c.video.video_id)));
    const relPool = reclassified.relPool.concat(buildHomeRelatedFallback(ctx, relExisting));
    const discoveryPool = Pools.buildDiscoveryPool(ctx, twoHopBridges);

    let pools = {
      subscription: subPool,
      neutral_related: relPool,
      [DISCOVERY_BUCKET]: discoveryPool,
      seeds: seedsPool,
    };
    let targets = Scoring.computeSlotQuotas(
      limit,
      mix.subscription_pct,
      mix.related_pct,
      mix.serendipity_pct,
      mix.seeds_pct
    );

    if (onlyBucket) {
      const onlyPools = {};
      const onlyTargets = {};
      for (let i = 0; i < BUCKET_ORDER.length; i += 1) {
        const b = BUCKET_ORDER[i];
        onlyPools[b] = b === onlyBucket ? pools[b] : [];
        onlyTargets[b] = b === onlyBucket ? limit : 0;
      }
      pools = onlyPools;
      targets = onlyTargets;
    }

    return { pools, targets };
  }

  function createSelectionTracker(maxPerChannel, onAccept) {
    const selectedIds = new Set();
    const channelCounts = new Map();

    function canPick(cand) {
      const vid = String(cand.video.video_id);
      if (selectedIds.has(vid)) {
        return false;
      }
      const ck = Scoring.capKey(cand.video);
      if (ck && (channelCounts.get(ck) || 0) >= maxPerChannel) {
        return false;
      }
      return true;
    }

    function accept(cand) {
      selectedIds.add(String(cand.video.video_id));
      const ck = Scoring.capKey(cand.video);
      if (ck) {
        channelCounts.set(ck, (channelCounts.get(ck) || 0) + 1);
      }
      if (typeof onAccept === "function") {
        onAccept(cand);
      }
    }

    return { selectedIds, channelCounts, canPick, accept };
  }

  function resolvePoolOrdering(pools, mix, opts) {
    const options = opts && typeof opts === "object" ? opts : {};
    const shuffle = Boolean(options.shuffle);
    const excludeVideoIds = options.excludeVideoIds || options.exclude_video_ids || null;

    const pctMap = {
      subscription: mix.subscription_pct,
      neutral_related: mix.related_pct,
      [DISCOVERY_BUCKET]: mix.serendipity_pct,
      seeds: mix.seeds_pct,
    };
    const backfillOrder = BUCKET_ORDER.slice().sort((a, b) => {
      if (pctMap[b] !== pctMap[a]) {
        return pctMap[b] - pctMap[a];
      }
      return BUCKET_ORDER.indexOf(a) - BUCKET_ORDER.indexOf(b);
    });

    if (!shuffle) {
      return {
        orderedPools: [pools],
        backfillOrder,
        interleaveOrder: backfillOrder,
        shuffleSeed: null,
      };
    }

    const shuffleSeed =
      options.seed !== undefined &&
      options.seed !== null &&
      Number.isFinite(Number(options.seed))
        ? Math.floor(Number(options.seed))
        : Math.floor(Math.random() * 0x7fffffff);
    const rng = Scoring.createSeededRng(shuffleSeed);
    const orderedPools = partitionAndShufflePools(pools, excludeVideoIds, rng);
    const interleaveOrder = shuffleInPlace(backfillOrder.slice(), rng);
    return { orderedPools, backfillOrder, interleaveOrder, shuffleSeed };
  }

  function buildHomeFeed(storeData, opts) {
    const options = opts && typeof opts === "object" ? opts : {};
    const limit =
      options.limit !== undefined && options.limit !== null && Number.isFinite(Number(options.limit))
        ? Math.max(0, Math.floor(Number(options.limit)))
        : 24;
    const onlyBucket = normalizeBucket(options.bucket);

    const ctx = Pools.prepareContext(storeData, {
      now: options.now,
      topicSimilarityThreshold: options.topicSimilarityThreshold,
    });
    const mix = ctx.mix;
    const { pools, targets } = buildCandidatePools(ctx, storeData, limit, onlyBucket);
    const { orderedPools, backfillOrder, interleaveOrder, shuffleSeed } = resolvePoolOrdering(
      pools,
      mix,
      options
    );

    const pickedByBucket = {
      subscription: [],
      neutral_related: [],
      seeds: [],
      [DISCOVERY_BUCKET]: [],
    };
    const tracker = createSelectionTracker(mix.max_per_channel, (cand) => {
      pickedByBucket[cand.bucket].push(cand);
    });

    fillBucketQuotas(orderedPools, targets, pickedByBucket, tracker.canPick, tracker.accept);
    backfillRemaining(
      orderedPools,
      backfillOrder,
      limit,
      tracker.selectedIds,
      tracker.canPick,
      tracker.accept
    );
    const blended = Scoring.interleaveBuckets(pickedByBucket, interleaveOrder);
    const explicitSeedIds = resolveExplicitSeedIds(storeData, ctx.quarantinedIds);
    const items = blended.map((c) => {
      const card = Scoring.buildCard(c, ctx.topicIndex);
      if (explicitSeedIds.has(card.video_id)) card.is_seed = true;
      return card;
    });
    const quotaSummary = buildQuotaSummary(limit, items.length, targets, pickedByBucket);

    return {
      items,
      mix_config: mix,
      quota_summary: quotaSummary,
      quotas: quotaSummary,
      total_eligible: ctx.eligibleVideos.size,
      shuffle_seed: shuffleSeed,
      extension_version: options.extensionVersion || null,
      extension_sha256: options.extensionSha256 || null,
    };
  }

  function buildTopicRelatedFallback(ctx, seedVideo, existingIds) {
    const out = [];
    const seedId = seedVideo ? String(seedVideo.video_id) : null;
    const seedChannel = seedVideo && seedVideo.channel_id ? String(seedVideo.channel_id) : null;
    for (const [vid, video] of ctx.eligibleVideos.entries()) {
      if (existingIds.has(vid)) continue;
      const sim = seedId ? ctx.topicIndex.relatedSimilarity(seedId, vid) : 0;
      const sameCh = Boolean(seedChannel && video.channel_id && String(video.channel_id) === seedChannel);
      const isRelSrc = !seedId && video.source_bucket === "neutral_related";
      if (sim < 0.1 && !sameCh && !isRelSrc) continue;
      const decayRes = Scoring.computeDecay(
        video, ctx.topicIndex.vectorFor(vid), ctx.recentWatches, ctx.mix.decay_gamma, ctx.topicSimilarityThreshold
      );
      const chW = ctx.channelWeights.get(String(video.channel_id || "")) ?? 1.0;
      const reason = sim >= 0.1 ? "Topic-related to current video" : sameCh ? "More from this channel" : "Related discovery";
      const base = sim >= 0.1 ? 0.65 + sim : sameCh ? 0.5 : 0.45;
      out.push({
        video, bucket: "neutral_related", score: base * chW * decayRes.decayFactor,
        decayFactor: decayRes.decayFactor, recentMatches: decayRes.recentMatches, reason,
        topicDecay: decayRes.topicDecay, channelDecay: decayRes.channelDecay, channelWeight: chW,
        explanation: Scoring.formatExplanation(reason, { ...decayRes, channelWeight: chW }),
        seedVideoId: seedId, seedTitle: seedVideo && seedVideo.title ? String(seedVideo.title) : null, hop: 1,
      });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  const RELATED_BUCKET_ORDER = ["neutral_related", "subscription", "seeds", DISCOVERY_BUCKET];

  function buildRelatedPoolsAndTargets(storeData, ctx, cleanVideoId, limit, onlyBucket) {
    const seedVideo = cleanVideoId ? ctx.videosById.get(cleanVideoId) : null;
    const seedTitle = seedVideo && seedVideo.title ? String(seedVideo.title) : null;

    const { relatedPool: edgeRelPool, twoHopBridges } = cleanVideoId
      ? Pools.buildRelatedPool(ctx, [cleanVideoId])
      : { relatedPool: [], twoHopBridges: new Map() };
    const edgeIds = new Set(edgeRelPool.map((c) => String(c.video.video_id)));
    const relPool = edgeRelPool.concat(buildTopicRelatedFallback(ctx, seedVideo, edgeIds));
    const subPool = Pools.buildSubscriptionPool(ctx);
    const discoveryPool = Pools.buildDiscoveryPool(ctx, twoHopBridges);
    const explicitSeedIds = resolveExplicitSeedIds(storeData, ctx.quarantinedIds);
    const edgeSeeds = reclassifyExplicitSeeds(
      Pools.buildRelatedPool(ctx, Array.from(explicitSeedIds).sort()).relatedPool,
      explicitSeedIds,
      ctx.mix.seeds_pct
    ).seedsPool;
    const seedExisting = new Set(edgeSeeds.map((c) => String(c.video.video_id)));
    const seedsPool = ctx.mix.seeds_pct > 0 || onlyBucket === "seeds"
      ? edgeSeeds.concat(buildStandaloneSeedsFallback(ctx, explicitSeedIds, seedExisting))
      : edgeSeeds;

    let targets = Scoring.computeSlotQuotas(
      limit, ctx.mix.subscription_pct, ctx.mix.related_pct, ctx.mix.serendipity_pct, ctx.mix.seeds_pct
    );
    if (edgeRelPool.length > 0 && targets.neutral_related < 1 && limit > 0) targets.neutral_related = 1;
    let pools = {
      subscription: subPool,
      neutral_related: relPool,
      [DISCOVERY_BUCKET]: discoveryPool,
      seeds: seedsPool,
    };
    if (onlyBucket) {
      pools = Object.fromEntries(BUCKET_ORDER.map((b) => [b, b === onlyBucket ? pools[b] : []]));
      targets = Object.fromEntries(BUCKET_ORDER.map((b) => [b, b === onlyBucket ? limit : 0]));
    }
    return { pools, targets, explicitSeedIds, seedTitle };
  }

  function selectRelatedCandidates(orderedPools, targets, limit, maxPerChannel) {
    const picked = [];
    const tracker = createSelectionTracker(maxPerChannel, (cand) => {
      picked.push(cand);
    });

    function tryAddBucket(bucket, cap) {
      let added = 0;
      for (let t = 0; t < orderedPools.length; t += 1) {
        const pool = orderedPools[t][bucket] || [];
        for (let i = 0; i < pool.length; i += 1) {
          if (picked.length >= limit || (cap !== undefined && added >= cap)) return;
          if (tracker.canPick(pool[i])) {
            tracker.accept(pool[i]);
            added += 1;
          }
        }
      }
    }

    for (const bucket of RELATED_BUCKET_ORDER) {
      tryAddBucket(bucket, targets[bucket]);
    }
    for (const bucket of RELATED_BUCKET_ORDER) {
      if (picked.length >= limit) break;
      tryAddBucket(bucket);
    }
    return picked;
  }

  function buildRelatedFeed(storeData, videoId, opts) {
    const options = opts && typeof opts === "object" ? opts : {};
    const cleanVideoId = String(videoId || "").trim();
    const limit =
      options.limit !== undefined && options.limit !== null && Number.isFinite(Number(options.limit))
        ? Math.max(0, Math.floor(Number(options.limit)))
        : 15;
    const onlyBucket = normalizeBucket(options.bucket);

    const ctx = Pools.prepareContext(storeData, {
      now: options.now,
      excludeVideoId: cleanVideoId || null,
      topicSimilarityThreshold: options.topicSimilarityThreshold,
    });
    const { pools, targets, explicitSeedIds, seedTitle } = buildRelatedPoolsAndTargets(
      storeData, ctx, cleanVideoId, limit, onlyBucket
    );
    const { orderedPools } = resolvePoolOrdering(pools, ctx.mix, options);
    const picked = selectRelatedCandidates(orderedPools, targets, limit, ctx.mix.max_per_channel);

    return {
      seed_video_id: cleanVideoId,
      seed_title: seedTitle,
      items: picked.map((c) => {
        const card = Scoring.buildCard(c, ctx.topicIndex);
        if (explicitSeedIds.has(card.video_id)) card.is_seed = true;
        return card;
      }),
      total_eligible: ctx.eligibleVideos.size,
    };
  }

  const exported = {
    buildHomeFeed,
    buildRelatedFeed,
    buildNextFeed: buildRelatedFeed,
    reclassifyExplicitSeeds,
    normalizeBucket,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  if (root && typeof root === "object") {
    root.YtDebloatEngineRanker = exported;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
