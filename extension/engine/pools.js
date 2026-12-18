"use strict";

(function initYtDebloatEnginePools(root) {
  const Topics =
    (root && root.YtDebloatEngineTopics) ||
    (typeof require === "function" ? require("./topics.js") : null);
  const Scoring =
    (root && root.YtDebloatEngineScoring) ||
    (typeof require === "function" ? require("./scoring.js") : null);
  if (!Topics || !Scoring) {
    throw new Error("YtDebloatEngineTopics and YtDebloatEngineScoring must load before pools.js");
  }

  const HOP1_POS_DECAY = 0.12;
  const HOP2_SCORE_MULT = 0.72;
  const BRIDGE_SCORE_BOOST = 1.15;
  const DEFAULT_AGE_DAYS = 14.0;
  const DORMANT_BASE_SCORE = 1.1;
  const DORMANT_AGE_CAP_DAYS = 60.0;
  const UNSEEN_AGE_BASE = 0.85;
  const UNSEEN_AGE_CAP_DAYS = 90.0;
  const UNSEEN_AGE_DIVISOR = 180.0;
  const FALLBACK_DISCOVERY_MULT = 0.45;
  const DISCOVERY_BUCKET = Scoring.DISCOVERY_BUCKET;
  const MS_PER_DAY = 86400000.0;

  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const isTruthyFlag = (val) => val === true || Number(val) === 1;

  function extractWatchSignals(watchEvents, videos, videosById, nowMs, decayWindowDays) {
    const sortedEvents = Array.isArray(watchEvents) ? watchEvents.slice() : [];
    sortedEvents.sort((a, b) => {
      const wa = String((a && a.watched_at) || "");
      const wb = String((b && b.watched_at) || "");
      return wa !== wb ? (wb < wa ? -1 : 1) : Number((b && b.id) || 0) - Number((a && a.id) || 0);
    });

    const quarantinedIds = new Set();
    const watchedNonIgnoredIds = new Set();
    for (const ev of sortedEvents) {
      if (!ev || !ev.video_id) continue;
      const vid = String(ev.video_id);
      if (isTruthyFlag(ev.ignored)) quarantinedIds.add(vid);
      else watchedNonIgnoredIds.add(vid);
    }

    const cutoffMs = nowMs - decayWindowDays * MS_PER_DAY;
    const recentWatchRows = [];
    const recentWatchedChannels = new Set();
    const activeSeeds = [];
    const seenSeedOrder = new Set();

    for (const ev of sortedEvents) {
      if (!ev || !ev.video_id) continue;
      const vid = String(ev.video_id);
      if (isTruthyFlag(ev.ignored) || quarantinedIds.has(vid)) continue;
      if (!seenSeedOrder.has(vid)) {
        seenSeedOrder.add(vid);
        activeSeeds.push(vid);
      }
      const watchedMs = Scoring.parseUtc(ev.watched_at);
      if (watchedMs === null || watchedMs < cutoffMs) continue;
      const vRow = videosById.get(vid);
      const chId = ev.channel_id || (vRow ? vRow.channel_id : null);
      if (chId) recentWatchedChannels.add(String(chId));
      recentWatchRows.push({ videoId: vid, channelId: chId ? String(chId) : null, watchedMs });
    }

    const explicitSeedRows = (Array.isArray(videos) ? videos : []).filter(
      (v) => v && v.video_id && String(v.source || "") === "seed" && !quarantinedIds.has(String(v.video_id))
    );
    explicitSeedRows.sort((a, b) => cmpStr(String(b.updated_at || ""), String(a.updated_at || "")));
    for (const v of explicitSeedRows) {
      const vid = String(v.video_id);
      if (!seenSeedOrder.has(vid)) {
        seenSeedOrder.add(vid);
        activeSeeds.push(vid);
      }
    }
    return { quarantinedIds, watchedNonIgnoredIds, recentWatchRows, recentWatchedChannels, activeSeeds };
  }

  function extractChannelRules(channelRules, nowMs) {
    const blockedChannels = new Set();
    const snoozedChannels = new Set();
    const channelWeights = new Map();
    if (!Array.isArray(channelRules)) return { blockedChannels, snoozedChannels, channelWeights };
    for (const rule of channelRules) {
      if (!rule || !rule.channel_id) continue;
      const chId = String(rule.channel_id);
      channelWeights.set(chId, Scoring.sanitizeChannelWeight(rule.weight));
      if (isTruthyFlag(rule.blocked) || isTruthyFlag(rule.muted)) blockedChannels.add(chId);
      const snoozeMs = Scoring.parseUtc(rule.snoozed_until);
      if (snoozeMs !== null && snoozeMs > nowMs) snoozedChannels.add(chId);
    }
    return { blockedChannels, snoozedChannels, channelWeights };
  }

  function filterEligibleVideos(videosById, f) {
    const eligible = new Map();
    for (const [vid, v] of videosById.entries()) {
      if (f.excludeVideoId && vid === f.excludeVideoId) continue;
      if (f.quarantinedIds.has(vid) || f.watchedNonIgnoredIds.has(vid)) continue;
      const chId = String(v.channel_id || "");
      if (chId && (f.blockedChannels.has(chId) || f.snoozedChannels.has(chId))) continue;
      if (f.blockedTopicsLower.length > 0) {
        const titleLower = String(v.title || "").toLowerCase();
        if (f.blockedTopicsLower.some((kw) => titleLower.includes(kw))) continue;
      }
      eligible.set(vid, v);
    }
    return eligible;
  }

  function fitTopicIndex(eligibleVideos, recentWatchRows, videosById, quarantinedIds, activeSeeds, excludeVideoId) {
    const corpusDocs = [];
    const seenIds = new Set();
    for (const [vid, v] of eligibleVideos.entries()) {
      seenIds.add(vid);
      corpusDocs.push([vid, String(v.title || ""), String(v.description || "")]);
    }
    const extraIds = recentWatchRows
      .map((r) => r.videoId)
      .concat(Array.isArray(activeSeeds) ? activeSeeds : [])
      .concat(excludeVideoId ? [excludeVideoId] : []);
    for (const vid of extraIds) {
      if (seenIds.has(vid) || quarantinedIds.has(vid)) continue;
      seenIds.add(vid);
      const vRow = videosById.get(vid);
      corpusDocs.push([vid, vRow ? String(vRow.title || "") : "", vRow ? String(vRow.description || "") : ""]);
    }
    return Topics.TfidfTopicIndex.fit(corpusDocs);
  }

  function indexRelatedEdges(rawEdges) {
    const sortedEdges = Array.isArray(rawEdges) ? rawEdges.slice() : [];
    sortedEdges.sort((a, b) => {
      const sa = String((a && a.seed_video_id) || "");
      const sb = String((b && b.seed_video_id) || "");
      return sa !== sb ? cmpStr(sa, sb) : Number((a && a.position) || 0) - Number((b && b.position) || 0);
    });
    const edgesBySeed = new Map();
    for (const edge of sortedEdges) {
      if (!edge || !edge.seed_video_id || !edge.related_video_id) continue;
      const seedId = String(edge.seed_video_id);
      if (!edgesBySeed.has(seedId)) edgesBySeed.set(seedId, []);
      const pos = Number.isFinite(Number(edge.position)) ? Math.floor(Number(edge.position)) : 0;
      const hop = Number.isFinite(Number(edge.hop)) ? Math.floor(Number(edge.hop)) : 1;
      edgesBySeed.get(seedId).push([String(edge.related_video_id), pos, hop]);
    }
    return edgesBySeed;
  }

  function prepareContext(storeData, opts) {
    const snap = storeData && typeof storeData === "object" ? storeData : {};
    const options = opts && typeof opts === "object" ? opts : {};
    const nowMs =
      options.now !== undefined && options.now !== null
        ? Scoring.parseUtc(options.now) ?? Date.now()
        : Date.now();
    const excludeVideoId = options.excludeVideoId ? String(options.excludeVideoId) : null;
    const topicSimilarityThreshold =
      typeof options.topicSimilarityThreshold === "number" && Number.isFinite(options.topicSimilarityThreshold)
        ? options.topicSimilarityThreshold
        : Topics.DEFAULT_TOPIC_SIMILARITY_THRESHOLD;

    const mix = Scoring.normalizeMixConfig(snap.mix_config);
    const videosById = new Map();
    for (const v of Array.isArray(snap.videos) ? snap.videos : []) {
      if (v && v.video_id) videosById.set(String(v.video_id), v);
    }
    const subscribedChannels = new Map();
    for (const c of Array.isArray(snap.channels) ? snap.channels : []) {
      if (c && c.channel_id && isTruthyFlag(c.subscribed)) subscribedChannels.set(String(c.channel_id), c);
    }

    const watchSignals = extractWatchSignals(snap.watch_events, snap.videos, videosById, nowMs, mix.decay_window_days);
    const { blockedChannels, snoozedChannels, channelWeights } = extractChannelRules(snap.channel_rules, nowMs);
    const blockedTopicsLower = (Array.isArray(snap.blocked_topics) ? snap.blocked_topics : [])
      .map((item) => (typeof item === "string" ? item : item && typeof item.keyword === "string" ? item.keyword : ""))
      .map((kw) => kw.trim().toLowerCase())
      .filter(Boolean);

    const eligibleVideos = filterEligibleVideos(videosById, {
      excludeVideoId,
      quarantinedIds: watchSignals.quarantinedIds,
      watchedNonIgnoredIds: watchSignals.watchedNonIgnoredIds,
      blockedChannels,
      snoozedChannels,
      blockedTopicsLower,
    });
    const topicIndex = fitTopicIndex(
      eligibleVideos,
      watchSignals.recentWatchRows,
      videosById,
      watchSignals.quarantinedIds,
      watchSignals.activeSeeds,
      excludeVideoId
    );
    const recentWatches = watchSignals.recentWatchRows.map((row) => ({
      videoId: row.videoId,
      channelId: row.channelId,
      vector: topicIndex.vectorFor(row.videoId),
      watchedMs: row.watchedMs,
    }));

    const edgesBySeed = indexRelatedEdges(snap.related_edges);

    return {
      nowMs,
      mix,
      topicSimilarityThreshold,
      videosById,
      eligibleVideos,
      topicIndex,
      subscribedChannels,
      quarantinedIds: watchSignals.quarantinedIds,
      recentWatches,
      recentWatchedChannels: watchSignals.recentWatchedChannels,
      activeSeeds: watchSignals.activeSeeds,
      channelWeights,
      edgesBySeed,
    };
  }

  function makeCandidate({ video, bucket, score, decayRes, channelWeight, reason, explanationLabel, seedInfo = null }) {
    return {
      video,
      bucket,
      score,
      decayFactor: decayRes.decayFactor,
      recentMatches: decayRes.recentMatches,
      reason,
      topicDecay: decayRes.topicDecay,
      channelDecay: decayRes.channelDecay,
      channelWeight,
      explanation: Scoring.formatExplanation(explanationLabel, { ...decayRes, channelWeight }),
      seedVideoId: seedInfo ? seedInfo.seedId : null,
      seedTitle: seedInfo ? seedInfo.seedTitle : null,
      hop: seedInfo ? seedInfo.hop : null,
    };
  }

  function scoreRelatedCandidate(ctx, video, params) {
    const vid = String(video.video_id);
    const decayRes = Scoring.computeDecay(video, ctx.topicIndex.vectorFor(vid), ctx.recentWatches, ctx.mix.decay_gamma, ctx.topicSimilarityThreshold);
    const channelWeight = ctx.channelWeights.get(String(video.channel_id || "")) ?? 1.0;
    return makeCandidate({
      video,
      bucket: "neutral_related",
      score: params.baseScore * channelWeight * decayRes.decayFactor,
      decayRes,
      channelWeight,
      reason: params.reason,
      explanationLabel: params.explanationLabel,
      seedInfo: params,
    });
  }

  function roundRobinDedup(perSeedLists) {
    const diversified = [];
    const seenVids = new Set();
    let queues = perSeedLists.map((list) => ({ list, idx: 0 }));
    while (queues.length > 0) {
      const nextRound = [];
      for (const q of queues) {
        while (q.idx < q.list.length) {
          const cand = q.list[q.idx++];
          const vid = String(cand.video.video_id);
          if (seenVids.has(vid)) continue;
          seenVids.add(vid);
          diversified.push(cand);
          break;
        }
        if (q.idx < q.list.length) nextRound.push(q);
      }
      queues = nextRound;
    }
    return diversified;
  }

  function makeDiscoveryBridge(cand, seedTitle) {
    return {
      ...cand,
      bucket: DISCOVERY_BUCKET,
      score: cand.score * BRIDGE_SCORE_BOOST,
      reason: `Cross-topic 2-hop bridge from "${seedTitle}"`,
      explanation: Scoring.formatExplanation(
        `Random Discovery \u00b7 2-hop bridge from "${seedTitle}"`,
        cand
      ),
      hop: 2,
    };
  }

  function* iterHop2Edges(edgesBySeed, hop1Edges) {
    for (const [midId, midPos] of hop1Edges) {
      for (const [rel2Id, pos2] of edgesBySeed.get(midId) || []) {
        yield [rel2Id, midPos + pos2];
      }
    }
  }

  function collectHop1Related(ctx, seedId, seedTitle, hop1Edges) {
    const seedCands = new Map();
    for (const [relId, pos] of hop1Edges) {
      if (relId === seedId || !ctx.eligibleVideos.has(relId)) continue;
      const cand = scoreRelatedCandidate(ctx, ctx.eligibleVideos.get(relId), {
        baseScore: 1.0 / (1.0 + HOP1_POS_DECAY * pos),
        reason: `Related (1-hop) to "${seedTitle}"`,
        explanationLabel: `Related to "${seedTitle}"`,
        seedId,
        seedTitle,
        hop: 1,
      });
      const prev = seedCands.get(relId);
      if (!prev || cand.score > prev.score) seedCands.set(relId, cand);
    }
    return seedCands;
  }

  function collectHop2Related(ctx, seedId, seedTitle, hop1Edges, seedCands, twoHopBridges) {
    for (const [rel2Id, combinedPos] of iterHop2Edges(ctx.edgesBySeed, hop1Edges)) {
      if (rel2Id === seedId || seedCands.has(rel2Id) || !ctx.eligibleVideos.has(rel2Id)) continue;
      const cand = scoreRelatedCandidate(ctx, ctx.eligibleVideos.get(rel2Id), {
        baseScore: (1.0 / (1.0 + HOP1_POS_DECAY * combinedPos)) * HOP2_SCORE_MULT,
        reason: `Related (2-hop) from "${seedTitle}"`,
        explanationLabel: `2-hop related to "${seedTitle}"`,
        seedId,
        seedTitle,
        hop: 2,
      });
      seedCands.set(rel2Id, cand);
      if (cand.recentMatches !== 0) continue;
      const bridge = makeDiscoveryBridge(cand, seedTitle);
      const prevB = twoHopBridges.get(rel2Id);
      if (!prevB || bridge.score > prevB.score) twoHopBridges.set(rel2Id, bridge);
    }
  }

  function buildRelatedPool(ctx, seedIds) {
    const perSeedLists = [];
    const twoHopBridges = new Map();

    for (const seedId of seedIds) {
      const hop1Edges = ctx.edgesBySeed.get(seedId);
      if (!hop1Edges || hop1Edges.length === 0) continue;
      const seedVideo = ctx.videosById.get(seedId);
      const seedTitle = seedVideo && seedVideo.title ? String(seedVideo.title) : seedId;
      const seedCands = collectHop1Related(ctx, seedId, seedTitle, hop1Edges);
      collectHop2Related(ctx, seedId, seedTitle, hop1Edges, seedCands, twoHopBridges);

      if (seedCands.size > 0) {
        perSeedLists.push(
          Array.from(seedCands.values()).sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            if ((a.hop || 9) !== (b.hop || 9)) return (a.hop || 9) - (b.hop || 9);
            return cmpStr(String(a.video.video_id), String(b.video.video_id));
          })
        );
      }
    }
    return { relatedPool: roundRobinDedup(perSeedLists), twoHopBridges };
  }

  function buildSubscriptionPool(ctx) {
    const cands = [];
    for (const [vid, v] of ctx.eligibleVideos.entries()) {
      const chId = String(v.channel_id || "");
      if (!chId || !ctx.subscribedChannels.has(chId)) continue;
      const decayRes = Scoring.computeDecay(v, ctx.topicIndex.vectorFor(vid), ctx.recentWatches, ctx.mix.decay_gamma, ctx.topicSimilarityThreshold);
      const chW = ctx.channelWeights.get(chId) ?? 1.0;
      const subRow = ctx.subscribedChannels.get(chId);
      const chName = String(v.channel_title || (subRow && subRow.title) || chId);
      cands.push(
        makeCandidate({
          video: v,
          bucket: "subscription",
          score: Scoring.recencyScore(v, ctx.nowMs) * chW * decayRes.decayFactor,
          decayRes,
          channelWeight: chW,
          reason: `Recent upload from subscribed channel ${chName}`,
          explanationLabel: `Subscription from ${chName}`,
        })
      );
    }
    return cands.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const pa = String(a.video.published_at || "");
      const pb = String(b.video.published_at || "");
      return pa !== pb ? cmpStr(pa, pb) : cmpStr(String(a.video.video_id), String(b.video.video_id));
    });
  }

  function buildDiscoveryPool(ctx, twoHopBridges) {
    const cands = [];
    let hasUnsubscribed = false;
    for (const [vid, v] of ctx.eligibleVideos.entries()) {
      const chId = String(v.channel_id || "");
      const isSub = Boolean(chId && ctx.subscribedChannels.has(chId));
      if (!isSub) hasUnsubscribed = true;
      if (twoHopBridges.has(vid)) {
        const bridge = Object.assign({}, twoHopBridges.get(vid), { discoveryTier: isSub ? 2 : 0 });
        cands.push(bridge);
        continue;
      }
      const decayRes = Scoring.computeDecay(v, ctx.topicIndex.vectorFor(vid), ctx.recentWatches, ctx.mix.decay_gamma, ctx.topicSimilarityThreshold);
      const chW = ctx.channelWeights.get(chId) ?? 1.0;
      const ts = Scoring.parseUtc(v.published_at) ?? Scoring.parseUtc(v.first_seen_at);
      const ageDays = ts !== null ? Math.max(0.0, (ctx.nowMs - ts) / MS_PER_DAY) : DEFAULT_AGE_DAYS;

      let score;
      let reason;
      let explanationLabel;
      let discoveryTier;
      if (!isSub && decayRes.recentMatches === 0) {
        const wildcardMult = v.source_bucket === DISCOVERY_BUCKET ? 1.25 : 1.0;
        score = (2.0 + Math.min(ageDays, UNSEEN_AGE_CAP_DAYS) / UNSEEN_AGE_DIVISOR) * wildcardMult * chW * decayRes.decayFactor;
        reason = "Discovery pick outside your subscriptions";
        explanationLabel = "Random Discovery";
        discoveryTier = 0;
      } else if (!isSub) {
        score = (UNSEEN_AGE_BASE + Math.min(ageDays, UNSEEN_AGE_CAP_DAYS) / UNSEEN_AGE_DIVISOR) * chW * decayRes.decayFactor;
        reason = "Discovery pick from an unsubscribed channel";
        explanationLabel = "Random Discovery";
        discoveryTier = 1;
      } else if (!ctx.recentWatchedChannels.has(chId) && decayRes.recentMatches === 0) {
        const boost = 1.0 + Math.min(ageDays, DORMANT_AGE_CAP_DAYS) / DORMANT_AGE_CAP_DAYS;
        score = DORMANT_BASE_SCORE * 0.55 * boost * chW * decayRes.decayFactor;
        const subRow = ctx.subscribedChannels.get(chId);
        const chName = String(v.channel_title || (subRow && subRow.title) || chId);
        reason = `Rediscovered from subscribed channel ${chName} (not watched lately)`;
        explanationLabel = `Random Discovery \u00b7 rediscovered from ${chName}`;
        discoveryTier = 2;
      } else {
        score = FALLBACK_DISCOVERY_MULT * chW * decayRes.decayFactor;
        reason = "Catalog discovery pick";
        explanationLabel = "Random Discovery";
        discoveryTier = 3;
      }
      const cand = makeCandidate({ video: v, bucket: DISCOVERY_BUCKET, score, decayRes, channelWeight: chW, reason, explanationLabel });
      cand.discoveryTier = discoveryTier;
      cands.push(cand);
    }
    const filtered =
      ctx.mix.subscription_pct === 0 && hasUnsubscribed
        ? cands.filter((c) => c.discoveryTier < 2)
        : cands;
    return filtered.sort((a, b) => {
      if ((a.discoveryTier ?? 0) !== (b.discoveryTier ?? 0)) return (a.discoveryTier ?? 0) - (b.discoveryTier ?? 0);
      const ma = a.recentMatches > 0 ? 1 : 0;
      const mb = b.recentMatches > 0 ? 1 : 0;
      if (ma !== mb) return ma - mb;
      if (b.score !== a.score) return b.score - a.score;
      return cmpStr(String(a.video.video_id), String(b.video.video_id));
    });
  }

  const exported = {
    normalizeMixConfig: Scoring.normalizeMixConfig,
    prepareContext,
    buildSubscriptionPool,
    buildRelatedPool,
    buildDiscoveryPool,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  if (root && typeof root === "object") root.YtDebloatEnginePools = exported;
})(typeof globalThis !== "undefined" ? globalThis : self);
