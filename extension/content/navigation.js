"use strict";

(function initContent_navigation(root) {
  function register(ctx) {
    const {
      env,
      win,
      doc,
      Helpers,
      PAGE_DATA_DEBOUNCE_MS,
      apiCall,
      getConfig,
      storageImpl,
      subExtractor,
      fetchImpl,
      session,
      state,
      api,
    } = ctx;

    function detectYouTubeSignedIn() {
      if (!doc || typeof doc.querySelector !== "function") return null;
      try {
        if (doc.querySelector("button#avatar-btn, #avatar-btn, ytd-notification-topbar-button-renderer")) {
          return true;
        }
        if (
          doc.querySelector(
            'ytd-masthead a[href*="ServiceLogin"], #buttons a[href*="ServiceLogin"], ytd-topbar-menu-button-renderer a[href*="ServiceLogin"]'
          )
        ) {
          return false;
        }
      } catch (_err) {
        return null;
      }
      return null;
    }

    async function runSilentSubImport(startGen, opts) {
      if (!subExtractor || typeof subExtractor.extractSubscriptions !== "function") return false;
      try {
        const extracted = await subExtractor.extractSubscriptions({
          fetch: fetchImpl,
          document: doc,
          location: win.location,
        });
        const channels = extracted && extracted.ok && Array.isArray(extracted.channels) ? extracted.channels : [];
        if (channels.length === 0) return false;
        const imp = await apiCall({
          method: "POST",
          path: "/api/subscriptions/import",
          body: { channels },
          timeoutMs: 30000,
        });
        if (!imp || !imp.ok) return false;
        if (startGen === state.navGen) {
          const total = imp.data && typeof imp.data.total_subscribed === "number" ? imp.data.total_subscribed : channels.length;
          session.subscribedChannels = total;
        }
        const syncBody = { sync_rss: true, sync_related: true };
        if (opts && typeof opts.maxChannels === "number" && opts.maxChannels > 0) {
          syncBody.max_channels = Math.floor(opts.maxChannels);
        }
        const syncRes = await apiCall({
          method: "POST",
          path: "/api/sync",
          body: syncBody,
          timeoutMs: 60000,
        });
        const remaining =
          syncRes && syncRes.data && typeof syncRes.data.remainingChannels === "number"
            ? syncRes.data.remainingChannels
            : 0;
        if (opts && opts.catchUpInBackground && remaining > 0) {
          apiCall({
            method: "POST",
            path: "/api/sync",
            body: { sync_rss: true, sync_related: true },
            timeoutMs: 60000,
          }).catch(() => {});
        }
        return true;
      } catch (_err) {
        return false;
      }
    }

    async function runSilentStandaloneBootstrap(gen) {
      try {
        let importedSubs = false;
        if (session.ytSignedIn === true) {
          session.autoSyncedSubs = true;
          importedSubs = await runSilentSubImport(gen, {
            maxChannels: 8,
            catchUpInBackground: true,
          });
        }
        if (!importedSubs) {
          await apiCall({
            method: "POST",
            path: "/api/refresh",
            body: { sync_rss: true, sync_related: true, forceAll: true },
            timeoutMs: 60000,
          });
        }
      } catch (_err) {
        // Silent fallback: render current state cleanly if offline.
      } finally {
        session.autoBootstrapping = false;
        if (gen === state.navGen && !session.nativeMode && state.currentRoute && state.currentRoute.page === "home") {
          await api.refreshActiveFeed().catch(() => api.renderCurrentState());
        }
      }
    }

    function resolveMountableSlot(route, initialSlot) {
      const slot = api.isSlotMountable(initialSlot) ? initialSlot : api.findSlotForRoute(route);
      if (api.isSlotMountable(slot)) {
        return slot;
      }
      state.pendingAutoSync = false;
      api.abortMount();
      return null;
    }

    function handleRuntimeMessage(message, _sender, sendResponse) {
      const msg = message && typeof message === "object" ? message : {};
      if (msg.type === "RUN_SUB_SYNC") {
        api
          .handleSyncSubscriptions()
          .then((res) => sendResponse(res))
          .catch(() =>
            sendResponse({
              ok: false,
              loggedOut: false,
              error: "Unexpected error while syncing subscriptions.",
            })
          );
        return true;
      }
      if (msg.type === "RUN_LIKED_SYNC") {
        api
          .handleSyncLikedVideos()
          .then((res) => sendResponse(res))
          .catch(() =>
            sendResponse({
              ok: false,
              loggedOut: false,
              error: "Unexpected error while syncing liked videos.",
            })
          );
        return true;
      }
      if (msg.type === "SHUFFLE_FEED") {
        api
          .handleShuffleFeed()
          .then((res) => sendResponse(res))
          .catch(() =>
            sendResponse({
              ok: false,
              error: "Unexpected error while shuffling feed.",
            })
          );
        return true;
      }
      if (msg.type === "PREVIEW_MIX") {
        const mix = msg.mix && typeof msg.mix === "object" ? msg.mix : null;
        if (mix && state.shadowRoot && typeof state.shadowRoot.querySelector === "function") {
          const pairs = [
            [".ytd-seg-sub", mix.sub],
            [".ytd-seg-rel", mix.rel],
            [".ytd-seg-ser", mix.disc],
            [".ytd-seg-seeds", mix.seeds],
          ];
          for (const [sel, pct] of pairs) {
            const el = state.shadowRoot.querySelector(sel);
            if (el && el.style && Number.isFinite(Number(pct))) {
              el.style.width = `${Math.max(0, Math.min(100, Number(pct)))}%`;
            }
          }
        }
        sendResponse({ ok: true });
        return false;
      }
      if (msg.type === "REFRESH_ACTIVE_FEED") {
        api
          .refreshActiveFeed({ keepBucketCache: true })
          .then(() => sendResponse({ ok: true }))
          .catch(() => sendResponse({ ok: false }));
        return true;
      }
      return false;
    }

    async function hydrateNavigationConfig(route, gen) {
      if (!state.enabledHydrated && api.hasLocalStorageArea()) {
        await api.hydrateEnabledState();
        if (gen !== state.navGen) {
          return false;
        }
      }

      try {
        const cfg = await getConfig();
        if (gen !== state.navGen) {
          return false;
        }
        if (cfg && typeof cfg.exploreEnabled === "boolean") {
          session.exploreEnabled = cfg.exploreEnabled;
        }
      } catch (_err) {
        // use defaults
      }

      if (route.page === "home" && !state.pendingAutoSync) {
        const shouldSync = await api.consumePendingSubSyncFromBackground();
        if (gen !== state.navGen) {
          return false;
        }
        if (shouldSync) {
          state.pendingAutoSync = true;
        }
      }
      return true;
    }

    function resetNavigationState(urlOverride) {
      const gen = ++state.navGen;
      state.navInFlight = true;
      state.shuffleSeq += 1;
      state.shufflingFeed = false;
      state.hasLoadedRouteKey = null;
      state.recoveryAttempts = 0;
      state.recoveryWindowStart = 0;
      api.disconnectObserver();
      api.disconnectHostWatchdog();
      api.clearPageDataTimer();
      api.hideTooltip();
      api.closeWhyPopover(false);
      api.clearToast();
      state.syncStatus = null;
      state.activeFilter = Helpers.FILTER_ALL;
      session.watchMeta = null;
      session.watchShuffleSeed = null;
      session.watchShuffleExclude = null;
      session.loadingLiveRelated = false;
      session.liveRelatedSeq = (session.liveRelatedSeq || 0) + 1;
      session.liveRelatedVideoId = null;
      if (typeof api.resetExploreState === "function") api.resetExploreState();

      // Always restore all native YouTube elements and detach any stale host
      // BEFORE any async awaits so inactive Polymer containers never stay hidden.
      api.abortMount();

      const targetUrl = urlOverride !== undefined ? urlOverride : win.location;
      state.lastLocationHref = api.readLocationHref(win.location);
      state.lastNavigationTarget = urlOverride !== undefined ? urlOverride : null;
      const route = Helpers.parseYouTubeRoute(targetUrl);
      if (route.page !== "home") {
        state.pendingAutoSync = false;
      }
      state.currentRoute = route;
      session.offlineDismissed = false;
      return { gen, route };
    }

    async function mountNativeModeRoute(route, gen) {
      const pausedSlot = await api.waitForSlot(route, gen);
      if (gen !== state.navGen) {
        return false;
      }
      const resolvedPausedSlot = resolveMountableSlot(route, pausedSlot);
      if (!resolvedPausedSlot) {
        return false;
      }
      state.offline = false;
      state.offlineMessage = "";
      state.items = [];
      state.quotaSummary = null;
      state.hasLoadedRouteKey = null;
      api.restoreAllNativeElements();
      if (typeof api.clearBootCloak === "function") api.clearBootCloak();
      api.renderCurrentState(resolvedPausedSlot);
      if (route.page === "home" && state.pendingAutoSync && gen === state.navGen) {
        state.pendingAutoSync = false;
        return true;
      }
      return false;
    }

    const LAST_HOME_IDS_SESSION_KEY = "yt_debloat_last_home_ids";
    const LAST_WATCH_IDS_PREFIX = "yt_debloat_last_watch_ids:";

    function isExtensionContextInvalidated() {
      if (session.contextInvalidated) return true;
      if (env && typeof env.apiCall === "function") return false;
      const chromeApi =
        (env && env.chrome) ||
        (win && win.chrome) ||
        (typeof chrome !== "undefined" ? chrome : null);
      return Boolean(chromeApi && chromeApi.runtime && !chromeApi.runtime.id);
    }

    function teardownInvalidatedContext() {
      session.contextInvalidated = true;
      state.pendingAutoSync = false;
      state.navInFlight = false;
      api.abortMount();
      if (typeof api.clearBootCloak === "function") api.clearBootCloak();
    }

    function readSessionIds(key) {
      try {
        if (!win || !win.sessionStorage) return [];
        const raw = win.sessionStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .map((id) => (typeof Helpers.sanitizeVideoId === "function" ? Helpers.sanitizeVideoId(id) : null))
          .filter(Boolean);
      } catch (_err) {
        return [];
      }
    }

    function rememberSessionIds(key, items, maxCount) {
      try {
        if (!win || !win.sessionStorage || !Array.isArray(items) || items.length === 0) return;
        const ids = items
          .map((item) => (item && item.video_id ? String(item.video_id) : ""))
          .filter(Boolean)
          .slice(0, maxCount);
        if (ids.length > 0) {
          win.sessionStorage.setItem(key, JSON.stringify(ids));
        }
      } catch (_err) {
        // ignore sessionStorage errors
      }
    }

    function rememberHomeVideoIds(items) {
      rememberSessionIds(LAST_HOME_IDS_SESSION_KEY, items, 40);
    }

    function rememberWatchVideoIds(videoId, items) {
      if (!videoId) return;
      rememberSessionIds(LAST_WATCH_IDS_PREFIX + String(videoId), items, 30);
    }

    function resolveHomeInitialFeedPath() {
      const prevIds = readSessionIds(LAST_HOME_IDS_SESSION_KEY);
      if (prevIds.length > 0 && typeof Helpers.buildHomeShufflePath === "function") {
        return Helpers.buildHomeShufflePath(
          prevIds.map((id) => ({ video_id: id })),
          { limit: 24 }
        );
      }
      return "/api/feed/home?limit=24";
    }

    function resolveWatchInitialFeedPath(videoId) {
      const base = `/api/feed/next?video_id=${encodeURIComponent(videoId)}&limit=15`;
      const prevIds = readSessionIds(LAST_WATCH_IDS_PREFIX + String(videoId));
      if (prevIds.length === 0) {
        return { path: base, prevIds: [] };
      }
      const seed = Date.now() % 2147483647;
      const exclude = prevIds.slice(0, 30).join(",");
      session.watchShuffleSeed = seed;
      session.watchShuffleExclude = exclude || null;
      return {
        path: `${base}&shuffle=1&seed=${seed}${exclude ? `&exclude=${encodeURIComponent(exclude)}` : ""}`,
        prevIds,
      };
    }

    async function mountFeedRoute(route, gen) {
      if (route.page === "watch") {
        if (typeof api.syncWatchMeta === "function") {
          api.syncWatchMeta(route);
        }
        api.maybeLogWatchEvent(route).catch(() => {});
      }

      const watchPlan = route.page === "watch" ? resolveWatchInitialFeedPath(route.videoId) : null;
      const feedPath = route.page === "home" ? resolveHomeInitialFeedPath() : watchPlan.path;
      const [slot, feedRes] = await Promise.all([
        api.waitForSlot(route, gen),
        apiCall({ method: "GET", path: feedPath }),
      ]);
      if (gen !== state.navGen) {
        return false;
      }

      const resolvedSlot = resolveMountableSlot(route, slot);
      if (!resolvedSlot) {
        return false;
      }

      if (route.page === "home") {
        session.ytSignedIn = detectYouTubeSignedIn();
        const feedEmpty = !(feedRes && feedRes.ok && feedRes.data && Array.isArray(feedRes.data.items) && feedRes.data.items.length > 0);
        if (
          feedEmpty &&
          !session.autoBootstrapped &&
          session.ytSignedIn !== null
        ) {
          session.autoBootstrapped = true;
          session.autoBootstrapping = true;
        }
      }

      const watchPrevIds = watchPlan && watchPlan.prevIds.length > 0 ? watchPlan.prevIds : null;
      const applied = api.applyFeedApiResponse(route, feedRes, {
        slotOverride: resolvedSlot,
        clearAutoSyncOnOffline: true,
        transformItems: watchPrevIds
          ? (filtered) => Helpers.ensureDistinctOrder(Helpers.shuffleFeedItems(filtered), watchPrevIds)
          : undefined,
      });
      if (!applied.ok) {
        session.autoBootstrapping = false;
        return false;
      }

      if (route.page === "home" && session.autoBootstrapping) {
        runSilentStandaloneBootstrap(gen).catch(() => {});
      } else if (route.page === "home" && session.ytSignedIn === true && !session.autoSyncedSubs) {
        session.autoSyncedSubs = true;
        const needsInitialSubs = !(
          typeof session.subscribedChannels === "number" && session.subscribedChannels > 0
        );
        const AUTO_SUB_KEY = "yt_debloat_last_auto_sub_sync";
        const AUTO_SUB_COOLDOWN_MS = 30 * 60 * 1000;
        const checkShouldAutoSync = async () => {
          if (needsInitialSubs) return true;
          if (!storageImpl || !storageImpl.local || typeof storageImpl.local.get !== "function") {
            return false;
          }
          try {
            const data = await storageImpl.local.get([AUTO_SUB_KEY]);
            const lastTs = Number(data && data[AUTO_SUB_KEY]);
            return !Number.isFinite(lastTs) || Date.now() - lastTs >= AUTO_SUB_COOLDOWN_MS;
          } catch (_err) {
            return false;
          }
        };
        checkShouldAutoSync()
          .then(async (due) => {
            if (!due || gen !== state.navGen || session.nativeMode) return;
            const ok = await runSilentSubImport(gen);
            if (ok && storageImpl && storageImpl.local && typeof storageImpl.local.set === "function") {
              storageImpl.local.set({ [AUTO_SUB_KEY]: Date.now() }).catch(() => {});
            }
            if (ok && needsInitialSubs && gen === state.navGen && !session.nativeMode) {
              await api.refreshActiveFeed();
            }
          })
          .catch(() => {});
      }

      if (route.page === "watch" && typeof api.fetchLiveRelatedForCurrentWatch === "function") {
        api.fetchLiveRelatedForCurrentWatch(route, gen).catch(() => {});
      }

      if (route.page === "home" && state.pendingAutoSync && gen === state.navGen) {
        state.pendingAutoSync = false;
        return true;
      }
      return false;
    }

    async function handleNavigation(urlOverride) {
      if (isExtensionContextInvalidated()) {
        teardownInvalidatedContext();
        return;
      }
      const { gen, route } = resetNavigationState(urlOverride);
      if (route.page !== "home" && route.page !== "watch") {
        if (typeof api.clearBootCloak === "function") api.clearBootCloak();
        state.navInFlight = false;
        return;
      }

      let shouldRunAutoSync = false;
      try {
        const stillCurrent = await hydrateNavigationConfig(route, gen);
        if (!stillCurrent) {
          return;
        }
        shouldRunAutoSync = session.nativeMode
          ? await mountNativeModeRoute(route, gen)
          : await mountFeedRoute(route, gen);
      } catch (_err) {
        if (gen === state.navGen) {
          state.pendingAutoSync = false;
          api.abortMount();
        }
      } finally {
        if (gen === state.navGen) {
          state.navInFlight = false;
        }
      }

      if (shouldRunAutoSync && gen === state.navGen && !state.syncingSubs) {
        await api.handleSyncSubscriptions();
      }
    }

    function handlePageDataUpdated() {
      if (isExtensionContextInvalidated()) {
        teardownInvalidatedContext();
        return;
      }
      const { locationChanged, route } = api.resolveActiveRoute();

      if (
        !state.currentRoute ||
        (locationChanged && route.routeKey !== state.currentRoute.routeKey)
      ) {
        handleNavigation().catch(() => {
          api.abortMount();
        });
        return;
      }

      if (route.page !== "home" && route.page !== "watch") {
        api.abortMount();
        return;
      }

      if (state.navInFlight) {
        if (typeof state.activeWaitCheck === "function") {
          state.activeWaitCheck();
        }
        return;
      }

      const slot = api.findSlotForRoute(route);
      if (api.isHostHealthy(slot)) {
        if (route.page === "home" && !session.nativeMode) {
          const detected = detectYouTubeSignedIn();
          if (detected !== null && detected !== session.ytSignedIn) {
            session.ytSignedIn = detected;
            if (state.items.length === 0 && !session.autoBootstrapped) {
              session.autoBootstrapped = true;
              session.autoBootstrapping = true;
              api.renderCurrentState();
              runSilentStandaloneBootstrap(state.navGen).catch(() => {});
            } else {
              api.renderCurrentStatePreservingScroll();
            }
          }
        }
        if (route.page === "watch" && !session.nativeMode) {
          if (typeof api.syncWatchMeta === "function") {
            api.syncWatchMeta(route);
          }
          if (
            session.liveRelatedVideoId !== route.videoId &&
            !session.loadingLiveRelated &&
            typeof api.fetchLiveRelatedForCurrentWatch === "function"
          ) {
            api.fetchLiveRelatedForCurrentWatch(route, state.navGen).catch(() => {});
          }
        }
        return;
      }

      if (api.isSlotMountable(slot)) {
        if (state.hasLoadedRouteKey === route.routeKey || session.nativeMode) {
          api.remountSlotOrFallback(slot);
          return;
        }
        handleNavigation().catch(() => {
          api.abortMount();
        });
        return;
      }

      api.abortMount();
    }

    function schedulePageDataUpdated() {
      api.clearPageDataTimer();
      state.pageDataTimer = win.setTimeout(() => {
        state.pageDataTimer = null;
        handlePageDataUpdated();
      }, PAGE_DATA_DEBOUNCE_MS);
    }

    function attachGlobalListeners() {
      const onNav = () => {
        handleNavigation().catch(() => {
          api.abortMount();
        });
      };
      win.addEventListener("yt-navigate-finish", onNav);
      win.addEventListener("popstate", onNav);
      win.addEventListener("yt-page-data-updated", schedulePageDataUpdated);

      doc.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          api.hideTooltip();
          if (state.activeWhyTrigger) {
            api.closeWhyPopover(true);
          }
        }
      });

      doc.addEventListener("click", (event) => {
        if (!state.activeWhyTrigger || !state.whyPopoverEl) {
          return;
        }
        const path = typeof event.composedPath === "function" ? event.composedPath() : [];
        if (path.includes(state.whyPopoverEl) || path.includes(state.activeWhyTrigger)) {
          return;
        }
        api.closeWhyPopover(false);
      });

      const dismissFloating = () => {
        api.hideTooltip();
        if (state.activeWhyTrigger) {
          api.closeWhyPopover(false);
        }
      };
      win.addEventListener("scroll", dismissFloating, { passive: true });
      win.addEventListener("resize", dismissFloating, { passive: true });

      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) =>
          handleRuntimeMessage(message, sender, sendResponse)
        );
      }

      if (
        storageImpl &&
        storageImpl.onChanged &&
        typeof storageImpl.onChanged.addListener === "function"
      ) {
        storageImpl.onChanged.addListener((changes, areaName) => {
          api.handleStorageChanged(changes, areaName);
        });
      }

      const MutationObserverCtor = api.getMutationObserverCtor();
      if (MutationObserverCtor && doc && doc.documentElement) {
        try {
          state.themeObserver = new MutationObserverCtor(() => {
            api.syncHostTheme();
          });
          state.themeObserver.observe(doc.documentElement, {
            attributes: true,
            attributeFilter: ["dark", "light", "theme", "data-yt-light"],
          });
        } catch (_err) {
          state.themeObserver = null;
        }
      }
    }

    api.resolveMountableSlot = resolveMountableSlot;
    api.rememberHomeVideoIds = rememberHomeVideoIds;
    api.rememberWatchVideoIds = rememberWatchVideoIds;
    api.handleRuntimeMessage = handleRuntimeMessage;
    api.handleNavigation = handleNavigation;
    api.handlePageDataUpdated = handlePageDataUpdated;
    api.schedulePageDataUpdated = schedulePageDataUpdated;
    api.attachGlobalListeners = attachGlobalListeners;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["navigation"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
