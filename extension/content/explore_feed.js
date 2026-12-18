"use strict";

/**
 * Unaffiliated Main Categories (Explore) controller and Shadow DOM builders
 * for the Home surface. Completely isolated from personal Feed Mix,
 * subscriptions, and watch signals.
 */
(function initContent_explore_feed(root) {
  const DEFAULT_CATEGORIES = Object.freeze([
    Object.freeze({ slug: "news", label: "News" }),
    Object.freeze({ slug: "world-news", label: "World News" }),
    Object.freeze({ slug: "science", label: "Science" }),
    Object.freeze({ slug: "music", label: "Music" }),
    Object.freeze({ slug: "documentaries", label: "Documentaries" }),
    Object.freeze({ slug: "history", label: "History" }),
    Object.freeze({ slug: "technology", label: "Technology" }),
    Object.freeze({ slug: "sports", label: "Sports" }),
  ]);

  function register(ctx) {
    const { doc, Helpers, apiCall, session, state, api } = ctx;

    const exploreState = {
      active: false,
      categories: null,
      activeSlug: "news",
      items: [],
      loading: false,
      error: "",
      seq: 0,
    };

    function getExploreState() {
      return exploreState;
    }

    function isExploreMode() {
      return Boolean(exploreState.active);
    }

    function isExploreLoading() {
      return Boolean(exploreState.loading);
    }

    function resetExploreState() {
      exploreState.seq += 1;
      exploreState.active = false;
      exploreState.loading = false;
      exploreState.error = "";
    }

    function getExploreCategories() {
      return Array.isArray(exploreState.categories) && exploreState.categories.length > 0
        ? exploreState.categories
        : DEFAULT_CATEGORIES;
    }

    function getActiveExploreCategory() {
      const list = getExploreCategories();
      const found = list.find((c) => c && c.slug === exploreState.activeSlug);
      return found || list[0] || DEFAULT_CATEGORIES[0];
    }

    async function loadExploreCategory(rawSlug, options) {
      const opts = options && typeof options === "object" ? options : {};
      const route = state.currentRoute;
      if (!route || route.page !== "home" || session.nativeMode) {
        return { ok: false, skipped: true };
      }

      const list = getExploreCategories();
      const target =
        list.find((c) => c && c.slug === rawSlug) ||
        list.find((c) => c && c.slug === exploreState.activeSlug) ||
        list[0];
      const slug = target ? target.slug : "news";
      const refresh = opts.refresh === true;

      if (exploreState.activeSlug !== slug) {
        exploreState.items = [];
      }
      exploreState.active = true;
      exploreState.activeSlug = slug;
      exploreState.error = "";
      exploreState.loading = true;

      const seq = ++exploreState.seq;
      const gen = state.navGen;
      api.hideTooltip();
      api.closeWhyPopover(false);
      api.renderCurrentStatePreservingScroll();

      let res;
      try {
        const path = `/api/categories/${encodeURIComponent(slug)}${refresh ? "?refresh=1" : ""}`;
        res = await apiCall({ method: "GET", path });
      } catch (_err) {
        res = null;
      }

      // Last selection wins: ignore stale responses after rapid switching or navigation.
      if (
        seq !== exploreState.seq ||
        gen !== state.navGen ||
        !exploreState.active ||
        exploreState.activeSlug !== slug
      ) {
        return { ok: false, stale: true };
      }

      exploreState.loading = false;
      if (res && res.ok && res.data && Array.isArray(res.data.items)) {
        exploreState.items = res.data.items;
        exploreState.error = "";
        api.renderCurrentStatePreservingScroll();
        return { ok: true, slug, items: exploreState.items };
      }

      exploreState.items = [];
      exploreState.error =
        (res && typeof res.error === "string" && res.error.trim()) ||
        "Could not load category videos right now.";
      api.renderCurrentStatePreservingScroll();
      return { ok: false, slug, error: exploreState.error };
    }

    function enterExploreMode(slug) {
      if (session.exploreEnabled === false) {
        return Promise.resolve({ ok: false, disabled: true });
      }
      return loadExploreCategory(slug || exploreState.activeSlug || "news", { refresh: false });
    }

    function exitExploreMode(options) {
      const opts = options && typeof options === "object" ? options : {};
      resetExploreState();
      api.hideTooltip();
      api.closeWhyPopover(false);
      if (!opts.skipRender && state.currentRoute && state.currentRoute.page === "home") {
        api.renderCurrentState();
      }
      return { ok: true };
    }

    function toggleExploreMode() {
      if (exploreState.active) {
        return Promise.resolve(exitExploreMode());
      }
      return enterExploreMode();
    }

    function selectExploreCategory(slug) {
      return loadExploreCategory(slug, { refresh: false });
    }

    function refreshExploreCategory() {
      return loadExploreCategory(exploreState.activeSlug || "news", { refresh: true });
    }

    function appendExploreToggle(container, wireTooltip) {
      if (session.exploreEnabled === false) return;
      container.appendChild(Helpers.createEl(doc, "span", { className: "ytd-bar-divider", "aria-hidden": "true" }));
      const exploreBtn = Helpers.createEl(
        doc,
        "button",
        {
          type: "button",
          className: exploreState.active
            ? "ytd-filter-pill ytd-explore-toggle is-active"
            : "ytd-filter-pill ytd-explore-toggle",
          "data-action": "toggle-explore",
          "aria-pressed": exploreState.active ? "true" : "false",
          "aria-label": exploreState.active
            ? "Exit Explore categories and return to Personal Feed"
            : "Explore neutral logged-out main categories",
          "data-tooltip": "Browse logged-out main categories without affecting your Feed Mix",
        },
        "Explore"
      );
      if (typeof wireTooltip === "function") wireTooltip(exploreBtn);
      exploreBtn.addEventListener("click", () => {
        toggleExploreMode();
      });
      container.appendChild(exploreBtn);
    }

    function buildExploreCategoryBar() {
      const strip = Helpers.createEl(doc, "div", {
        className: "ytd-explore-bar",
        "data-explore-bar": "true",
      });
      const chips = Helpers.createEl(doc, "div", {
        className: "ytd-explore-chips",
        role: "group",
        "aria-label": "Neutral main categories",
      });
      const activeCat = getActiveExploreCategory();
      const activeSlug = activeCat ? activeCat.slug : exploreState.activeSlug;

      for (const cat of getExploreCategories()) {
        const isActive = cat.slug === activeSlug;
        const chip = Helpers.createEl(
          doc,
          "button",
          {
            type: "button",
            className: isActive
              ? "ytd-filter-pill ytd-explore-chip is-active"
              : "ytd-filter-pill ytd-explore-chip",
            "data-category": cat.slug,
            "aria-pressed": isActive ? "true" : "false",
          },
          cat.label
        );
        chip.addEventListener("click", () => {
          selectExploreCategory(cat.slug);
        });
        chips.appendChild(chip);
      }
      strip.appendChild(chips);

      const meta = Helpers.createEl(doc, "div", { className: "ytd-explore-meta" });
      meta.appendChild(
        Helpers.createEl(
          doc,
          "span",
          { className: "ytd-explore-status" },
          "Neutral \u00b7 Unpersonalized \u00b7 Separate from Feed Mix"
        )
      );
      const backBtn = Helpers.createEl(
        doc,
        "button",
        {
          type: "button",
          className: "ytd-btn-quiet ytd-btn-sm ytd-explore-return",
          "data-action": "exit-explore",
        },
        "\u2190 Personal Feed"
      );
      backBtn.addEventListener("click", () => {
        exitExploreMode();
      });
      meta.appendChild(backBtn);
      strip.appendChild(meta);
      return strip;
    }

    function buildExploreSkeletonGrid(isList) {
      const container = Helpers.createEl(doc, "div", {
        className: isList ? "ytd-list-home" : "ytd-grid-home",
        "data-feed-layout": "home",
        "data-view-mode": isList ? "list" : "grid",
        "data-explore-loading": "true",
        "aria-busy": "true",
      });
      for (let i = 0; i < 6; i += 1) {
        const card = Helpers.createEl(doc, "div", { className: "ytd-card ytd-card-home ytd-card-skeleton" });
        card.appendChild(Helpers.createEl(doc, "div", { className: "ytd-skeleton-thumb" }));
        const body = Helpers.createEl(doc, "div", { className: "ytd-card-body" });
        body.appendChild(Helpers.createEl(doc, "div", { className: "ytd-skeleton-line is-wide" }));
        body.appendChild(Helpers.createEl(doc, "div", { className: "ytd-skeleton-line is-short" }));
        card.appendChild(body);
        container.appendChild(card);
      }
      return container;
    }

    function buildExploreEmptyOrErrorBox(isError) {
      const activeCat = getActiveExploreCategory();
      const label = activeCat ? activeCat.label : "this category";
      const box = Helpers.createEl(doc, "div", {
        className: isError ? "ytd-empty ytd-explore-error" : "ytd-empty ytd-explore-empty",
        "data-explore-state": isError ? "error" : "empty",
      });
      box.appendChild(
        Helpers.createEl(
          doc,
          "h3",
          { className: "ytd-empty-title" },
          isError ? `Could not load ${label} right now` : `No ${label} videos available right now`
        )
      );
      box.appendChild(
        Helpers.createEl(
          doc,
          "p",
          { className: "ytd-empty-desc" },
          isError
            ? exploreState.error || "Try again in a moment, or return to your Personal Feed."
            : "Try refreshing this category, or return to your Personal Feed."
        )
      );
      const actions = Helpers.createEl(doc, "div", { className: "ytd-empty-actions" });
      const retryBtn = Helpers.createEl(
        doc,
        "button",
        { type: "button", className: "ytd-btn-primary", "data-action": "retry-explore" },
        "Retry"
      );
      retryBtn.addEventListener("click", () => {
        refreshExploreCategory().catch(() => {});
      });
      const backBtn = Helpers.createEl(
        doc,
        "button",
        { type: "button", className: "ytd-btn-quiet", "data-action": "exit-explore" },
        "Return to Personal Feed"
      );
      backBtn.addEventListener("click", () => {
        exitExploreMode();
      });
      actions.appendChild(retryBtn);
      actions.appendChild(backBtn);
      box.appendChild(actions);
      return box;
    }

    function buildExploreFeedBody() {
      const isList = session.viewMode === "list";
      if (exploreState.loading && !exploreState.items.length) {
        return buildExploreSkeletonGrid(isList);
      }
      if (exploreState.error) {
        return buildExploreEmptyOrErrorBox(true);
      }
      if (!exploreState.items.length) {
        return buildExploreEmptyOrErrorBox(false);
      }
      const activeCat = getActiveExploreCategory();
      const fallbackLabel = activeCat ? activeCat.label : "Explore";
      const feedContainer = Helpers.createEl(doc, "div", {
        className: isList ? "ytd-list-home" : "ytd-grid-home",
        "data-feed-layout": "home",
        "data-view-mode": isList ? "list" : "grid",
        "data-explore-feed": activeCat ? activeCat.slug : "news",
      });
      for (const card of exploreState.items) {
        feedContainer.appendChild(
          Helpers.buildVideoCard(doc, card, {
            layout: "home",
            viewMode: isList ? "list" : "grid",
            neutral: true,
            neutralLabel: (card && card.category_label) || fallbackLabel,
          })
        );
      }
      return feedContainer;
    }

    Object.assign(api, {
      getExploreState,
      isExploreMode,
      isExploreLoading,
      resetExploreState,
      getExploreCategories,
      getActiveExploreCategory,
      loadExploreCategory,
      enterExploreMode,
      exitExploreMode,
      toggleExploreMode,
      selectExploreCategory,
      refreshExploreCategory,
      appendExploreToggle,
      buildExploreCategoryBar,
      buildExploreFeedBody,
    });
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["explore_feed"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
