"use strict";

if (typeof globalThis.YtDebloatHelpers === "undefined") {
  if (typeof importScripts === "function") {
    importScripts("domain_shared.js", "dom_helpers_core.js", "dom_helpers_cards.js", "dom_helpers.js");
  } else if (typeof require === "function") {
    globalThis.YtDebloatHelpers = require("./dom_helpers.js");
  }
}
if (typeof globalThis.YtDebloatBackgroundApi === "undefined") {
  if (typeof importScripts === "function") {
    importScripts("background_api.js");
  } else if (typeof require === "function") {
    globalThis.YtDebloatBackgroundApi = require("./background_api.js");
  }
}
if (typeof globalThis.YtDebloatEngineRouter === "undefined") {
  if (typeof importScripts === "function" && globalThis.chrome) {
    importScripts(
      "sub_extractor_parsers.js",
      "engine/store.js",
      "engine/rules_store.js",
      "engine/topics.js",
      "engine/scoring.js",
      "engine/pools.js",
      "engine/ranker.js",
      "engine/rss_parser.js",
      "engine/sources.js",
      "engine/live_related.js",
      "engine/categories.js",
      "engine/router.js"
    );
  } else if (typeof require === "function") {
    globalThis.YtDebloatEngineRouter = require("./engine/router.js");
  }
}
if (typeof importScripts === "function" && globalThis.chrome?.alarms) {
  importScripts("engine/catalog_alarm.js");
  globalThis.YtDebloatCatalogAlarm.install(chrome);
}

