"use strict";

(function initSources(root) {
  const rss = root.YtDebloatEngineRss || require("./rss_parser.js");
  const domain = root.YtDebloatDomain || require("../domain_shared.js");
  const parsers = root.YtDebloatSubExtractorParsers || require("../sub_extractor_parsers.js");
  const MAX_BYTES = 2 * 1024 * 1024;
  const SEARCH_MAX_BYTES = 6 * 1024 * 1024;
  const SOURCE_BUCKETS = {
    subscriptions: "subscription",
    related: "neutral_related",
    seeds: "seeds",
    wildcards: "serendipity",
  };
  const WILDCARDS = [
    "science documentary", "independent music", "world history", "creative engineering",
    "nature wildlife documentary", "architecture design", "space astronomy", "cinema video essay",
    "mathematics explained", "traditional craft woodworking", "culinary food science", "philosophy ideas",
    "ocean marine biology", "electronic hardware synth", "archaeology ancient history", "photography visual storytelling",
  ];
  const active = new WeakMap();
  const YOUTUBE_ORIGIN = "https://www.youtube.com";
  const CHANNEL_BATCH_SIZE = 60;
  const FRESHNESS_MS = 2 * 60 * 60 * 1000;
  const REQUEST_SPACING_MS = 350;
  const MAX_CONSECUTIVE_FAILURES = 5;

  class SourceError extends Error {}

  async function readBounded(response, maxBytes = MAX_BYTES) {
    const cap = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : MAX_BYTES;
    const tooLarge = new SourceError(`Response exceeds ${Math.round(cap / (1024 * 1024))} MiB.`);
    if (Number(response.headers.get("content-length")) > cap) throw tooLarge;
    const reader = response.body?.getReader();
    if (!reader) throw new SourceError("Empty response.");
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        size += value.byteLength;
        if (size > cap) throw tooLarge;
        text += decoder.decode(value, { stream: true });
      }
    } finally {
      reader.releaseLock();
    }
  }

  async function fetchYouTubeText(path, fetchImpl, timeoutMs, maxBytes = MAX_BYTES) {
    if (
      typeof path !== "string" ||
      !path.startsWith("/") ||
      path.startsWith("//") ||
      !URL.canParse(path, YOUTUBE_ORIGIN) ||
      new URL(path, YOUTUBE_ORIGIN).origin !== YOUTUBE_ORIGIN
    ) {
      throw new SourceError("YouTube request path must stay on www.youtube.com.");
    }
    const targetUrl = new URL(path, YOUTUBE_ORIGIN).href;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const runFetch =
      fetchImpl === root.fetch && typeof root.fetch === "function"
        ? root.fetch.bind(root)
        : fetchImpl;
    try {
      const response = await runFetch(targetUrl, {
        credentials: "omit", redirect: "follow", signal: controller.signal,
      });
      if (!URL.canParse(response.url) || new URL(response.url).origin !== YOUTUBE_ORIGIN) {
        throw new SourceError("YouTube request redirected outside www.youtube.com.");
      }
      if (!response.ok) {
        const error = new SourceError("YouTube returned HTTP " + response.status + ".");
        error.status = response.status;
        throw error;
      }
      return await readBounded(response, maxBytes);
    } catch (error) {
      if (controller.signal.aborted) {
        const timeoutErr = new SourceError("YouTube request timed out.");
        timeoutErr.timedOut = true;
        throw timeoutErr;
      }
      if (error instanceof SourceError) throw error;
      const errDetail = `${error?.message || ""} ${error?.cause?.message || ""}`;
      if (/redirect count exceeded|too many redirects/i.test(errDetail)) {
        const rateLimitErr = new SourceError("YouTube temporarily rate-limited this request.");
        rateLimitErr.status = 429;
        throw rateLimitErr;
      }
      throw new SourceError("YouTube request failed.");
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  function request(path, fetchImpl, timeoutMs, maxBytes = MAX_BYTES) {
    return fetchYouTubeText(path, fetchImpl, timeoutMs, maxBytes);
  }

  // English long ("7 months ago") and compact ("7mo ago", "8y ago") relative dates.
  function publicationDate(renderer, now) {
    const label = parsers.extractTextFromField(renderer.publishedTimeText);
    const exact = rss.isoDate(renderer.publishedAt || label);
    if (exact) return exact;
    const match = label.match(
      /(\d+)\s*(months?|mos?|mo|minutes?|mins?|m|seconds?|secs?|s|hours?|hrs?|h|days?|d|weeks?|wks?|w|years?|yrs?|y)(?=\s+ago\b)/i
    );
    if (!match) return null;
    const units = {
      s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
      m: 60, min: 60, mins: 60, minute: 60, minutes: 60,
      h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
      d: 86400, day: 86400, days: 86400, w: 604800, wk: 604800, wks: 604800, week: 604800, weeks: 604800,
      mo: 2592000, mos: 2592000, month: 2592000, months: 2592000,
      y: 31536000, yr: 31536000, yrs: 31536000, year: 31536000, years: 31536000,
    };
    const seconds = Number(match[1]) * units[match[2].toLowerCase()];
    return seconds <= 100 * units.y ? new Date(now - seconds * 1000).toISOString() : null;
  }

  function discoveryVideo(renderer, bucket, options) {
    const nav = renderer.navigationEndpoint;
    if (options.skipShorts !== false && (
      nav?.reelWatchEndpoint || /^\/shorts\//.test(nav?.commandMetadata?.webCommandMetadata?.url) ||
      (Array.isArray(renderer.thumbnailOverlays) && renderer.thumbnailOverlays.some(
        o => o?.thumbnailOverlayTimeStatusRenderer?.style === "SHORTS"
      ))
    )) return null;
    const byline = renderer.ownerText || renderer.longBylineText || renderer.shortBylineText;
    const channel_id = byline?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || renderer.channelId;
    const channel_title = rss.cleanText(parsers.extractTextFromField(byline));
    const title = rss.cleanText(parsers.extractTextFromField(renderer.title));
    const video_id = domain.sanitizeVideoId(renderer.videoId);
    const published_at = publicationDate(renderer, options.now ?? Date.now());
    if (!video_id || !title || !channel_title || !parsers.isValidChannelId(channel_id) || !published_at) {
      return null;
    }
    const thumbs = renderer.thumbnail?.thumbnails;
    const duration = parsers.extractTextFromField(renderer.lengthText);
    const snippetField =
      renderer.detailedMetadataSnippets?.[0]?.snippetText || renderer.descriptionSnippet;
    const desc = snippetField ? rss.cleanText(parsers.extractTextFromField(snippetField)).slice(0, 360) : "";
    const rawViews = parsers.extractTextFromField(renderer.viewCountText).replace(/[^\d]/g, "");
    const views = rawViews ? Number(rawViews) : NaN;
    return {
      video_id, channel_id, title, channel_title, published_at, source_bucket: bucket,
      ...(desc ? { description: desc } : {}),
      ...(Number.isFinite(views) && views >= 0 ? { view_count: Math.floor(views) } : {}),
      thumbnail_url: domain.sanitizeThumbnailUrl(Array.isArray(thumbs) ? thumbs.at(-1)?.url : null),
      duration_seconds: /^\d{1,3}(:[0-5]\d){1,2}$/.test(duration)
        ? duration.split(":").reduce((n, part) => n * 60 + Number(part), 0) : null,
    };
  }

  function parseDiscovery(text, bucket, options = {}) {
    const data = parsers.tryParseJsonObject(text) || parsers.extractYtInitialData(text);
    if (!data) throw new SourceError("Invalid discovery response.");
    const pending = [data];
    const videos = new Map();
    while (pending.length && videos.size < 30) {
      const node = pending.pop();
      const renderer = node.videoRenderer || node.compactVideoRenderer;
      if (renderer) {
        const video = discoveryVideo(renderer, bucket, options);
        if (video) videos.set(video.video_id, video);
      } else {
        for (const child of Object.values(node)) {
          if (child && typeof child === "object") pending.push(child);
        }
      }
    }
    return [...videos.values()];
  }

  function selectChannelCandidates(rawChannels, now) {
    const channels = rawChannels.filter(channel =>
      channel.subscribed !== false && channel.subscribed !== 0 && parsers.isValidChannelId(channel.channel_id)
    );
    const candidates = channels
      .map(channel => {
        const lastAttempt = Date.parse(channel.last_refreshed_at);
        return { channel, lastAttempt: Number.isFinite(lastAttempt) ? lastAttempt : -Infinity };
      })
      .sort((a, b) => a.lastAttempt - b.lastAttempt);
    const staleCount = candidates.filter(({ lastAttempt }) => lastAttempt <= now - FRESHNESS_MS).length;
    return { channels, candidates, staleCount, freshCount: candidates.length - staleCount };
  }

  async function recordChannelAttempt(store, state, channelId, attemptedAt) {
    try {
      await store.recordChannelRefresh(channelId, attemptedAt);
    } catch {
      state.timestampWriteFailed = true;
    }
  }

  async function runPacedTasks(tasks, runTask, {
    batchState,
    monotonicNow,
    shouldStop,
    taskCount = () => tasks.length,
    onDone,
  }) {
    const results = [];
    let cursor = 0;
    let workers = 2;
    async function worker() {
      while (!shouldStop() && cursor < taskCount()) {
        const time = monotonicNow();
        if (time < batchState.nextStart) {
          await new Promise(resolve => setTimeout(resolve, batchState.nextStart - time));
          continue;
        }
        // Claim the slot and start the request together after checking the breaker.
        const index = cursor++;
        const running = runTask(tasks[index]);
        batchState.nextStart = monotonicNow() + REQUEST_SPACING_MS;
        results[index] = await running;
      }
      if (--workers === 0) onDone?.();
    }
    await Promise.all([worker(), worker()]);
    return results.flat();
  }

  function buildDiscoverySearches(channels, now, seeds, forceAll) {
    const titles = channels.map(channel => channel.title).filter(Boolean);
    const seedTitles = (Array.isArray(seeds) ? seeds : [])
      .map(s => (s && typeof s.title === "string" && s.title.trim() !== s.video_id ? s.title.trim() : ""))
      .filter(Boolean);
    const rot = Math.floor(now / (4 * 3600000));
    const searches = titles.length ? [[titles[rot % titles.length], "related"]] : [];
    if (titles.length >= 4) searches.push([titles[(rot + Math.ceil(titles.length / 2)) % titles.length], "related"]);
    if (titles.length >= 4 || (forceAll && titles.length === 0)) {
      searches.push([WILDCARDS[(rot + 5) % WILDCARDS.length], "wildcards"], [WILDCARDS[(rot + 11) % WILDCARDS.length], "wildcards"]);
    }
    if (seedTitles.length) searches.push([seedTitles[rot % seedTitles.length], "seeds"]);
    searches.push([WILDCARDS[rot % WILDCARDS.length], "wildcards"]);
    return searches;
  }

  function dedupeAndRemapVideos(results) {
    // Subscription results take precedence regardless of network completion order.
    const unique = new Map();
    for (const video of results) {
      if (!unique.has(video.video_id)) {
        unique.set(video.video_id, { ...video, source_bucket: SOURCE_BUCKETS[video.source_bucket] });
      }
    }
    return unique;
  }

  async function persistRefreshBatch(store, uniqueVideos, unsavedAttempts, status, ctx) {
    const { batchState, state, hasChannels, batchSize } = ctx;
    if (uniqueVideos.size) {
      try {
        await store.upsertVideos([...uniqueVideos.values()]);
        if (typeof store.pruneVideos === "function") await store.pruneVideos();
      } catch {
        batchState.storageFailed = true;
        return { ...status, ok: false, addedOrUpdated: 0, error: "Could not save the local catalog." };
      }
    }
    for (const [channelId, attemptedAt] of unsavedAttempts) {
      await recordChannelAttempt(store, state, channelId, attemptedAt);
    }
    if (state.timestampWriteFailed) {
      batchState.storageFailed = true;
      return {
        ...status, ok: false, addedOrUpdated: uniqueVideos.size,
        error: "Could not save channel refresh times.",
      };
    }
    const ok = status.rateLimited || uniqueVideos.size > 0 ||
      (status.refreshedChannels > 0 && status.remainingChannels > 0) ||
      (hasChannels && batchSize === 0);
    return {
      ...status, ok, addedOrUpdated: uniqueVideos.size,
      error: state.error || (ok ? null : "No videos found."),
    };
  }

  async function runRefresh(store, options, batchState) {
    const now = options.now ?? Date.now();
    const { channels, candidates, staleCount, freshCount } = selectChannelCandidates(await store.listChannels(), now);
    batchState.freshCount = freshCount;
    const timeout = Math.min(12000, Math.max(1, options.timeoutMs || 12000));
    const get = path => request(path, options.fetchImpl || root.fetch, timeout);
    const batchLimit =
      Number.isFinite(options.maxChannels) && options.maxChannels > 0
        ? Math.min(CHANNEL_BATCH_SIZE, Math.floor(options.maxChannels))
        : CHANNEL_BATCH_SIZE;
    const candidateCount = () => batchState.forceAll ? candidates.length : staleCount;
    const batchSize = () => Math.min(batchLimit, candidateCount());
    const monotonicNow = () => root.performance?.now() ?? Date.now();
    const state = {
      rateLimited: false, consecutiveFailures: 0, attemptedChannels: 0,
      failedChannels: 0, failedDiscovery: 0, error: null, timestampWriteFailed: false,
    };
    const unsavedAttempts = new Map();
    const pace = { batchState, monotonicNow, shouldStop: () => state.rateLimited || state.timestampWriteFailed };

    const subscriptions = await runPacedTasks(candidates, async ({ channel }) => {
      state.attemptedChannels++;
      const attemptedAt = new Date(options.now ?? Date.now()).toISOString();
      let videos = [];
      try {
        videos = await rss.fetchChannelRss(channel, get, options);
        state.consecutiveFailures = 0;
      } catch (cause) {
        state.failedChannels++;
        state.consecutiveFailures++;
        state.rateLimited ||= cause?.status === 429 || state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES;
        state.error ||= cause instanceof SourceError ? cause.message : "Invalid Atom feed.";
      }
      // Keep results eligible for retry until their videos have been saved.
      if (videos.length) unsavedAttempts.set(channel.channel_id, attemptedAt);
      else await recordChannelAttempt(store, state, channel.channel_id, attemptedAt);
      return videos;
    }, { ...pace, taskCount: batchSize, onDone: () => { batchState.feedsFinished = true; } });

    const explicitSeeds = typeof store.listExplicitSeeds === "function" ? await store.listExplicitSeeds() : [];
    const discovery = await runPacedTasks(buildDiscoverySearches(channels, now, explicitSeeds, batchState.forceAll), async ([query, bucket]) => {
      try {
        const path = "/results?hl=en&search_query=" + encodeURIComponent(query);
        return parseDiscovery(await request(path, options.fetchImpl || root.fetch, timeout, SEARCH_MAX_BYTES), bucket, { ...options, now });
      } catch (cause) {
        state.failedDiscovery++;
        state.rateLimited ||= cause?.status === 429;
        state.error ||= cause instanceof SourceError ? cause.message : "Invalid discovery response.";
        return [];
      }
    }, pace);

    const status = {
      failedChannels: state.failedChannels,
      failedDiscovery: state.failedDiscovery,
      rateLimited: state.rateLimited,
      remainingChannels: candidateCount() - state.attemptedChannels,
      refreshedChannels: state.attemptedChannels - state.failedChannels,
    };
    const uniqueVideos = dedupeAndRemapVideos([...subscriptions, ...discovery]);
    return persistRefreshBatch(store, uniqueVideos, unsavedAttempts, status, {
      batchState, state, hasChannels: channels.length > 0, batchSize: batchSize(),
    });
  }

  function refreshCatalog(store, options = {}, nextStart = -Infinity) {
    const current = active.get(store);
    if (current) {
      if (options.forceAll !== true || current.forceAll) return current.refresh;
      if (!current.feedsFinished) {
        current.forceAll = true;
        return current.refresh;
      }
      // A force request arriving during discovery or saving needs a follow-up batch.
      current.queuedForce ??= current.refresh.then(result => (result.rateLimited || current.storageFailed)
        ? { ...result, remainingChannels: result.remainingChannels + current.freshCount }
        : refreshCatalog(store, options, current.nextStart));
      return current.queuedForce;
    }
    const batchState = { forceAll: options.forceAll === true, nextStart, feedsFinished: false, storageFailed: false, freshCount: 0 };
    const refresh = runRefresh(store, options, batchState).catch(() => ({
      ok: false, failedChannels: 0, failedDiscovery: 0, addedOrUpdated: 0,
      error: "Could not read the local catalog.",
    })).finally(() => active.delete(store));
    batchState.refresh = refresh;
    active.set(store, batchState);
    return refresh;
  }

  const api = { refreshCatalog, parseDiscovery, readBounded, fetchYouTubeText, SEARCH_MAX_BYTES };
  root.YtDebloatEngineSources = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
