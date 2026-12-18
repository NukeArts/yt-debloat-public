"use strict";

(function initLiveRelated(root) {
  const domain = root.YtDebloatDomain || (typeof require === "function" ? require("../domain_shared.js") : null);
  const rss = root.YtDebloatEngineRss || (typeof require === "function" ? require("./rss_parser.js") : null);
  const sources = root.YtDebloatEngineSources || (typeof require === "function" ? require("./sources.js") : null);

  const CACHE_MAX = 50;
  const CACHE_TTL_MS = 15 * 60 * 1000;

  const cache = new Map();
  const inFlight = new Map();

  function cleanChannelForSearch(channelTitle) {
    if (typeof channelTitle !== "string") return "";
    return rss.cleanText(channelTitle.replace(/\s*-\s*topic\s*$/i, ""));
  }

  function buildRelatedSearchQuery({ title, channelTitle } = {}) {
    const cleanTitle = typeof title === "string" ? rss.cleanText(title) : "";
    const cleanChannel = cleanChannelForSearch(channelTitle);
    let combined = "";
    if (cleanTitle && cleanChannel) {
      combined = cleanTitle.toLowerCase().includes(cleanChannel.toLowerCase())
        ? cleanTitle
        : `${cleanChannel} ${cleanTitle}`;
    } else {
      combined = cleanTitle || cleanChannel;
    }
    return combined.replace(/\s+/g, " ").trim().slice(0, 120);
  }

  function requestSearchHtml(path, fetchImpl, timeoutMs) {
    return sources.fetchYouTubeText(path, fetchImpl, timeoutMs, sources.SEARCH_MAX_BYTES);
  }

  async function fetchLiveRelatedVideos(options = {}) {
    const cleanVideoId = domain.sanitizeVideoId(options.videoId);
    const searchQuery =
      typeof options.query === "string" && options.query.trim()
        ? rss.cleanText(options.query).slice(0, 120)
        : buildRelatedSearchQuery({
            title: options.title,
            channelTitle: options.channelTitle,
          });
    if (!searchQuery) {
      return { ok: false, videos: [], query: "", error: "Missing search query." };
    }
    const timeout = Math.min(12000, Math.max(1, options.timeoutMs || 8000));
    const path = "/results?hl=en&search_query=" + encodeURIComponent(searchQuery);
    try {
      const html = await requestSearchHtml(path, options.fetchImpl || root.fetch, timeout);
      const parsed = sources.parseDiscovery(html, "neutral_related", {
        skipShorts: options.skipShorts !== false,
        now: options.now ?? Date.now(),
      }).reverse();
      const videos = [];
      const seen = new Set();
      for (const video of parsed) {
        if (!video || !video.video_id) continue;
        if (cleanVideoId && video.video_id === cleanVideoId) continue;
        if (seen.has(video.video_id)) continue;
        seen.add(video.video_id);
        videos.push({
          ...video,
          source_bucket: "neutral_related",
          source: "live_related",
        });
      }
      return { ok: true, videos, query: searchQuery, error: null };
    } catch (cause) {
      return {
        ok: false,
        videos: [],
        query: searchQuery,
        error: (cause && cause.message) || "Live related search failed.",
      };
    }
  }

  function clearLiveRelatedCache() {
    cache.clear();
    inFlight.clear();
  }

  function getCachedLiveRelated(videoId, nowMs) {
    const entry = cache.get(videoId);
    if (!entry) return null;
    if (nowMs - entry.fetchedAt > CACHE_TTL_MS) {
      cache.delete(videoId);
      return null;
    }
    return entry;
  }

  function setCachedLiveRelated(videoId, entry) {
    if (!cache.has(videoId) && cache.size >= CACHE_MAX) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(videoId, entry);
  }

  async function resolveLiveRelated(videoId, meta, opts = {}) {
    const nowMs = typeof opts.now === "number" ? opts.now : Date.now();
    const cached = getCachedLiveRelated(videoId, nowMs);
    if (cached && !(meta && meta.force)) {
      return { ok: true, cached: true, videos: cached.videos, query: cached.query, error: null };
    }
    if (inFlight.has(videoId)) {
      return await inFlight.get(videoId);
    }
    const pending = fetchLiveRelatedVideos({
      videoId,
      title: meta && meta.title ? String(meta.title) : "",
      channelTitle: meta && meta.channelTitle ? String(meta.channelTitle) : "",
      query: meta && meta.query ? String(meta.query) : "",
      fetchImpl: opts.fetchImpl,
      timeoutMs: meta && meta.timeoutMs,
      now: nowMs,
    })
      .then((res) => {
        const videos = res && Array.isArray(res.videos) ? res.videos : [];
        if (res && res.ok && videos.length > 0) {
          setCachedLiveRelated(videoId, {
            videos,
            query: res.query || "",
            fetchedAt: nowMs,
          });
        }
        return {
          ok: Boolean(res && res.ok),
          cached: false,
          videos,
          query: (res && res.query) || "",
          error: (res && res.error) || null,
        };
      })
      .catch(() => ({ ok: false, cached: false, videos: [], query: "", error: "Live related search failed." }))
      .finally(() => {
        inFlight.delete(videoId);
      });
    inFlight.set(videoId, pending);
    return await pending;
  }

  function mergeLiveRelatedIntoSnapshot(snapshot, videoId, liveVideos, meta) {
    if (!Array.isArray(liveVideos) || liveVideos.length === 0) return snapshot;
    const videos = Array.isArray(snapshot.videos) ? snapshot.videos.slice() : [];
    const existingIds = new Set(videos.map((v) => String(v && v.video_id)));
    const relatedEdges = Array.isArray(snapshot.related_edges) ? snapshot.related_edges.slice() : [];
    if (videoId && !existingIds.has(videoId) && meta && meta.title) {
      existingIds.add(videoId);
      videos.push({
        video_id: videoId,
        channel_id: null,
        title: String(meta.title),
        channel_title: meta.channelTitle ? String(meta.channelTitle) : "",
        source_bucket: "neutral_related",
        source: "watch_seed",
      });
    }
    for (let idx = 0; idx < liveVideos.length; idx += 1) {
      const lv = liveVideos[idx];
      if (!lv || !lv.video_id || lv.video_id === videoId) continue;
      if (!existingIds.has(lv.video_id)) {
        existingIds.add(lv.video_id);
        videos.push(Object.assign({}, lv, { source_bucket: "neutral_related", source: lv.source || "live_related" }));
      }
      relatedEdges.push({ seed_video_id: videoId, related_video_id: lv.video_id, position: idx, hop: 1 });
    }
    return Object.assign({}, snapshot, { videos, related_edges: relatedEdges });
  }

  function isTruthyParam(raw) {
    const v = String(raw || "").trim().toLowerCase();
    return v === "1" || v === "true";
  }

  function parseRelatedRouteParams(url) {
    return {
      live: isTruthyParam(url.searchParams.get("live")),
      title: url.searchParams.get("title") || "",
      channelTitle: url.searchParams.get("channel_title") || "",
    };
  }

  const api = {
    buildRelatedSearchQuery,
    fetchLiveRelatedVideos,
    clearLiveRelatedCache,
    getCachedLiveRelated,
    resolveLiveRelated,
    mergeLiveRelatedIntoSnapshot,
    parseRelatedRouteParams,
    isTruthyParam,
  };
  root.YtDebloatEngineLiveRelated = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
