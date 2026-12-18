"use strict";

(function initContent_host_watchdog(root) {
  function register(ctx) {
    const {
      win,
      doc,
      Helpers,
      SHADOW_STYLES,
      HOST_ID,
      MAX_RECOVERY_ATTEMPTS,
      RECOVERY_WINDOW_MS,
      state,
      api,
    } = ctx;

    function getAllHostElements() {
      const hosts = [];
      const found = api.queryAllSafe(doc, `#${HOST_ID}`);
      for (const el of found) {
        if (el && !hosts.includes(el)) {
          hosts.push(el);
        }
      }
      if (doc && typeof doc.getElementById === "function") {
        const byId = doc.getElementById(HOST_ID);
        if (byId && !hosts.includes(byId)) {
          hosts.push(byId);
        }
      }
      if (state.hostEl && !hosts.includes(state.hostEl)) {
        hosts.push(state.hostEl);
      }
      return hosts;
    }

    function unmountHost() {
      api.withOwnDomMutation(() => {
        api.disconnectHostWatchdog();
        api.cancelAutoplayCountdown();
        api.detachWatchVideoListener();
        api.closeWhyPopover(false);
        api.clearToast();
        for (const existing of getAllHostElements()) {
          if (existing && existing.parentNode) {
            existing.parentNode.removeChild(existing);
          }
        }
        state.hostEl = null;
        state.shadowRoot = null;
        state.whyPopoverEl = null;
        state.tooltipEl = null;
        state.toastEl = null;
        state.sidebarUndoEl = null;
        state.autoplayBannerEl = null;
      });
    }

    function ensureHost(mountParent) {
      return api.withOwnDomMutation(() => {
        const allHosts = getAllHostElements();
        let host = allHosts[0] || null;
        for (let i = 1; i < allHosts.length; i += 1) {
          const dup = allHosts[i];
          if (dup && dup.parentNode) {
            dup.parentNode.removeChild(dup);
          }
        }
        if (!host) {
          host = doc.createElement("div");
          host.id = HOST_ID;
          host.setAttribute("data-yt-debloat", "1");
        }
        if (host.parentNode !== mountParent) {
          if (mountParent.firstChild) {
            mountParent.insertBefore(host, mountParent.firstChild);
          } else {
            mountParent.appendChild(host);
          }
        }
        let shadow =
          host === state.hostEl && state.shadowRoot && state.shadowRoot !== host
            ? state.shadowRoot
            : host.shadowRoot;
        if (!shadow && typeof host.attachShadow === "function") {
          shadow = host.attachShadow({ mode: "closed" });
        }
        const container = shadow || host;
        const fontCss =
          typeof root.YtDebloatBuildShadowFontFaceCss === "function"
            ? root.YtDebloatBuildShadowFontFaceCss()
            : "";
        if (fontCss && doc && doc.head && typeof doc.head.querySelector === "function") {
          if (!doc.head.querySelector("style[data-yt-debloat-fonts]")) {
            const fontStyleEl = Helpers.createEl(
              doc,
              "style",
              { "data-yt-debloat-fonts": "1" },
              fontCss
            );
            doc.head.appendChild(fontStyleEl);
          }
        }
        if (!container.querySelector("style[data-yt-debloat-style]")) {
          const combinedStyles = fontCss ? `${fontCss}\n${SHADOW_STYLES}` : SHADOW_STYLES;
          const styleEl = Helpers.createEl(
            doc,
            "style",
            { "data-yt-debloat-style": "1" },
            combinedStyles
          );
          container.appendChild(styleEl);
        }
        state.hostEl = host;
        state.shadowRoot = container;
        api.syncHostTheme();
        return container;
      });
    }

    function scheduleIntegrityCheck() {
      if (state.integrityScheduled || state.ownDomMutationDepth > 0 || state.navInFlight) {
        return;
      }
      state.integrityScheduled = true;
      Promise.resolve().then(() => {
        state.integrityScheduled = false;
        ensureHostIntegrity();
      });
    }

    function startHostWatchdog(mountParent) {
      api.disconnectHostWatchdog();
      const MutationObserverCtor = api.getMutationObserverCtor();
      if (!MutationObserverCtor || !mountParent) {
        return;
      }

      const targets = [];
      let cur = mountParent;
      let depth = 0;
      while (cur && cur !== doc && depth < 12) {
        targets.push(cur);
        if (cur === doc.body || cur === doc.documentElement) {
          break;
        }
        cur = cur.parentNode;
        depth += 1;
      }

      for (const target of targets) {
        try {
          const obs = new MutationObserverCtor(() => {
            if (state.ownDomMutationDepth > 0 || state.navInFlight) {
              return;
            }
            scheduleIntegrityCheck();
          });
          obs.observe(target, {
            childList: true,
            attributes: true,
            attributeFilter: ["hidden", "style", "page-subtype"],
          });
          state.hostWatchdogs.push(obs);
        } catch (_err) {
          // ignore non-observable nodes in minimal test DOMs
        }
      }
    }

    function isSlotMountable(slot) {
      return Boolean(
        slot &&
          slot.mountParent &&
          api.isElementConnected(slot.mountParent) &&
          api.isElementVisible(slot.mountParent)
      );
    }

    function isHostHealthy(slot) {
      return Boolean(
        state.hostEl &&
          api.isElementConnected(state.hostEl) &&
          api.isElementVisible(state.hostEl) &&
          slot &&
          slot.mountParent &&
          state.hostEl.parentNode === slot.mountParent
      );
    }

    function resolveActiveRoute() {
      const currentHref = api.readLocationHref(win.location);
      const locationChanged = Boolean(currentHref && currentHref !== state.lastLocationHref);
      const route = locationChanged
        ? Helpers.parseYouTubeRoute(win.location)
        : state.currentRoute || Helpers.parseYouTubeRoute(win.location);
      return { currentHref, locationChanged, route };
    }

    function abortMount() {
      api.restoreAllNativeElements();
      unmountHost();
      return false;
    }

    function remountSlotOrFallback(slot) {
      const mounted = api.withOwnDomMutation(() => {
        api.restoreAllNativeElements();
        return api.renderCurrentState(slot);
      });
      if (!mounted) {
        return abortMount();
      }
      return true;
    }

    function ensureHostIntegrity() {
      if (state.recoveringHost || state.ownDomMutationDepth > 0 || state.navInFlight) {
        return { status: "skipped" };
      }

      state.recoveringHost = true;
      try {
        const { currentHref, locationChanged, route } = resolveActiveRoute();

        if (!route || (route.page !== "home" && route.page !== "watch")) {
          state.currentRoute = route;
          if (currentHref) {
            state.lastLocationHref = currentHref;
          }
          abortMount();
          return { status: "unmounted" };
        }

        if (locationChanged && (!state.currentRoute || route.routeKey !== state.currentRoute.routeKey)) {
          api.handleNavigation().catch(() => {
            abortMount();
          });
          return { status: "navigating" };
        }

        const slot = api.findSlotForRoute(route);
        if (isHostHealthy(slot)) {
          return { status: "healthy" };
        }

        if (!isSlotMountable(slot)) {
          abortMount();
          return { status: "fallback_native_no_slot" };
        }

        const now = Date.now();
        if (!state.recoveryWindowStart || now - state.recoveryWindowStart > RECOVERY_WINDOW_MS) {
          state.recoveryWindowStart = now;
          state.recoveryAttempts = 0;
        }
        state.recoveryAttempts += 1;
        if (state.recoveryAttempts > MAX_RECOVERY_ATTEMPTS) {
          abortMount();
          return { status: "fallback_native_loop_guard" };
        }

        if (!remountSlotOrFallback(slot)) {
          return { status: "fallback_native_render_failed" };
        }
        return { status: "remounted" };
      } finally {
        state.recoveringHost = false;
      }
    }

    api.getAllHostElements = getAllHostElements;
    api.unmountHost = unmountHost;
    api.ensureHost = ensureHost;
    api.scheduleIntegrityCheck = scheduleIntegrityCheck;
    api.startHostWatchdog = startHostWatchdog;
    api.isSlotMountable = isSlotMountable;
    api.isHostHealthy = isHostHealthy;
    api.resolveActiveRoute = resolveActiveRoute;
    api.abortMount = abortMount;
    api.remountSlotOrFallback = remountSlotOrFallback;
    api.ensureHostIntegrity = ensureHostIntegrity;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["host_watchdog"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
