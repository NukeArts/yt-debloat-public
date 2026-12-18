"use strict";

if (typeof globalThis.YtDebloatRuntimeClient === "undefined" && typeof require === "function") {
  globalThis.YtDebloatRuntimeClient = require("../runtime_client.js");
}

(function initContent_autoplay_and_state(root) {
  function register(ctx) {
    const {
      win,
      doc,
      Helpers,
      AUTOPLAY_STORAGE_KEY,
      AUTOPLAY_COUNTDOWN_SECONDS,
      storageImpl,
      navigateImpl,
      session,
      state,
      api,
    } = ctx;

    function detectYouTubeTheme() {
      const rootEl = doc && doc.documentElement ? doc.documentElement : null;
      if (!rootEl) {
        return "dark";
      }
      if (typeof rootEl.hasAttribute === "function" && rootEl.hasAttribute("dark")) {
        return "dark";
      }
      const explicitLight =
        (typeof rootEl.hasAttribute === "function" && rootEl.hasAttribute("light")) ||
        (typeof rootEl.getAttribute === "function" &&
          (rootEl.getAttribute("data-yt-light") === "1" ||
            rootEl.getAttribute("theme") === "light"));
      const hasYtdApp =
        typeof doc.querySelector === "function" && Boolean(doc.querySelector("ytd-app"));
      if (explicitLight || hasYtdApp) {
        return "light";
      }
      return "dark";
    }

    function syncHostTheme() {
      const theme = detectYouTubeTheme();
      if (state.hostEl && typeof state.hostEl.setAttribute === "function") {
        state.hostEl.setAttribute("data-yt-theme", theme);
      }
      return theme;
    }

    function isExplicitPlaylist() {
      try {
        const search = win && win.location && win.location.search ? String(win.location.search) : "";
        const params = new URLSearchParams(search);
        return Boolean(params.get("list"));
      } catch (_err) {
        return false;
      }
    }

    function isYouTubeNativeAutoplayOn() {
      if (!doc || typeof doc.querySelector !== "function") {
        return false;
      }
      const btn = doc.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');
      return Boolean(btn);
    }

    function turnOffYouTubeNativeAutoplay() {
      if (!doc || typeof doc.querySelector !== "function") {
        return false;
      }
      const btn = doc.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');
      if (btn && typeof btn.click === "function") {
        btn.click();
        return true;
      }
      return false;
    }

    function cancelNativeEndscreenAutonav() {
      if (!doc || typeof doc.querySelector !== "function") {
        return false;
      }
      const cancelBtn = doc.querySelector("button.ytp-autonav-endscreen-upnext-cancel-button");
      if (cancelBtn && typeof cancelBtn.click === "function") {
        cancelBtn.click();
        return true;
      }
      return false;
    }

    function pickNextAutoplayVideo() {
      const currentId =
        state.currentRoute && state.currentRoute.videoId ? String(state.currentRoute.videoId) : "";
      const candidates = Array.isArray(state.items) ? state.items : [];
      for (const item of candidates) {
        if (item && item.video_id && String(item.video_id) !== currentId) {
          return item;
        }
      }
      return null;
    }

    function cancelAutoplayCountdown() {
      if (state.autoplayTimer !== null) {
        win.clearInterval(state.autoplayTimer);
        state.autoplayTimer = null;
      }
      state.autoplayCountdownSec = 0;
      state.autoplayNextItem = null;
      renderAutoplayCountdownBanner();
    }

    function renderAutoplayCountdownBanner() {
      const banner = state.autoplayBannerEl;
      if (!banner) {
        return;
      }
      while (banner.firstChild) {
        banner.removeChild(banner.firstChild);
      }
      if (!state.autoplayNextItem || state.autoplayCountdownSec <= 0) {
        banner.classList.add("is-hidden");
        return;
      }
      const nextItem = state.autoplayNextItem;
      banner.classList.remove("is-hidden");
      banner.appendChild(
        Helpers.createEl(
          doc,
          "span",
          { className: "ytd-autoplay-countdown-copy" },
          `Up Next in ${state.autoplayCountdownSec}s: ${nextItem.title || nextItem.video_id}`
        )
      );
      const actions = Helpers.createEl(doc, "div", { className: "ytd-autoplay-countdown-actions" });
      const playNowBtn = Helpers.createEl(
        doc,
        "button",
        { type: "button", className: "ytd-btn-primary", "data-action": "autoplay-play-now" },
        "Play Now"
      );
      playNowBtn.addEventListener("click", () => {
        const targetId = nextItem.video_id;
        cancelAutoplayCountdown();
        navigateImpl(`/watch?v=${encodeURIComponent(targetId)}`);
      });
      const cancelBtn = Helpers.createEl(
        doc,
        "button",
        { type: "button", className: "ytd-btn-quiet", "data-action": "autoplay-cancel" },
        "Cancel"
      );
      cancelBtn.addEventListener("click", () => {
        cancelAutoplayCountdown();
      });
      actions.appendChild(playNowBtn);
      actions.appendChild(cancelBtn);
      banner.appendChild(actions);
    }

    function handleWatchVideoEnded() {
      if (
        !state.currentRoute ||
        state.currentRoute.page !== "watch" ||
        session.nativeMode ||
        !state.autoplayEnabled ||
        isExplicitPlaylist()
      ) {
        return false;
      }
      const nextItem = pickNextAutoplayVideo();
      if (!nextItem) {
        return false;
      }
      cancelNativeEndscreenAutonav();
      cancelAutoplayCountdown();
      state.autoplayNextItem = nextItem;
      state.autoplayCountdownSec = AUTOPLAY_COUNTDOWN_SECONDS;
      renderAutoplayCountdownBanner();
      state.autoplayTimer = win.setInterval(() => {
        if (
          !state.autoplayEnabled ||
          session.nativeMode ||
          isExplicitPlaylist() ||
          !state.autoplayNextItem
        ) {
          cancelAutoplayCountdown();
          return;
        }
        state.autoplayCountdownSec -= 1;
        if (state.autoplayCountdownSec <= 0) {
          const targetId = state.autoplayNextItem.video_id;
          cancelAutoplayCountdown();
          navigateImpl(`/watch?v=${encodeURIComponent(targetId)}`);
        } else {
          renderAutoplayCountdownBanner();
        }
      }, 1000);
      return true;
    }

    function detachWatchVideoListener() {
      if (state.watchedVideoEl && state.watchedVideoHandlers) {
        const vid = state.watchedVideoEl;
        if (typeof vid.removeEventListener === "function") {
          vid.removeEventListener("ended", state.watchedVideoHandlers.onEnded);
          vid.removeEventListener("play", state.watchedVideoHandlers.onInteract);
          vid.removeEventListener("seeking", state.watchedVideoHandlers.onInteract);
        }
      }
      state.watchedVideoEl = null;
      state.watchedVideoHandlers = null;
    }

    function attachWatchVideoListener() {
      if (!doc || typeof doc.querySelector !== "function") {
        return;
      }
      const videoEl = doc.querySelector("video.html5-main-video") || doc.querySelector("video");
      if (!videoEl || videoEl === state.watchedVideoEl) {
        return;
      }
      detachWatchVideoListener();
      if (typeof videoEl.addEventListener !== "function") {
        return;
      }
      const handlers = {
        onEnded: () => {
          handleWatchVideoEnded();
        },
        onInteract: () => {
          if (state.autoplayTimer !== null) {
            cancelAutoplayCountdown();
          }
        },
      };
      videoEl.addEventListener("ended", handlers.onEnded);
      videoEl.addEventListener("play", handlers.onInteract);
      videoEl.addEventListener("seeking", handlers.onInteract);
      state.watchedVideoEl = videoEl;
      state.watchedVideoHandlers = handlers;
    }

    async function hydrateAutoplayPreference() {
      if (hasLocalStorageArea()) {
        try {
          const res = await storageImpl.local.get([AUTOPLAY_STORAGE_KEY]);
          if (res && Object.prototype.hasOwnProperty.call(res, AUTOPLAY_STORAGE_KEY)) {
            state.autoplayEnabled = Boolean(res[AUTOPLAY_STORAGE_KEY]);
            return state.autoplayEnabled;
          }
        } catch (_err) {
          // fallback below
        }
      }
      try {
        if (win && win.localStorage) {
          const raw = win.localStorage.getItem(AUTOPLAY_STORAGE_KEY);
          if (raw === "0" || raw === "false") {
            state.autoplayEnabled = false;
          } else if (raw === "1" || raw === "true") {
            state.autoplayEnabled = true;
          }
        }
      } catch (_err) {
        // ignore storage errors
      }
      return state.autoplayEnabled;
    }

    function setAutoplayEnabled(nextEnabled) {
      state.autoplayEnabled = Boolean(nextEnabled);
      if (!state.autoplayEnabled) {
        cancelAutoplayCountdown();
      }
      if (storageImpl && storageImpl.local && typeof storageImpl.local.set === "function") {
        try {
          const p = storageImpl.local.set({ [AUTOPLAY_STORAGE_KEY]: state.autoplayEnabled });
          if (p && typeof p.catch === "function") {
            p.catch(() => {});
          }
        } catch (_err) {
          // ignore
        }
      }
      try {
        if (win && win.localStorage) {
          win.localStorage.setItem(AUTOPLAY_STORAGE_KEY, state.autoplayEnabled ? "1" : "0");
        }
      } catch (_err) {
        // ignore
      }
      const slot =
        state.currentRoute && state.currentRoute.page === "watch"
          ? api.findWatchSlot()
          : api.findHomeSlot();
      if (slot) {
        api.renderCurrentState(slot);
      }
    }

    function hasLocalStorageArea() {
      return Boolean(
        storageImpl && storageImpl.local && typeof storageImpl.local.get === "function"
      );
    }

    async function readEnabledFromStorage() {
      if (!hasLocalStorageArea()) {
        return !session.nativeMode;
      }
      try {
        const key = Helpers.STORAGE_KEY_ENABLED;
        const result = await storageImpl.local.get([key]);
        if (result && Object.prototype.hasOwnProperty.call(result, key)) {
          return Helpers.normalizeEnabledState(result[key]);
        }
        return true;
      } catch (_err) {
        return true;
      }
    }

    const VIEW_MODE_KEY = "yt_debloat_view_mode";
    const SORT_BY_KEY = "yt_debloat_sort_by";
    const SORT_DIR_KEY = "yt_debloat_sort_dir";

    async function hydrateFeedDisplayPrefs() {
      if (!hasLocalStorageArea()) return;
      try {
        const exploreKey = Helpers.STORAGE_KEY_EXPLORE_ENABLED || "exploreEnabled";
        const res = await storageImpl.local.get([VIEW_MODE_KEY, SORT_BY_KEY, SORT_DIR_KEY, exploreKey]);
        if (res && typeof res === "object") {
          if (res[VIEW_MODE_KEY]) session.viewMode = Helpers.normalizeViewMode(res[VIEW_MODE_KEY]);
          if (res[SORT_BY_KEY]) session.sortBy = Helpers.normalizeSortBy(res[SORT_BY_KEY]);
          if (res[SORT_DIR_KEY]) session.sortDir = Helpers.normalizeSortDir(res[SORT_DIR_KEY], session.sortBy);
          if (Object.prototype.hasOwnProperty.call(res, exploreKey)) {
            session.exploreEnabled =
              typeof Helpers.normalizeExploreEnabled === "function"
                ? Helpers.normalizeExploreEnabled(res[exploreKey])
                : typeof res[exploreKey] === "boolean"
                  ? res[exploreKey]
                  : true;
          }
        }
      } catch (_err) {
        // ignore storage read error
      }
    }

    function persistFeedDisplayPrefs() {
      if (storageImpl && storageImpl.local && typeof storageImpl.local.set === "function") {
        try {
          const p = storageImpl.local.set({
            [VIEW_MODE_KEY]: session.viewMode,
            [SORT_BY_KEY]: session.sortBy,
            [SORT_DIR_KEY]: session.sortDir,
          });
          if (p && typeof p.catch === "function") p.catch(() => {});
        } catch (_err) {
          // ignore
        }
      }
    }

    function setViewMode(nextMode) {
      const normalized = Helpers.normalizeViewMode(nextMode);
      if (session.viewMode === normalized) return normalized;
      session.viewMode = normalized;
      persistFeedDisplayPrefs();
      api.hideTooltip();
      api.closeWhyPopover(false);
      api.renderCurrentStatePreservingScroll();
      return normalized;
    }

    function setSortState(nextSortBy, nextSortDir) {
      const sortBy = Helpers.normalizeSortBy(nextSortBy);
      const sortDir = Helpers.normalizeSortDir(nextSortDir, sortBy);
      session.sortBy = sortBy;
      session.sortDir = sortDir;
      persistFeedDisplayPrefs();
      api.hideTooltip();
      api.closeWhyPopover(false);
      api.renderCurrentStatePreservingScroll();
      return { sortBy, sortDir };
    }

    function syncPausedSessionFlag(enabled) {
      try {
        if (!win || !win.sessionStorage) return;
        if (enabled) win.sessionStorage.removeItem("yt_debloat_paused");
        else win.sessionStorage.setItem("yt_debloat_paused", "1");
      } catch (_err) {
        // ignore sessionStorage errors
      }
    }

    async function hydrateEnabledState() {
      const enabled = await readEnabledFromStorage();
      session.nativeMode = !enabled;
      syncPausedSessionFlag(enabled);
      state.enabledHydrated = true;
      await hydrateAutoplayPreference();
      await hydrateFeedDisplayPrefs();
      return enabled;
    }

    function persistEnabledState(enabled) {
      const normalized = Helpers.normalizeEnabledState(enabled);
      if (storageImpl && storageImpl.local && typeof storageImpl.local.set === "function") {
        try {
          const maybePromise = storageImpl.local.set({
            [Helpers.STORAGE_KEY_ENABLED]: normalized,
          });
          if (maybePromise && typeof maybePromise.catch === "function") {
            maybePromise.catch(() => {});
          }
        } catch (_err) {
          // ignore storage write failures
        }
      }
    }

    function setEnabledState(enabled, options) {
      const opts = options || {};
      const normalized = Helpers.normalizeEnabledState(enabled);
      const prevNativeMode = session.nativeMode;
      state.enabledHydrated = true;
      session.nativeMode = !normalized;
      syncPausedSessionFlag(normalized);

      if (opts.persist) {
        persistEnabledState(normalized);
      }

      const route = state.currentRoute || Helpers.parseYouTubeRoute(win.location);

      if (!normalized) {
        state.navGen += 1;
        state.navInFlight = false;
        state.shuffleSeq += 1;
        state.shufflingFeed = false;
        api.disconnectObserver();
        api.clearPageDataTimer();
        api.hideTooltip();
        api.closeWhyPopover(false);
        api.restoreAllNativeElements();
        if (typeof api.clearBootCloak === "function") api.clearBootCloak();

        if (route && (route.page === "home" || route.page === "watch")) {
          state.currentRoute = route;
          api.renderCurrentState();
        } else {
          api.unmountHost();
        }
        return false;
      }

      if (!route || (route.page !== "home" && route.page !== "watch")) {
        api.unmountHost();
        return true;
      }

      state.currentRoute = route;
      const currentHref = api.readLocationHref(win.location);
      const navTarget =
        state.lastNavigationTarget !== null && currentHref === state.lastLocationHref
          ? state.lastNavigationTarget
          : undefined;
      if (state.hasLoadedRouteKey === route.routeKey && !state.offline && prevNativeMode) {
        const mounted = api.renderCurrentState();
        if (!mounted) {
          api.handleNavigation(navTarget).catch(() => {
            api.abortMount();
          });
        } else if (state.items.length === 0) {
          api.refreshActiveFeed().catch(() => {});
        }
      } else if (state.hasLoadedRouteKey !== route.routeKey || state.offline) {
        api.handleNavigation(navTarget).catch(() => {
          api.abortMount();
        });
      } else {
        api.renderCurrentState();
      }
      return true;
    }

    function handleStorageChanged(changes, areaName) {
      if (!changes) {
        return;
      }
      if (
        areaName === "local" &&
        Object.prototype.hasOwnProperty.call(changes, Helpers.STORAGE_KEY_ENABLED)
      ) {
        const nextEnabled = Helpers.normalizeEnabledState(
          changes[Helpers.STORAGE_KEY_ENABLED].newValue
        );
        if (!state.enabledHydrated || session.nativeMode !== !nextEnabled) {
          setEnabledState(nextEnabled, { persist: false });
        }
      }
      const exploreKey = Helpers.STORAGE_KEY_EXPLORE_ENABLED || "exploreEnabled";
      if (areaName === "local" && Object.prototype.hasOwnProperty.call(changes, exploreKey)) {
        const nextExplore =
          typeof Helpers.normalizeExploreEnabled === "function"
            ? Helpers.normalizeExploreEnabled(changes[exploreKey].newValue)
            : typeof changes[exploreKey].newValue === "boolean"
              ? changes[exploreKey].newValue
              : true;
        if (session.exploreEnabled !== nextExplore) {
          session.exploreEnabled = nextExplore;
          if (!nextExplore && typeof api.resetExploreState === "function") {
            api.resetExploreState();
          }
          if (state.hostEl && state.shadowRoot && state.currentRoute && state.currentRoute.page === "home") {
            api.renderCurrentState();
          }
        }
      }
    }


    api.detectYouTubeTheme = detectYouTubeTheme;
    api.syncHostTheme = syncHostTheme;
    api.isExplicitPlaylist = isExplicitPlaylist;
    api.isYouTubeNativeAutoplayOn = isYouTubeNativeAutoplayOn;
    api.turnOffYouTubeNativeAutoplay = turnOffYouTubeNativeAutoplay;
    api.cancelNativeEndscreenAutonav = cancelNativeEndscreenAutonav;
    api.pickNextAutoplayVideo = pickNextAutoplayVideo;
    api.cancelAutoplayCountdown = cancelAutoplayCountdown;
    api.renderAutoplayCountdownBanner = renderAutoplayCountdownBanner;
    api.handleWatchVideoEnded = handleWatchVideoEnded;
    api.detachWatchVideoListener = detachWatchVideoListener;
    api.attachWatchVideoListener = attachWatchVideoListener;
    api.hydrateAutoplayPreference = hydrateAutoplayPreference;
    api.setAutoplayEnabled = setAutoplayEnabled;
    api.hasLocalStorageArea = hasLocalStorageArea;
    api.readEnabledFromStorage = readEnabledFromStorage;
    api.hydrateEnabledState = hydrateEnabledState;
    api.setViewMode = setViewMode;
    api.setSortState = setSortState;
    api.persistEnabledState = persistEnabledState;
    api.setEnabledState = setEnabledState;
    api.handleStorageChanged = handleStorageChanged;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["autoplay_and_state"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
