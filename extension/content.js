"use strict";

(function initYtDebloatContent(root) {
  // Content-module dependency layers (loaded and registered in strict order):
  //   Layer 1 (Core state & DOM slots): autoplay_and_state -> dom_slots -> host_watchdog
  //   Layer 2 (Actions & rendering):    actions_and_toasts -> render_chrome -> render_feed
  //   Layer 3 (Sync & SPA navigation):  sync -> navigation
  const CONTENT_MODULE_ORDER = [
    "autoplay_and_state",
    "dom_slots",
    "host_watchdog",
    "actions_and_toasts",
    "render_chrome",
    "render_feed",
    "sync",
    "bucket_feed",
    "explore_feed",
    "navigation",
  ];

  if (typeof require === "function") {
    if (typeof root.YtDebloatHelpers === "undefined") {
      root.YtDebloatHelpers = require("./dom_helpers.js");
    }
    if (typeof root.YtDebloatRuntimeClient === "undefined") {
      root.YtDebloatRuntimeClient = require("./runtime_client.js");
    }
    if (typeof root.YtDebloatSubExtractor === "undefined") {
      root.YtDebloatSubExtractor = require("./sub_extractor.js");
    }
    if (typeof root.YtDebloatShadowStylesBase === "undefined") {
      root.YtDebloatShadowStylesBase = require("./content/shadow_styles_base.js");
    }
    if (typeof root.YtDebloatShadowStylesCards === "undefined") {
      root.YtDebloatShadowStylesCards = require("./content/shadow_styles_cards.js");
    }
    if (typeof root.YtDebloatShadowStylesOverlays === "undefined") {
      root.YtDebloatShadowStylesOverlays = require("./content/shadow_styles_overlays.js");
    }
    root.YtDebloatContentModules = root.YtDebloatContentModules || {};
    for (const modName of CONTENT_MODULE_ORDER) {
      if (!root.YtDebloatContentModules[modName]) {
        root.YtDebloatContentModules[modName] = require(`./content/${modName}.js`);
      }
    }
  }

  const Helpers = root.YtDebloatHelpers;
  const HOST_ID = "yt-debloat-host";
  const HIDDEN_ATTR = "data-yt-debloat-hidden";
  const PREV_DISPLAY_ATTR = "data-yt-debloat-prev-display";
  const WAIT_TIMEOUT_MS = 6000;
  const TOAST_DURATION_MS = 6500;
  const PAGE_DATA_DEBOUNCE_MS = 0;
  const MAX_RECOVERY_ATTEMPTS = 3;
  const RECOVERY_WINDOW_MS = 2000;
  const AUTOPLAY_STORAGE_KEY = "yt_debloat_autoplay";
  const AUTOPLAY_COUNTDOWN_SECONDS = 5;

  const SHADOW_STYLES =
    (root.YtDebloatShadowStylesBase || "") +
    (root.YtDebloatShadowStylesCards || "") +
    (root.YtDebloatShadowStylesOverlays || "");

  const RuntimeClient = root.YtDebloatRuntimeClient || {};

  function sendRuntimeMessage(payload) {
    if (typeof RuntimeClient.sendRuntimeMessage === "function") {
      return RuntimeClient.sendRuntimeMessage(payload, {
        includeProxyEnvelope: true,
        unavailableError: "Extension messaging unavailable.",
        noResponseError: "Empty proxy response.",
        sendFailureError: "Failed to contact extension worker.",
      });
    }
    return Promise.resolve({
      ok: false,
      status: 0,
      data: null,
      error: "Extension messaging unavailable.",
      offline: true,
    });
  }

  function createYouTubeController(env) {
    const win = env && env.window ? env.window : root;
    const doc = env && env.document ? env.document : win.document;
    const apiCall =
      env && typeof env.apiCall === "function"
        ? env.apiCall
        : (req) => sendRuntimeMessage(Object.assign({ type: "API_REQUEST" }, req));
    const openSettings =
      env && typeof env.openSettings === "function"
        ? env.openSettings
        : () => sendRuntimeMessage({ type: "OPEN_OPTIONS" });
    const getConfig =
      env && typeof env.getConfig === "function"
        ? env.getConfig
        : () => sendRuntimeMessage({ type: "GET_CONFIG" });
    const storageImpl =
      (env && env.storage) ||
      (typeof chrome !== "undefined" && chrome.storage ? chrome.storage : null);
    const subExtractor =
      (env && env.subExtractor) || root.YtDebloatSubExtractor || null;
    const fetchImpl =
      env && typeof env.fetch === "function"
        ? env.fetch
        : typeof win.fetch === "function"
          ? win.fetch.bind(win)
          : typeof fetch === "function"
            ? fetch
            : null;

    const session = Helpers.createSessionState();
    session.watchMeta = null;
    session.loadingLiveRelated = false;
    session.liveRelatedSeq = 0;
    session.liveRelatedVideoId = null;
    const hiddenNativeMap = new Map();

    // Flat controller state (kept flat for test/module ergonomics, grouped by primary owner).
    const state = {
      // Navigation & Route (owned by navigation.js, autoplay_and_state.js)
      navGen: 0,
      navInFlight: false,
      enabledHydrated: false,
      currentRoute: null,
      lastLocationHref: "",
      lastNavigationTarget: null,
      hasLoadedRouteKey: null,

      // Feed, Filter & Shuffle (owned by sync.js, actions_and_toasts.js, navigation.js)
      items: [],
      quotaSummary: null,
      activeFilter: Helpers.FILTER_ALL,
      offline: false,
      offlineMessage: "",
      shufflingFeed: false,
      shuffleSeq: 0,
      bucketItems: {}, // owned by bucket_feed.js
      bucketSeq: 0,
      bucketLoading: false,
      pendingWeightChannels: new Set(),

      // Subscription Sync (owned by sync.js, navigation.js)
      syncingSubs: false,
      syncStatus: null,
      pendingAutoSync: false,

      // DOM Observers & Host Recovery (owned by dom_slots.js, host_watchdog.js, navigation.js)
      activeObserver: null,
      activeWaitTimer: null,
      activeWaitCheck: null,
      hostWatchdogs: [],
      ownDomMutationDepth: 0,
      integrityScheduled: false,
      recoveringHost: false,
      recoveryAttempts: 0,
      recoveryWindowStart: 0,
      pageDataTimer: null,

      // Overlay & Undo Timers (owned by actions_and_toasts.js)
      toastTimer: null,
      activeWhyTrigger: null,
      undoHandler: null,

      // Shadow DOM Element Refs (owned by host_watchdog.js, render_feed.js, actions_and_toasts.js)
      hostEl: null,
      shadowRoot: null,
      whyPopoverEl: null,
      tooltipEl: null,
      toastEl: null,
      sidebarUndoEl: null,

      // Autoplay & Theme Hooks (owned by autoplay_and_state.js, navigation.js)
      autoplayEnabled: true,
      autoplayCountdownSec: 0,
      autoplayNextItem: null,
      autoplayTimer: null,
      autoplayBannerEl: null,
      watchedVideoEl: null,
      watchedVideoHandlers: null,
      themeObserver: null,
    };

    const navigateImpl =
      env && typeof env.navigate === "function"
        ? env.navigate
        : (url) => {
            if (win && win.location && typeof win.location.assign === "function") {
              win.location.assign(url);
            } else if (win && win.location) {
              win.location.href = url;
            }
          };

    // Shared internal controller API registry populated by CONTENT_MODULE_ORDER:
    //   autoplay_and_state: theme detection, autoplay countdown, storage/enabled & backend meta
    //   dom_slots:          slot discovery, visibility predicates & native hide/restore
    //   host_watchdog:      Shadow DOM host lifecycle, ancestor watchdogs & integrity recovery
    //   actions_and_toasts: filter, tooltip, Why popover, undo toasts, ignore/weight/channel rules
    //   render_chrome:      utility bar & verified update-notice banner builders
    //   render_feed:        Shadow DOM feed/watch/offline/empty-state rendering (renderCurrentState)
    //   bucket_feed:        per-bucket full-page fetch, cache and shuffle
    //   sync:               feed refresh, shuffle, subscription & liked-video sync workflows
    //   navigation:         SPA navigation lifecycle, runtime messages & global listeners
    const api = {};
    const ctx = {
      env,
      win,
      doc,
      Helpers,
      SHADOW_STYLES,
      HOST_ID,
      HIDDEN_ATTR,
      PREV_DISPLAY_ATTR,
      WAIT_TIMEOUT_MS,
      TOAST_DURATION_MS,
      PAGE_DATA_DEBOUNCE_MS,
      MAX_RECOVERY_ATTEMPTS,
      RECOVERY_WINDOW_MS,
      AUTOPLAY_STORAGE_KEY,
      AUTOPLAY_COUNTDOWN_SECONDS,
      sendRuntimeMessage,
      apiCall,
      openSettings,
      getConfig,
      storageImpl,
      subExtractor,
      fetchImpl,
      navigateImpl,
      session,
      hiddenNativeMap,
      state,
      api,
    };

    const mods = root.YtDebloatContentModules || {};
    for (const modName of CONTENT_MODULE_ORDER) {
      if (typeof mods[modName] === "function") {
        mods[modName](ctx);
      }
    }

    return {
      state,
      session,
      hydrateEnabledState: api.hydrateEnabledState,
      setEnabledState: api.setEnabledState,
      setAutoplayEnabled: api.setAutoplayEnabled,
      readWatchMetadataFromDom: api.readWatchMetadataFromDom,
      fetchLiveRelatedForCurrentWatch: api.fetchLiveRelatedForCurrentWatch,
      syncHostTheme: api.syncHostTheme,
      detectYouTubeTheme: api.detectYouTubeTheme,
      handleWatchVideoEnded: api.handleWatchVideoEnded,
      cancelAutoplayCountdown: api.cancelAutoplayCountdown,
      pickNextAutoplayVideo: api.pickNextAutoplayVideo,
      handleStorageChanged: api.handleStorageChanged,
      handleNavigation: api.handleNavigation,
      handlePageDataUpdated: api.handlePageDataUpdated,
      ensureHostIntegrity: api.ensureHostIntegrity,
      refreshActiveFeed: api.refreshActiveFeed,
      handleShuffleFeed: api.handleShuffleFeed,
      handleSyncSubscriptions: api.handleSyncSubscriptions,
      handleSyncLikedVideos: api.handleSyncLikedVideos,
      handleRuntimeMessage: api.handleRuntimeMessage,
      handleIgnoreCard: api.handleIgnoreCard,
      handleChannelRule: api.handleChannelRule,
      handleChannelWeightStep: api.handleChannelWeightStep,
      restoreAllNativeElements: api.restoreAllNativeElements,
      unmountHost: api.unmountHost,
      attachGlobalListeners: api.attachGlobalListeners,
      openWhyPopover: api.openWhyPopover,
      closeWhyPopover: api.closeWhyPopover,
      setCategoryFilter: api.setCategoryFilter,
      enterExploreMode: api.enterExploreMode,
      exitExploreMode: api.exitExploreMode,
      toggleExploreMode: api.toggleExploreMode,
      selectExploreCategory: api.selectExploreCategory,
      refreshExploreCategory: api.refreshExploreCategory,
      getExploreState: api.getExploreState,
      isElementConnected: api.isElementConnected,
      isElementVisible: api.isElementVisible,
      findHomeSlot: api.findHomeSlot,
      findWatchSlot: api.findWatchSlot,
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      HOST_ID,
      SHADOW_STYLES,
      createYouTubeController,
    };
  }

  // Auto-bootstrap when running as a YouTube content script
  if (
    typeof window !== "undefined" &&
    typeof document !== "undefined" &&
    window.location &&
    window.location.hostname === "www.youtube.com"
  ) {
    const controller = createYouTubeController({ window, document });
    controller.attachGlobalListeners();
    controller.handleNavigation().catch(() => {
      controller.restoreAllNativeElements();
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
