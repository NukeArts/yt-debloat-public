"use strict";

(function initOptionsPage(root) {
  const Helpers = root.YtDebloatHelpers;
  const RuntimeClient = root.YtDebloatRuntimeClient || {};
  const ThemePrefs = root.YtDebloatThemePrefs || {};
  const THEME_STORAGE_KEY = ThemePrefs.THEME_STORAGE_KEY || "yt_debloat_popup_theme";

  const els = {
    headerStatusPill: document.getElementById("header-status-pill"),
    headerStatusText: document.getElementById("header-status-text"),
    themeToggle: document.getElementById("theme-toggle"),
    themeIconSun: document.getElementById("theme-icon-sun"),
    themeIconMoon: document.getElementById("theme-icon-moon"),
    countChannels: document.getElementById("count-channels"),
    countVideos: document.getElementById("count-videos"),
    countLikedSeeds: document.getElementById("count-liked-seeds"),
    syncSubsBtn: null,
    syncLikedBtn: document.getElementById("sync-liked-btn"),
    refreshNowBtn: document.getElementById("refresh-now-btn"),
    syncSubsFeedback: document.getElementById("sync-subs-feedback"),
    syncProgressBar: document.getElementById("sync-progress-bar"),
    standaloneCard: document.getElementById("standalone-controls-card"),
  };

  let currentTheme = "light";
  let standaloneController = null;
  let syncingSubs = false;
  let refreshingCatalog = false;
  let hasTransientFeedback = false;

  function persistTheme(theme) {
    if (typeof ThemePrefs.persistTheme === "function") {
      ThemePrefs.persistTheme(theme, THEME_STORAGE_KEY);
    }
  }

  function applyTheme(theme) {
    currentTheme =
      typeof ThemePrefs.applyTheme === "function"
        ? ThemePrefs.applyTheme(theme, els)
        : theme === "dark"
          ? "dark"
          : "light";
  }

  function toggleTheme() {
    const next = currentTheme === "light" ? "dark" : "light";
    applyTheme(next);
    persistTheme(next);
  }

  function hasChromeRuntime() {
    return typeof RuntimeClient.hasChromeRuntime === "function"
      ? RuntimeClient.hasChromeRuntime({ requireSendMessage: false })
      : false;
  }

  function updateProgressIndicator() {
    if (els.syncProgressBar) {
      els.syncProgressBar.classList.toggle("is-loading", Boolean(syncingSubs || refreshingCatalog));
    }
  }

  function setRefreshing(isRefreshing) {
    refreshingCatalog = Boolean(isRefreshing);
    updateProgressIndicator();
    if (refreshingCatalog) {
      hasTransientFeedback = true;
      setSyncFeedback("Refreshing feed catalog\u2026", null);
    }
  }

  function setSyncing(isSyncing, activeButton) {
    syncingSubs = Boolean(isSyncing);
    updateProgressIndicator();
    if (els.syncSubsBtn) {
      els.syncSubsBtn.disabled = syncingSubs;
      if (!syncingSubs || !activeButton || activeButton === els.syncSubsBtn) {
        els.syncSubsBtn.textContent = syncingSubs ? "Syncing\u2026" : "Sync Subscriptions";
      }
    }
    if (els.syncLikedBtn) {
      els.syncLikedBtn.disabled = syncingSubs;
      if (!syncingSubs || activeButton === els.syncLikedBtn) {
        els.syncLikedBtn.textContent = syncingSubs ? "Syncing\u2026" : "Sync Liked";
      }
    }
    if (els.refreshNowBtn) {
      els.refreshNowBtn.disabled = syncingSubs || refreshingCatalog;
    }
  }

  function setSyncFeedback(text, tone, linkOpts) {
    if (!els.syncSubsFeedback) {
      return;
    }
    Helpers.clearChildren(els.syncSubsFeedback);
    els.syncSubsFeedback.classList.remove("is-ok", "is-warn", "is-error");
    els.syncSubsFeedback.setAttribute("role", tone === "error" ? "alert" : "status");
    els.syncSubsFeedback.setAttribute("aria-live", tone === "error" ? "assertive" : "polite");
    if (tone === "ok") {
      els.syncSubsFeedback.classList.add("is-ok");
    } else if (tone === "warn") {
      els.syncSubsFeedback.classList.add("is-warn");
    } else if (tone === "error") {
      els.syncSubsFeedback.classList.add("is-error");
    }

    if (text) {
      els.syncSubsFeedback.appendChild(Helpers.createEl(document, "span", null, text));
    }
    if (linkOpts && linkOpts.href && linkOpts.label) {
      els.syncSubsFeedback.appendChild(Helpers.createEl(document, "span", null, " "));
      els.syncSubsFeedback.appendChild(
        Helpers.createEl(
          document,
          "a",
          {
            className: "sync-inline-link",
            href: linkOpts.href,
            target: "_blank",
            rel: "noopener noreferrer",
          },
          linkOpts.label
        )
      );
    }
  }

  function formatCount(value) {
    const num = typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    try {
      return num.toLocaleString();
    } catch (_err) {
      return String(num);
    }
  }

  function formatRelativeSyncTime(isoTimestamp) {
    if (typeof isoTimestamp !== "string" || !isoTimestamp.trim()) {
      return "";
    }
    const parsed = Date.parse(isoTimestamp);
    if (!Number.isFinite(parsed)) {
      return "";
    }
    const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
    if (diffSec < 60) return "just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays}d ago`;
  }

  function renderCatalogSummary(healthData) {
    const channelsCount =
      healthData && typeof healthData.subscribed_channels === "number"
        ? healthData.subscribed_channels
        : healthData && typeof healthData.channels === "number"
          ? healthData.channels
          : 0;
    const videosCount = healthData && typeof healthData.videos === "number" ? healthData.videos : 0;
    const likedSeedsCount =
      healthData && typeof healthData.liked_seeds === "number"
        ? healthData.liked_seeds
        : healthData && typeof healthData.explicit_seeds === "number"
          ? healthData.explicit_seeds
          : 0;

    const channelsLabel = formatCount(channelsCount);
    const videosLabel = formatCount(videosCount);
    const likedLabel = formatCount(likedSeedsCount);

    if (els.countChannels) els.countChannels.textContent = channelsLabel;
    if (els.countVideos) els.countVideos.textContent = videosLabel;
    if (els.countLikedSeeds) els.countLikedSeeds.textContent = likedLabel;

    if (els.headerStatusText) {
      els.headerStatusText.textContent = `Synced \u00b7 ${channelsLabel} channels \u00b7 ${videosLabel} videos`;
    }
    if (els.headerStatusPill) {
      els.headerStatusPill.classList.remove("is-checking", "is-error");
    }
    if (els.syncProgressBar) {
      els.syncProgressBar.classList.toggle("is-empty", channelsCount === 0 && videosCount === 0);
    }

    if (!hasTransientFeedback) {
      if (channelsCount === 0) {
        setSyncFeedback("Auto-syncs automatically when signed in to YouTube", null);
      } else {
        const rel = formatRelativeSyncTime(healthData && healthData.last_refresh_at);
        setSyncFeedback(rel ? `Up to date \u00b7 Last synced ${rel}` : "Up to date", null);
      }
    }
  }

  async function refreshStandaloneHealth() {
    if (!hasChromeRuntime() || typeof RuntimeClient.sendRuntimeMessage !== "function") {
      return false;
    }
    if (els.headerStatusPill) {
      els.headerStatusPill.classList.add("is-checking");
      els.headerStatusPill.classList.remove("is-error");
    }
    const res = await RuntimeClient.sendRuntimeMessage({
      type: "API_REQUEST",
      method: "GET",
      path: "/api/health",
    });
    if (res && res.ok && res.data && res.data.status === "ok") {
      renderCatalogSummary(res.data);
      return true;
    }
    if (els.headerStatusPill) {
      els.headerStatusPill.classList.remove("is-checking");
      els.headerStatusPill.classList.add("is-error");
    }
    hasTransientFeedback = true;
    setSyncFeedback((res && res.error) || "Local engine unavailable.", "error");
    return false;
  }

  function sendWorkerSyncMessage(type) {
    if (typeof RuntimeClient.sendRuntimeMessage === "function") {
      return RuntimeClient.sendRuntimeMessage({ type });
    }
    return Promise.resolve({ ok: false, error: "Could not contact extension service worker." });
  }

  async function runWorkerSyncAction(config) {
    if (syncingSubs) {
      return;
    }
    if (!hasChromeRuntime()) {
      hasTransientFeedback = true;
      setSyncFeedback(config.offlineText, "warn", config.offlineLink);
      return;
    }

    hasTransientFeedback = true;
    setSyncing(true, config.button);
    setSyncFeedback(config.pendingText, null);

    let res;
    try {
      res = await sendWorkerSyncMessage(config.messageType);
    } catch (_err) {
      res = { ok: false, error: config.unexpectedError };
    } finally {
      setSyncing(false, config.button);
    }

    const outcome =
      typeof RuntimeClient.classifySyncResponse === "function"
        ? RuntimeClient.classifySyncResponse(res, config.defaults)
        : {
            text: (res && res.error) || config.defaults.failed,
            tone: "error",
            shouldRefresh: false,
          };

    setSyncFeedback(outcome.text, outcome.tone);
    if (outcome.shouldRefresh) {
      await refreshStandaloneHealth();
      if (standaloneController) {
        await standaloneController.refreshAll();
      }
    }
  }

  function handleSyncSubscriptions() {
    return runWorkerSyncAction({
      button: els.syncSubsBtn,
      messageType: "TRIGGER_SUB_SYNC",
      offlineText:
        "Open YouTube in a browser with the yt-debloat extension enabled to sync subscriptions.",
      offlineLink: { href: "https://www.youtube.com/", label: "Open YouTube" },
      pendingText: "Syncing YouTube subscriptions\u2026",
      unexpectedError: "Unexpected error while triggering subscription sync.",
      defaults: {
        noResponse: "Extension service worker did not respond.",
        openedTab: "Opened YouTube to sync your subscriptions.",
        loggedOut: "Sign in to YouTube first to sync subscriptions",
        failed: "Could not sync YouTube subscriptions.",
        succeeded: "Synced subscriptions \u2014 feed updated",
      },
    });
  }

  function handleSyncLiked() {
    return runWorkerSyncAction({
      button: els.syncLikedBtn,
      messageType: "TRIGGER_LIKED_SYNC",
      offlineText:
        "Open YouTube in a browser with the yt-debloat extension enabled to sync liked videos.",
      offlineLink: {
        href: "https://www.youtube.com/playlist?list=LL",
        label: "Open Liked Videos",
      },
      pendingText: "Syncing YouTube Liked Videos\u2026",
      unexpectedError: "Unexpected error while triggering liked videos sync.",
      defaults: {
        noResponse: "Extension service worker did not respond.",
        openedTab: "Opened YouTube Liked Videos.",
        loggedOut: "Sign in to YouTube first to sync liked videos",
        failed: "Could not sync YouTube Liked Videos.",
        succeeded: "Synced YouTube Liked Videos",
      },
    });
  }

  const pageLifecycle =
    root.YtDebloatOptionsLifecycle ||
    (typeof require === "function" ? require("./options_lifecycle.js") : null);
  pageLifecycle
    .createOptionsLifecycle({
      document,
      window,
      els,
      Helpers,
      ThemePrefs,
      THEME_STORAGE_KEY,
      setState: (patch) => {
        if (Object.prototype.hasOwnProperty.call(patch, "standaloneController")) {
          standaloneController = patch.standaloneController;
        }
      },
      hasChromeRuntime,
      applyTheme,
      refreshStandaloneHealth,
      renderCatalogSummary,
      setSyncFeedback,
      setRefreshing,
      toggleTheme,
      handleSyncSubscriptions,
      handleSyncLiked,
      createStandaloneController: (deps) => {
        const standaloneMod = root.YtDebloatOptionsStandalone || null;
        return standaloneMod && typeof standaloneMod.createStandaloneController === "function"
          ? standaloneMod.createStandaloneController(deps)
          : null;
      },
      sendRuntimeMessage: (message) =>
        typeof RuntimeClient.sendRuntimeMessage === "function"
          ? RuntimeClient.sendRuntimeMessage(message)
          : Promise.resolve({ ok: false, error: "Extension messaging unavailable." }),
    })
    .bootstrap();
})(typeof globalThis !== "undefined" ? globalThis : this);
