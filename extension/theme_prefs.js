"use strict";

(function initYtDebloatThemePrefs(root) {
  const THEME_STORAGE_KEY = "yt_debloat_popup_theme";

  function readSavedTheme(storageKey) {
    const key = typeof storageKey === "string" && storageKey ? storageKey : THEME_STORAGE_KEY;
    try {
      const storage =
        (typeof window !== "undefined" && window.localStorage) ||
        (root && root.localStorage) ||
        null;
      if (storage && typeof storage.getItem === "function") {
        const saved = storage.getItem(key);
        if (saved === "light" || saved === "dark") {
          return saved;
        }
      }
    } catch (_err) {
      // ignore storage failure in sandboxed contexts
    }
    return "light";
  }

  function persistTheme(theme, storageKey) {
    const key = typeof storageKey === "string" && storageKey ? storageKey : THEME_STORAGE_KEY;
    const normalized = theme === "dark" ? "dark" : "light";
    try {
      const storage =
        (typeof window !== "undefined" && window.localStorage) ||
        (root && root.localStorage) ||
        null;
      if (storage && typeof storage.setItem === "function") {
        storage.setItem(key, normalized);
      }
    } catch (_err) {
      // ignore storage failure in sandboxed contexts
    }
  }

  function applyTheme(theme, els, docOverride) {
    const normalized = theme === "dark" ? "dark" : "light";
    const doc = docOverride || (typeof document !== "undefined" ? document : null);
    if (doc && doc.documentElement && typeof doc.documentElement.setAttribute === "function") {
      doc.documentElement.setAttribute("data-theme", normalized);
    }
    const isLight = normalized === "light";
    const refs = els && typeof els === "object" ? els : {};
    if (refs.themeToggle) {
      refs.themeToggle.setAttribute(
        "aria-label",
        isLight ? "Switch to dark theme" : "Switch to light theme"
      );
      refs.themeToggle.setAttribute("aria-pressed", isLight ? "true" : "false");
    }
    if (refs.themeIconSun) {
      refs.themeIconSun.classList.toggle("is-hidden", isLight);
    }
    if (refs.themeIconMoon) {
      refs.themeIconMoon.classList.toggle("is-hidden", !isLight);
    }
    return normalized;
  }

  if (typeof document !== "undefined" && document.documentElement && typeof document.documentElement.setAttribute === "function") {
    document.documentElement.setAttribute("data-theme", readSavedTheme(THEME_STORAGE_KEY));
  }

  const exported = {
    THEME_STORAGE_KEY,
    readSavedTheme,
    persistTheme,
    applyTheme,
  };

  if (typeof document !== "undefined" && document.currentScript?.hasAttribute("data-init-theme")) {
    applyTheme(readSavedTheme());
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatThemePrefs = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
