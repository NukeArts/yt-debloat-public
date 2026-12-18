"use strict";

if (typeof globalThis.YtDebloatDomain === "undefined" && typeof require === "function") {
  globalThis.YtDebloatDomain = require("../domain_shared.js");
}
if (typeof globalThis.YtDebloatEngineStore === "undefined" && typeof require === "function") {
  globalThis.YtDebloatEngineStore = require("./store.js");
}

/**
 * Rules, mix configuration, explicit seeds, and bounded schema-validated JSON
 * backup/restore helpers built on top of `extension/engine/store.js`.
 */
(function initYtDebloatEngineRulesStore(root) {
  const Domain = root.YtDebloatDomain;
  const StoreMod = root.YtDebloatEngineStore;
  if (!Domain || !StoreMod) {
    throw new Error("YtDebloatDomain and YtDebloatEngineStore must be loaded first");
  }

  const BACKUP_FORMAT = "yt-debloat-standalone-backup";
  const BACKUP_SCHEMA_VERSION = 1;
  const MAX_BACKUP_BYTES = 1024 * 1024;
  const MAX_BACKUP_RULES = 5000;
  const MAX_BACKUP_SEEDS = 1000;
  const MAX_BACKUP_CHANNELS = 5000;
  const MAX_JSON_DEPTH = 16;

  const VALID_ENGINE_MODES = Object.freeze(["standalone", "backend"]);
  const ACTION_DEFAULT_WEIGHTS = Object.freeze({ boost: 1.5, normal: 1.0, quarantine: 0.25, mute: 0.1 });
  const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  const PCT_KEYS = Object.freeze(["subscription_pct", "related_pct", "serendipity_pct", "seeds_pct"]);

  function defaultNowIso() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  function makeError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
  }

  function isPlainObject(val) {
    if (!val || typeof val !== "object" || Array.isArray(val)) return false;
    const proto = Object.getPrototypeOf(val);
    return proto === Object.prototype || proto === null;
  }

  function utf8ByteLength(str) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(str).length;
    if (typeof Buffer !== "undefined") return Buffer.byteLength(str, "utf8");
    return str.length;
  }

  function inspectSafety(value, depth) {
    if (depth > MAX_JSON_DEPTH) return "Backup JSON exceeds maximum nesting depth.";
    if (value === null || typeof value !== "object") return null;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        const err = inspectSafety(value[i], depth + 1);
        if (err) return err;
      }
      return null;
    }
    for (const key of Object.keys(value)) {
      if (UNSAFE_KEYS.has(key)) return `Backup JSON contains forbidden key "${key}".`;
      const err = inspectSafety(value[key], depth + 1);
      if (err) return err;
    }
    return null;
  }

  function validateMixConfig(input, baseConfig) {
    if (!isPlainObject(input)) return { ok: false, error: "mix_config must be a plain object." };
    const base = isPlainObject(baseConfig) ? baseConfig : StoreMod.DEFAULT_MIX_CONFIG;
    const pick = (k) => (input[k] !== undefined ? input[k] : base[k]);
    const merged = {
      subscription_pct: pick("subscription_pct"),
      related_pct: pick("related_pct"),
      serendipity_pct: pick("serendipity_pct"),
      seeds_pct: pick("seeds_pct"),
      use_liked_as_seeds: pick("use_liked_as_seeds"),
      decay_gamma: pick("decay_gamma"),
      max_per_channel: pick("max_per_channel"),
      decay_window_days: pick("decay_window_days"),
    };

    let pctTotal = 0;
    for (const key of PCT_KEYS) {
      const v = merged[key];
      if (!Number.isInteger(v) || v < 0 || v > 100) {
        return { ok: false, error: `${key} must be an integer between 0 and 100.` };
      }
      pctTotal += v;
    }
    if (pctTotal !== 100) {
      return { ok: false, error: `Mix bucket percentages must sum to 100 (got ${pctTotal}).` };
    }
    if (typeof merged.use_liked_as_seeds !== "boolean") {
      return { ok: false, error: "use_liked_as_seeds must be a boolean." };
    }
    if (typeof merged.decay_gamma !== "number" || !Number.isFinite(merged.decay_gamma) || merged.decay_gamma < 0.05 || merged.decay_gamma > 1.0) {
      return { ok: false, error: "decay_gamma must be a finite number between 0.05 and 1.0." };
    }
    if (!Number.isInteger(merged.max_per_channel) || merged.max_per_channel < 1 || merged.max_per_channel > 10) {
      return { ok: false, error: "max_per_channel must be an integer between 1 and 10." };
    }
    if (!Number.isInteger(merged.decay_window_days) || merged.decay_window_days < 1 || merged.decay_window_days > 90) {
      return { ok: false, error: "decay_window_days must be an integer between 1 and 90." };
    }
    return { ok: true, value: merged };
  }

  function validateChannelRule(raw, nowIso) {
    if (!isPlainObject(raw)) return { ok: false, error: "Channel rule must be an object." };
    const channelId = StoreMod.sanitizeChannelId(raw.channel_id);
    if (!channelId) return { ok: false, error: "Channel rule has invalid channel_id." };
    const action = typeof raw.action === "string" ? raw.action.trim().toLowerCase() : "";
    if (!StoreMod.CHANNEL_RULE_ACTIONS.includes(action)) {
      return { ok: false, error: `Invalid channel rule action "${String(raw.action)}" (expected boost|normal|quarantine|mute).` };
    }
    let weight;
    if (raw.weight === undefined || raw.weight === null) {
      weight = ACTION_DEFAULT_WEIGHTS[action];
    } else if (typeof raw.weight !== "number" || !Number.isFinite(raw.weight) || raw.weight <= 0) {
      return { ok: false, error: `Invalid weight for channel ${channelId}.` };
    } else {
      weight = StoreMod.sanitizeWeight(raw.weight);
    }
    return {
      ok: true,
      value: {
        channel_id: channelId,
        action,
        weight,
        updated_at: StoreMod.sanitizeIsoString(raw.updated_at) || nowIso,
      },
    };
  }

  function validateExplicitSeed(raw, nowIso) {
    if (!isPlainObject(raw)) return { ok: false, error: "Explicit seed must be an object." };
    const videoId = Domain.sanitizeVideoId(raw.video_id);
    if (!videoId) return { ok: false, error: "Explicit seed has invalid video_id." };
    return {
      ok: true,
      value: {
        video_id: videoId,
        title: StoreMod.sanitizeText(raw.title, 500),
        channel_id: StoreMod.sanitizeChannelId(raw.channel_id),
        added_at: StoreMod.sanitizeIsoString(raw.added_at) || nowIso,
      },
    };
  }

  function validateBackupChannel(raw, nowIso) {
    if (!isPlainObject(raw)) return { ok: false, error: "Backup channel entry must be an object." };
    const channelId = StoreMod.sanitizeChannelId(raw.channel_id);
    if (!channelId) return { ok: false, error: "Backup channel has invalid channel_id." };
    if (raw.subscribed !== undefined && typeof raw.subscribed !== "boolean") {
      return { ok: false, error: `Channel ${channelId} subscribed flag must be a boolean.` };
    }
    return {
      ok: true,
      value: {
        channel_id: channelId,
        title: StoreMod.sanitizeText(raw.title, 300),
        handle: StoreMod.sanitizeText(raw.handle, 128),
        subscribed: raw.subscribed === undefined ? true : raw.subscribed,
        source: StoreMod.sanitizeText(raw.source, 64) || "backup",
        updated_at: StoreMod.sanitizeIsoString(raw.updated_at) || nowIso,
      },
    };
  }

  function validateArraySection(rawArr, fieldName, maxCount, itemValidator, nowIso) {
    if (!Array.isArray(rawArr)) {
      return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: `${fieldName} must be an array.` };
    }
    if (rawArr.length > maxCount) {
      return { ok: false, code: "BACKUP_TOO_LARGE", error: `${fieldName} count (${rawArr.length}) exceeds limit (${maxCount}).` };
    }
    const items = [];
    for (let i = 0; i < rawArr.length; i += 1) {
      const check = itemValidator(rawArr[i], nowIso);
      if (!check.ok) {
        return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: `${fieldName}[${i}]: ${check.error}` };
      }
      items.push(check.value);
    }
    return { ok: true, items };
  }

  function parseBoundedBackupInput(rawInput, maxBytes) {
    if (typeof rawInput === "string") {
      const byteLength = utf8ByteLength(rawInput);
      if (byteLength === 0) return { ok: false, code: "BACKUP_INVALID_JSON", error: "Backup JSON cannot be empty." };
      if (byteLength > maxBytes) {
        return { ok: false, code: "BACKUP_TOO_LARGE", error: `Backup size (${byteLength} bytes) exceeds limit (${maxBytes} bytes).` };
      }
      try {
        return { ok: true, parsed: JSON.parse(rawInput), byteLength };
      } catch (_err) {
        return { ok: false, code: "BACKUP_INVALID_JSON", error: "Backup is not valid JSON." };
      }
    }
    if (isPlainObject(rawInput)) {
      const serialized = JSON.stringify(rawInput);
      const byteLength = utf8ByteLength(serialized);
      if (byteLength > maxBytes) {
        return { ok: false, code: "BACKUP_TOO_LARGE", error: `Backup size (${byteLength} bytes) exceeds limit (${maxBytes} bytes).` };
      }
      return { ok: true, parsed: JSON.parse(serialized), byteLength };
    }
    return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: "Backup input must be a JSON string or plain object." };
  }

  function validateBackupSettings(settings) {
    if (!isPlainObject(settings)) return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: "Backup settings must be an object." };
    const mixCheck = validateMixConfig(settings.mix_config, StoreMod.DEFAULT_MIX_CONFIG);
    if (!mixCheck.ok) return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: mixCheck.error };

    let engineMode = StoreMod.DEFAULT_ENGINE_MODE;
    if (settings.engine_mode !== undefined) {
      if (!VALID_ENGINE_MODES.includes(settings.engine_mode)) {
        return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: `Invalid engine_mode "${String(settings.engine_mode)}".` };
      }
      engineMode = settings.engine_mode;
    }

    let lastRefreshAt = null;
    if (settings.last_refresh_at !== undefined && settings.last_refresh_at !== null) {
      const cleanRefresh = StoreMod.sanitizeIsoString(settings.last_refresh_at);
      if (!cleanRefresh) return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: "settings.last_refresh_at must be a valid ISO timestamp or null." };
      lastRefreshAt = cleanRefresh;
    }

    return { ok: true, value: { mix_config: mixCheck.value, engine_mode: engineMode, last_refresh_at: lastRefreshAt } };
  }

  function validateBackupPayload(rawInput, opts) {
    const options = opts || {};
    const maxBytes = typeof options.maxBytes === "number" && options.maxBytes > 0 ? Math.floor(options.maxBytes) : MAX_BACKUP_BYTES;
    const nowIso = typeof options.now === "function" ? options.now() : defaultNowIso();

    const inputCheck = parseBoundedBackupInput(rawInput, maxBytes);
    if (!inputCheck.ok) return inputCheck;
    const { parsed, byteLength } = inputCheck;

    if (!isPlainObject(parsed)) return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: "Backup root must be a JSON object." };
    const safetyErr = inspectSafety(parsed, 0);
    if (safetyErr) return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: safetyErr };
    if (parsed.format !== BACKUP_FORMAT) {
      return { ok: false, code: "BACKUP_INVALID_SCHEMA", error: `Unsupported backup format "${String(parsed.format)}".` };
    }
    if (parsed.schema_version !== BACKUP_SCHEMA_VERSION) {
      return { ok: false, code: "BACKUP_UNSUPPORTED_VERSION", error: `Unsupported backup schema_version "${String(parsed.schema_version)}".` };
    }

    const settingsCheck = validateBackupSettings(parsed.settings);
    if (!settingsCheck.ok) return settingsCheck;

    const rulesCheck = validateArraySection(parsed.channel_rules, "channel_rules", MAX_BACKUP_RULES, validateChannelRule, nowIso);
    if (!rulesCheck.ok) return rulesCheck;

    const seedsCheck = validateArraySection(parsed.explicit_seeds, "explicit_seeds", MAX_BACKUP_SEEDS, validateExplicitSeed, nowIso);
    if (!seedsCheck.ok) return seedsCheck;

    let channels = null;
    if (parsed.channels !== undefined) {
      const chCheck = validateArraySection(parsed.channels, "channels", MAX_BACKUP_CHANNELS, validateBackupChannel, nowIso);
      if (!chCheck.ok) return chCheck;
      channels = chCheck.items;
    }

    return {
      ok: true,
      byte_length: byteLength,
      data: {
        format: BACKUP_FORMAT,
        schema_version: BACKUP_SCHEMA_VERSION,
        exported_at: StoreMod.sanitizeIsoString(parsed.exported_at) || nowIso,
        settings: settingsCheck.value,
        channel_rules: rulesCheck.items,
        explicit_seeds: seedsCheck.items,
        channels,
      },
    };
  }

  function createRulesStore(store, options) {
    if (!store || typeof store.getSetting !== "function") {
      throw new Error("A valid YtDebloatEngineStore instance is required");
    }
    const opts = options || {};
    const clock = typeof opts.now === "function" ? opts.now : defaultNowIso;

    async function getMixConfig() {
      const stored = await store.getSetting("mix_config", null);
      if (!stored) return Object.assign({}, StoreMod.DEFAULT_MIX_CONFIG);
      const check = validateMixConfig(stored, StoreMod.DEFAULT_MIX_CONFIG);
      return check.ok ? check.value : Object.assign({}, StoreMod.DEFAULT_MIX_CONFIG);
    }

    async function updateMixConfig(patch) {
      const check = validateMixConfig(patch, await getMixConfig());
      if (!check.ok) throw makeError("INVALID_MIX_CONFIG", check.error);
      await store.setSetting("mix_config", check.value);
      return Object.assign({}, check.value);
    }

    async function resetMixConfig() {
      const defaults = Object.assign({}, StoreMod.DEFAULT_MIX_CONFIG);
      await store.setSetting("mix_config", defaults);
      return defaults;
    }

    async function getEngineMode() {
      const raw = await store.getSetting("engine_mode", StoreMod.DEFAULT_ENGINE_MODE);
      const cleaned = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      if (cleaned === "standalone") return "standalone";
      if (cleaned === "backend" || cleaned === "remote") return "backend";
      return StoreMod.DEFAULT_ENGINE_MODE;
    }

    async function setEngineMode(mode) {
      if (!VALID_ENGINE_MODES.includes(mode)) {
        throw makeError("INVALID_ENGINE_MODE", `Invalid engine_mode "${String(mode)}" (expected standalone|backend).`);
      }
      await store.setSetting("engine_mode", mode);
      return mode;
    }

    async function getLastRefreshAt() {
      return StoreMod.sanitizeIsoString(await store.getSetting("last_refresh_at", null));
    }

    async function setLastRefreshAt(isoString) {
      if (isoString === null || isoString === undefined) {
        await store.setSetting("last_refresh_at", null);
        return null;
      }
      const clean = StoreMod.sanitizeIsoString(isoString);
      if (!clean) throw makeError("INVALID_TIMESTAMP", "last_refresh_at must be an ISO timestamp string.");
      await store.setSetting("last_refresh_at", clean);
      return clean;
    }

    async function setChannelRule(channelId, ruleInput) {
      const raw = typeof ruleInput === "string"
        ? { channel_id: channelId, action: ruleInput }
        : Object.assign({}, ruleInput, { channel_id: channelId });
      const check = validateChannelRule(raw, clock());
      if (!check.ok) throw makeError("INVALID_CHANNEL_RULE", check.error);
      await store.putChannelRule(check.value);
      return Object.assign({}, check.value);
    }

    async function listChannelRules(filter) {
      const all = await store.listChannelRules();
      const action = filter && typeof filter.action === "string" ? filter.action : null;
      const out = action ? all.filter((r) => r.action === action) : all;
      return out.sort((a, b) => (a.channel_id < b.channel_id ? -1 : a.channel_id > b.channel_id ? 1 : 0));
    }

    async function addExplicitSeed(rawSeed) {
      const check = validateExplicitSeed(rawSeed, clock());
      if (!check.ok) throw makeError("INVALID_EXPLICIT_SEED", check.error);
      await store.putExplicitSeed(check.value);
      return Object.assign({}, check.value);
    }

    async function listExplicitSeeds() {
      const all = await store.listExplicitSeeds();
      return all.sort((a, b) => (b.added_at || "").localeCompare(a.added_at || ""));
    }

    async function exportBackup(exportOpts) {
      const eOpts = exportOpts || {};
      const includeChannels = eOpts.includeChannels !== false;
      const maxBytes = typeof eOpts.maxBytes === "number" && eOpts.maxBytes > 0 ? Math.floor(eOpts.maxBytes) : MAX_BACKUP_BYTES;
      const [mixConfig, engineMode, lastRefreshAt, rules, seeds, channels] = await Promise.all([
        getMixConfig(),
        getEngineMode(),
        getLastRefreshAt(),
        listChannelRules(),
        listExplicitSeeds(),
        includeChannels ? store.listChannels() : Promise.resolve([]),
      ]);
      const exportedAt = clock();
      const payload = {
        format: BACKUP_FORMAT,
        schema_version: BACKUP_SCHEMA_VERSION,
        exported_at: exportedAt,
        settings: { mix_config: mixConfig, engine_mode: engineMode, last_refresh_at: lastRefreshAt },
        channel_rules: rules,
        explicit_seeds: seeds,
        channels,
      };
      const json = JSON.stringify(payload, null, 2);
      const byteLength = utf8ByteLength(json);
      if (byteLength > maxBytes) {
        throw makeError("BACKUP_TOO_LARGE", `Exported backup (${byteLength} bytes) exceeds limit (${maxBytes} bytes).`);
      }
      return {
        json,
        byte_length: byteLength,
        schema_version: BACKUP_SCHEMA_VERSION,
        exported_at: exportedAt,
        counts: { channel_rules: rules.length, explicit_seeds: seeds.length, channels: channels.length },
      };
    }

    async function importBackup(jsonOrObj, importOpts) {
      const iOpts = importOpts || {};
      const mode = iOpts.mode || "replace";
      if (mode !== "replace" && mode !== "merge") {
        throw makeError("INVALID_IMPORT_MODE", `Invalid import mode "${String(mode)}".`);
      }
      const check = validateBackupPayload(jsonOrObj, { maxBytes: iOpts.maxBytes, now: clock });
      if (!check.ok) throw makeError(check.code || "BACKUP_INVALID_SCHEMA", check.error);

      const data = check.data;
      if (mode === "replace") {
        await store.adapter.clear(StoreMod.STORE_NAMES.CHANNEL_RULES);
        await store.adapter.clear(StoreMod.STORE_NAMES.EXPLICIT_SEEDS);
        if (Array.isArray(data.channels)) await store.adapter.clear(StoreMod.STORE_NAMES.CHANNELS);
      }
      if (data.channel_rules.length > 0) await store.adapter.bulkPut(StoreMod.STORE_NAMES.CHANNEL_RULES, data.channel_rules);
      if (data.explicit_seeds.length > 0) await store.adapter.bulkPut(StoreMod.STORE_NAMES.EXPLICIT_SEEDS, data.explicit_seeds);
      if (Array.isArray(data.channels) && data.channels.length > 0) {
        await store.adapter.bulkPut(StoreMod.STORE_NAMES.CHANNELS, data.channels);
      }
      await store.setSetting("mix_config", data.settings.mix_config);
      await store.setSetting("engine_mode", data.settings.engine_mode);
      await store.setSetting("last_refresh_at", data.settings.last_refresh_at);

      return {
        ok: true,
        mode,
        schema_version: data.schema_version,
        imported: {
          channel_rules: data.channel_rules.length,
          explicit_seeds: data.explicit_seeds.length,
          channels: Array.isArray(data.channels) ? data.channels.length : 0,
        },
        settings: data.settings,
      };
    }

    return {
      getMixConfig,
      updateMixConfig,
      resetMixConfig,
      getEngineMode,
      setEngineMode,
      getLastRefreshAt,
      setLastRefreshAt,
      setChannelRule,
      boostChannel: (id, weight) => setChannelRule(id, { action: "boost", weight: weight === undefined ? ACTION_DEFAULT_WEIGHTS.boost : weight }),
      quarantineChannel: (id, weight) => setChannelRule(id, { action: "quarantine", weight: weight === undefined ? ACTION_DEFAULT_WEIGHTS.quarantine : weight }),
      muteChannel: (id) => setChannelRule(id, { action: "mute", weight: ACTION_DEFAULT_WEIGHTS.mute }),
      getChannelRule: (id) => store.getChannelRule(id),
      resetChannelRule: (id) => store.deleteChannelRule(id),
      deleteChannelRule: (id) => store.deleteChannelRule(id),
      listChannelRules,
      addExplicitSeed,
      getExplicitSeed: (id) => store.getExplicitSeed(id),
      removeExplicitSeed: (id) => store.deleteExplicitSeed(id),
      listExplicitSeeds,
      exportBackup,
      importBackup,
      validateBackupPayload: (rawInput, optsOverride) =>
        validateBackupPayload(rawInput, Object.assign({ now: clock }, optsOverride)),
    };
  }

  const exported = Object.freeze({
    BACKUP_FORMAT,
    BACKUP_SCHEMA_VERSION,
    MAX_BACKUP_BYTES,
    MAX_BACKUP_RULES,
    MAX_BACKUP_SEEDS,
    MAX_BACKUP_CHANNELS,
    VALID_ENGINE_MODES,
    ACTION_DEFAULT_WEIGHTS,
    validateMixConfig,
    validateChannelRule,
    validateExplicitSeed,
    validateBackupPayload,
    createRulesStore,
  });
  if (root && typeof root === "object") root.YtDebloatEngineRulesStore = exported;
  if (root.window && root.window !== root) root.window.YtDebloatEngineRulesStore = exported;
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
