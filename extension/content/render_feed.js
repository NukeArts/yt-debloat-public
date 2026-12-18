"use strict";

(function initContent_render_feed(root) {
  function register(ctx) {
    const { doc, Helpers, openSettings, session, state, api } = ctx;

    function computeHomeFrostedOffset() {
      if (!session.nativeMode) return 0;
      const frosted = typeof doc.querySelector === "function" ? doc.querySelector("#frosted-glass") : null;
      if (!frosted) return 0;
      const masthead = typeof doc.querySelector === "function" ? doc.querySelector("ytd-masthead") : null;
      const fh = typeof frosted.getBoundingClientRect === "function" ? frosted.getBoundingClientRect().height : 0;
      const mh = masthead && typeof masthead.getBoundingClientRect === "function" ? masthead.getBoundingClientRect().height : 56;
      if (fh > mh + 8) return Math.min(88, Math.round(fh - mh));
      if (frosted.classList && typeof frosted.classList.contains === "function" && frosted.classList.contains("with-chipbar")) return 56;
      return 0;
    }

    function createFeedShell(isWatch) {
      const shell = Helpers.createEl(doc, "section", {
        className: isWatch ? "ytd-shell ytd-shell-watch" : "ytd-shell ytd-shell-home",
        "aria-label": isWatch ? "yt-debloat Up Next feed" : "yt-debloat Anti-Bubble Home feed",
      });
      if (!isWatch && shell.style && typeof shell.style.setProperty === "function") {
        shell.style.setProperty("--ytd-home-top-offset", `${computeHomeFrostedOffset()}px`);
      }
      return shell;
    }

    function isHostMountable() {
      return Boolean(
        state.hostEl &&
          api.isElementConnected(state.hostEl) &&
          api.isElementVisible(state.hostEl)
      );
    }

    function renderOfflineFallback(shell, container, slot, isWatch) {
      api.restoreAllNativeElements();
      let renderedAny = false;
      if (!session.offlineDismissed) {
        shell.appendChild(
          Helpers.buildOfflineNotice(doc, state.offlineMessage, {
            onRetry: () => {
              session.offlineDismissed = false;
              api.refreshActiveFeed();
            },
            onSettings: () => openSettings(),
            onDismiss: () => {
              session.offlineDismissed = true;
              renderCurrentState(slot);
            },
          })
        );
        renderedAny = true;
      }
      if (!isWatch && state.syncStatus) {
        shell.appendChild(api.buildSyncStatusBanner(state.syncStatus));
        renderedAny = true;
      }
      if (renderedAny) {
        container.appendChild(shell);
      }
      api.startHostWatchdog(slot.mountParent);
      return true;
    }

    function buildWatchAutoplaySection(shell, slot, inPlaylist) {
      api.attachWatchVideoListener();
      if (state.autoplayEnabled && !inPlaylist && api.isYouTubeNativeAutoplayOn()) {
        const nudge = Helpers.createEl(doc, "div", {
          className: "ytd-autoplay-nudge",
          role: "status",
        });
        nudge.appendChild(
          Helpers.createEl(
            doc,
            "span",
            null,
            "Tip: Turn YouTube\u2019s Autoplay OFF so yt-debloat plays your Up Next list."
          )
        );
        const turnOffBtn = Helpers.createEl(
          doc,
          "button",
          {
            type: "button",
            className: "ytd-btn-quiet",
            "data-action": "disable-yt-autoplay",
          },
          "Turn Off"
        );
        turnOffBtn.addEventListener("click", () => {
          api.turnOffYouTubeNativeAutoplay();
          renderCurrentState(slot);
        });
        nudge.appendChild(turnOffBtn);
        shell.appendChild(nudge);
      }

      const autoplayBanner = Helpers.createEl(doc, "div", {
        className: "ytd-autoplay-countdown is-hidden",
        role: "status",
        "aria-live": "polite",
      });
      shell.appendChild(autoplayBanner);
      state.autoplayBannerEl = autoplayBanner;
      api.renderAutoplayCountdownBanner();
    }

    function buildNativeFallbackButton() {
      const btn = Helpers.createEl(
        doc,
        "button",
        { type: "button", className: "ytd-btn-quiet" },
        "Show Native YouTube"
      );
      btn.addEventListener("click", () => {
        api.setEnabledState(false, { persist: true });
      });
      return btn;
    }

    function buildSyncedEmptyBox() {
      const count = session.subscribedChannels;
      const noun = count === 1 ? "subscription" : "subscriptions";
      const emptyBox = Helpers.createEl(doc, "div", { className: "ytd-empty" });
      emptyBox.setAttribute("data-empty-state", "synced-empty");
      emptyBox.appendChild(
        Helpers.createEl(doc, "h3", { className: "ytd-empty-title" }, "No videos fetched yet")
      );
      emptyBox.appendChild(
        Helpers.createEl(
          doc,
          "p",
          { className: "ytd-empty-desc" },
          `${count} ${noun} synced, but no videos are in your local catalog yet. Click Refresh Feed to fetch recent uploads.`
        )
      );
      const emptyActions = Helpers.createEl(doc, "div", { className: "ytd-empty-actions" });
      const refreshBtn = Helpers.createEl(
        doc,
        "button",
        {
          type: "button",
          className: "ytd-btn-primary",
          "data-action": "refresh-feed",
          disabled: Boolean(session.refreshingCatalog),
        },
        session.refreshingCatalog ? "Refreshing\u2026" : "Refresh Feed"
      );
      refreshBtn.disabled = Boolean(session.refreshingCatalog);
      refreshBtn.addEventListener("click", () => {
        if (typeof api.handleRefreshCatalog === "function") {
          api.handleRefreshCatalog();
        } else {
          api.refreshActiveFeed();
        }
      });
      emptyActions.appendChild(refreshBtn);
      emptyActions.appendChild(buildNativeFallbackButton());
      emptyBox.appendChild(emptyActions);
      return emptyBox;
    }

    function buildDefaultEmptyBox(isWatch) {
      const emptyBox = Helpers.createEl(doc, "div", { className: "ytd-empty" });
      emptyBox.appendChild(
        Helpers.createEl(
          doc,
          "h3",
          { className: "ytd-empty-title" },
          isWatch ? "No Up Next recommendations yet" : "Your anti-bubble feed is empty"
        )
      );
      emptyBox.appendChild(
        Helpers.createEl(
          doc,
          "p",
          { className: "ytd-empty-desc" },
          isWatch
            ? "Sync your YouTube subscriptions from Home or Settings to populate Up Next, or switch back to native YouTube anytime."
            : "Sync your YouTube subscriptions in one click to populate your local feed\u2014no Takeout CSV required."
        )
      );
      const emptyActions = Helpers.createEl(doc, "div", { className: "ytd-empty-actions" });
      if (!isWatch) {
        const emptySyncBtn = Helpers.createEl(
          doc,
          "button",
          {
            type: "button",
            className: "ytd-btn-primary",
            "data-action": "sync-subs",
            disabled: state.syncingSubs,
          },
          state.syncingSubs ? "Syncing\u2026" : "Sync My YouTube Subs"
        );
        emptySyncBtn.disabled = Boolean(state.syncingSubs);
        emptySyncBtn.addEventListener("click", () => {
          api.handleSyncSubscriptions();
        });
        emptyActions.appendChild(emptySyncBtn);
      }
      emptyActions.appendChild(buildNativeFallbackButton());
      emptyBox.appendChild(emptyActions);
      return emptyBox;
    }

    function buildHomeBootstrapSkeleton() {
      const grid = Helpers.createEl(doc, "div", {
        className: session.viewMode === "list" ? "ytd-list-home" : "ytd-grid-home",
        "data-feed-layout": "home",
        "data-auto-loading": "true",
        "aria-busy": "true",
      });
      for (let i = 0; i < 10; i += 1) {
        const card = Helpers.createEl(doc, "div", { className: "ytd-card ytd-card-home ytd-card-skeleton" });
        card.appendChild(Helpers.createEl(doc, "div", { className: "ytd-skeleton-thumb" }));
        const body = Helpers.createEl(doc, "div", { className: "ytd-card-body" });
        body.appendChild(Helpers.createEl(doc, "div", { className: "ytd-skeleton-line ytd-skeleton-title" }));
        body.appendChild(Helpers.createEl(doc, "div", { className: "ytd-skeleton-line ytd-skeleton-meta" }));
        card.appendChild(body);
        grid.appendChild(card);
      }
      return grid;
    }

    function buildEmptyFeedBox(isWatch) {
      if (!isWatch) {
        if (session.autoBootstrapping) return buildHomeBootstrapSkeleton();
        const hasSyncedSubs = typeof session.subscribedChannels === "number" && session.subscribedChannels > 0;
        if (!hasSyncedSubs && typeof api.buildOnboardingCard === "function") return api.buildOnboardingCard();
        if (hasSyncedSubs) return buildSyncedEmptyBox();
      }
      return buildDefaultEmptyBox(isWatch);
    }

    function buildEmptyFilterBox() {
      const filterEmptyBox = Helpers.createEl(doc, "div", {
        className: "ytd-empty ytd-empty-filter",
      });
      filterEmptyBox.appendChild(
        Helpers.createEl(
          doc,
          "h3",
          { className: "ytd-empty-title" },
          Helpers.formatEmptyFilterTitle(state.activeFilter)
        )
      );
      const remCount = state.items.length;
      const emptyCopy =
        state.activeFilter === "seeds"
          ? `Click "+ Seed" on any video card (or add Seeds in Settings) to steer this bucket. Switch back to All to see the ${remCount} remaining ${remCount === 1 ? "video" : "videos"}.`
          : `Switch back to All to see the ${remCount} remaining ${remCount === 1 ? "video" : "videos"} in this feed.`;
      filterEmptyBox.appendChild(
        Helpers.createEl(
          doc,
          "p",
          { className: "ytd-empty-desc" },
          emptyCopy
        )
      );
      const filterActions = Helpers.createEl(doc, "div", { className: "ytd-empty-actions" });
      const showAllBtn = Helpers.createEl(
        doc,
        "button",
        {
          type: "button",
          className: "ytd-btn-primary",
          "data-action": "show-all",
        },
        "Show All"
      );
      showAllBtn.addEventListener("click", () => {
        api.setCategoryFilter(Helpers.FILTER_ALL, false);
      });
      filterActions.appendChild(showAllBtn);
      filterEmptyBox.appendChild(filterActions);
      return filterEmptyBox;
    }

    function currentVisibleItems() {
      return typeof api.getVisibleItems === "function"
        ? api.getVisibleItems()
        : Helpers.filterFeedItems(state.items, state.activeFilter);
    }

    function buildFeedCardsGrid(isWatch, visibleItems) {
      const rawItems = visibleItems || currentVisibleItems();
      const items =
        !isWatch && typeof Helpers.sortFeedItems === "function"
          ? Helpers.sortFeedItems(rawItems, session.sortBy, session.sortDir)
          : rawItems;
      const isList = !isWatch && session.viewMode === "list";
      const feedContainer = Helpers.createEl(doc, "div", {
        className: isWatch ? "ytd-list-watch" : isList ? "ytd-list-home" : "ytd-grid-home",
        "data-feed-layout": isWatch ? "watch" : "home",
        "data-view-mode": isWatch ? "watch" : isList ? "list" : "grid",
      });

      for (const card of items) {
        const cardEl = Helpers.buildVideoCard(doc, card, {
          layout: isWatch ? "watch" : "home",
          viewMode: isList ? "list" : "grid",
          activeFilter: state.activeFilter,
          onCategoryClick: (bucketKey, clickedCard) => api.setCategoryFilter(bucketKey, true, clickedCard),
          onTooltipShow: (el) => api.showTooltip(el),
          onTooltipHide: () => api.hideTooltip(),
          onWhy: (c, trigger) => api.openWhyPopover(c, trigger),
          onSeedToggle: (c, trigger) => api.handleToggleSeed(c, trigger),
          onWeightStep: (c, dir) => api.handleChannelWeightStep(c, dir),
          pendingWeightChannels: state.pendingWeightChannels,
          onIgnore: (c) => api.handleIgnoreCard(c),
          onSnooze: (c) => api.handleChannelRule(c, "snooze"),
          onBlock: (c) => api.handleChannelRule(c, "block"),
        });
        feedContainer.appendChild(cardEl);
      }
      return feedContainer;
    }

    function buildFeedBody(isWatch) {
      if (!isWatch && typeof api.isExploreMode === "function" && api.isExploreMode() && typeof api.buildExploreFeedBody === "function") {
        return api.buildExploreFeedBody();
      }
      if (!state.items.length) {
        return buildEmptyFeedBox(isWatch);
      }
      const visibleItems = currentVisibleItems();
      if (!visibleItems.length) {
        return buildEmptyFilterBox();
      }
      return buildFeedCardsGrid(isWatch, visibleItems);
    }

    function attachOverlayScaffolds(shell) {
      const tooltip = Helpers.createEl(doc, "div", {
        className: "ytd-tooltip is-hidden",
        role: "tooltip",
      });
      state.tooltipEl = tooltip;
      shell.appendChild(tooltip);

      const whyPopover = Helpers.createEl(doc, "div", {
        className: "ytd-why-popover is-hidden",
        role: "dialog",
        "aria-label": "Recommendation explanation",
      });
      state.whyPopoverEl = whyPopover;
      shell.appendChild(whyPopover);

      const toast = Helpers.createEl(doc, "div", {
        className: "ytd-toast is-hidden",
        role: "status",
        "aria-live": "polite",
      });
      state.toastEl = toast;
      shell.appendChild(toast);
    }

    function mountFeedShellContent(shell, slot, isWatch, inPlaylist) {
      if (!isWatch) {
        if (state.syncStatus) {
          shell.appendChild(api.buildSyncStatusBanner(state.syncStatus));
        }
        state.autoplayBannerEl = null;
      } else {
        const playlistActive =
          typeof inPlaylist === "boolean" ? inPlaylist : api.isExplicitPlaylist();
        buildWatchAutoplaySection(shell, slot, playlistActive);
      }

      const sidebarUndo = Helpers.createEl(doc, "div", {
        className: "ytd-sidebar-undo is-hidden",
        role: "status",
        "aria-live": "polite",
      });
      shell.appendChild(sidebarUndo);
      state.sidebarUndoEl = sidebarUndo;

      if (!isWatch && typeof api.isExploreMode === "function" && api.isExploreMode() && typeof api.buildExploreCategoryBar === "function") {
        shell.appendChild(api.buildExploreCategoryBar());
      }

      shell.appendChild(buildFeedBody(isWatch));
      attachOverlayScaffolds(shell);
    }

    function renderCurrentState(slotOverride) {
      const route = state.currentRoute;
      if (!route || (route.page !== "home" && route.page !== "watch")) {
        return api.abortMount();
      }

      let slot = slotOverride || api.findSlotForRoute(route);
      if (slot && slot.mountParent && !api.isSlotMountable(slot)) {
        slot = api.findSlotForRoute(route);
      }
      if (!api.isSlotMountable(slot)) {
        return api.abortMount();
      }

      return api.withOwnDomMutation(() => {
        const container = api.ensureHost(slot.mountParent);
        if (!isHostMountable()) {
          return api.abortMount();
        }
        api.clearShadowBody(container);

        const isWatch = route.page === "watch";
        const shell = createFeedShell(isWatch);

        if (state.offline && !session.nativeMode) {
          return renderOfflineFallback(shell, container, slot, isWatch);
        }

        const inPlaylist = isWatch && api.isExplicitPlaylist();
        shell.appendChild(api.buildUtilityBar(isWatch, inPlaylist));

        if (session.nativeMode) {
          api.restoreAllNativeElements();
          container.appendChild(shell);
          api.startHostWatchdog(slot.mountParent);
          return true;
        }

        mountFeedShellContent(shell, slot, isWatch, inPlaylist);
        container.appendChild(shell);

        // No-Blank-Screen Safety Invariant: only hide native targets when host is connected & visible
        if (!isHostMountable() || !api.isSlotMountable(slot)) {
          return api.abortMount();
        }

        api.hideNativeElements(slot.nativeTargets);
        if (!isWatch && typeof api.clampHomeFrostedGlass === "function") api.clampHomeFrostedGlass();

        // Post-hide invariant guard: if hiding a target somehow hid the host, immediately restore
        if (!isHostMountable()) {
          return api.abortMount();
        }

        api.startHostWatchdog(slot.mountParent);
        return true;
      });
    }

    api.buildNativeFallbackButton = buildNativeFallbackButton;
    api.renderCurrentState = renderCurrentState;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["render_feed"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
