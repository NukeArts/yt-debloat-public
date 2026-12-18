"use strict";

if (typeof require === "function") {
  if (typeof globalThis.YtDebloatDomain === "undefined") globalThis.YtDebloatDomain = require("../domain_shared.js");
  if (typeof globalThis.YtDebloatEngineStore === "undefined") globalThis.YtDebloatEngineStore = require("./store.js");
  if (typeof globalThis.YtDebloatEngineRulesStore === "undefined") globalThis.YtDebloatEngineRulesStore = require("./rules_store.js");
  if (typeof globalThis.YtDebloatEngineSources === "undefined") globalThis.YtDebloatEngineSources = require("./sources.js");
  if (typeof globalThis.YtDebloatEngineLiveRelated === "undefined") globalThis.YtDebloatEngineLiveRelated = require("./live_related.js");
  if (typeof globalThis.YtDebloatEngineCategories === "undefined") globalThis.YtDebloatEngineCategories = require("./categories.js");
  if (typeof globalThis.YtDebloatEngineRanker === "undefined") globalThis.YtDebloatEngineRanker = require("./ranker.js");
}

(function initYtDebloatEngineRouter(root) {
  const { YtDebloatDomain: Domain, YtDebloatEngineStore: StoreMod, YtDebloatEngineRulesStore: RulesMod } = root;
  const { YtDebloatEngineSources: SourcesMod, YtDebloatEngineLiveRelated: LiveRelatedMod, YtDebloatEngineCategories: CategoriesMod, YtDebloatEngineRanker: RankerMod } = root;

  const ALLOWED_METHODS = new Set(["GET", "POST", "PATCH", "PUT", "DELETE"]);
  const QUARANTINED_KEY = "quarantined_video_ids";
  const SNOOZES_KEY = "channel_snoozes";
  const LIKED_KEY = "liked_video_ids";
  const MAX_IMPORT_CHANNELS = 2000;
  const MAX_IMPORT_LIKED = 200;

  function safeDecodeURIComponent(raw) {
    try { return { ok: true, value: decodeURIComponent(raw) }; } catch (_err) { return { ok: false, value: "" }; }
  }
  function toSnoozeMap(raw) {
    const out = Object.create(null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
      const chId = StoreMod.sanitizeChannelId(k);
      if (chId && typeof v === "string" && v) out[chId] = v;
    }
    return out;
  }
  let singletonStore = null, singletonRules = null;
  function getDefaultStore() { return singletonStore || (singletonStore = StoreMod.createStore()); }
  function getDefaultRulesStore(store) {
    if (store === singletonStore && singletonRules) return singletonRules;
    const rules = RulesMod.createRulesStore(store);
    if (store === singletonStore) singletonRules = rules;
    return rules;
  }
  const okRes = (data, status = 200) => ({
    ok: true, status, data, error: null, offline: false, unauthorized: false, backendUrl: null, mode: "standalone",
  });
  const errRes = (status, error, extra) => Object.assign(
    { ok: false, status, data: null, error: String(error || "Request failed."), offline: false, unauthorized: false, backendUrl: null, mode: "standalone" },
    extra || {}
  );

  function parseJsonBody(rawBody) {
    if (rawBody === undefined || rawBody === null || rawBody === "") return { ok: true, value: {} };
    if (typeof rawBody === "string") {
      try { const p = JSON.parse(rawBody); return { ok: true, value: p && typeof p === "object" ? p : {} }; }
      catch (_err) { return { ok: false, error: "Invalid JSON request body." }; }
    }
    return typeof rawBody === "object" ? { ok: true, value: rawBody } : { ok: false, error: "Unsupported request body type." };
  }

  function extractVideoIdFromInput(raw) {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        const host = (parsed.hostname || "").toLowerCase();
        if (host === "youtu.be") return Domain.sanitizeVideoId(parsed.pathname.replace(/^\/+/, "").split("/")[0]);
        if (host.endsWith("youtube.com")) {
          const v = parsed.searchParams.get("v");
          if (v) return Domain.sanitizeVideoId(v);
          const parts = parsed.pathname.split("/").filter(Boolean);
          if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts[1]) return Domain.sanitizeVideoId(parts[1]);
        }
      } catch (_err) { return null; }
      return null;
    }
    return Domain.sanitizeVideoId(trimmed);
  }
  function resolveExtensionVersion() {
    try {
      const m = typeof chrome !== "undefined" && chrome.runtime?.getManifest?.();
      if (m && typeof m.version === "string" && m.version.trim()) return m.version.trim();
    } catch (_err) { /* ignore */ }
    return "0.2.15";
  }

  async function buildRankerSnapshot(store, rulesStore) {
    const [channels, videos, signals, rules, seeds, mixConfig, quarantinedRaw, snoozesRaw] = await Promise.all([
      store.listChannels(), store.listVideos(), store.listWatchSignals(),
      rulesStore.listChannelRules(), rulesStore.listExplicitSeeds(), rulesStore.getMixConfig(),
      store.getSetting(QUARANTINED_KEY, []), store.getSetting(SNOOZES_KEY, {}),
    ]);
    const chMap = new Map(channels.filter((c) => c && c.channel_id).map((c) => [c.channel_id, c]));
    const enrichedVideos = videos.map((v) => Object.assign({}, v, {
      channel_title: v.channel_title || chMap.get(v.channel_id)?.title || "",
      source: v.source || (v.source_bucket === "seeds" ? "seed" : v.source_bucket || "rss"),
    }));
    const watchEvents = signals.slice();
    for (const vid of Array.isArray(quarantinedRaw) ? quarantinedRaw : []) {
      if (typeof vid === "string" && vid) watchEvents.push({ video_id: vid, ignored: true, watched_at: null });
    }
    const snoozes = toSnoozeMap(snoozesRaw);
    const rankerRules = rules.map((r) => ({
      channel_id: r.channel_id, weight: r.weight,
      muted: r.action === "mute", blocked: r.action === "mute",
      snoozed_until: Object.prototype.hasOwnProperty.call(snoozes, r.channel_id) ? snoozes[r.channel_id] : null,
    }));
    const ruleIds = new Set(rankerRules.map((r) => r.channel_id));
    for (const [chId, until] of Object.entries(snoozes)) {
      if (!ruleIds.has(chId) && until) {
        rankerRules.push({ channel_id: chId, weight: 1.0, muted: false, blocked: false, snoozed_until: until });
      }
    }
    return {
      channels, videos: enrichedVideos, watch_events: watchEvents,
      channel_rules: rankerRules, explicit_seed_ids: seeds.map((s) => s.video_id), mix_config: mixConfig,
    };
  }

  async function handleHealth(store, rulesStore) {
    const [channels, stats, rules, seeds, lastRefreshAt, quarantinedRaw, likedRaw] = await Promise.all([
      store.listChannels({ subscribedOnly: true }), store.getStats(), rulesStore.listChannelRules(),
      rulesStore.listExplicitSeeds(), rulesStore.getLastRefreshAt(), store.getSetting(QUARANTINED_KEY, []), store.getSetting(LIKED_KEY, []),
    ]);
    return okRes({
      status: "ok", mode: "standalone", version: resolveExtensionVersion(), subscribed_channels: channels.length,
      channels: stats.channels || 0, videos: stats.videos || 0, related_edges: 0,
      quarantined: Array.isArray(quarantinedRaw) ? quarantinedRaw.length : 0, blocked_channels: rules.filter((r) => r.action === "mute").length,
      blocked_topics: 0, watch_signals: stats.watch_signals || 0, explicit_seeds: seeds.length,
      liked_seeds: Array.isArray(likedRaw) ? likedRaw.length : 0, last_refresh_at: lastRefreshAt,
    });
  }

  function parseFeedParams(url, defaultLimit) {
    const rawLimit = Number(url.searchParams.get("limit"));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.floor(rawLimit)) : defaultLimit;
    const sp = (url.searchParams.get("shuffle") || "").toLowerCase();
    const seedParam = url.searchParams.get("seed");
    const seed = seedParam !== null && seedParam !== "" && Number.isFinite(Number(seedParam)) ? Math.floor(Number(seedParam)) : undefined;
    const excludeRaw = url.searchParams.get("exclude") || url.searchParams.get("exclude_video_ids") || "";
    const excludeVideoIds = excludeRaw ? excludeRaw.split(",").map((s) => s.trim()).filter(Boolean) : [];
    return { limit, shuffle: sp === "1" || sp === "true", seed, excludeVideoIds };
  }

  async function handleFeedHome(url, store, rulesStore, ranker, opts) {
    const fp = parseFeedParams(url, 24);
    let bucket = null;
    try { bucket = ranker.normalizeBucket(url.searchParams.get("bucket")); } catch (_e) { return errRes(422, "Invalid bucket."); }
    const snapshot = await buildRankerSnapshot(store, rulesStore);
    const feed = ranker.buildHomeFeed(snapshot, Object.assign({ bucket, now: opts.now }, fp));
    const subscribedChannels = snapshot.channels.filter((c) => c && Boolean(c.subscribed)).length;
    return okRes(Object.assign({ subscribed_channels: subscribedChannels }, feed));
  }

  async function handleFeedRelated(url, store, rulesStore, ranker, liveRel, opts) {
    const videoId = Domain.sanitizeVideoId(url.searchParams.get("video_id") || "");
    if (!videoId) return errRes(400, "Missing or invalid video_id query parameter.");
    const fp = parseFeedParams(url, 15);
    let bucket = null;
    try { bucket = ranker.normalizeBucket(url.searchParams.get("bucket")); } catch (_e) { return errRes(422, "Invalid bucket."); }
    const rp = liveRel ? liveRel.parseRelatedRouteParams(url) : { live: false, title: "", channelTitle: "" };
    const nowMs = typeof opts.now === "number" ? opts.now : Date.now();
    if (rp.live && liveRel) await liveRel.resolveLiveRelated(videoId, rp, opts);
    const cached = liveRel ? liveRel.getCachedLiveRelated(videoId, nowMs) : null;
    const baseSnap = await buildRankerSnapshot(store, rulesStore);
    const snapshot = liveRel && cached ? liveRel.mergeLiveRelatedIntoSnapshot(baseSnap, videoId, cached.videos, rp) : baseSnap;
    return okRes(ranker.buildRelatedFeed(snapshot, videoId, Object.assign({ bucket, now: opts.now }, fp)));
  }

  async function handleFeedRelatedLive(method, url, body, liveRel, opts) {
    if (method !== "POST" && method !== "GET") return errRes(405, `Method ${method} not allowed.`);
    const videoId = Domain.sanitizeVideoId((method === "POST" ? body.video_id : url.searchParams.get("video_id")) || "");
    if (!videoId) return errRes(400, "Missing or invalid video_id.");
    const meta = method === "POST"
      ? { title: body.title || "", channelTitle: body.channel_title || "", query: body.query || "" }
      : { title: url.searchParams.get("title") || "", channelTitle: url.searchParams.get("channel_title") || "", query: url.searchParams.get("query") || "" };
    const res = liveRel ? await liveRel.resolveLiveRelated(videoId, meta, opts) : { ok: false, cached: false, videos: [], query: "", error: "Unavailable" };
    return okRes({ video_id: videoId, ok: res.ok, cached: res.cached, count: res.videos.length, query: res.query, videos: res.videos, error: res.error });
  }

  async function handleWatchSignals(method, url, body, store) {
    if (method === "GET") {
      const rawLimit = Number(url.searchParams.get("limit"));
      const items = await store.listWatchSignals({
        videoId: url.searchParams.get("video_id") || undefined,
        channelId: url.searchParams.get("channel_id") || undefined,
        limit: Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(500, Math.floor(rawLimit)) : undefined,
      });
      return okRes({ items, count: items.length });
    }
    if (method !== "POST") return errRes(405, `Method ${method} not allowed.`);
    const videoId = Domain.sanitizeVideoId(body.video_id);
    if (!videoId) return errRes(422, "Invalid or missing video_id.");
    const existingVid = await store.getVideo(videoId);
    const resolvedChannelId = StoreMod.sanitizeChannelId(body.channel_id) || (existingVid ? existingVid.channel_id : null);
    const cleanTitle = typeof body.title === "string" ? body.title.trim() : "";
    const cleanChTitle = typeof body.channel_title === "string" ? body.channel_title.trim() : "";
    if ((!existingVid && (cleanTitle || resolvedChannelId)) || (existingVid && ((cleanTitle && existingVid.title === videoId) || (resolvedChannelId && !existingVid.channel_id)))) {
      await store.upsertVideo({
        video_id: videoId, channel_id: resolvedChannelId,
        channel_title: cleanChTitle || (existingVid ? existingVid.channel_title : ""),
        title: cleanTitle || (existingVid ? existingVid.title : videoId),
        source_bucket: existingVid ? existingVid.source_bucket : "neutral_related",
      });
    }
    if (body.ignored === true) {
      const existing = await store.getSetting(QUARANTINED_KEY, []);
      const set = new Set(Array.isArray(existing) ? existing : []);
      set.add(videoId);
      await store.setSetting(QUARANTINED_KEY, Array.from(set));
      return okRes({ ok: true, video_id: videoId, ignored: true, quarantined: true });
    }
    const signal = await store.recordWatchSignal({
      video_id: videoId, channel_id: resolvedChannelId, watched_seconds: Number(body.watched_seconds || 0),
      completion_ratio: Number(body.completion_ratio || 0), watched_at: body.watched_at || undefined,
    });
    return okRes({ ok: true, signal });
  }
  async function handleQuarantine(method, pathname, store) {
    const rawList = await store.getSetting(QUARANTINED_KEY, []);
    const list = Array.isArray(rawList) ? rawList.map((id) => Domain.sanitizeVideoId(id)).filter(Boolean) : [];
    if (pathname === "/api/quarantine") {
      if (method === "GET") {
        const byId = new Map((await store.listVideos()).map((v) => [v.video_id, v]));
        const items = list.slice().reverse().map((id) => {
          const v = byId.get(id);
          return { video_id: id, title: (v && v.title) || id, channel_id: (v && v.channel_id) || null, channel_title: (v && v.channel_title) || "" };
        });
        return okRes({ items, count: items.length });
      }
      if (method === "DELETE") { await store.setSetting(QUARANTINED_KEY, []); return okRes({ ok: true, cleared: list.length }); }
      return errRes(405, `Method ${method} not allowed.`);
    }
    if (method !== "DELETE") return errRes(405, `Method ${method} not allowed.`);
    const decoded = safeDecodeURIComponent(pathname.slice("/api/quarantine/".length));
    if (!decoded.ok) return errRes(400, "Malformed video_id encoding.");
    const videoId = Domain.sanitizeVideoId(decoded.value);
    if (!videoId) return errRes(400, "Invalid video_id.");
    const next = list.filter((id) => id !== videoId);
    await store.setSetting(QUARANTINED_KEY, next);
    return okRes({ ok: true, video_id: videoId, removed: next.length < list.length });
  }
  async function handleSubscriptionsImport(body, store) {
    if (!Array.isArray(body.channels)) return errRes(422, "Expected body.channels array.");
    if (body.channels.length > MAX_IMPORT_CHANNELS) return errRes(422, `Too many channels (${body.channels.length}); max ${MAX_IMPORT_CHANNELS}.`);
    let imported = 0, updated = 0;
    for (const item of body.channels) {
      const channelId = item && typeof item === "object" ? StoreMod.sanitizeChannelId(item.channel_id) : null;
      if (!channelId) continue;
      const prev = await store.getChannel(channelId);
      await store.upsertChannel({ channel_id: channelId, title: item.title || "", handle: item.handle || "", subscribed: true, source: item.source || "extension_sync" });
      if (prev) updated += 1; else imported += 1;
    }
    const total = (await store.listChannels({ subscribedOnly: true })).length;
    return okRes({ ok: true, imported, updated, channels_added: imported, channels_updated: updated, total_subscribed: total });
  }

  async function handleLikedImport(body, store, rulesStore) {
    if (!Array.isArray(body.videos)) return errRes(422, "Expected body.videos array.");
    if (body.videos.length > MAX_IMPORT_LIKED) return errRes(422, `Too many liked videos (${body.videos.length}); max ${MAX_IMPORT_LIKED}.`);
    const mix = await rulesStore.getMixConfig();
    const existing = await store.getSetting(LIKED_KEY, []);
    const likedSet = new Set(Array.isArray(existing) ? existing : []);
    let imported = 0, added = 0;
    for (const item of body.videos) {
      const videoId = item && typeof item === "object" ? Domain.sanitizeVideoId(item.video_id) : null;
      if (!videoId) continue;
      imported += 1;
      if (!likedSet.has(videoId)) { likedSet.add(videoId); added += 1; }
      await store.upsertVideo({
        video_id: videoId, channel_id: item.channel_id || null, title: item.title || videoId,
        published_at: item.published_at || null, thumbnail_url: item.thumbnail_url || null,
        source_bucket: mix.use_liked_as_seeds ? "seeds" : "neutral_related",
      }, { defaultThumbnail: true });
      if (mix.use_liked_as_seeds) await rulesStore.addExplicitSeed({ video_id: videoId, title: item.title || "", channel_id: item.channel_id || null });
    }
    await store.setSetting(LIKED_KEY, Array.from(likedSet));
    return okRes({ ok: true, imported, added, total_liked: likedSet.size });
  }

  async function handleCardSeed(body, store, rulesStore) {
    const videoId = Domain.sanitizeVideoId(body.video_id);
    if (!videoId) return errRes(422, "Invalid or missing video_id.");
    if (body.seeded === false) { await rulesStore.removeExplicitSeed(videoId); return okRes({ ok: true, video_id: videoId, seeded: false }); }
    const seed = await rulesStore.addExplicitSeed({ video_id: videoId, title: typeof body.title === "string" ? body.title : "", channel_id: body.channel_id || null });
    await store.upsertVideo({ video_id: videoId, channel_id: seed.channel_id, title: seed.title || videoId, source_bucket: "seeds" }, { defaultThumbnail: true });
    let mix = await rulesStore.getMixConfig();
    let autoBumped = false;
    if (mix.seeds_pct === 0) {
      const s = Math.round(mix.subscription_pct * 0.8), r = Math.round(mix.related_pct * 0.8);
      mix = await rulesStore.updateMixConfig({ subscription_pct: s, related_pct: r, serendipity_pct: Math.max(0, 80 - s - r), seeds_pct: 20 });
      autoBumped = true;
    }
    return okRes({ ok: true, video_id: videoId, seeded: true, seed, seeds_pct: mix.seeds_pct, auto_bumped: autoBumped });
  }

  async function handleSeeds(method, pathname, body, store, rulesStore) {
    if (method === "GET") { const items = await rulesStore.listExplicitSeeds(); return okRes({ items, count: items.length }); }
    if (method === "POST") {
      const videoId = extractVideoIdFromInput(body.video_id || body.url || "");
      if (!videoId) return errRes(422, "Enter a valid YouTube video ID or URL.");
      const seed = await rulesStore.addExplicitSeed({ video_id: videoId, title: typeof body.title === "string" ? body.title : "", channel_id: body.channel_id || null });
      await store.upsertVideo({ video_id: videoId, channel_id: seed.channel_id, title: seed.title || videoId, source_bucket: "seeds" }, { defaultThumbnail: true });
      return okRes({ ok: true, seed }, 201);
    }
    if (method === "DELETE") {
      let tail = body.video_id || "";
      if (pathname.length > "/api/seeds/".length) {
        const decoded = safeDecodeURIComponent(pathname.slice("/api/seeds/".length));
        if (!decoded.ok) return errRes(400, "Malformed video_id encoding.");
        tail = decoded.value;
      }
      const videoId = extractVideoIdFromInput(tail);
      if (!videoId) return errRes(400, "Invalid video_id.");
      await rulesStore.removeExplicitSeed(videoId);
      return okRes({ ok: true, video_id: videoId });
    }
    return errRes(405, `Method ${method} not allowed.`);
  }

  async function clearChannelSnooze(store, channelId) {
    const snoozes = toSnoozeMap(await store.getSetting(SNOOZES_KEY, {}));
    if (Object.prototype.hasOwnProperty.call(snoozes, channelId)) {
      delete snoozes[channelId];
      await store.setSetting(SNOOZES_KEY, snoozes);
    }
  }

  async function handleChannels(url, store, rulesStore) {
    const subscribedOnly = url.searchParams.get("subscribed_only") === "1" || url.searchParams.get("subscribed_only") === "true";
    const [channels, rules, snoozesRaw] = await Promise.all([
      store.listChannels({ subscribedOnly }), rulesStore.listChannelRules(), store.getSetting(SNOOZES_KEY, {}),
    ]);
    const snoozes = toSnoozeMap(snoozesRaw);
    const nowMs = Date.now();
    const ruleMap = new Map(rules.map((r) => [r.channel_id, r]));
    const seen = new Set();
    const activeSnoozeFor = (cid) => (Object.prototype.hasOwnProperty.call(snoozes, cid) && Date.parse(snoozes[cid]) > nowMs ? snoozes[cid] : null);
    const items = channels.map((ch) => {
      seen.add(ch.channel_id);
      const rule = ruleMap.get(ch.channel_id);
      return Object.assign({}, ch, { rule_action: rule ? rule.action : "normal", weight: rule ? rule.weight : 1.0, snoozed_until: activeSnoozeFor(ch.channel_id) });
    });
    if (!subscribedOnly) {
      const extraIds = new Set();
      for (const r of rules) if (!seen.has(r.channel_id)) extraIds.add(r.channel_id);
      for (const cid of Object.keys(snoozes)) if (!seen.has(cid) && activeSnoozeFor(cid)) extraIds.add(cid);
      if (extraIds.size > 0) {
        const titleByCid = new Map();
        for (const v of await store.listVideos()) {
          if (v && v.channel_id && v.channel_title && extraIds.has(v.channel_id) && !titleByCid.has(v.channel_id)) titleByCid.set(v.channel_id, v.channel_title);
        }
        for (const cid of Array.from(extraIds).sort()) {
          const rule = ruleMap.get(cid);
          items.push({ channel_id: cid, title: titleByCid.get(cid) || cid, handle: "", subscribed: false, source: "rule", rule_action: rule ? rule.action : "normal", weight: rule ? rule.weight : 1.0, snoozed_until: activeSnoozeFor(cid) });
        }
      }
    }
    return okRes({ items, count: items.length });
  }

  async function handleRules(method, pathname, body, store, rulesStore) {
    if (method === "GET") {
      const items = await rulesStore.listChannelRules();
      return okRes({ items, count: items.length });
    }
    if (method === "DELETE") {
      let rawId = body.channel_id || "";
      if (pathname.startsWith("/api/rules/")) {
        const decoded = safeDecodeURIComponent(pathname.slice("/api/rules/".length));
        if (!decoded.ok) return errRes(400, "Malformed channel_id encoding.");
        rawId = decoded.value;
      }
      const channelId = StoreMod.sanitizeChannelId(rawId);
      if (!channelId) return errRes(400, "Invalid channel_id.");
      await rulesStore.deleteChannelRule(channelId);
      await clearChannelSnooze(store, channelId);
      return okRes({ ok: true, channel_id: channelId });
    }
    if (method === "POST" || method === "PATCH" || method === "PUT") {
      const channelId = StoreMod.sanitizeChannelId(body.channel_id);
      if (!channelId) return errRes(422, "Invalid or missing channel_id.");
      const rawAction = typeof body.action === "string" ? body.action.trim().toLowerCase() : "normal";
      if (rawAction === "clear") {
        await rulesStore.deleteChannelRule(channelId);
        await clearChannelSnooze(store, channelId);
        return okRes({ ok: true, channel_id: channelId, action: "normal", weight: 1.0 });
      }
      if (rawAction === "snooze") {
        const days = Math.max(1, Math.min(365, Math.floor(Number(body.snooze_days) || 30)));
        const until = new Date(Date.now() + days * 86400000).toISOString();
        const snoozes = toSnoozeMap(await store.getSetting(SNOOZES_KEY, {}));
        snoozes[channelId] = until;
        await store.setSetting(SNOOZES_KEY, snoozes);
        const existingRule = await store.getChannelRule(channelId);
        return okRes({ ok: true, channel_id: channelId, action: "snooze", weight: existingRule ? existingRule.weight : 1.0, snoozed_until: until });
      }
      const mapped = rawAction === "block" ? "mute" : rawAction === "weight"
        ? (Number(body.weight) > 1.0 ? "boost" : Number(body.weight) < 1.0 ? "quarantine" : "normal")
        : rawAction;
      try {
        if (mapped === "normal") await clearChannelSnooze(store, channelId);
        return okRes(Object.assign({ ok: true }, await rulesStore.setChannelRule(channelId, { action: mapped, weight: body.weight })));
      } catch (err) {
        return errRes(422, err.message);
      }
    }
    return errRes(405, `Method ${method} not allowed.`);
  }

  async function handleMixConfig(method, body, rulesStore) {
    if (method === "GET") return okRes(await rulesStore.getMixConfig());
    if (method === "PATCH" || method === "POST" || method === "PUT") {
      try { return okRes(body.reset === true ? await rulesStore.resetMixConfig() : await rulesStore.updateMixConfig(body)); }
      catch (err) { return errRes(422, err.message); }
    }
    return errRes(405, `Method ${method} not allowed.`);
  }
  async function handleRefresh(body, store, rulesStore, sources, opts) {
    const rawMax = Number(body.max_channels);
    const maxChannels = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : undefined;
    const res = await sources.refreshCatalog(store, {
      fetchImpl: opts.fetchImpl, skipShorts: body.skipShorts !== false, timeoutMs: body.timeoutMs,
      forceAll: body.forceAll === true, maxChannels, now: opts.now,
    });
    let lastRefreshAt = await rulesStore.getLastRefreshAt();
    if (res.ok || res.addedOrUpdated > 0) {
      const ts = typeof opts.now === "number" ? new Date(opts.now) : new Date();
      lastRefreshAt = await rulesStore.setLastRefreshAt(ts.toISOString().replace(/\.\d{3}Z$/, "Z"));
    }
    if (res.remainingChannels > 0 && root.YtDebloatCatalogAlarm && typeof root.YtDebloatCatalogAlarm.scheduleCatchupIfNeeded === "function" && root.chrome?.alarms) {
      await root.YtDebloatCatalogAlarm.scheduleCatchupIfNeeded(root.chrome, res);
    }
    const partial = Boolean(res.rateLimited || res.failedChannels > 0 || res.failedDiscovery > 0);
    if (!res.ok) return errRes(502, res.error || "Catalog refresh failed.", { data: Object.assign({ partial, last_refresh_at: lastRefreshAt }, res) });
    return okRes(Object.assign({ partial, last_refresh_at: lastRefreshAt }, res));
  }

  async function handleBackup(method, pathname, body, rulesStore) {
    if (pathname === "/api/backup/export" && method === "GET") return okRes(await rulesStore.exportBackup());
      if (pathname === "/api/backup/import" && method === "POST") {
        try {
          const payload = body.json !== undefined ? body.json : body.data !== undefined ? body.data : body;
          const mode = body.mode === undefined ? "replace" : body.mode;
          if (mode !== "replace" && mode !== "merge") return errRes(422, `Invalid import mode "${String(mode)}". Expected "replace" or "merge".`);
          return okRes(await rulesStore.importBackup(payload, { mode }));
        } catch (err) { return errRes(422, err.message); }
      }
    return errRes(404, `Unknown backup route: ${pathname}`);
  }

  async function handleStandaloneApiRequest(method, path, body, deps) {
    const runtimeDeps = deps || {};
    const upperMethod = typeof method === "string" ? method.trim().toUpperCase() : "";
    if (!ALLOWED_METHODS.has(upperMethod)) return errRes(405, `Unsupported HTTP method: ${String(method)}`);
    if (typeof path !== "string" || !path.startsWith("/api/") || path.startsWith("//") || path.includes("..")) return errRes(400, "Invalid API path.");
    let url;
    try {
      url = new URL(path, "http://standalone.local");
      if (url.origin !== "http://standalone.local" || !url.pathname.startsWith("/api/")) return errRes(400, "Invalid API path.");
    } catch (_err) { return errRes(400, "Malformed API path."); }
    const parsedBody = parseJsonBody(body);
    if (!parsedBody.ok) return errRes(400, parsedBody.error);
    const payload = parsedBody.value;
    const store = runtimeDeps.store || getDefaultStore();
    const rulesStore = runtimeDeps.rulesStore || getDefaultRulesStore(store);
    const sources = runtimeDeps.sources || SourcesMod;
    const liveRel = runtimeDeps.liveRelated || LiveRelatedMod;
    const categoriesMod = runtimeDeps.categories || CategoriesMod;
    const ranker = runtimeDeps.ranker || RankerMod;
    const opts = { fetchImpl: runtimeDeps.fetch || runtimeDeps.fetchImpl, now: runtimeDeps.now, categoryCache: runtimeDeps.categoryCache };
    const pathname = url.pathname.replace(/\/+$/, "");
    try {
      if (pathname === "/api/health" && upperMethod === "GET") return await handleHealth(store, rulesStore);
      if (pathname === "/api/feed/home" && upperMethod === "GET") return await handleFeedHome(url, store, rulesStore, ranker, opts);
      if ((pathname === "/api/feed/related" || pathname === "/api/feed/next") && upperMethod === "GET") return await handleFeedRelated(url, store, rulesStore, ranker, liveRel, opts);
      if (pathname === "/api/feed/related/live") return await handleFeedRelatedLive(upperMethod, url, payload, liveRel, opts);
      if (pathname === "/api/watch-signals" || pathname === "/api/events/watch") return await handleWatchSignals(upperMethod, url, payload, store);
      if (pathname === "/api/quarantine" || pathname.startsWith("/api/quarantine/")) return await handleQuarantine(upperMethod, pathname, store);
      if (pathname === "/api/subscriptions/import" && upperMethod === "POST") return await handleSubscriptionsImport(payload, store);
      if (pathname === "/api/liked/import" && upperMethod === "POST") return await handleLikedImport(payload, store, rulesStore);
      if (pathname === "/api/card/seed" && upperMethod === "POST") return await handleCardSeed(payload, store, rulesStore);
      if (pathname === "/api/seeds" || pathname.startsWith("/api/seeds/")) return await handleSeeds(upperMethod, pathname, payload, store, rulesStore);
      if (pathname === "/api/channels" && upperMethod === "GET") return await handleChannels(url, store, rulesStore);
      if (pathname === "/api/rules" || pathname === "/api/rules/channel" || pathname.startsWith("/api/rules/")) return await handleRules(upperMethod, pathname, payload, store, rulesStore);
      if (pathname === "/api/mix-config") return await handleMixConfig(upperMethod, payload, rulesStore);
      if ((pathname === "/api/refresh" || pathname === "/api/sync") && upperMethod === "POST") return await handleRefresh(payload, store, rulesStore, sources, opts);
      if (pathname === "/api/categories" || pathname.startsWith("/api/categories/")) return await categoriesMod.handleCategoriesRoute({ method: upperMethod, pathname, url, body: payload, store, opts, okRes, errRes });
      if (pathname.startsWith("/api/backup/")) return await handleBackup(upperMethod, pathname, payload, rulesStore);
      return errRes(404, `Unknown standalone API route: ${upperMethod} ${pathname}`);
    } catch (err) { return errRes(500, (err && err.message) || "Unexpected standalone engine error."); }
  }

  const exported = Object.freeze({ handleStandaloneApiRequest, getDefaultStore, extractVideoIdFromInput, clearLiveRelatedCache: () => LiveRelatedMod && LiveRelatedMod.clearLiveRelatedCache() });
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  if (root && typeof root === "object") root.YtDebloatEngineRouter = exported;
})(typeof globalThis !== "undefined" ? globalThis : self);
