"use strict";

(function initContent_dom_slots(root) {
  function register(ctx) {
    const {
      win,
      doc,
      HOST_ID,
      HIDDEN_ATTR,
      PREV_DISPLAY_ATTR,
      WAIT_TIMEOUT_MS,
      hiddenNativeMap,
      state,
      api,
    } = ctx;

    function getMutationObserverCtor() {
      if (win && typeof win.MutationObserver === "function") {
        return win.MutationObserver;
      }
      if (typeof MutationObserver === "function") {
        return MutationObserver;
      }
      return null;
    }

    function readLocationHref(loc) {
      if (!loc) {
        return "";
      }
      if (typeof loc === "string") {
        return loc;
      }
      if (typeof loc.href === "string" && loc.href) {
        return loc.href;
      }
      if (typeof loc.pathname === "string") {
        return `${loc.pathname}${loc.search || ""}${loc.hash || ""}`;
      }
      return "";
    }

    function withOwnDomMutation(fn) {
      state.ownDomMutationDepth += 1;
      try {
        return fn();
      } finally {
        state.ownDomMutationDepth -= 1;
      }
    }

    function clearPageDataTimer() {
      if (state.pageDataTimer !== null) {
        win.clearTimeout(state.pageDataTimer);
        state.pageDataTimer = null;
      }
    }

    function disconnectObserver() {
      if (state.activeObserver) {
        try {
          state.activeObserver.disconnect();
        } catch (_err) {
          // ignore observer teardown errors
        }
        state.activeObserver = null;
      }
      if (state.activeWaitTimer !== null) {
        win.clearTimeout(state.activeWaitTimer);
        state.activeWaitTimer = null;
      }
      state.activeWaitCheck = null;
    }

    function disconnectHostWatchdog() {
      if (state.hostWatchdogs.length > 0) {
        for (const obs of state.hostWatchdogs) {
          try {
            obs.disconnect();
          } catch (_err) {
            // ignore watchdog teardown errors
          }
        }
        state.hostWatchdogs = [];
      }
      state.integrityScheduled = false;
    }

    function isElementConnected(el) {
      if (!el) {
        return false;
      }
      if (typeof el.isConnected === "boolean") {
        return el.isConnected;
      }
      let cur = el;
      let depth = 0;
      while (cur && depth < 200) {
        if (cur === doc || cur === doc.documentElement || cur === doc.body) {
          return true;
        }
        cur = cur.parentNode;
        depth += 1;
      }
      return false;
    }

    function hasHiddenAttr(el) {
      if (!el) {
        return false;
      }
      if (el.hidden === true) {
        return true;
      }
      if (typeof el.hasAttribute === "function") {
        if (el.hasAttribute("hidden")) {
          return true;
        }
      } else if (typeof el.getAttribute === "function") {
        if (el.getAttribute("hidden") !== null) {
          return true;
        }
      }
      return false;
    }

    function isNodeHiddenByStyle(node, getComputed) {
      if (!node) {
        return false;
      }
      if (node.style) {
        const inlineDisplay =
          typeof node.style.display === "string" ? node.style.display.trim().toLowerCase() : "";
        const inlineVisibility =
          typeof node.style.visibility === "string"
            ? node.style.visibility.trim().toLowerCase()
            : "";
        if (inlineDisplay === "none" || inlineVisibility === "hidden") {
          return true;
        }
      }
      if (!getComputed || (node.nodeType !== 1 && typeof node.tagName !== "string")) {
        return false;
      }
      try {
        const computed = getComputed(node);
        if (!computed) {
          return false;
        }
        const disp =
          typeof computed.display === "string" ? computed.display.trim().toLowerCase() : "";
        const vis =
          typeof computed.visibility === "string" ? computed.visibility.trim().toLowerCase() : "";
        return disp === "none" || vis === "hidden";
      } catch (_err) {
        // ignore getComputedStyle errors on non-element nodes
        return false;
      }
    }

    function isElementVisible(el) {
      if (!isElementConnected(el)) {
        return false;
      }
      const getComputed =
        win && typeof win.getComputedStyle === "function"
          ? win.getComputedStyle.bind(win)
          : null;

      let cur = el;
      let depth = 0;
      while (cur && cur !== doc && depth < 200) {
        if (hasHiddenAttr(cur) || isNodeHiddenByStyle(cur, getComputed)) {
          return false;
        }
        cur = cur.parentNode;
        depth += 1;
      }
      return true;
    }

    function queryAllSafe(container, selector) {
      if (!container) {
        return [];
      }
      if (typeof container.querySelectorAll === "function") {
        try {
          return Array.from(container.querySelectorAll(selector));
        } catch (_err) {
          return [];
        }
      }
      if (typeof container.querySelector === "function") {
        try {
          const single = container.querySelector(selector);
          return single ? [single] : [];
        } catch (_err) {
          return [];
        }
      }
      return [];
    }

    function isHiddenByUs(el) {
      if (!el || !isElementConnected(el) || hasHiddenAttr(el)) {
        return false;
      }
      if (typeof el.getAttribute === "function" && el.getAttribute(HIDDEN_ATTR) === "1") {
        return true;
      }
      return hiddenNativeMap.has(el);
    }

    function isInsideNonHomeBrowse(el) {
      let cur = el ? el.parentNode : null;
      let depth = 0;
      while (cur && cur !== doc && depth < 200) {
        if (cur.tagName && cur.tagName.toLowerCase() === "ytd-browse") {
          const subtype =
            typeof cur.getAttribute === "function"
              ? String(cur.getAttribute("page-subtype") || "").trim().toLowerCase()
              : "";
          if (subtype && subtype !== "home") {
            return true;
          }
        }
        cur = cur.parentNode;
        depth += 1;
      }
      return false;
    }

    function normalizeRestoredDisplay(val) {
      if (typeof val !== "string") {
        return "";
      }
      const trimmed = val.trim();
      return trimmed.toLowerCase() === "none" ? "" : trimmed;
    }

    function resolvePrevDisplay(node, alreadyHidden) {
      if (alreadyHidden) {
        const savedAttr =
          typeof node.getAttribute === "function" ? node.getAttribute(PREV_DISPLAY_ATTR) : null;
        return normalizeRestoredDisplay(savedAttr);
      }
      const inlineDisplay =
        node.style && typeof node.style.display === "string" ? node.style.display : "";
      return normalizeRestoredDisplay(inlineDisplay);
    }

    function clearBootCloak() {
      try {
        if (doc && doc.documentElement && typeof doc.documentElement.removeAttribute === "function") {
          doc.documentElement.removeAttribute("data-yt-debloat-boot");
        }
        const cloakStyle = doc && typeof doc.getElementById === "function"
          ? doc.getElementById("yt-debloat-preload-cloak")
          : null;
        if (cloakStyle && cloakStyle.parentNode) {
          cloakStyle.parentNode.removeChild(cloakStyle);
        }
      } catch (_err) {
        // ignore cloak cleanup errors
      }
    }

    function hideNativeElements(elements) {
      withOwnDomMutation(() => {
        for (const node of elements) {
          if (!node || node.id === HOST_ID) {
            continue;
          }
          const alreadyHidden =
            typeof node.getAttribute === "function" && node.getAttribute(HIDDEN_ATTR) === "1";
          if (!hiddenNativeMap.has(node)) {
            hiddenNativeMap.set(node, resolvePrevDisplay(node, alreadyHidden));
          }
          const savedPrev = normalizeRestoredDisplay(hiddenNativeMap.get(node));
          if (typeof node.setAttribute === "function") {
            if (!alreadyHidden || node.getAttribute(PREV_DISPLAY_ATTR) === null) {
              node.setAttribute(PREV_DISPLAY_ATTR, savedPrev);
            }
            node.setAttribute(HIDDEN_ATTR, "1");
          }
          if (node.style) {
            node.style.display = "none";
          }
        }
        clearBootCloak();
      });
    }

    function restoreSingleNativeNode(node, prevDisplay) {
      try {
        if (node && node.style) {
          node.style.display = normalizeRestoredDisplay(prevDisplay);
        }
        if (node && typeof node.removeAttribute === "function") {
          node.removeAttribute(HIDDEN_ATTR);
          node.removeAttribute(PREV_DISPLAY_ATTR);
        }
      } catch (_err) {
        // detached node
      }
    }

    const FROSTED_CLAMP_ATTR = "data-yt-debloat-frosted";
    const FROSTED_PREV_H_ATTR = "data-yt-debloat-prev-h";
    const FROSTED_PREV_MH_ATTR = "data-yt-debloat-prev-mh";

    function clampHomeFrostedGlass() {
      const frosted = doc && typeof doc.querySelector === "function" ? doc.querySelector("#frosted-glass") : null;
      if (!frosted || !frosted.style) return false;
      const masthead = typeof doc.querySelector === "function" ? doc.querySelector("ytd-masthead") : null;
      const mhRaw = masthead && typeof masthead.getBoundingClientRect === "function" ? masthead.getBoundingClientRect().height : 0;
      const clampH = mhRaw >= 40 && mhRaw <= 96 ? Math.round(mhRaw) : 56;
      withOwnDomMutation(() => {
        if (typeof frosted.getAttribute === "function" && frosted.getAttribute(FROSTED_CLAMP_ATTR) !== "1") {
          if (typeof frosted.setAttribute === "function") {
            frosted.setAttribute(FROSTED_PREV_H_ATTR, frosted.style.height || "");
            frosted.setAttribute(FROSTED_PREV_MH_ATTR, frosted.style.maxHeight || "");
            frosted.setAttribute(FROSTED_CLAMP_ATTR, "1");
          }
        }
        if (typeof frosted.style.setProperty === "function") {
          frosted.style.setProperty("height", `${clampH}px`, "important");
          frosted.style.setProperty("max-height", `${clampH}px`, "important");
        }
      });
      return true;
    }

    function restoreHomeFrostedGlass() {
      const frosted = doc && typeof doc.querySelector === "function" ? doc.querySelector(`[${FROSTED_CLAMP_ATTR}="1"]`) : null;
      if (!frosted) return;
      const prevH = typeof frosted.getAttribute === "function" ? frosted.getAttribute(FROSTED_PREV_H_ATTR) : "";
      const prevMh = typeof frosted.getAttribute === "function" ? frosted.getAttribute(FROSTED_PREV_MH_ATTR) : "";
      if (frosted.style && typeof frosted.style.removeProperty === "function") {
        frosted.style.removeProperty("height");
        frosted.style.removeProperty("max-height");
        if (prevH) frosted.style.height = prevH;
        if (prevMh) frosted.style.maxHeight = prevMh;
      }
      if (typeof frosted.removeAttribute === "function") {
        frosted.removeAttribute(FROSTED_CLAMP_ATTR);
        frosted.removeAttribute(FROSTED_PREV_H_ATTR);
        frosted.removeAttribute(FROSTED_PREV_MH_ATTR);
      }
    }

    function restoreAllNativeElements() {
      withOwnDomMutation(() => {
        restoreHomeFrostedGlass();
        for (const [node, prevDisplay] of hiddenNativeMap.entries()) {
          restoreSingleNativeNode(node, prevDisplay);
        }
        hiddenNativeMap.clear();

        // Sweep any stray/recreated/untracked elements still marked hidden by yt-debloat
        for (const node of queryAllSafe(doc, `[${HIDDEN_ATTR}="1"]`)) {
          const savedAttr =
            node && typeof node.getAttribute === "function"
              ? node.getAttribute(PREV_DISPLAY_ATTR)
              : null;
          restoreSingleNativeNode(node, savedAttr);
        }
      });
    }

    function findHomeSlot() {
      const browses = queryAllSafe(doc, 'ytd-browse[page-subtype="home"]');
      for (const browse of browses) {
        if (!isElementVisible(browse)) {
          continue;
        }
        const primaries = queryAllSafe(browse, "#primary");
        let mountParent = null;
        if (primaries.length > 0) {
          for (const candidate of primaries) {
            if (isElementVisible(candidate)) {
              mountParent = candidate;
              break;
            }
          }
          if (!mountParent) {
            continue;
          }
        } else {
          mountParent = browse;
        }
        const nativeGrid =
          mountParent.querySelector("ytd-rich-grid-renderer") ||
          mountParent.querySelector("#contents");
        return {
          mountParent,
          nativeTargets: nativeGrid ? [nativeGrid] : [],
        };
      }

      const grids = queryAllSafe(doc, "ytd-rich-grid-renderer");
      for (const grid of grids) {
        if (!grid || !grid.parentNode) {
          continue;
        }
        if (isInsideNonHomeBrowse(grid)) {
          continue;
        }
        if (!isElementVisible(grid.parentNode)) {
          continue;
        }
        if (!isElementVisible(grid) && !isHiddenByUs(grid)) {
          continue;
        }
        return {
          mountParent: grid.parentNode,
          nativeTargets: [grid],
        };
      }
      return null;
    }

    function findWatchSlot() {
      const secondaryRelated = queryAllSafe(doc, "#secondary #related");
      const fallbackRelated = queryAllSafe(doc, "#related");
      const candidates = [];
      for (const node of secondaryRelated) {
        if (node && !candidates.includes(node)) {
          candidates.push(node);
        }
      }
      for (const node of fallbackRelated) {
        if (node && !candidates.includes(node)) {
          candidates.push(node);
        }
      }

      let related = null;
      for (const candidate of candidates) {
        if (isElementVisible(candidate)) {
          related = candidate;
          break;
        }
      }
      if (!related) {
        return null;
      }

      const renderer = related.querySelector("ytd-watch-next-secondary-results-renderer");
      let nativeTargets = [];
      if (renderer) {
        nativeTargets = [renderer];
      } else {
        const kids = related.children || related.childNodes || [];
        nativeTargets = Array.from(kids).filter((child) => child && child.id !== HOST_ID);
      }
      return {
        mountParent: related,
        nativeTargets,
      };
    }

    function findSlotForRoute(route) {
      if (!route) {
        return null;
      }
      if (route.page === "home") {
        return findHomeSlot();
      }
      if (route.page === "watch") {
        return findWatchSlot();
      }
      return null;
    }

    function waitForSlot(route, gen) {
      const immediate = findSlotForRoute(route);
      if (immediate) {
        return Promise.resolve(immediate);
      }
      const MutationObserverCtor = getMutationObserverCtor();
      if (!MutationObserverCtor || !doc.documentElement) {
        return Promise.resolve(null);
      }
      return new Promise((resolve) => {
        let settled = false;
        const finish = (slot) => {
          if (settled) {
            return;
          }
          settled = true;
          disconnectObserver();
          resolve(slot);
        };

        const checkSlot = () => {
          if (gen !== state.navGen) {
            finish(null);
            return;
          }
          const found = findSlotForRoute(route);
          if (found) {
            finish(found);
          }
        };

        const observer = new MutationObserverCtor(checkSlot);
        state.activeObserver = observer;
        state.activeWaitCheck = checkSlot;
        observer.observe(doc.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["hidden", "style", "page-subtype"],
        });

        state.activeWaitTimer = win.setTimeout(() => {
          finish(findSlotForRoute(route));
        }, WAIT_TIMEOUT_MS);
      });
    }

    api.getMutationObserverCtor = getMutationObserverCtor;
    api.readLocationHref = readLocationHref;
    api.withOwnDomMutation = withOwnDomMutation;
    api.clearPageDataTimer = clearPageDataTimer;
    api.disconnectObserver = disconnectObserver;
    api.disconnectHostWatchdog = disconnectHostWatchdog;
    api.isElementConnected = isElementConnected;
    api.hasHiddenAttr = hasHiddenAttr;
    api.isElementVisible = isElementVisible;
    api.queryAllSafe = queryAllSafe;
    api.isHiddenByUs = isHiddenByUs;
    api.isInsideNonHomeBrowse = isInsideNonHomeBrowse;
    api.normalizeRestoredDisplay = normalizeRestoredDisplay;
    api.clearBootCloak = clearBootCloak;
    api.hideNativeElements = hideNativeElements;
    api.clampHomeFrostedGlass = clampHomeFrostedGlass;
    api.restoreAllNativeElements = restoreAllNativeElements;
    api.findHomeSlot = findHomeSlot;
    api.findWatchSlot = findWatchSlot;
    api.findSlotForRoute = findSlotForRoute;
    api.waitForSlot = waitForSlot;
  }

  root.YtDebloatContentModules = root.YtDebloatContentModules || {};
  root.YtDebloatContentModules["dom_slots"] = register;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = register;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
