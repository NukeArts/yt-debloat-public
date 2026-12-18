"use strict";

if (typeof require === "function") {
  if (typeof globalThis.YtDebloatEngineSources === "undefined") {
    globalThis.YtDebloatEngineSources = require("./sources.js");
  }
  if (typeof globalThis.YtDebloatEngineRss === "undefined") {
    globalThis.YtDebloatEngineRss = require("./rss_parser.js");
  }
}

/**
 * Unaffiliated, strictly logged-out Main Category feeds for yt-debloat.
 *
 * Fetches curated broad categories via logged-out (`credentials: "omit"`)
 * YouTube search requests, reuses `fetchYouTubeText` and `parseDiscovery` from
 * `sources.js`, and caches results purely in memory with a short TTL.
 * Never touches personal store catalogs, Feed Mix weights, subscriptions, or
 * watch-signal decay.
 */
(function initYtDebloatEngineCategories(root) {
  const SourcesMod = root.YtDebloatEngineSources;
  const RssMod = root.YtDebloatEngineRss || null;
  if (
    !SourcesMod ||
    typeof SourcesMod.fetchYouTubeText !== "function" ||
    typeof SourcesMod.parseDiscovery !== "function"
  ) {
    throw new Error("YtDebloatEngineSources must be loaded before categories.js");
  }

  const CACHE_TTL_MS = 30 * 60 * 1000;
  const SEARCH_COOLDOWN_MS = 10 * 60 * 1000;
  const DEFAULT_TIMEOUT_MS = 12000;
  const MAX_ITEMS = 24;
  const EXPLORE_ENABLED_KEY = "explore_enabled";
  const EXPLORE_CACHE_STORAGE_KEY = "yt_debloat_explore_cache_v1";

  const CATEGORIES = Object.freeze([
    Object.freeze({
      slug: "news",
      label: "News",
      query: "top news headlines today",
      rssChannels: Object.freeze([
        Object.freeze({ channel_id: "UCknLrEdhRCp1aegoMqRaCZg", title: "DW News" }),
        Object.freeze({ channel_id: "UC16niRr50-MSBwiO3YDb3RA", title: "BBC News" }),
        Object.freeze({ channel_id: "UCQfwfsi5VrQ8yKZ-UWmAEFg", title: "FRANCE 24 English" }),
      ]),
    }),
    Object.freeze({
      slug: "world-news",
      label: "World News",
      query: "world news international headlines today",
      rssChannels: Object.freeze([
        Object.freeze({ channel_id: "UChqUTb7kYRX8-EiaN3XFrSQ", title: "Reuters" }),
        Object.freeze({ channel_id: "UCW2QcKZiU8aUGg4yxCIditg", title: "euronews" }),
        Object.freeze({ channel_id: "UCNye-wNBqNL5ZzHSJj3l8Bg", title: "Al Jazeera English" }),
      ]),
    }),
    Object.freeze({
      slug: "science",
      label: "Science",
      query: "science breakthroughs explained",
      rssChannels: Object.freeze([
        Object.freeze({ channel_id: "UCsXVk37bltHxD1rDPwtNM8Q", title: "Kurzgesagt" }),
        Object.freeze({ channel_id: "UCHnyfMqiRRG1u-2MsSQLbXA", title: "Veritasium" }),
        Object.freeze({ channel_id: "UC7_gcs09iThXybpVgjHZ_7g", title: "PBS Space Time" }),
        Object.freeze({ channel_id: "UCUHW94eEFW7hkUMVaZz4eDg", title: "minutephysics" }),
      ]),
    }),
    Object.freeze({
      slug: "music",
      label: "Music",
      query: "live music session concert performance",
      rssChannels: Object.freeze([
        Object.freeze({ channel_id: "UC4eYXhJI4-7wSWc8UNRwD4A", title: "NPR Music" }),
        Object.freeze({ channel_id: "UC3I2GFN_F8WudD_2jUZbojA", title: "KEXP" }),
        Object.freeze({ channel_id: "UC2Qw1dzXDBAZPwS7zm37g8g", title: "COLORS" }),
      ]),
    }),
    Object.freeze({
      slug: "documentaries",
      label: "Documentaries",
      query: "full documentary film",
      rssChannels: Object.freeze([
        Object.freeze({ channel_id: "UCW39zufHfsuGgpLviKh297Q", title: "DW Documentary" }),
        Object.freeze({ channel_id: "UCijcd0GR0fkxCAZwkiuWqtQ", title: "Free Documentary" }),
        Object.freeze({ channel_id: "UCVogAsASqbceBmQMi1WA39g", title: "ARTE.tv Documentary" }),
        Object.freeze({ channel_id: "UCjHz5SVHeMT0AViCYZvsGDA", title: "NOVA PBS Official" }),
      ]),
    }),
    Object.freeze({
      slug: "history",
      label: "History",
      query: "world history documentary explained",
      rssChannels: Object.freeze([
        Object.freeze({ channel_id: "UC22BdTgxefuvUivrjesETjg", title: "History Matters" }),
        Object.freeze({ channel_id: "UCT6Y5JJPKe_JDMivpKgVXew", title: "Fall of Civilizations" }),
        Object.freeze({ channel_id: "UC88lvyJe7aHZmcvzvubDFRg", title: "Timeline" }),
        Object.freeze({ channel_id: "UCCODtTcd5M1JavPCOr_Uydg", title: "Extra History" }),
      ]),
    }),
    Object.freeze({
      slug: "technology",
      label: "Technology",
      query: "technology engineering hardware news",
      rssChannels: Object.freeze([
        Object.freeze({ channel_id: "UCy0tKL1T7wFoYcxCe0xjN6Q", title: "Technology Connections" }),
        Object.freeze({ channel_id: "UCBJycsmduvYEL83R_U4JriQ", title: "Marques Brownlee" }),
        Object.freeze({ channel_id: "UCXuqSBlHAE6Xw-yeJA0Tunw", title: "Linus Tech Tips" }),
        Object.freeze({ channel_id: "UC9-y-6csu5WGm29I7JiwpnA", title: "Computerphile" }),
      ]),
    }),
    Object.freeze({
      slug: "sports",
      label: "Sports",
      query: "sports highlights analysis",
      rssChannels: Object.freeze([
        Object.freeze({ channel_id: "UCB_qr75-ydFVKSF9Dmo6izg", title: "FORMULA 1" }),
        Object.freeze({ channel_id: "UCWJ2lWNubArHWmf3FIHbfcQ", title: "NBA" }),
        Object.freeze({ channel_id: "UCpcTrCXblq78GZrTUTLWeBw", title: "FIFA" }),
        Object.freeze({ channel_id: "UCTl3QQTvqHFjurroKxexy2Q", title: "Olympics" }),
      ]),
    }),
  ]);

  const CATEGORIES_BY_SLUG = new Map(CATEGORIES.map((c) => [c.slug, c]));
  const memoryCache = new Map();
  const inFlightByCache = new WeakMap();
  const searchCooldownByCache = new WeakMap();
  let storageHydrated = false;

  async function hydratePersistentCache() {
    if (storageHydrated) return;
    storageHydrated = true;
    const storage = root.chrome && root.chrome.storage && root.chrome.storage.local;
    if (!storage || typeof storage.get !== "function") return;
    try {
      const data = await storage.get(EXPLORE_CACHE_STORAGE_KEY);
      const saved = data && data[EXPLORE_CACHE_STORAGE_KEY];
      if (!saved || typeof saved !== "object") return;
      for (const [slug, entry] of Object.entries(saved)) {
        if (
          !memoryCache.has(slug) &&
          entry &&
          Array.isArray(entry.items) &&
          entry.items.length > 0 &&
          typeof entry.fetchedAt === "number" &&
          typeof entry.expiresAt === "number"
        ) {
          memoryCache.set(slug, entry);
        }
      }
    } catch (_err) {
      // Ignore storage read failures; memoryCache still works.
    }
  }

  function persistMemoryCache() {
    const storage = root.chrome && root.chrome.storage && root.chrome.storage.local;
    if (!storage || typeof storage.set !== "function") return;
    try {
      const payload = {};
      for (const [slug, entry] of memoryCache.entries()) {
        if (entry && Array.isArray(entry.items) && entry.items.length > 0) {
          payload[slug] = {
            fetchedAt: entry.fetchedAt,
            expiresAt: entry.expiresAt,
            items: entry.items.slice(0, MAX_ITEMS),
          };
        }
      }
      Promise.resolve(storage.set({ [EXPLORE_CACHE_STORAGE_KEY]: payload })).catch(() => {});
    } catch (_err) {
      // Non-fatal persistence failure.
    }
  }

  function listCategories() {
    return CATEGORIES.map(({ slug, label }) => ({ slug, label }));
  }

  function normalizeCategorySlug(rawSlug) {
    if (typeof rawSlug !== "string") return "";
    const cleaned = rawSlug.trim().toLowerCase();
    return /^[a-z0-9-]{1,40}$/.test(cleaned) ? cleaned : "";
  }

  function getCategoryBySlug(rawSlug) {
    const slug = normalizeCategorySlug(rawSlug);
    return slug && CATEGORIES_BY_SLUG.has(slug) ? CATEGORIES_BY_SLUG.get(slug) : null;
  }

  function cloneNeutralItem(item) {
    return Object.assign({}, item);
  }

  function normalizeCategoryItem(video, cat) {
    const item = {
      video_id: video.video_id,
      channel_id: video.channel_id,
      title: video.title,
      channel_title: video.channel_title,
      published_at: video.published_at,
      thumbnail_url: video.thumbnail_url || null,
      duration_seconds: typeof video.duration_seconds === "number" ? video.duration_seconds : null,
      category_slug: cat.slug,
      category_label: cat.label,
      neutral: true,
      source_bucket: "explore",
    };
    if (typeof video.description === "string" && video.description) item.description = video.description;
    if (typeof video.view_count === "number" && Number.isFinite(video.view_count)) item.view_count = video.view_count;
    return item;
  }

  function requestLoggedOutYouTube(path, fetchImpl, timeoutMs) {
    return SourcesMod.fetchYouTubeText(path, fetchImpl, timeoutMs, SourcesMod.SEARCH_MAX_BYTES);
  }

  async function fetchCategoryRssFallback(cat, fetchImpl, timeoutMs, opts) {
    if (!RssMod || typeof RssMod.fetchChannelRss !== "function" || !Array.isArray(cat.rssChannels)) {
      return [];
    }
    const getRss = (path) => SourcesMod.fetchYouTubeText(path, fetchImpl, timeoutMs);
    const lists = await Promise.all(
      cat.rssChannels.map((ch) =>
        RssMod.fetchChannelRss(ch, getRss, { skipShorts: opts.skipShorts !== false }).catch(() => [])
      )
    );
    const sortedLists = lists
      .map((arr) =>
        Array.isArray(arr)
          ? arr.slice().sort((a, b) => Date.parse(b.published_at || 0) - Date.parse(a.published_at || 0))
          : []
      )
      .filter((arr) => arr.length > 0);
    const merged = [];
    const seen = new Set();
    let idx = 0;
    while (merged.length < MAX_ITEMS && sortedLists.some((l) => idx < l.length)) {
      for (const list of sortedLists) {
        const video = list[idx];
        if (video && video.video_id && !seen.has(video.video_id)) {
          seen.add(video.video_id);
          merged.push(video);
          if (merged.length >= MAX_ITEMS) break;
        }
      }
      idx += 1;
    }
    return merged;
  }

  function classifyFetchError(cause) {
    if (cause && cause.status === 429) {
      return {
        ok: false,
        status: 429,
        rateLimited: true,
        error: "YouTube briefly rate-limited rapid category switches. Wait a few seconds and click Retry.",
      };
    }
    const msg = cause && typeof cause.message === "string" ? cause.message : "";
    if ((cause && cause.timedOut) || /timed out/i.test(msg)) {
      return {
        ok: false,
        status: 504,
        rateLimited: false,
        error: "Request timed out while loading category videos.",
      };
    }
    return {
      ok: false,
      status: 502,
      rateLimited: false,
      error: msg || "Could not load category videos right now.",
    };
  }

  function buildCategoryResponse(cat, items, fetchedAt, cached) {
    return {
      ok: true,
      status: 200,
      data: {
        slug: cat.slug,
        label: cat.label,
        neutral: true,
        cached: Boolean(cached),
        fetched_at: new Date(fetchedAt).toISOString(),
        items: items.map(cloneNeutralItem),
      },
    };
  }

  function shouldFallbackToRss(cause, opts) {
    if (opts && opts.rssFallback === false) return false;
    if (!cause) return true;
    if (cause.timedOut) return false;
    const msg = typeof cause.message === "string" ? cause.message : "";
    return !/redirected outside|exceeds \d+ MiB|timed out/i.test(msg);
  }

  async function executeCategoryFetch(cat, ctx) {
    const { opts, fetchImpl, now, ttlMs, cache, isDefaultCache, forceRefresh, staleCached } = ctx;
    const rawTimeout = typeof opts.timeoutMs === "number" && Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
    const timeoutMs = Math.min(DEFAULT_TIMEOUT_MS, Math.max(1, rawTimeout));
    const cooldownUntil = searchCooldownByCache.get(cache) || 0;
    const skipSearch = !forceRefresh && cooldownUntil > now && opts.rssFallback !== false;

    let parsed = null;
    let lastError = null;
    if (!skipSearch) {
      try {
        const searchPath = `/results?hl=en&search_query=${encodeURIComponent(cat.query)}`;
        const html = await requestLoggedOutYouTube(searchPath, fetchImpl, timeoutMs);
        parsed = SourcesMod.parseDiscovery(html, "explore", { skipShorts: opts.skipShorts !== false, now });
      } catch (cause) {
        lastError = cause;
      }
    }

    if ((lastError || !parsed || parsed.length === 0) && shouldFallbackToRss(lastError, opts)) {
      const rssVideos = await fetchCategoryRssFallback(cat, fetchImpl, timeoutMs, opts);
      if (rssVideos.length > 0) {
        if (lastError) searchCooldownByCache.set(cache, now + SEARCH_COOLDOWN_MS);
        parsed = rssVideos;
        lastError = null;
      }
    }

    if (lastError && (!parsed || parsed.length === 0)) {
      if (!forceRefresh && staleCached && Array.isArray(staleCached.items) && staleCached.items.length > 0) {
        return buildCategoryResponse(cat, staleCached.items, staleCached.fetchedAt, true);
      }
      return classifyFetchError(lastError);
    }

    const items = (parsed || []).slice(0, MAX_ITEMS).map((v) => normalizeCategoryItem(v, cat));
    if (items.length > 0) {
      cache.set(cat.slug, { items, fetchedAt: now, expiresAt: now + ttlMs });
      if (isDefaultCache) persistMemoryCache();
    }
    return buildCategoryResponse(cat, items, now, false);
  }

  async function fetchCategoryFeed(rawSlug, options) {
    const opts = options && typeof options === "object" ? options : {};
    const cat = getCategoryBySlug(rawSlug);
    if (!cat) {
      return { ok: false, status: 404, rateLimited: false, error: `Unknown category: ${String(rawSlug || "")}` };
    }

    const now = typeof opts.now === "number" && Number.isFinite(opts.now) ? opts.now : Date.now();
    const ttlMs =
      typeof opts.ttlMs === "number" && Number.isFinite(opts.ttlMs) && opts.ttlMs >= 0
        ? Math.floor(opts.ttlMs)
        : CACHE_TTL_MS;
    const cache = opts.cache instanceof Map ? opts.cache : memoryCache;
    const isDefaultCache = cache === memoryCache;
    if (isDefaultCache) await hydratePersistentCache();
    const forceRefresh = opts.refresh === true;

    const staleCached = cache.has(cat.slug) ? cache.get(cat.slug) : null;
    if (!forceRefresh && staleCached && now < staleCached.expiresAt) {
      return buildCategoryResponse(cat, staleCached.items, staleCached.fetchedAt, true);
    }

    let cacheInFlight = inFlightByCache.get(cache);
    if (!cacheInFlight) {
      cacheInFlight = new Map();
      inFlightByCache.set(cache, cacheInFlight);
    }
    if (!forceRefresh && cacheInFlight.has(cat.slug)) return cacheInFlight.get(cat.slug);

    const fetchImpl = opts.fetchImpl || opts.fetch || root.fetch;
    if (typeof fetchImpl !== "function") {
      return { ok: false, status: 502, rateLimited: false, error: "Fetch API unavailable." };
    }

    const promise = executeCategoryFetch(cat, {
      opts, fetchImpl, now, ttlMs, cache, isDefaultCache, forceRefresh, staleCached,
    }).finally(() => {
      if (cacheInFlight.get(cat.slug) === promise) cacheInFlight.delete(cat.slug);
    });
    if (!forceRefresh) cacheInFlight.set(cat.slug, promise);
    return promise;
  }

  async function handleCategoriesRoute(ctx) {
    const { method, pathname, url, body, store, opts, okRes, errRes } = ctx;
    if (pathname === "/api/categories") {
      if (method !== "GET") return errRes(405, `Method ${method} not allowed.`);
      const enabled = (await store.getSetting(EXPLORE_ENABLED_KEY, true)) !== false;
      return okRes({ enabled, categories: listCategories() });
    }
    if (pathname === "/api/categories/settings") {
      if (method === "GET") {
        const enabled = (await store.getSetting(EXPLORE_ENABLED_KEY, true)) !== false;
        return okRes({ enabled, categories: listCategories() });
      }
      if (method === "PATCH" || method === "POST" || method === "PUT") {
        if (typeof body.enabled !== "boolean") return errRes(422, "Expected boolean body.enabled.");
        await store.setSetting(EXPLORE_ENABLED_KEY, body.enabled);
        return okRes({ ok: true, enabled: body.enabled, categories: listCategories() });
      }
      return errRes(405, `Method ${method} not allowed.`);
    }
    if (method !== "GET") return errRes(405, `Method ${method} not allowed.`);
    let slug;
    try {
      slug = decodeURIComponent(pathname.slice("/api/categories/".length));
    } catch (_err) {
      return errRes(400, "Malformed category slug.");
    }
    const refreshParam = (url.searchParams.get("refresh") || "").toLowerCase();
    const refresh = refreshParam === "1" || refreshParam === "true";
    const result = await fetchCategoryFeed(slug, {
      fetchImpl: opts.fetchImpl,
      now: opts.now,
      refresh,
      cache: opts.categoryCache,
    });
    if (!result.ok) {
      return errRes(result.status || 502, result.error || "Could not load category feed.", {
        rateLimited: Boolean(result.rateLimited),
      });
    }
    return okRes(result.data, result.status || 200);
  }

  function clearCache(cacheOverride) {
    const target = cacheOverride instanceof Map ? cacheOverride : memoryCache;
    target.clear();
    searchCooldownByCache.delete(target);
    if (!cacheOverride) {
      storageHydrated = false;
      const storage = root.chrome && root.chrome.storage && root.chrome.storage.local;
      if (storage && typeof storage.remove === "function") {
        Promise.resolve(storage.remove(EXPLORE_CACHE_STORAGE_KEY)).catch(() => {});
      }
    }
  }

  const exported = Object.freeze({
    CACHE_TTL_MS,
    DEFAULT_TIMEOUT_MS,
    CATEGORIES,
    listCategories,
    normalizeCategorySlug,
    getCategoryBySlug,
    fetchCategoryFeed,
    handleCategoriesRoute,
    clearCache,
  });

  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  if (root && typeof root === "object") root.YtDebloatEngineCategories = exported;
})(typeof globalThis !== "undefined" ? globalThis : self);
