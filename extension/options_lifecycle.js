"use strict";

(function initOptionsLifecycle(root) {
  function createOptionsLifecycle(ctx) {
    const {
      document,
      window,
      els,
      Helpers,
      ThemePrefs,
      THEME_STORAGE_KEY,
      setState,
      hasChromeRuntime,
      applyTheme,
      refreshStandaloneHealth,
      renderCatalogSummary,
      setSyncFeedback,
      setRefreshing,
      createStandaloneController,
      sendRuntimeMessage,
      toggleTheme,
      handleSyncSubscriptions,
      handleSyncLiked,
    } = ctx;

    function bindEvents() {
      if (els.themeToggle) {
        els.themeToggle.addEventListener("click", toggleTheme);
      }
      if (window && typeof window.addEventListener === "function") {
        window.addEventListener("storage", (evt) => {
          if (evt && evt.key === THEME_STORAGE_KEY) {
            const theme = evt.newValue === "dark" ? "dark" : "light";
            if (typeof applyTheme === "function") {
              applyTheme(theme);
            } else if (typeof ThemePrefs.applyTheme === "function") {
              ThemePrefs.applyTheme(theme, els);
            }
          }
        });
      }
      if (els.syncSubsBtn) {
        els.syncSubsBtn.addEventListener("click", handleSyncSubscriptions);
      }
      if (els.syncLikedBtn) {
        els.syncLikedBtn.addEventListener("click", handleSyncLiked);
      }
    }

    async function bootstrap() {
      const savedTheme =
        typeof ThemePrefs.readSavedTheme === "function"
          ? ThemePrefs.readSavedTheme(THEME_STORAGE_KEY)
          : "light";
      if (typeof applyTheme === "function") {
        applyTheme(savedTheme);
      } else if (typeof ThemePrefs.applyTheme === "function") {
        ThemePrefs.applyTheme(savedTheme, els);
      }
      bindEvents();
      renderCatalogSummary(null);

      let standaloneController = null;
      if (els.standaloneCard) {
        standaloneController = createStandaloneController({
          Helpers,
          doc: document,
          sendApi: (req) => sendRuntimeMessage(Object.assign({ type: "API_REQUEST" }, req)),
          onCatalogChanged: () => refreshStandaloneHealth().catch(() => {}),
          onRefreshStateChange: setRefreshing,
          setSyncFeedback,
        });
      }
      setState({ standaloneController });

      if (hasChromeRuntime()) {
        await refreshStandaloneHealth();
        if (standaloneController) {
          await standaloneController.refreshAll();
        }
      }
    }

    return { bindEvents, bootstrap };
  }

  const exported = { createOptionsLifecycle };
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  root.YtDebloatOptionsLifecycle = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
