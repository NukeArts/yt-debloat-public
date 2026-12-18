"use strict";

if (typeof globalThis.YtDebloatHelpers === "undefined") {
  if (typeof importScripts === "function") {
    importScripts("domain_shared.js", "dom_helpers_core.js", "dom_helpers_cards.js", "dom_helpers.js");
  } else if (typeof require === "function") {
    globalThis.YtDebloatHelpers = require("./dom_helpers.js");
  }
}

(function initBackgroundApi(root) {
  const Helpers = root.YtDebloatHelpers;
  const DEFAULT_TIMEOUT_MS = 5000;
  const MIN_TIMEOUT_MS = 500;
  const MAX_TIMEOUT_MS = 60000;
  const YOUTUBE_SYNC_URL = "https://www.youtube.com/";
  const PENDING_SUB_SYNC_KEY = "pendingSubSync";
  const PENDING_SUB_SYNC_TTL_MS = 30000;
  const BADGE_OFF_TEXT = "OFF";
  const BADGE_OFF_BG = "#374b66";
  const BADGE_OFF_TEXT_COLOR = "#eef3f9";

  async function storageAreaGet(area, keys) {
    if (!area || typeof area.get !== "function") {
      return {};
    }
    try {
      const result = await area.get(keys);
      return result && typeof result === "object" ? result : {};
    } catch (_err) {
      return {};
    }
  }

  async function storageAreaSet(area, items) {
    if (!area || typeof area.set !== "function") {
      return false;
    }
    try {
      await area.set(items);
      return true;
    } catch (_err) {
      return false;
    }
  }

  async function getEnabledState(storage) {
    const key = Helpers.STORAGE_KEY_ENABLED;
    if (!storage || !storage.local) {
      return true;
    }
    const result = await storageAreaGet(storage.local, [key]);
    return Helpers.normalizeEnabledState(result[key]);
  }

  async function safeActionCall(fn, arg) {
    if (typeof fn !== "function") {
      return;
    }
    try {
      const maybe = fn(arg);
      if (maybe && typeof maybe.then === "function") {
        await maybe;
      }
    } catch (_err) {
      // Ignore action API errors in unsupported environments
    }
  }

  async function applyActionBadge(enabled, actionImpl) {
    const isEnabled = Helpers.normalizeEnabledState(enabled);
    const action =
      actionImpl || (typeof chrome !== "undefined" && chrome.action ? chrome.action : null);
    const badgeText = isEnabled ? "" : BADGE_OFF_TEXT;
    if (!action) {
      return { ok: false, enabled: isEnabled, badgeText };
    }
    await safeActionCall(
      typeof action.setBadgeText === "function" ? action.setBadgeText.bind(action) : null,
      { text: badgeText }
    );
    if (!isEnabled) {
      await safeActionCall(
        typeof action.setBadgeBackgroundColor === "function"
          ? action.setBadgeBackgroundColor.bind(action)
          : null,
        { color: BADGE_OFF_BG }
      );
      await safeActionCall(
        typeof action.setBadgeTextColor === "function"
          ? action.setBadgeTextColor.bind(action)
          : null,
        { color: BADGE_OFF_TEXT_COLOR }
      );
    }
    return { ok: true, enabled: isEnabled, badgeText };
  }

  async function syncActionBadgeFromStorage(deps) {
    const runtimeDeps = deps || {};
    const storageImpl =
      runtimeDeps.storage ||
      (typeof chrome !== "undefined" && chrome.storage ? chrome.storage : null);
    const actionImpl =
      runtimeDeps.action || (typeof chrome !== "undefined" && chrome.action ? chrome.action : null);
    const enabled = await getEnabledState(storageImpl);
    return applyActionBadge(enabled, actionImpl);
  }

  function clampTimeout(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return DEFAULT_TIMEOUT_MS;
    }
    return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(value)));
  }

  function isExtensionPageSender(sender) {
    if (!sender || typeof sender !== "object") {
      return false;
    }
    const runtimeBase =
      typeof chrome !== "undefined" &&
      chrome.runtime &&
      typeof chrome.runtime.getURL === "function"
        ? chrome.runtime.getURL("")
        : "";
    if (
      typeof chrome !== "undefined" &&
      chrome.runtime &&
      chrome.runtime.id &&
      sender.id &&
      sender.id !== chrome.runtime.id
    ) {
      return false;
    }
    if (runtimeBase) {
      if (typeof sender.url !== "string" || !sender.url.startsWith(runtimeBase)) {
        return false;
      }
      if (
        sender.tab &&
        (typeof sender.tab.url !== "string" || !sender.tab.url.startsWith(runtimeBase))
      ) {
        return false;
      }
      return true;
    }
    const senderUrl = typeof sender.url === "string" ? sender.url : "";
    const tabUrl = sender.tab && typeof sender.tab.url === "string" ? sender.tab.url : "";
    if (/^(?:chrome|moz)-extension:\/\//i.test(senderUrl)) {
      return !sender.tab || !tabUrl || /^(?:chrome|moz)-extension:\/\//i.test(tabUrl);
    }
    if (sender.tab) {
      return false;
    }
    if (senderUrl && !/^(?:chrome|moz)-extension:\/\//i.test(senderUrl)) {
      return false;
    }
    return true;
  }

  function makeProxyError(error, opts) {
    return Object.assign(
      {
        ok: false,
        status: 0,
        data: null,
        error,
        offline: false,
        unauthorized: false,
      },
      opts || {}
    );
  }

  const exported = {
    DEFAULT_TIMEOUT_MS,
    MIN_TIMEOUT_MS,
    MAX_TIMEOUT_MS,
    YOUTUBE_SYNC_URL,
    PENDING_SUB_SYNC_KEY,
    PENDING_SUB_SYNC_TTL_MS,
    BADGE_OFF_TEXT,
    BADGE_OFF_BG,
    BADGE_OFF_TEXT_COLOR,
    storageAreaGet,
    storageAreaSet,
    getEnabledState,
    safeActionCall,
    applyActionBadge,
    syncActionBadgeFromStorage,
    clampTimeout,
    isExtensionPageSender,
    makeProxyError,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatBackgroundApi = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