(function initBackgroundWorker(root) {
  const Helpers = root.YtDebloatHelpers;
  const BgApi = root.YtDebloatBackgroundApi || {};
  const EngineRouter = root.YtDebloatEngineRouter || null;
  const {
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
    applyActionBadge,
    syncActionBadgeFromStorage,
    clampTimeout,
    isExtensionPageSender,
    makeProxyError,
  } = BgApi;

  const PRIVILEGED_MSG_TYPES = new Set([
    "TRIGGER_SUB_SYNC",
    "TRIGGER_LIKED_SYNC",
    "TRIGGER_SHUFFLE_FEED",
    "GET_ACTIVE_TAB_STATUS",
    "PREVIEW_MIX",
  ]);

  let memoryPendingSubSync = null;

  function sendMessageToTab(tabsImpl, tabId, payload) {
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = tabsImpl.sendMessage(tabId, payload, (response) => {
          if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message || "Tab messaging failed."));
            return;
          }
          resolve(response);
        });
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(resolve, reject);
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  function resolveSessionStorageArea(runtimeDeps) {
    return (
      (runtimeDeps && runtimeDeps.storage && runtimeDeps.storage.session) ||
      (typeof chrome !== "undefined" && chrome.storage && chrome.storage.session
        ? chrome.storage.session
        : null)
    );
  }

  async function queryYouTubeTabs(tabsImpl, options) {
    if (!tabsImpl || typeof tabsImpl.query !== "function") {
      return [];
    }
    const preferHome = Boolean(options && options.preferHome);
    let tabs = [];
    try {
      const queried = await tabsImpl.query({ url: "https://www.youtube.com/*" });
      if (Array.isArray(queried)) {
        tabs = queried.filter((t) => t && typeof t.id === "number");
      }
    } catch (_err) {
      tabs = [];
    }

    tabs.sort((a, b) => {
      const activeDiff = (b.active ? 1 : 0) - (a.active ? 1 : 0);
      if (activeDiff !== 0 || !preferHome) {
        return activeDiff;
      }
      const aHome =
        typeof a.url === "string" && /^https:\/\/www\.youtube\.com\/?(?:\?|$|#)/.test(a.url)
          ? 1
          : 0;
      const bHome =
        typeof b.url === "string" && /^https:\/\/www\.youtube\.com\/?(?:\?|$|#)/.test(b.url)
          ? 1
          : 0;
      return bHome - aHome;
    });
    return tabs;
  }

  async function sendMessageToFirstRespondingTab(tabsImpl, tabs, payload) {
    if (!tabsImpl || typeof tabsImpl.sendMessage !== "function") {
      return null;
    }
    for (const tab of tabs) {
      try {
        const response = await sendMessageToTab(tabsImpl, tab.id, payload);
        if (response && typeof response === "object") {
          return response;
        }
      } catch (_err) {
        // Content script may not be loaded in this tab; try next tab
      }
    }
    return null;
  }

  async function recordPendingSubSync(tabId, runtimeDeps) {
    const pending = {
      tabId,
      expiresAt: Date.now() + PENDING_SUB_SYNC_TTL_MS,
    };
    memoryPendingSubSync = pending;
    const sessionArea = resolveSessionStorageArea(runtimeDeps);
    if (sessionArea && typeof sessionArea.set === "function") {
      await storageAreaSet(sessionArea, { [PENDING_SUB_SYNC_KEY]: pending });
    }
  }

  async function triggerLikedSync(deps) {
    const runtimeDeps = deps || {};
    const tabsImpl =
      runtimeDeps.tabs || (typeof chrome !== "undefined" && chrome.tabs ? chrome.tabs : null);
    if (!tabsImpl || typeof tabsImpl.query !== "function") {
      return {
        ok: false,
        openedTab: false,
        error: "Browser tabs API unavailable in service worker.",
      };
    }

    const tabs = await queryYouTubeTabs(tabsImpl, { preferHome: false });
    if (tabs.length === 0) {
      if (typeof tabsImpl.create === "function") {
        try {
          await tabsImpl.create({ url: "https://www.youtube.com/playlist?list=LL", active: true });
          return {
            ok: true,
            openedTab: true,
            message: "Opened YouTube Liked Videos — click Sync Liked again once loaded.",
          };
        } catch (_err) {
          return {
            ok: false,
            openedTab: false,
            error: "Could not open YouTube to sync liked videos.",
          };
        }
      }
      return {
        ok: false,
        openedTab: false,
        error: "Open a YouTube tab first to sync liked videos.",
      };
    }

    const response = await sendMessageToFirstRespondingTab(tabsImpl, tabs, {
      type: "RUN_LIKED_SYNC",
    });
    if (response) {
      return response;
    }

    return {
      ok: false,
      openedTab: false,
      error: "Reload your YouTube tab and retry Sync Liked.",
    };
  }

  async function triggerSubscriptionSync(deps) {
    const runtimeDeps = deps || {};
    const tabsImpl =
      runtimeDeps.tabs || (typeof chrome !== "undefined" && chrome.tabs ? chrome.tabs : null);

    if (!tabsImpl || typeof tabsImpl.query !== "function") {
      return {
        ok: false,
        openedTab: false,
        error: "Browser tabs API unavailable in service worker.",
      };
    }

    const tabs = await queryYouTubeTabs(tabsImpl, { preferHome: true });
    const response = await sendMessageToFirstRespondingTab(tabsImpl, tabs, {
      type: "RUN_SUB_SYNC",
    });
    if (response) {
      return response;
    }

    if (typeof tabsImpl.create === "function") {
      try {
        const created = await tabsImpl.create({ url: YOUTUBE_SYNC_URL, active: true });
        if (created && typeof created.id === "number") {
          await recordPendingSubSync(created.id, runtimeDeps);
        }
        return {
          ok: true,
          openedTab: true,
          message: "Opened YouTube to sync your subscriptions.",
        };
      } catch (_err) {
        return {
          ok: false,
          openedTab: false,
          error: "Could not open YouTube to sync subscriptions.",
        };
      }
    }

    return {
      ok: false,
      openedTab: false,
      error: "No open YouTube tab found to sync subscriptions.",
    };
  }

  async function queryActiveTab(tabsImpl) {
    if (!tabsImpl || typeof tabsImpl.query !== "function") {
      return null;
    }
    const queries = [
      { active: true, currentWindow: true },
      { active: true, lastFocusedWindow: true },
    ];
    for (const query of queries) {
      try {
        const tabs = await tabsImpl.query(query);
        if (Array.isArray(tabs) && tabs.length > 0 && tabs[0] && typeof tabs[0].id === "number") {
          return tabs[0];
        }
      } catch (_err) {
        // try next query
      }
    }
    return null;
  }

  async function getActiveYouTubeTabStatus(deps) {
    const runtimeDeps = deps || {};
    const tabsImpl =
      runtimeDeps.tabs || (typeof chrome !== "undefined" && chrome.tabs ? chrome.tabs : null);
    const tab = await queryActiveTab(tabsImpl);
    if (
      !tab ||
      typeof tab.url !== "string" ||
      !/^https:\/\/www\.youtube\.com(?:\/|$)/.test(tab.url)
    ) {
      return {
        ok: true,
        isYouTube: false,
        isSupportedRoute: false,
        page: "other",
        tabId: tab ? tab.id : null,
      };
    }
    const route = Helpers.parseYouTubeRoute(tab.url);
    return {
      ok: true,
      isYouTube: true,
      isSupportedRoute: route.page === "home" || route.page === "watch",
      page: route.page,
      tabId: tab.id,
    };
  }

  async function triggerShuffleFeed(deps) {
    const runtimeDeps = deps || {};
    const storageImpl =
      runtimeDeps.storage ||
      (typeof chrome !== "undefined" && chrome.storage ? chrome.storage : null);
    const tabsImpl =
      runtimeDeps.tabs || (typeof chrome !== "undefined" && chrome.tabs ? chrome.tabs : null);

    const enabled = await getEnabledState(storageImpl);
    if (!enabled) {
      return {
        ok: false,
        reason: "paused",
        error: "Paused \u2014 resume to shuffle.",
      };
    }

    if (
      !tabsImpl ||
      typeof tabsImpl.query !== "function" ||
      typeof tabsImpl.sendMessage !== "function"
    ) {
      return {
        ok: false,
        reason: "tabs_unavailable",
        error: "Browser tabs API unavailable in service worker.",
      };
    }

    const tabStatus = await getActiveYouTubeTabStatus(runtimeDeps);
    if (!tabStatus.isYouTube || !tabStatus.isSupportedRoute || typeof tabStatus.tabId !== "number") {
      return {
        ok: false,
        reason: tabStatus.isYouTube ? "not_supported_route" : "not_youtube",
        error: "Open YouTube Home or Watch to shuffle.",
      };
    }

    try {
      const response = await sendMessageToTab(tabsImpl, tabStatus.tabId, { type: "SHUFFLE_FEED" });
      if (response && typeof response === "object") {
        return response;
      }
      return {
        ok: false,
        reason: "empty_response",
        error: "Reload the YouTube tab to shuffle.",
      };
    } catch (_err) {
      return {
        ok: false,
        reason: "no_content_script",
        error: "Reload the YouTube tab to shuffle.",
      };
    }
  }

  async function consumePendingSubSync(sender, runtimeDeps) {
    const senderTabId =
      sender && sender.tab && typeof sender.tab.id === "number" ? sender.tab.id : null;
    if (senderTabId === null) {
      return { ok: true, shouldSync: false };
    }
    const sessionArea = resolveSessionStorageArea(runtimeDeps);
    let pending = memoryPendingSubSync;
    if (sessionArea && typeof sessionArea.get === "function") {
      try {
        const raw = await storageAreaGet(sessionArea, [PENDING_SUB_SYNC_KEY]);
        if (raw && raw[PENDING_SUB_SYNC_KEY]) {
          pending = raw[PENDING_SUB_SYNC_KEY];
        }
      } catch (_err) {
        // fallback to memoryPendingSubSync
      }
    }
    if (
      !pending ||
      pending.tabId !== senderTabId ||
      typeof pending.expiresAt !== "number" ||
      Date.now() >= pending.expiresAt
    ) {
      return { ok: true, shouldSync: false };
    }
    memoryPendingSubSync = null;
    if (sessionArea && typeof sessionArea.remove === "function") {
      try {
        await new Promise((resolve) => {
          const maybe = sessionArea.remove(PENDING_SUB_SYNC_KEY, () => resolve());
          if (maybe && typeof maybe.then === "function") {
            maybe.then(() => resolve(), () => resolve());
          }
        });
      } catch (_err) {
        // ignore remove errors
      }
    }
    return { ok: true, shouldSync: true };
  }

  function dispatchAsyncMessage(promise, sendResponse, fallbackResponse) {
    promise
      .then((res) => sendResponse(res))
      .catch(() => sendResponse(fallbackResponse));
    return true;
  }

  function validateRuntimeSender(msg, sender) {
    if (
      sender &&
      typeof sender === "object" &&
      typeof chrome !== "undefined" &&
      chrome.runtime &&
      chrome.runtime.id &&
      sender.id &&
      sender.id !== chrome.runtime.id
    ) {
      return { ok: false, error: "Unauthorized sender." };
    }

    const isPrivilegedMsg = PRIVILEGED_MSG_TYPES.has(msg.type);
    const hasExtensionRuntime = Boolean(
      typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id
    );
    if (isPrivilegedMsg && (sender || hasExtensionRuntime) && !isExtensionPageSender(sender)) {
      return {
        ok: false,
        error: "Privileged extension action requires extension page sender.",
      };
    }

    return null;
  }

  const DEFAULT_MODE = "standalone";

  async function getEngineMode() {
    return DEFAULT_MODE;
  }

  function isStandaloneAdminPath(rawPath) {
    if (typeof rawPath !== "string") return false;
    try {
      const parsed = new URL(rawPath, "http://standalone.local");
      if (parsed.origin !== "http://standalone.local") return false;
      const pathname = parsed.pathname.replace(/\/+$/, "");
      return (
        pathname === "/api/backup" ||
        pathname.startsWith("/api/backup/") ||
        pathname === "/api/mix-config" ||
        pathname.startsWith("/api/mix-config/") ||
        pathname === "/api/seeds" ||
        pathname.startsWith("/api/seeds/") ||
        pathname === "/api/categories/settings"
      );
    } catch (_err) {
      return false;
    }
  }

  async function notifyYouTubeTabs(payload, deps) {
    const runtimeDeps = deps || {};
    const tabsImpl =
      runtimeDeps.tabs || (typeof chrome !== "undefined" && chrome.tabs ? chrome.tabs : null);
    if (!tabsImpl || typeof tabsImpl.query !== "function" || typeof tabsImpl.sendMessage !== "function") {
      return { ok: true };
    }
    const tabs = await queryYouTubeTabs(tabsImpl, { preferHome: false });
    for (const tab of tabs) {
      sendMessageToTab(tabsImpl, tab.id, payload).catch(() => {});
    }
    return { ok: true };
  }

  function notifyYouTubeTabsRefresh(deps) {
    return notifyYouTubeTabs({ type: "REFRESH_ACTIVE_FEED" }, deps);
  }

  function isLiveFeedMutation(method, rawPath) {
    const upper = typeof method === "string" ? method.trim().toUpperCase() : "GET";
    if (upper === "GET" || typeof rawPath !== "string") return false;
    return (
      rawPath.startsWith("/api/mix-config") ||
      rawPath.startsWith("/api/seeds") ||
      rawPath.startsWith("/api/rules")
    );
  }

  async function dispatchApiRequest(msg, runtimeDeps, sender) {
    if (isStandaloneAdminPath(msg.path) && !isExtensionPageSender(sender)) {
      return makeProxyError("Admin standalone API route requires extension page sender.", {
        status: 403,
        unauthorized: true,
        mode: "standalone",
      });
    }
    if (!EngineRouter || typeof EngineRouter.handleStandaloneApiRequest !== "function") {
      return makeProxyError("Standalone engine router unavailable.", { offline: true });
    }
    const res = await EngineRouter.handleStandaloneApiRequest(
      msg.method || "GET",
      msg.path,
      msg.body,
      runtimeDeps
    );
    if (res && res.ok && isExtensionPageSender(sender) && isLiveFeedMutation(msg.method, msg.path)) {
      notifyYouTubeTabsRefresh(runtimeDeps).catch(() => {});
    }
    return res;
  }

  function dispatchRuntimeRoute(msg, sender, sendResponse, runtimeDeps, storageImpl) {
    if (msg.type === "CONSUME_PENDING_SUB_SYNC") {
      return dispatchAsyncMessage(consumePendingSubSync(sender, runtimeDeps), sendResponse, {
        ok: true,
        shouldSync: false,
      });
    }

    const asyncRoutes = {
      API_REQUEST: () =>
        dispatchAsyncMessage(
          dispatchApiRequest(msg, runtimeDeps, sender, storageImpl),
          sendResponse,
          makeProxyError("Unexpected proxy error.", { offline: true })
        ),
      TRIGGER_SUB_SYNC: () =>
        dispatchAsyncMessage(triggerSubscriptionSync(runtimeDeps), sendResponse, {
          ok: false,
          openedTab: false,
          error: "Unexpected subscription sync error.",
        }),
      TRIGGER_LIKED_SYNC: () =>
        dispatchAsyncMessage(triggerLikedSync(runtimeDeps), sendResponse, {
          ok: false,
          openedTab: false,
          error: "Unexpected liked videos sync error.",
        }),
      TRIGGER_SHUFFLE_FEED: () =>
        dispatchAsyncMessage(triggerShuffleFeed(runtimeDeps), sendResponse, {
          ok: false,
          reason: "error",
          error: "Unexpected feed shuffle error.",
        }),
      PREVIEW_MIX: () =>
        dispatchAsyncMessage(
          notifyYouTubeTabs({ type: "PREVIEW_MIX", mix: msg.mix || null }, runtimeDeps),
          sendResponse,
          { ok: true }
        ),
      GET_ACTIVE_TAB_STATUS: () =>
        dispatchAsyncMessage(getActiveYouTubeTabStatus(runtimeDeps), sendResponse, {
          ok: true,
          isYouTube: false,
          isSupportedRoute: false,
          page: "other",
          tabId: null,
        }),
      GET_CONFIG: () =>
        dispatchAsyncMessage(
          Promise.all([
            getEnabledState(storageImpl),
            (async () => {
              if (!storageImpl || !storageImpl.local) return true;
              const k = Helpers.STORAGE_KEY_EXPLORE_ENABLED || "exploreEnabled";
              const res = await storageAreaGet(storageImpl.local, [k]);
              return typeof res[k] === "boolean" ? res[k] : true;
            })(),
          ]).then(([enabled, exploreEnabled]) => ({
            ok: true,
            mode: DEFAULT_MODE,
            enabled,
            exploreEnabled,
          })),
          sendResponse,
          { ok: true, mode: DEFAULT_MODE, enabled: true, exploreEnabled: true }
        ),
    };

    if (Object.prototype.hasOwnProperty.call(asyncRoutes, msg.type)) {
      return asyncRoutes[msg.type]();
    }
    return null;
  }

  function handleRuntimeMessage(message, sender, sendResponse, deps) {
    const msg = message && typeof message === "object" ? message : {};
    const runtimeDeps = deps || {};
    const storageImpl =
      runtimeDeps.storage ||
      (typeof chrome !== "undefined" && chrome.storage ? chrome.storage : null);

    const authError = validateRuntimeSender(msg, sender);
    if (authError) {
      sendResponse(authError);
      return false;
    }

    const handledAsync = dispatchRuntimeRoute(msg, sender, sendResponse, runtimeDeps, storageImpl);
    if (handledAsync !== null) {
      return handledAsync;
    }

    if (msg.type === "OPEN_OPTIONS") {
      try {
        if (
          typeof chrome !== "undefined" &&
          chrome.runtime &&
          typeof chrome.runtime.openOptionsPage === "function"
        ) {
          chrome.runtime.openOptionsPage();
        }
        sendResponse({ ok: true });
      } catch (_err) {
        sendResponse({ ok: false, error: "Could not open options page." });
      }
      return false;
    }

    sendResponse({
      ok: false,
      status: 0,
      data: null,
      error: "Unsupported message type.",
      offline: false,
    });
    return false;
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) =>
      handleRuntimeMessage(message, sender, sendResponse)
    );
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onInstalled) {
    chrome.runtime.onInstalled.addListener(() => {
      syncActionBadgeFromStorage().catch(() => {});
    });
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onStartup) {
    chrome.runtime.onStartup.addListener(() => {
      syncActionBadgeFromStorage().catch(() => {});
    });
  }

  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (
        areaName === "local" &&
        changes &&
        Object.prototype.hasOwnProperty.call(changes, Helpers.STORAGE_KEY_ENABLED)
      ) {
        applyActionBadge(
          Helpers.normalizeEnabledState(changes[Helpers.STORAGE_KEY_ENABLED].newValue)
        ).catch(() => {});
      }
    });
  }

  if (typeof chrome !== "undefined" && chrome.action && chrome.storage) {
    syncActionBadgeFromStorage().catch(() => {});
  }

  const exported = {
    DEFAULT_TIMEOUT_MS,
    MIN_TIMEOUT_MS,
    MAX_TIMEOUT_MS,
    YOUTUBE_SYNC_URL,
    BADGE_OFF_TEXT,
    BADGE_OFF_BG,
    BADGE_OFF_TEXT_COLOR,
    storageAreaSet,
    clampTimeout,
    getEnabledState,
    applyActionBadge,
    syncActionBadgeFromStorage,
    getEngineMode,
    isExtensionPageSender,
    dispatchApiRequest,
    handleStandaloneApiRequest: EngineRouter ? EngineRouter.handleStandaloneApiRequest : null,
    queryYouTubeTabs,
    triggerLikedSync,
    triggerSubscriptionSync,
    consumePendingSubSync,
    getActiveYouTubeTabStatus,
    triggerShuffleFeed,
    handleRuntimeMessage,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatBackground = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
