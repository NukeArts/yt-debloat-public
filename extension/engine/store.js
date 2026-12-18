"use strict";

if (typeof globalThis.YtDebloatDomain === "undefined" && typeof require === "function") {
  globalThis.YtDebloatDomain = require("../domain_shared.js");
}

/**
 * Standalone browser storage layer for yt-debloat Chrome Extension.
 * Promise-based IndexedDB wrapper with injectable adapter & in-memory fallback.
 */
(function initYtDebloatEngineStore(root) {
  const Domain = root.YtDebloatDomain;
  if (!Domain) {
    throw new Error("YtDebloatDomain must be loaded before engine/store.js");
  }

  const DB_NAME = "yt_debloat_standalone";
  const DB_VERSION = 1;
  const STORE_NAMES = Object.freeze({ CHANNELS: "channels", VIDEOS: "videos", WATCH_SIGNALS: "watch_signals", CHANNEL_RULES: "channel_rules", EXPLICIT_SEEDS: "explicit_seeds", SETTINGS: "settings" });
  const STORE_SCHEMA = Object.freeze({
    channels: Object.freeze({ keyPath: "channel_id", autoIncrement: false, indexes: [["by_subscribed", "subscribed"]] }),
    videos: Object.freeze({ keyPath: "video_id", autoIncrement: false, indexes: [["by_channel", "channel_id"], ["by_published", "published_at"], ["by_bucket", "source_bucket"]] }),
    watch_signals: Object.freeze({ keyPath: "id", autoIncrement: true, indexes: [["by_video", "video_id"], ["by_channel", "channel_id"], ["by_watched_at", "watched_at"]] }),
    channel_rules: Object.freeze({ keyPath: "channel_id", autoIncrement: false, indexes: [["by_action", "action"]] }),
    explicit_seeds: Object.freeze({ keyPath: "video_id", autoIncrement: false, indexes: [["by_added_at", "added_at"]] }),
    settings: Object.freeze({ keyPath: "key", autoIncrement: false, indexes: [] }),
  });
  const STORE_LIST = Object.freeze(Object.keys(STORE_SCHEMA));
  const DEFAULT_MIX_CONFIG = Object.freeze({ subscription_pct: 35, related_pct: 40, serendipity_pct: 25, seeds_pct: 0, use_liked_as_seeds: true, decay_gamma: 0.55, max_per_channel: 2, decay_window_days: 7 });
  const MAX_CATALOG_VIDEOS = 4000;

  const DEFAULT_ENGINE_MODE = "standalone";
  const CHANNEL_RULE_ACTIONS = Object.freeze(["boost", "normal", "quarantine", "mute"]);
  const MIN_CHANNEL_WEIGHT = 0.1;
  const MAX_CHANNEL_WEIGHT = 3.0;
  const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
  const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{3,60}$/;
  const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

  function defaultNowIso() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  function deepClone(value) {
    if (value === null || value === undefined || typeof value !== "object") return value;
    return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  }
  function sanitizeChannelId(rawId) {
    if (typeof rawId !== "string") return null;
    const trimmed = rawId.trim();
    if (!trimmed || FORBIDDEN_KEYS.has(trimmed) || !CHANNEL_ID_RE.test(trimmed)) return null;
    return trimmed;
  }
  function sanitizeText(rawText, maxLen) {
    if (typeof rawText !== "string") return "";
    const trimmed = rawText.trim();
    return maxLen && trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
  }
  function sanitizeIsoString(rawIso) {
    if (typeof rawIso !== "string") return null;
    const trimmed = rawIso.trim();
    return trimmed && trimmed.length <= 64 && !CONTROL_CHAR_RE.test(trimmed) ? trimmed : null;
  }
  function sanitizeDuration(rawDuration) {
    return typeof rawDuration === "number" && Number.isFinite(rawDuration) && rawDuration >= 0
      ? Math.floor(rawDuration)
      : null;
  }
  function sanitizeWeight(raw) {
    if (typeof raw === "boolean" || raw === null || raw === undefined) return 1.0;
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 0) return 1.0;
    return Math.round(Math.min(MAX_CHANNEL_WEIGHT, Math.max(MIN_CHANNEL_WEIGHT, val)) * 1000) / 1000;
  }
  function sanitizeTopicTerms(rawTerms) {
    if (!Array.isArray(rawTerms)) return [];
    const seen = new Set();
    const out = [];
    for (const term of rawTerms) {
      if (typeof term !== "string") continue;
      const clean = term.trim().toLowerCase().slice(0, 64);
      if (!clean || CONTROL_CHAR_RE.test(clean) || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
      if (out.length >= 32) break;
    }
    return out;
  }
  function mergeTopicTerms(existingTerms, incomingTerms) {
    const base = Array.isArray(existingTerms) ? existingTerms : [];
    const incoming = Array.isArray(incomingTerms) ? incomingTerms : [];
    return sanitizeTopicTerms(incoming.length > 0 ? base.concat(incoming) : base);
  }
  function defaultThumbnailUrl(videoId) {
    const safeId = Domain.sanitizeVideoId(videoId);
    return safeId ? `https://i.ytimg.com/vi/${safeId}/hqdefault.jpg` : null;
  }
  function hasValidBucket(rawBucket) {
    return typeof rawBucket === "string" && Object.prototype.hasOwnProperty.call(Domain.BUCKET_LABELS, rawBucket);
  }
  function mergeSourceBucket(existingBucket, incomingBucket) {
    const existing = hasValidBucket(existingBucket) ? existingBucket : null;
    const incoming = hasValidBucket(incomingBucket) ? incomingBucket : null;
    if (existing === "seeds" || incoming === "seeds") return "seeds";
    if (incoming === "subscription" && existing !== "subscription") return "subscription";
    return existing || Domain.normalizeBucket(incoming);
  }
  function assertValidStoreName(storeName) {
    if (!Object.prototype.hasOwnProperty.call(STORE_SCHEMA, storeName)) {
      throw new Error(`Unknown object store: ${String(storeName)}`);
    }
  }

  function createMemoryAdapter() {
    const tables = new Map(STORE_LIST.map((name) => [name, new Map()]));
    const counters = new Map(STORE_LIST.map((name) => [name, 0]));
    return {
      backendType: "memory",
      async open() {},
      close() {},
      async get(storeName, key) {
        assertValidStoreName(storeName);
        const entry = tables.get(storeName).get(key);
        return entry === undefined ? null : deepClone(entry);
      },
      async getAll(storeName) {
        assertValidStoreName(storeName);
        return Array.from(tables.get(storeName).values(), deepClone);
      },
      async put(storeName, record) {
        assertValidStoreName(storeName);
        const schema = STORE_SCHEMA[storeName];
        const copy = deepClone(record);
        let key = copy[schema.keyPath];
        if (schema.autoIncrement && (key === undefined || key === null)) {
          key = counters.get(storeName) + 1;
          counters.set(storeName, key);
          copy[schema.keyPath] = key;
        } else if (schema.autoIncrement && typeof key === "number" && key > counters.get(storeName)) {
          counters.set(storeName, key);
        }
        if (key === undefined || key === null) {
          throw new Error(`Missing keyPath "${schema.keyPath}" for store "${storeName}"`);
        }
        tables.get(storeName).set(key, copy);
        return key;
      },
      async update(storeName, key, merge) {
        assertValidStoreName(storeName);
        const entries = tables.get(storeName);
        const row = merge(deepClone(entries.get(key) ?? null));
        if (row) entries.set(key, deepClone(row));
        return row;
      },
      async add(storeName, record) { return this.put(storeName, record); },
      async bulkPut(storeName, records) {
        assertValidStoreName(storeName);
        let written = 0;
        for (const record of records) {
          await this.put(storeName, record);
          written += 1;
        }
        return written;
      },
      async delete(storeName, key) { assertValidStoreName(storeName); tables.get(storeName).delete(key); },
      async clear(storeName) { assertValidStoreName(storeName); tables.get(storeName).clear(); },
      async count(storeName) { assertValidStoreName(storeName); return tables.get(storeName).size; },
    };
  }

  function wrapIdbRequest(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB request failed"));
    });
  }

  function createIndexedDbAdapter(options) {
    const opts = options || {};
    const idbFactory = opts.indexedDB;
    const dbName = opts.dbName || DB_NAME;
    const dbVersion = opts.dbVersion || DB_VERSION;
    if (!idbFactory || typeof idbFactory.open !== "function") {
      throw new Error("IndexedDB factory with open() is required for IndexedDBAdapter");
    }

    let dbPromise = null;
    let dbInstance = null;
    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        const req = idbFactory.open(dbName, dbVersion);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const name of STORE_LIST) {
            const cfg = STORE_SCHEMA[name];
            const store = db.objectStoreNames.contains(name)
              ? req.transaction.objectStore(name)
              : db.createObjectStore(name, { keyPath: cfg.keyPath, autoIncrement: cfg.autoIncrement });
            for (const [idxName, idxKey] of cfg.indexes) {
              if (!store.indexNames.contains(idxName)) {
                store.createIndex(idxName, idxKey, { unique: false });
              }
            }
          }
        };
        req.onsuccess = () => {
          dbInstance = req.result;
          dbInstance.onversionchange = () => {
            if (dbInstance) dbInstance.close();
            dbInstance = null;
            dbPromise = null;
          };
          resolve(dbInstance);
        };
        req.onerror = () => {
          dbPromise = null;
          reject(req.error || new Error(`Failed to open IndexedDB "${dbName}"`));
        };
      });
      return dbPromise;
    }
    async function runTx(storeName, mode, op) {
      assertValidStoreName(storeName);
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        let opResult;
        tx.oncomplete = () => resolve(opResult);
        tx.onerror = () => reject(tx.error || new Error(`IndexedDB tx failed on ${storeName}`));
        tx.onabort = () => reject(tx.error || new Error(`IndexedDB tx aborted on ${storeName}`));
        Promise.resolve(op(tx.objectStore(storeName)))
          .then((res) => { opResult = res; })
          .catch((err) => {
            try { tx.abort(); } catch (_ignore) { /* ignore */ }
            reject(err);
          });
      });
    }

    return {
      backendType: "indexeddb",
      async open() { await openDb(); },
      close() {
        if (dbInstance) dbInstance.close();
        dbInstance = null;
        dbPromise = null;
      },
      async get(storeName, key) {
        const result = await runTx(storeName, "readonly", (s) => wrapIdbRequest(s.get(key)));
        return result === undefined ? null : deepClone(result);
      },
      async getAll(storeName) {
        const result = await runTx(storeName, "readonly", (s) => wrapIdbRequest(s.getAll()));
        return Array.isArray(result) ? result.map(deepClone) : [];
      },
      put: (storeName, record) => runTx(storeName, "readwrite", (s) => wrapIdbRequest(s.put(deepClone(record)))),
      update: (storeName, key, merge) => runTx(storeName, "readwrite", async (s) => {
        const row = merge((await wrapIdbRequest(s.get(key))) ?? null);
        if (row) await wrapIdbRequest(s.put(row));
        return row;
      }),
      add: (storeName, record) => runTx(storeName, "readwrite", (s) => wrapIdbRequest(s.add(deepClone(record)))),
      bulkPut: (storeName, records) =>
        runTx(storeName, "readwrite", async (s) => {
          let count = 0;
          for (const record of records) {
            await wrapIdbRequest(s.put(deepClone(record)));
            count += 1;
          }
          return count;
        }),
      async delete(storeName, key) {
        await runTx(storeName, "readwrite", (s) => wrapIdbRequest(s.delete(key)));
      },
      async clear(storeName) {
        await runTx(storeName, "readwrite", (s) => wrapIdbRequest(s.clear()));
      },
      async count(storeName) {
        const total = await runTx(storeName, "readonly", (s) => wrapIdbRequest(s.count()));
        return typeof total === "number" ? total : 0;
      },
    };
  }

  function createStore(options) {
    const opts = options || {};
    const clock = typeof opts.now === "function" ? opts.now : defaultNowIso;
    const globalIdb = typeof root !== "undefined" && root && root.indexedDB ? root.indexedDB : null;
    const idbFactory = opts.useMemory ? null : opts.indexedDB || globalIdb;
    const adapter =
      opts.adapter ||
      (idbFactory
        ? createIndexedDbAdapter({ indexedDB: idbFactory, dbName: opts.dbName || DB_NAME, dbVersion: opts.dbVersion || DB_VERSION })
        : createMemoryAdapter());

    async function upsertChannel(raw) {
      if (!raw || typeof raw !== "object") throw new Error("Channel record must be an object");
      const channelId = sanitizeChannelId(raw.channel_id);
      if (!channelId) throw new Error("Invalid channel_id");
      return adapter.update(STORE_NAMES.CHANNELS, channelId, existing => {
        const merged = {
          channel_id: channelId,
          title: sanitizeText(raw.title, 300) || (existing ? existing.title : ""),
          handle: sanitizeText(raw.handle, 128) || (existing ? existing.handle : ""),
          subscribed: typeof raw.subscribed === "boolean" ? raw.subscribed : existing ? Boolean(existing.subscribed) : true,
          source: sanitizeText(raw.source, 64) || (existing ? existing.source : "manual"),
          updated_at: sanitizeIsoString(raw.updated_at) || clock(),
        };
        if (existing?.last_refreshed_at) merged.last_refreshed_at = existing.last_refreshed_at;
        return merged;
      });
    }
    async function recordChannelRefresh(channelId, attemptedAt) {
      const timestamp = sanitizeIsoString(attemptedAt);
      const nextMs = timestamp ? Date.parse(timestamp) : NaN;
      if (!sanitizeChannelId(channelId) || !Number.isFinite(nextMs)) throw new Error("Invalid channel refresh attempt");
      await adapter.update(STORE_NAMES.CHANNELS, channelId, existing =>
        existing && !(Date.parse(existing.last_refreshed_at) >= nextMs)
          ? { ...existing, last_refreshed_at: timestamp } : null);
    }

    async function upsertVideo(raw, videoOpts) {
      if (!raw || typeof raw !== "object") throw new Error("Video record must be an object");
      const videoId = Domain.sanitizeVideoId(raw.video_id);
      if (!videoId) throw new Error("Invalid video_id");
      const existing = await adapter.get(STORE_NAMES.VIDEOS, videoId);
      const cleanTitle = sanitizeText(raw.title, 500);
      const cleanThumb = Domain.sanitizeThumbnailUrl(raw.thumbnail_url);
      const existingThumb = existing ? Domain.sanitizeThumbnailUrl(existing.thumbnail_url) : null;
      const cleanDuration = sanitizeDuration(raw.duration_seconds);

      let resolvedTitle = cleanTitle || (existing && existing.title ? existing.title : videoId);
      if (existing && existing.title && existing.title !== videoId && cleanTitle === videoId) {
        resolvedTitle = existing.title;
      }

      const cleanDesc = sanitizeText(raw.description, 360) || (existing && existing.description ? existing.description : null);
      const cleanChTitle = sanitizeText(raw.channel_title, 300) || (existing && existing.channel_title ? existing.channel_title : "");
      const cleanViews = typeof raw.view_count === "number" && Number.isFinite(raw.view_count) && raw.view_count >= 0 ? Math.floor(raw.view_count) : existing && typeof existing.view_count === "number" ? existing.view_count : null;
      const merged = {
        video_id: videoId, channel_id: sanitizeChannelId(raw.channel_id) || (existing ? existing.channel_id : null),
        channel_title: cleanChTitle, title: resolvedTitle, description: cleanDesc, view_count: cleanViews,
        published_at: sanitizeIsoString(raw.published_at) || (existing ? existing.published_at : null),
        duration_seconds: cleanDuration !== null ? cleanDuration : existing ? existing.duration_seconds : null,
        thumbnail_url: cleanThumb || existingThumb || (videoOpts && videoOpts.defaultThumbnail ? defaultThumbnailUrl(videoId) : null),
        source_bucket: mergeSourceBucket(existing ? existing.source_bucket : null, raw.source_bucket),
        topic_terms: mergeTopicTerms(existing ? existing.topic_terms : [], raw.topic_terms),
        updated_at: sanitizeIsoString(raw.updated_at) || clock(),
      };
      await adapter.put(STORE_NAMES.VIDEOS, merged);
      return deepClone(merged);
    }

    async function recordWatchSignal(raw) {
      if (!raw || typeof raw !== "object") throw new Error("Watch signal must be an object");
      const videoId = Domain.sanitizeVideoId(raw.video_id);
      if (!videoId) throw new Error("Invalid video_id for watch signal");
      const rawWatched = Number(raw.watched_seconds);
      const rawRatio = Number(raw.completion_ratio);
      const record = {
        video_id: videoId,
        channel_id: sanitizeChannelId(raw.channel_id),
        watched_seconds: Number.isFinite(rawWatched) && rawWatched > 0 ? Math.round(rawWatched * 100) / 100 : 0,
        completion_ratio: Number.isFinite(rawRatio) ? Math.min(1, Math.max(0, Math.round(rawRatio * 10000) / 10000)) : 0,
        watched_at: sanitizeIsoString(raw.watched_at) || clock(),
      };
      const id = await adapter.add(STORE_NAMES.WATCH_SIGNALS, record);
      return deepClone(Object.assign({ id }, record));
    }

    const getByKey = (storeName, sanitize, id) => {
      const clean = sanitize(id);
      return clean ? adapter.get(storeName, clean) : Promise.resolve(null);
    };
    const delByKey = (storeName, sanitize, id) => {
      const clean = sanitize(id);
      return clean ? adapter.delete(storeName, clean) : Promise.resolve();
    };
    async function batchUpsert(fn, records, extra) {
      const saved = [];
      for (const rec of records || []) saved.push(await fn(rec, extra));
      return saved;
    }

    return {
      backendType: adapter.backendType,
      adapter,
      open: () => adapter.open(),
      close: () => adapter.close(),
      async clearAll() {
        for (const name of STORE_LIST) await adapter.clear(name);
      },
      async getStats() {
        const stats = {};
        for (const name of STORE_LIST) stats[name] = await adapter.count(name);
        return stats;
      },

      upsertChannel,
      recordChannelRefresh,
      upsertChannels: (records) => batchUpsert(upsertChannel, records),
      getChannel: (id) => getByKey(STORE_NAMES.CHANNELS, sanitizeChannelId, id),
      async listChannels(filter) {
        const rows = await adapter.getAll(STORE_NAMES.CHANNELS);
        const out = filter && filter.subscribedOnly ? rows.filter((r) => Boolean(r.subscribed)) : rows;
        return out.sort((a, b) => (a.channel_id < b.channel_id ? -1 : a.channel_id > b.channel_id ? 1 : 0));
      },
      deleteChannel: (id) => delByKey(STORE_NAMES.CHANNELS, sanitizeChannelId, id),
      upsertVideo,
      upsertVideos: (records, videoOpts) => batchUpsert(upsertVideo, records, videoOpts),
      getVideo: (id) => getByKey(STORE_NAMES.VIDEOS, Domain.sanitizeVideoId, id),
      async listVideos(filter) {
        const f = filter || {};
        let rows = await adapter.getAll(STORE_NAMES.VIDEOS);
        if (f.channelId) rows = rows.filter((r) => r.channel_id === f.channelId);
        if (f.sourceBucket) rows = rows.filter((r) => r.source_bucket === f.sourceBucket);
        rows.sort((a, b) => (b.published_at || b.updated_at || "").localeCompare(a.published_at || a.updated_at || ""));
        return typeof f.limit === "number" && f.limit > 0 ? rows.slice(0, Math.floor(f.limit)) : rows;
      },
      deleteVideo: (id) => delByKey(STORE_NAMES.VIDEOS, Domain.sanitizeVideoId, id),
      async pruneVideos(maxVideos) {
        const cap = typeof maxVideos === "number" && Number.isFinite(maxVideos) && maxVideos > 0 ? Math.floor(maxVideos) : MAX_CATALOG_VIDEOS;
        const rows = await adapter.getAll(STORE_NAMES.VIDEOS);
        if (rows.length <= cap) return 0;
        const seeds = new Set((await adapter.getAll(STORE_NAMES.EXPLICIT_SEEDS)).map((s) => s && s.video_id).filter(Boolean));
        const prunable = rows
          .filter((r) => r && r.video_id && !seeds.has(r.video_id) && r.source_bucket !== "seeds")
          .sort((a, b) => (b.published_at || b.updated_at || "").localeCompare(a.published_at || a.updated_at || ""));
        const excess = rows.length - cap;
        const toDelete = prunable.slice(Math.max(0, prunable.length - excess));
        for (const row of toDelete) await adapter.delete(STORE_NAMES.VIDEOS, row.video_id);
        return toDelete.length;
      },

      recordWatchSignal,
      async listWatchSignals(filter) {
        const f = filter || {};
        let rows = await adapter.getAll(STORE_NAMES.WATCH_SIGNALS);
        if (f.videoId) rows = rows.filter((r) => r.video_id === f.videoId);
        if (f.channelId) rows = rows.filter((r) => r.channel_id === f.channelId);
        if (f.since) rows = rows.filter((r) => (r.watched_at || "") >= f.since);
        rows.sort((a, b) => (b.watched_at || "").localeCompare(a.watched_at || "") || (b.id || 0) - (a.id || 0));
        return typeof f.limit === "number" && f.limit > 0 ? rows.slice(0, Math.floor(f.limit)) : rows;
      },
      deleteWatchSignal: (id) => adapter.delete(STORE_NAMES.WATCH_SIGNALS, id),

      putChannelRule: (rule) => adapter.put(STORE_NAMES.CHANNEL_RULES, rule),
      getChannelRule: (id) => getByKey(STORE_NAMES.CHANNEL_RULES, sanitizeChannelId, id),
      listChannelRules: () => adapter.getAll(STORE_NAMES.CHANNEL_RULES),
      deleteChannelRule: (id) => delByKey(STORE_NAMES.CHANNEL_RULES, sanitizeChannelId, id),
      putExplicitSeed: (seed) => adapter.put(STORE_NAMES.EXPLICIT_SEEDS, seed),
      getExplicitSeed: (id) => getByKey(STORE_NAMES.EXPLICIT_SEEDS, Domain.sanitizeVideoId, id),
      listExplicitSeeds: () => adapter.getAll(STORE_NAMES.EXPLICIT_SEEDS),
      deleteExplicitSeed: (id) => delByKey(STORE_NAMES.EXPLICIT_SEEDS, Domain.sanitizeVideoId, id),

      async getSetting(key, fallback) {
        const cleanKey = sanitizeText(key, 128);
        if (!cleanKey) return fallback === undefined ? null : fallback;
        const entry = await adapter.get(STORE_NAMES.SETTINGS, cleanKey);
        return entry ? deepClone(entry.value) : fallback === undefined ? null : fallback;
      },
      async setSetting(key, value) {
        const cleanKey = sanitizeText(key, 128);
        if (!cleanKey) throw new Error("Setting key must be a non-empty string");
        const record = { key: cleanKey, value: deepClone(value), updated_at: clock() };
        await adapter.put(STORE_NAMES.SETTINGS, record);
        return deepClone(record);
      },
      deleteSetting: (key) => delByKey(STORE_NAMES.SETTINGS, (k) => sanitizeText(k, 128) || null, key),
      async getAllSettings() {
        const out = {};
        for (const row of await adapter.getAll(STORE_NAMES.SETTINGS)) {
          if (row && typeof row.key === "string") out[row.key] = deepClone(row.value);
        }
        return out;
      },
    };
  }

  const exported = Object.freeze({
    DB_NAME, DB_VERSION, STORE_NAMES, STORE_SCHEMA,
    STORE_LIST, DEFAULT_MIX_CONFIG, DEFAULT_ENGINE_MODE, CHANNEL_RULE_ACTIONS, MIN_CHANNEL_WEIGHT,
    MAX_CHANNEL_WEIGHT, sanitizeChannelId, sanitizeText, sanitizeIsoString, sanitizeWeight, sanitizeTopicTerms,
    defaultThumbnailUrl, createMemoryAdapter, createIndexedDbAdapter, createStore,
  });

  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  if (root && typeof root === "object") root.YtDebloatEngineStore = exported;
  if (typeof window !== "undefined" && window && window !== root) window.YtDebloatEngineStore = exported;
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
