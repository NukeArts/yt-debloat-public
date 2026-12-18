"use strict";

if (typeof globalThis.YtDebloatDomain === "undefined" && typeof require === "function") {
  globalThis.YtDebloatDomain = require("./domain_shared.js");
}
if (typeof globalThis.YtDebloatHelpersCore === "undefined" && typeof require === "function") {
  globalThis.YtDebloatHelpersCore = require("./dom_helpers_core.js");
}
if (typeof globalThis.YtDebloatHelpersCards === "undefined" && typeof require === "function") {
  globalThis.YtDebloatHelpersCards = require("./dom_helpers_cards.js");
}

(function initYtDebloatHelpers(root) {
  const Domain = root.YtDebloatDomain;
  const Core = root.YtDebloatHelpersCore || {};
  const {
    formatDuration,
    formatPublishedDate,
    formatViewCount,
    formatDecayMeta,
    normalizeViewMode,
    normalizeSortBy,
    normalizeSortDir,
    sortFeedItems,
  } = Domain;
  const {
    IGNORED_HASH_MARKER,
    NEUTRAL_HASH_MARKER,
    SVG_NS,
    FILTER_ALL,
    FILTER_DEFS,
    sanitizeVideoId,
    buildSafeWatchUrl,
    sanitizeThumbnailUrl,
    formatBucketLabel,
    formatBucketClass,
    normalizeBucket,
    normalizeFilterKey,
    computeLiveBucketCounts,
  } = Core;

  function buildFilterBar(doc, items, activeFilter, onSelect, options) {
    const opts = options || {};
    const layout = opts.layout === "watch" ? "watch" : "home";
    const suppressActive = Boolean(opts.suppressActive);
    const active = suppressActive ? "" : normalizeFilterKey(activeFilter);
    const counts = computeLiveBucketCounts(items);
    const isActiveKey = (key) => !suppressActive && key !== FILTER_ALL && key === active;

    const group = createEl(doc, "div", {
      className:
        layout === "watch"
          ? "ytd-filter-bar ytd-filter-bar-watch"
          : "ytd-filter-bar",
      role: "group",
      "aria-label": "Filter videos by category",
    });

    for (const def of FILTER_DEFS) {
      const count =
        isActiveKey(def.key) && Number.isFinite(opts.activeCount)
          ? opts.activeCount
          : counts.byBucket[def.key] || 0;
      const isActive = active === def.key;
      if (opts.hideZeroSubs && def.key === "subscription" && count === 0 && !isActive) {
        continue;
      }
      const isZero = def.key !== FILTER_ALL && count === 0;
      const cls = [
        "ytd-filter-pill",
        isActive ? "is-active" : "",
        isZero ? "is-zero" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const ariaLabel =
        def.key === FILTER_ALL
          ? `Show all videos (${count})`
          : isActive
            ? `Showing ${def.label} (${count}). Click to show all videos`
            : `Filter by ${def.label} (${count})`;

      const pill = createEl(doc, "button", {
        type: "button",
        className: cls,
        "data-filter": def.key,
        "aria-pressed": isActive ? "true" : "false",
        "aria-label": ariaLabel,
      });

      if (def.dotClass) {
        pill.appendChild(
          createEl(doc, "span", {
            className: `ytd-filter-dot ${def.dotClass}`,
            "aria-hidden": "true",
          })
        );
      }
      pill.appendChild(createEl(doc, "span", { className: "ytd-filter-label" }, def.label));
      pill.appendChild(createEl(doc, "span", { className: "ytd-filter-count" }, String(count)));

      if (typeof onSelect === "function") {
        pill.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          onSelect(def.key);
        });
      }
      group.appendChild(pill);
    }

    return group;
  }

  function formatSeedContext(why) {
    if (!why) {
      return "";
    }
    const seedLabel =
      (typeof why.seed_title === "string" && why.seed_title.trim()) ||
      (typeof why.seed_video_id === "string" && why.seed_video_id.trim()) ||
      "";
    if (!seedLabel) {
      return "";
    }
    if (typeof why.hop === "number" && Number.isFinite(why.hop) && why.hop > 0) {
      return `Seed: ${seedLabel} \u00b7 ${Math.floor(why.hop)}-hop`;
    }
    return `Seed: ${seedLabel}`;
  }

  /**
   * @deprecated Use `computeLiveBucketCounts` from `extension/dom_helpers_core.js` instead.
   * Preserved on `YtDebloatHelpers` for backward compatibility with legacy quota count tests.
   */
  function computeQuotaCounts(quotaSummary, items) {
    let sub = 0;
    let rel = 0;
    let ser = 0;
    let seeds = 0;
    if (
      quotaSummary &&
      Number.isFinite(quotaSummary.subscription_actual) &&
      Number.isFinite(quotaSummary.related_actual) &&
      Number.isFinite(quotaSummary.serendipity_actual)
    ) {
      sub = Math.max(0, Math.floor(quotaSummary.subscription_actual)) || 0;
      rel = Math.max(0, Math.floor(quotaSummary.related_actual)) || 0;
      ser = Math.max(0, Math.floor(quotaSummary.serendipity_actual)) || 0;
      if (Number.isFinite(quotaSummary.seeds_actual)) {
        seeds = Math.max(0, Math.floor(quotaSummary.seeds_actual)) || 0;
      }
    } else if (Array.isArray(items)) {
      const live = computeLiveBucketCounts(items);
      sub = live.sub;
      rel = live.rel;
      ser = live.ser;
      seeds = live.seeds;
    }
    const total = sub + rel + ser + seeds;
    const subPct = total > 0 ? Math.round((sub / total) * 100) : 0;
    const relPct = total > 0 ? Math.round((rel / total) * 100) : 0;
    const seedsPct = total > 0 ? Math.round((seeds / total) * 100) : 0;
    const serPct = total > 0 ? Math.max(0, 100 - subPct - relPct - seedsPct) : 0;
    const baseText = `Subscriptions ${sub} \u00b7 Related ${rel} \u00b7 Random Discovery ${ser}`;
    const text = seeds > 0 ? `${baseText} \u00b7 Seeds ${seeds}` : baseText;
    return {
      sub,
      rel,
      ser,
      seeds,
      total,
      subPct,
      relPct,
      serPct,
      seedsPct,
      text,
    };
  }

  function parseYouTubeRoute(urlLike) {
    let parsed;
    try {
      if (typeof urlLike === "string") {
        parsed = new URL(urlLike, "https://www.youtube.com");
      } else if (urlLike && typeof urlLike.href === "string") {
        parsed = new URL(urlLike.href);
      } else if (urlLike && typeof urlLike.pathname === "string") {
        const search = typeof urlLike.search === "string" ? urlLike.search : "";
        const hash = typeof urlLike.hash === "string" ? urlLike.hash : "";
        parsed = new URL(`${urlLike.pathname}${search}${hash}`, "https://www.youtube.com");
      } else {
        return { page: "other", videoId: null, ignoredMarker: false, neutralMarker: false, routeKey: "other:unknown" };
      }
    } catch (_err) {
      return { page: "other", videoId: null, ignoredMarker: false, neutralMarker: false, routeKey: "other:invalid" };
    }

    const pathname = parsed.pathname || "/";
    if (pathname === "/" || pathname === "") {
      return {
        page: "home",
        videoId: null,
        ignoredMarker: false,
        neutralMarker: false,
        routeKey: "home",
      };
    }

    if (pathname === "/watch") {
      const vid = sanitizeVideoId(parsed.searchParams.get("v") || "");
      const hashStr = (parsed.hash || "").replace(/^#/, "");
      const hashParts = hashStr.split("&");
      const hasIgnoredHash = hashParts.includes(IGNORED_HASH_MARKER);
      const hasIgnoredParam = parsed.searchParams.get("yt_debloat_ignored") === "1";
      const hasNeutralHash = hashParts.includes(NEUTRAL_HASH_MARKER);
      const hasNeutralParam = parsed.searchParams.get("yt_debloat_neutral") === "1";
      if (vid) {
        return {
          page: "watch",
          videoId: vid,
          ignoredMarker: hasIgnoredHash || hasIgnoredParam,
          neutralMarker: hasNeutralHash || hasNeutralParam,
          routeKey: `watch:${vid}`,
        };
      }
    }

    return {
      page: "other",
      videoId: null,
      ignoredMarker: false,
      neutralMarker: false,
      routeKey: `other:${pathname}`,
    };
  }

  function createSessionState() {
    return {
      ignoredVideoIds: new Set(),
      lastLoggedRouteKey: null,
      nativeMode: false,
      offlineDismissed: false,
      viewMode: "grid",
      sortBy: "default",
      sortDir: "desc",
      exploreEnabled: true,
    };
  }

  function shouldLogWatchEvent(route, sessionState) {
    if (!route || route.page !== "watch" || !route.videoId) {
      return false;
    }
    if (route.ignoredMarker || route.neutralMarker) {
      return false;
    }
    if (sessionState && sessionState.ignoredVideoIds && sessionState.ignoredVideoIds.has(route.videoId)) {
      return false;
    }
    if (sessionState && sessionState.lastLoggedRouteKey === route.routeKey) {
      return false;
    }
    return true;
  }

  function clearChildren(node) {
    if (!node) {
      return;
    }
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function createEl(doc, tag, attrs, text) {
    const node = doc.createElement(tag);
    if (attrs && typeof attrs === "object") {
      for (const [key, val] of Object.entries(attrs)) {
        if (val === null || val === undefined || val === false) {
          continue;
        }
        // Strictly disallow native browser hover tooltip attribute
        if (key.toLowerCase() === "title") {
          continue;
        }
        if (key === "className") {
          node.className = String(val);
        } else if (val === true) {
          node.setAttribute(key, "");
        } else {
          node.setAttribute(key, String(val));
        }
      }
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function createPlaceholderThumbSvg(doc) {
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 320 180");
    svg.setAttribute("class", "ytd-thumb-placeholder");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Video thumbnail placeholder");

    const rect = doc.createElementNS(SVG_NS, "rect");
    rect.setAttribute("width", "320");
    rect.setAttribute("height", "180");
    rect.setAttribute("fill", "#121a24");
    svg.appendChild(rect);

    const circle = doc.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", "160");
    circle.setAttribute("cy", "90");
    circle.setAttribute("r", "24");
    circle.setAttribute("fill", "#182231");
    circle.setAttribute("stroke", "#374b66");
    circle.setAttribute("stroke-width", "1.5");
    svg.appendChild(circle);

    const play = doc.createElementNS(SVG_NS, "polygon");
    play.setAttribute("points", "154,79 172,90 154,101");
    play.setAttribute("fill", "#8ca0b8");
    svg.appendChild(play);

    return svg;
  }


  function buildOfflineNotice(doc, message, handlers) {
    const h = handlers || {};
    const bar = createEl(doc, "div", {
      className: "ytd-offline-strip",
      role: "status",
      "aria-live": "polite",
    });

    const left = createEl(doc, "div", { className: "ytd-offline-left" });
    left.appendChild(
      createEl(doc, "span", { className: "ytd-offline-dot", "aria-hidden": "true" })
    );
    left.appendChild(
      createEl(
        doc,
        "span",
        { className: "ytd-offline-text" },
        message || "yt-debloat backend unreachable \u2014 showing native YouTube."
      )
    );
    bar.appendChild(left);

    const right = createEl(doc, "div", { className: "ytd-offline-actions" });
    const retryBtn = createEl(
      doc,
      "button",
      { type: "button", className: "ytd-btn-quiet ytd-btn-sm", "data-action": "retry" },
      "Retry"
    );
    if (typeof h.onRetry === "function") {
      retryBtn.addEventListener("click", h.onRetry);
    }

    const settingsBtn = createEl(
      doc,
      "button",
      { type: "button", className: "ytd-btn-quiet ytd-btn-sm", "data-action": "settings" },
      "Settings"
    );
    if (typeof h.onSettings === "function") {
      settingsBtn.addEventListener("click", h.onSettings);
    }

    const dismissBtn = createEl(
      doc,
      "button",
      {
        type: "button",
        className: "ytd-icon-btn ytd-btn-sm",
        "data-action": "dismiss",
        "aria-label": "Dismiss offline notice",
      },
      "\u00d7"
    );
    if (typeof h.onDismiss === "function") {
      dismissBtn.addEventListener("click", h.onDismiss);
    }

    right.appendChild(retryBtn);
    right.appendChild(settingsBtn);
    right.appendChild(dismissBtn);
    bar.appendChild(right);
    return bar;
  }

  function parseSemverTuple(raw) {
    if (typeof raw !== "string") {
      return null;
    }
    const cleaned = raw.trim().replace(/^v/i, "");
    const parts = cleaned.split(".");
    if (parts.length < 2 || parts.length > 4) {
      return null;
    }
    const nums = [];
    for (const part of parts) {
      if (!/^\d+$/.test(part)) {
        return null;
      }
      nums.push(Number(part));
    }
    while (nums.length < 3) {
      nums.push(0);
    }
    return nums;
  }

  function isVersionOutdated(localVersion, serverVersion) {
    const local = parseSemverTuple(localVersion);
    const server = parseSemverTuple(serverVersion);
    if (!local || !server) {
      return false;
    }
    const len = Math.max(local.length, server.length);
    for (let i = 0; i < len; i += 1) {
      const a = local[i] || 0;
      const b = server[i] || 0;
      if (a < b) {
        return true;
      }
      if (a > b) {
        return false;
      }
    }
    return false;
  }

  const Cards = root.YtDebloatHelpersCards.createCardHelpers({
    sanitizeVideoId,
    buildSafeWatchUrl,
    sanitizeThumbnailUrl,
    formatBucketLabel,
    formatBucketClass,
    normalizeBucket,
    normalizeFilterKey,
    formatDuration,
    formatPublishedDate,
    formatViewCount,
    formatSeedContext,
    createEl,
    createPlaceholderThumbSvg,
  });

  const exported = Object.assign(
    {},
    Core,
    {
      buildFilterBar,
      formatDuration,
      formatPublishedDate,
      formatViewCount,
      formatDecayMeta,
      normalizeViewMode,
      normalizeSortBy,
      normalizeSortDir,
      sortFeedItems,
      formatSeedContext,
      computeQuotaCounts,
      parseYouTubeRoute,
      createSessionState,
      shouldLogWatchEvent,
      clearChildren,
      createEl,
      createPlaceholderThumbSvg,
      buildOfflineNotice,
      parseSemverTuple,
      isVersionOutdated,
    },
    Cards
  );

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatHelpers = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
