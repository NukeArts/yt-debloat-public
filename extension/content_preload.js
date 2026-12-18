"use strict";

(function initYtDebloatPreload() {
  const BOOT_ATTR = "data-yt-debloat-boot";
  const STYLE_ID = "yt-debloat-preload-cloak";
  const PAUSED_SESSION_KEY = "yt_debloat_paused";
  const FAILSAFE_MS = 2500;

  function resolveBootRoute(pathname) {
    if (pathname === "/" || pathname === "") return "home";
    if (pathname === "/watch") return "watch";
    return null;
  }

  function clearCloak(doc) {
    try {
      const rootEl = doc && doc.documentElement;
      if (rootEl && typeof rootEl.removeAttribute === "function") {
        rootEl.removeAttribute(BOOT_ATTR);
      }
      const styleEl = doc && typeof doc.getElementById === "function" ? doc.getElementById(STYLE_ID) : null;
      if (styleEl && styleEl.parentNode) {
        styleEl.parentNode.removeChild(styleEl);
      }
    } catch (_err) {
      // ignore DOM cleanup errors
    }
  }

  function applyPreloadCloak(win, doc, storageLocal) {
    const pathname = win && win.location && typeof win.location.pathname === "string" ? win.location.pathname : "";
    const route = resolveBootRoute(pathname);
    if (!route || !doc || !doc.documentElement) return false;

    try {
      if (win && win.sessionStorage && win.sessionStorage.getItem(PAUSED_SESSION_KEY) === "1") {
        return false;
      }
    } catch (_err) {
      // ignore sessionStorage restrictions
    }

    doc.documentElement.setAttribute(BOOT_ATTR, route);
    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement("style");
      style.id = STYLE_ID;
      style.textContent = [
        `html[${BOOT_ATTR}="home"] #home-page-skeleton,`,
        `html[${BOOT_ATTR}="home"] #home-container-skeleton,`,
        `html[${BOOT_ATTR}="home"] .rich-grid-media-skeleton,`,
        `html[${BOOT_ATTR}="home"] ytd-ghost-grid-renderer,`,
        `html[${BOOT_ATTR}="watch"] #watch-page-skeleton #related {`,
        "  display: none !important;",
        "}",
        `html[${BOOT_ATTR}="home"] ytd-browse[page-subtype="home"] ytd-rich-grid-renderer,`,
        `html[${BOOT_ATTR}="home"] #frosted-glass.with-chipbar,`,
        `html[${BOOT_ATTR}="watch"] ytd-watch-flexy #related {`,
        "  opacity: 0 !important;",
        "  pointer-events: none !important;",
        "}",
      ].join("\n");
      doc.documentElement.appendChild(style);
    }

    if (storageLocal && typeof storageLocal.get === "function") {
      try {
        const res = storageLocal.get(["yt_debloat_enabled"]);
        if (res && typeof res.then === "function") {
          res.then((data) => {
            if (data && data.yt_debloat_enabled === false) {
              clearCloak(doc);
              try {
                if (win && win.sessionStorage) win.sessionStorage.setItem(PAUSED_SESSION_KEY, "1");
              } catch (_e) { /* ignore */ }
            }
          }).catch(() => {});
        }
      } catch (_err) {
        // ignore storage errors
      }
    }

    if (win && typeof win.setTimeout === "function") {
      const timer = win.setTimeout(() => clearCloak(doc), FAILSAFE_MS);
      if (timer && typeof timer.unref === "function") timer.unref();
    }
    return true;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { applyPreloadCloak, clearCloak, resolveBootRoute, BOOT_ATTR, STYLE_ID, PAUSED_SESSION_KEY };
  }

  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const storageLocal = typeof chrome !== "undefined" && chrome.storage ? chrome.storage.local : null;
    applyPreloadCloak(window, document, storageLocal);
  }
})();
