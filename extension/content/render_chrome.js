"use strict";

(function initContent_render_chrome(root) {
  function register(ctx) {
    const { doc, Helpers, openSettings, session, state, api } = ctx;

    function buildHomeQuotaBar() {
      const counts = Helpers.computeLiveBucketCounts(state.items);
      const qBar = Helpers.createEl(doc, "div", {
        className: "ytd-quota-bar",
        "aria-hidden": "true",
      });
      const segSub = Helpers.createEl(doc, "span", { className: "ytd-quota-seg ytd-seg-sub" });
      segSub.style.width = `${counts.subPct}%`;
      const segRel = Helpers.createEl(doc, "span", { className: "ytd-quota-seg ytd-seg-rel" });
      segRel.style.width = `${counts.relPct}%`;
      const segSer = Helpers.createEl(doc, "span", { className: "ytd-quota-seg ytd-seg-ser" });
      segSer.style.width = `${counts.serPct}%`;
      const segSeeds = Helpers.createEl(doc, "span", { className: "ytd-quota-seg ytd-seg-seeds" });
      segSeeds.style.width = `${counts.seedsPct || 0}%`;
      qBar.appendChild(segSub);
      qBar.appendChild(segRel);
      qBar.appendChild(segSer);
      qBar.appendChild(segSeeds);
      return qBar;
    }

    function buildUtilityBarLeft(isWatch, inPlaylist) {
      const left = Helpers.createEl(doc, "div", { className: "ytd-bar-left" });
      const watchTitle =
        state.autoplayEnabled && !inPlaylist
          ? "yt-debloat \u00b7 Up Next"
          : "Suggested by yt-debloat";
      left.appendChild(
        Helpers.createEl(doc, "span", { className: "ytd-brand" }, isWatch ? watchTitle : "yt-debloat")
      );

      if (session.nativeMode) {
        left.appendChild(
          Helpers.createEl(doc, "span", { className: "ytd-subtitle" }, "Native YouTube active")
        );
      } else if (!isWatch) {
        const isExplore = typeof api.isExploreMode === "function" && api.isExploreMode();
        left.appendChild(buildHomeQuotaBar());
        left.appendChild(
          Helpers.buildFilterBar(
            doc,
            state.items,
            state.activeFilter,
            (key) => api.setCategoryFilter(key, key !== Helpers.FILTER_ALL),
            {
              layout: "home",
              activeCount: activeFilterCount(),
              suppressActive: isExplore,
              hideZeroSubs: session.ytSignedIn === false,
            }
          )
        );
        if (typeof api.appendExploreToggle === "function") api.appendExploreToggle(left, wireBtnTooltip);
      }
      return left;
    }

    function activeFilterCount() {
      return typeof api.getActiveCount === "function" ? api.getActiveCount() : null;
    }

    function formatSortDirLabel(sortBy, sortDir) {
      if (sortBy === "date") return sortDir === "asc" ? "\u2191 Oldest" : "\u2193 Newest";
      if (sortBy === "views") return sortDir === "asc" ? "\u2191 Least Viewed" : "\u2193 Most Viewed";
      if (sortBy === "channel") return sortDir === "desc" ? "\u2193 Z\u2013A" : "\u2191 A\u2013Z";
      return "\u2195";
    }

    function buildHomeViewAndSortControls(right) {
      const viewMode = Helpers.normalizeViewMode(session.viewMode);
      const sortBy = Helpers.normalizeSortBy(session.sortBy);
      const sortDir = Helpers.normalizeSortDir(session.sortDir, sortBy);

      const viewGroup = Helpers.createEl(doc, "div", { className: "ytd-view-toggle", role: "group", "aria-label": "Feed layout view" });
      for (const opt of [{ key: "grid", label: "\u229e Grid" }, { key: "list", label: "\u2630 List" }]) {
        const active = viewMode === opt.key;
        const btn = Helpers.createEl(doc, "button", {
          type: "button", className: active ? "ytd-view-btn is-active" : "ytd-view-btn",
          "data-action": `view-${opt.key}`, "aria-pressed": active ? "true" : "false",
        }, opt.label);
        btn.addEventListener("click", () => { if (typeof api.setViewMode === "function") api.setViewMode(opt.key); });
        viewGroup.appendChild(btn);
      }
      right.appendChild(viewGroup);
      if (typeof api.isExploreMode === "function" && api.isExploreMode()) return;

      const sortGroup = Helpers.createEl(doc, "div", { className: "ytd-sort-group", role: "group", "aria-label": "Sort feed" });
      const sel = Helpers.createEl(doc, "select", {
        className: sortBy === "default" ? "ytd-sort-select" : "ytd-sort-select is-active",
        "data-action": "sort-select", "aria-label": "Sort feed by",
      });
      for (const opt of [
        { value: "default", label: "Sort: Mix" }, { value: "date", label: "Release Date" },
        { value: "views", label: "Views" }, { value: "channel", label: "Channel" },
      ]) {
        const o = Helpers.createEl(doc, "option", { value: opt.value }, opt.label);
        if (opt.value === sortBy) o.selected = true;
        sel.appendChild(o);
      }
      sel.value = sortBy;
      sel.addEventListener("change", () => {
        const nextKey = Helpers.normalizeSortBy(sel.value);
        if (typeof api.setSortState === "function") api.setSortState(nextKey, nextKey === "channel" ? "asc" : "desc");
      });
      sortGroup.appendChild(sel);

      const isDefault = sortBy === "default";
      const dirTip = isDefault ? "Default feed mix order" : `${formatSortDirLabel(sortBy, sortDir)} \u2014 click to flip`;
      const dirBtn = Helpers.createEl(doc, "button", {
        type: "button", className: isDefault ? "ytd-sort-dir-btn is-idle" : "ytd-sort-dir-btn",
        "data-action": "sort-dir", "data-tooltip": dirTip,
        "aria-label": isDefault ? "Default feed mix order" : `Toggle sort direction (${formatSortDirLabel(sortBy, sortDir)})`,
      }, isDefault ? "\u2195" : sortDir === "asc" ? "\u2191" : "\u2193");
      dirBtn.disabled = isDefault;
      if (!isDefault) {
        dirBtn.addEventListener("click", () => {
          if (typeof api.setSortState === "function") api.setSortState(sortBy, sortDir === "asc" ? "desc" : "asc");
        });
      }
      wireBtnTooltip(dirBtn);
      sortGroup.appendChild(dirBtn);
      right.appendChild(sortGroup);
    }

    function wireBtnTooltip(btn) {
      btn.addEventListener("mouseenter", () => api.showTooltip(btn));
      btn.addEventListener("mouseleave", () => api.hideTooltip());
      btn.addEventListener("focus", () => api.showTooltip(btn));
      btn.addEventListener("blur", () => api.hideTooltip());
    }

    function buildHomeActionButtons(right) {
      buildHomeViewAndSortControls(right);
      if (typeof api.isExploreMode === "function" && api.isExploreMode()) return;
      const shuffleBtn = Helpers.createEl(
        doc,
        "button",
        {
          type: "button",
          className: "ytd-btn-quiet ytd-shuffle-btn",
          "data-action": "shuffle-feed",
          "aria-label": "Shuffle feed for fresh videos",
          "aria-busy": state.shufflingFeed ? "true" : "false",
          "data-tooltip": "Rotate a fresh mix of videos",
          disabled: state.shufflingFeed,
        },
        state.shufflingFeed ? "Shuffling\u2026" : "Shuffle Feed"
      );
      shuffleBtn.disabled = Boolean(state.shufflingFeed);
      wireBtnTooltip(shuffleBtn);
      shuffleBtn.addEventListener("click", () => {
        api.handleShuffleFeed().catch(() => {});
      });
      right.appendChild(shuffleBtn);
    }

    function buildWatchActionButtons(right) {
      const autoplayBtn = Helpers.createEl(doc, "button", {
        type: "button", className: state.autoplayEnabled ? "ytd-autoplay-toggle is-on" : "ytd-autoplay-toggle",
        "data-action": "toggle-autoplay", "aria-pressed": state.autoplayEnabled ? "true" : "false",
        "aria-label": state.autoplayEnabled ? "Turn yt-debloat Up Next Autoplay off" : "Turn yt-debloat Up Next Autoplay on",
      }, state.autoplayEnabled ? "Autoplay: ON" : "Autoplay: OFF");
      autoplayBtn.addEventListener("click", () => api.setAutoplayEnabled(!state.autoplayEnabled));
      right.appendChild(autoplayBtn);
    }

    function buildCommonActionButtons(right, isWatch) {
      const toggleBtn = Helpers.createEl(
        doc,
        "button",
        {
          type: "button",
          className: session.nativeMode ? "ytd-btn-primary" : "ytd-btn-quiet",
          "data-action": "toggle-native",
        },
        session.nativeMode ? "Anti-Bubble Feed" : "Show Native YouTube"
      );
      toggleBtn.addEventListener("click", () => {
        api.setEnabledState(session.nativeMode, { persist: true });
      });
      right.appendChild(toggleBtn);

      if (!session.nativeMode) {
        const isExplore = !isWatch && typeof api.isExploreMode === "function" && api.isExploreMode();
        const refreshTip = isWatch ? "Shuffle Up Next videos" : isExplore ? "Refresh category feed" : "Fetch latest videos from YouTube";
        const refreshBtn = Helpers.createEl(doc, "button", {
          type: "button", className: "ytd-icon-btn", "data-action": "refresh",
          "aria-label": refreshTip, "data-tooltip": refreshTip,
        }, "\u21bb");
        if (!isWatch && (state.syncingSubs || (isExplore && typeof api.isExploreLoading === "function" && api.isExploreLoading()))) refreshBtn.disabled = true;
        wireBtnTooltip(refreshBtn);
        refreshBtn.addEventListener("click", () => {
          if (isWatch && typeof api.handleShuffleFeed === "function") api.handleShuffleFeed().catch(() => {});
          else if (isExplore && typeof api.refreshExploreCategory === "function") api.refreshExploreCategory().catch(() => {});
          else if (!isWatch && typeof api.handleRefreshCatalog === "function") api.handleRefreshCatalog().catch(() => {});
          else api.refreshActiveFeed();
        });
        right.appendChild(refreshBtn);
      }

      const settingsBtn = Helpers.createEl(doc, "button", {
        type: "button", className: "ytd-icon-btn", "data-action": "settings",
        "aria-label": "Open yt-debloat settings", "data-tooltip": "Open yt-debloat settings",
      }, "\u2699");
      wireBtnTooltip(settingsBtn);
      settingsBtn.addEventListener("click", () => openSettings());
      right.appendChild(settingsBtn);
    }

    function buildUtilityBar(isWatch, inPlaylist) {
      const bar = Helpers.createEl(doc, "header", { className: isWatch ? "ytd-bar ytd-bar-watch" : "ytd-bar" });
      const left = buildUtilityBarLeft(isWatch, inPlaylist);
      const right = Helpers.createEl(doc, "div", { className: "ytd-bar-right" });

      if (!session.nativeMode) {
        if (isWatch) {
          buildWatchActionButtons(right);
        } else {
          buildHomeActionButtons(right);
        }
      }
      buildCommonActionButtons(right, isWatch);

      bar.appendChild(left);
      bar.appendChild(right);
      if (isWatch && !session.nativeMode) {
        bar.appendChild(
          Helpers.buildFilterBar(
            doc,
            state.items,
            state.activeFilter,
            (key) => api.setCategoryFilter(key, key !== Helpers.FILTER_ALL),
            { layout: "watch", activeCount: activeFilterCount() }
          )
        );
      }
      const isLoading = isWatch
        ? Boolean(session.loadingLiveRelated)
        : Boolean(state.syncingSubs || state.shufflingFeed || session.autoBootstrapping || (typeof api.isExploreLoading === "function" && api.isExploreLoading()));
      bar.appendChild(Helpers.createEl(doc, "div", { className: isLoading ? "ytd-progress is-loading" : "ytd-progress", "aria-hidden": "true" }));
      return bar;
    }

    function buildOnboardingCard() {
      const card = Helpers.createEl(doc, "div", { className: "ytd-empty ytd-onboarding-card", "data-onboarding": "standalone" });
      card.appendChild(Helpers.createEl(doc, "h3", { className: "ytd-empty-title" }, "Welcome to yt-debloat"));
      card.appendChild(
        Helpers.createEl(
          doc, "p", { className: "ytd-empty-desc" },
          "Sync your YouTube subscriptions, or start immediately without subscriptions using Random Discovery or Explore Categories (100% private in your browser)."
        )
      );
      const actions = Helpers.createEl(doc, "div", { className: "ytd-empty-actions" });
      const syncBtn = Helpers.createEl(
        doc, "button",
        { type: "button", className: "ytd-btn-primary", "data-action": "sync-subs", disabled: state.syncingSubs },
        state.syncingSubs ? "Syncing\u2026" : "Sync My YouTube Subscriptions"
      );
      syncBtn.disabled = Boolean(state.syncingSubs);
      syncBtn.addEventListener("click", () => api.handleSyncSubscriptions());
      actions.appendChild(syncBtn);

      const discBtn = Helpers.createEl(
        doc, "button",
        { type: "button", className: "ytd-btn-quiet", "data-action": "start-discovery", disabled: Boolean(session.refreshingCatalog) },
        session.refreshingCatalog ? "Loading Discovery\u2026" : "Start Without Subscriptions"
      );
      discBtn.disabled = Boolean(session.refreshingCatalog);
      discBtn.addEventListener("click", () => {
        if (typeof api.handleRefreshCatalog === "function") api.handleRefreshCatalog();
        else api.refreshActiveFeed();
      });
      actions.appendChild(discBtn);

      if (session.exploreEnabled !== false && typeof api.enterExploreMode === "function") {
        const expBtn = Helpers.createEl(
          doc, "button", { type: "button", className: "ytd-btn-quiet", "data-action": "open-explore" }, "Explore Categories"
        );
        expBtn.addEventListener("click", () => api.enterExploreMode("news"));
        actions.appendChild(expBtn);
      }

      actions.appendChild(api.buildNativeFallbackButton());
      card.appendChild(actions);
      return card;
    }

    function syncLiveHeaderInPlace() {
      if (!state.shadowRoot || typeof state.shadowRoot.querySelector !== "function") return false;
      const counts = Helpers.computeLiveBucketCounts(state.items);
      for (const [sel, pct] of [
        [".ytd-seg-sub", counts.subPct], [".ytd-seg-rel", counts.relPct],
        [".ytd-seg-ser", counts.serPct], [".ytd-seg-seeds", counts.seedsPct || 0],
      ]) {
        const el = state.shadowRoot.querySelector(sel);
        if (el && el.style) el.style.width = `${pct}%`;
      }
      const pills = typeof state.shadowRoot.querySelectorAll === "function"
        ? Array.from(state.shadowRoot.querySelectorAll(".ytd-filter-pill"))
        : [];
      for (const pill of pills) {
        const key = typeof pill.getAttribute === "function" ? pill.getAttribute("data-filter") : "";
        if (!key || key === state.activeFilter) continue;
        const badge = typeof pill.querySelector === "function" ? pill.querySelector(".ytd-filter-count") : null;
        if (badge) badge.textContent = String(Helpers.getFilterCount(counts, key));
      }
      return true;
    }

    api.buildUtilityBar = buildUtilityBar;
    api.syncLiveHeaderInPlace = syncLiveHeaderInPlace;
    api.buildOnboardingCard = buildOnboardingCard;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["render_chrome"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
