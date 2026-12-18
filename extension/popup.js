"use strict";

(function initPopupPage(root) {
  const Helpers = root.YtDebloatHelpers;
  const RuntimeClient = root.YtDebloatRuntimeClient || {};
  const ThemePrefs = root.YtDebloatThemePrefs || {};
  const THEME_STORAGE_KEY = ThemePrefs.THEME_STORAGE_KEY || "yt_debloat_popup_theme";
  const LOCAL_ENABLED_FALLBACK_KEY = "yt_debloat_popup_enabled";
  const DEFAULT_TIMEOUT_MS = 4000;

  const COPY_ACTIVE = "Active \u2014 Anti-Bubble Feed";
  const COPY_PAUSED = "Paused \u2014 Native YouTube";
  const HINT_PAUSED = "Paused \u2014 resume to shuffle.";
  const HINT_NOT_YOUTUBE = "Open YouTube Home or Watch to shuffle.";

  const els = {
    healthPill: document.getElementById("health-pill"),
    healthDot: document.getElementById("health-dot"),
    healthLabel: document.getElementById("health-label"),
    masterCard: document.getElementById("master-card"),
    masterStatus: document.getElementById("master-status"),
    masterToggle: document.getElementById("master-toggle"),
    actionGrid: document.getElementById("action-grid"),
    shuffleBtn: document.getElementById("shuffle-btn"),
    syncBtn: null,
    onboardingCard: null,
    onboardingSyncBtn: null,
    onboardingSeedsBtn: null,
    statusMessage: document.getElementById("status-message"),
    themeToggle: document.getElementById("theme-toggle"),
    themeIconSun: document.getElementById("theme-icon-sun"),
    themeIconMoon: document.getElementById("theme-icon-moon"),
    settingsBtn: document.getElementById("settings-btn"),
  };

  const state = {
    theme: "light",
    subscribedChannels: null,
    catalogVideos: null,
    enabled: true,
    health: "ready",
    tabSupportsShuffle: true,
    shuffling: false,
    syncing: false,
    transientStatus: null,
  };

  let popupMixController = null;

  function hasChromeRuntime() {
    return typeof RuntimeClient.hasChromeRuntime === "function"
      ? RuntimeClient.hasChromeRuntime()
      : false;
  }

  function hasChromeLocalStorage() {
    return (
      typeof chrome !== "undefined" &&
      Boolean(chrome.storage) &&
      Boolean(chrome.storage.local) &&
      typeof chrome.storage.local.get === "function"
    );
  }

  function readSavedTheme() {
    return typeof ThemePrefs.readSavedTheme === "function"
      ? ThemePrefs.readSavedTheme(THEME_STORAGE_KEY)
      : "light";
  }

  function persistTheme(theme) {
    if (typeof ThemePrefs.persistTheme === "function") {
      ThemePrefs.persistTheme(theme, THEME_STORAGE_KEY);
    }
  }

  function applyTheme(theme) {
    state.theme =
      typeof ThemePrefs.applyTheme === "function"
        ? ThemePrefs.applyTheme(theme, els)
        : theme === "dark"
          ? "dark"
          : "light";
  }

  applyTheme(readSavedTheme());

  function sendRuntimeMessage(payload) {
    if (typeof RuntimeClient.sendRuntimeMessage === "function") {
      return RuntimeClient.sendRuntimeMessage(payload, { requireRuntimeId: true });
    }
    return Promise.resolve({ ok: false, offline: true, error: "Extension messaging unavailable." });
  }

  async function readEnabledState() {
    const key = Helpers.STORAGE_KEY_ENABLED;
    if (hasChromeLocalStorage()) {
      try {
        const result = await chrome.storage.local.get([key]);
        if (result && Object.prototype.hasOwnProperty.call(result, key)) {
          return Helpers.normalizeEnabledState(result[key]);
        }
        return true;
      } catch (_err) {
        return true;
      }
    }

    try {
      const fallback = window.localStorage.getItem(LOCAL_ENABLED_FALLBACK_KEY);
      if (fallback === "false") return false;
      if (fallback === "true") return true;
    } catch (_err) {
      // ignore storage failure
    }
    return true;
  }

  async function persistEnabledState(enabled) {
    const normalized = Helpers.normalizeEnabledState(enabled);
    if (hasChromeLocalStorage() && typeof chrome.storage.local.set === "function") {
      try {
        await chrome.storage.local.set({ [Helpers.STORAGE_KEY_ENABLED]: normalized });
      } catch (_err) {
        // ignore storage write failure
      }
    }
    try {
      window.localStorage.setItem(LOCAL_ENABLED_FALLBACK_KEY, normalized ? "true" : "false");
    } catch (_err) {
      // ignore storage write failure
    }
  }

  function isZeroChannelOnboarding() {
    return state.subscribedChannels === 0 && !(state.catalogVideos > 0);
  }

  function renderHealthPill() {
    if (!els.healthPill || !els.healthLabel) {
      return;
    }
    els.healthPill.classList.remove("is-online", "is-offline", "is-checking");
    if (state.health === "checking") {
      els.healthPill.classList.add("is-checking");
      els.healthLabel.textContent = "Checking\u2026";
    } else if (isZeroChannelOnboarding()) {
      els.healthPill.classList.add("is-checking");
      els.healthLabel.textContent = "Setup";
    } else if (typeof state.subscribedChannels === "number" && state.subscribedChannels > 0) {
      els.healthPill.classList.add("is-online");
      const n = state.subscribedChannels;
      els.healthLabel.textContent = n === 1 ? "1 channel" : `${n.toLocaleString()} channels`;
    } else {
      els.healthPill.classList.add("is-online");
      els.healthLabel.textContent = "Ready";
    }
  }

  function renderMasterToggle() {
    const isOn = Boolean(state.enabled);
    if (els.masterCard) {
      els.masterCard.classList.toggle("is-active", isOn);
    }
    if (els.masterStatus) {
      els.masterStatus.textContent = isOn ? COPY_ACTIVE : COPY_PAUSED;
    }
    if (els.masterToggle) {
      els.masterToggle.classList.toggle("is-on", isOn);
      els.masterToggle.setAttribute("aria-checked", isOn ? "true" : "false");
    }
  }

  function resolvePassiveStatus() {
    if (!state.enabled) {
      return { text: HINT_PAUSED, tone: "muted" };
    }
    if (isZeroChannelOnboarding()) {
      return { text: "", tone: "muted" };
    }
    if (!state.tabSupportsShuffle) {
      return { text: HINT_NOT_YOUTUBE, tone: "muted" };
    }
    return { text: "", tone: "muted" };
  }

  function renderActionsAndStatus() {
    const showOnboarding = isZeroChannelOnboarding();
    if (els.onboardingCard) {
      els.onboardingCard.classList.toggle("is-hidden", !showOnboarding);
    }
    if (els.actionGrid) {
      els.actionGrid.classList.toggle("is-hidden", showOnboarding);
    }
    if (els.onboardingSyncBtn) {
      els.onboardingSyncBtn.disabled = Boolean(state.syncing);
      els.onboardingSyncBtn.textContent = state.syncing
        ? "Syncing\u2026"
        : "Sync My YouTube Subscriptions";
    }
    const shuffleDisabled = !state.enabled || !state.tabSupportsShuffle || state.shuffling;
    if (els.shuffleBtn) {
      els.shuffleBtn.disabled = shuffleDisabled;
      els.shuffleBtn.textContent = state.shuffling ? "Shuffling\u2026" : "Shuffle Feed";
    }
    if (els.syncBtn) {
      els.syncBtn.disabled = Boolean(state.syncing);
      els.syncBtn.textContent = state.syncing ? "Syncing\u2026" : "Sync Subscriptions";
    }

    if (els.statusMessage) {
      const effective = state.transientStatus || resolvePassiveStatus();
      els.statusMessage.textContent = effective.text || "";
      els.statusMessage.classList.remove("is-ok", "is-warn", "is-error");
      els.statusMessage.setAttribute("role", effective.tone === "error" ? "alert" : "status");
      if (effective.tone === "ok") {
        els.statusMessage.classList.add("is-ok");
      } else if (effective.tone === "warn") {
        els.statusMessage.classList.add("is-warn");
      } else if (effective.tone === "error") {
        els.statusMessage.classList.add("is-error");
      }
    }
  }

  function renderAll() {
    renderHealthPill();
    renderMasterToggle();
    renderActionsAndStatus();
    if (popupMixController) {
      popupMixController.setState({
        hidden: isZeroChannelOnboarding(),
        disabled: !state.enabled,
      });
    }
  }

  async function checkLocalHealth() {
    if (!hasChromeRuntime()) {
      state.health = "ready";
      renderAll();
      return;
    }
    state.health = "checking";
    renderHealthPill();

    const res = await sendRuntimeMessage({
      type: "API_REQUEST",
      method: "GET",
      path: "/api/health",
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });

    if (res && res.ok && res.data && res.data.status === "ok") {
      if (typeof res.data.subscribed_channels === "number") {
        state.subscribedChannels = res.data.subscribed_channels;
      } else if (typeof res.data.channels === "number") {
        state.subscribedChannels = res.data.channels;
      }
      if (typeof res.data.videos === "number") {
        state.catalogVideos = res.data.videos;
      }
      state.health = "ready";
    } else {
      state.health = "ready";
    }
    renderAll();
  }

  async function refreshActiveTabStatus() {
    if (!hasChromeRuntime()) {
      state.tabSupportsShuffle = true;
      renderActionsAndStatus();
      return;
    }
    const res = await sendRuntimeMessage({ type: "GET_ACTIVE_TAB_STATUS" });
    if (res && res.ok && typeof res.isSupportedRoute === "boolean") {
      state.tabSupportsShuffle = res.isSupportedRoute;
    }
    renderActionsAndStatus();
  }

  async function handleToggleMaster() {
    const nextEnabled = !state.enabled;
    state.enabled = nextEnabled;
    state.transientStatus = null;
    renderAll();
    await persistEnabledState(nextEnabled);
  }

  async function handleShuffleFeed() {
    if (state.shuffling) {
      return;
    }
    if (!state.enabled) {
      state.transientStatus = { text: HINT_PAUSED, tone: "muted" };
      renderActionsAndStatus();
      return;
    }
    if (!state.tabSupportsShuffle || !hasChromeRuntime()) {
      state.transientStatus = { text: HINT_NOT_YOUTUBE, tone: "muted" };
      renderActionsAndStatus();
      return;
    }

    state.shuffling = true;
    state.transientStatus = { text: "Shuffling feed\u2026", tone: "muted" };
    renderActionsAndStatus();

    let res;
    try {
      res = await sendRuntimeMessage({ type: "TRIGGER_SHUFFLE_FEED" });
    } catch (_err) {
      res = { ok: false, error: "Could not shuffle feed." };
    } finally {
      state.shuffling = false;
    }

    if (res && res.ok) {
      state.transientStatus = { text: res.message || "Feed shuffled.", tone: "ok" };
    } else if (res && res.reason === "paused") {
      state.enabled = false;
      state.transientStatus = null;
    } else if (res && (res.reason === "not_youtube" || res.reason === "not_supported_route")) {
      state.tabSupportsShuffle = false;
      state.transientStatus = null;
    } else {
      state.transientStatus = {
        text: (res && res.error) || "Could not shuffle feed.",
        tone: "error",
      };
    }
    renderAll();
  }

  async function handleSyncSubs() {
    if (state.syncing) {
      return;
    }
    if (!hasChromeRuntime()) {
      state.transientStatus = { text: "Open YouTube with the extension to sync.", tone: "warn" };
      renderActionsAndStatus();
      return;
    }

    state.syncing = true;
    state.transientStatus = { text: "Syncing subscriptions\u2026", tone: "muted" };
    renderActionsAndStatus();

    let res;
    try {
      res = await sendRuntimeMessage({ type: "TRIGGER_SUB_SYNC" });
    } catch (_err) {
      res = { ok: false, error: "Could not sync subscriptions." };
    } finally {
      state.syncing = false;
    }

    const outcome =
      typeof RuntimeClient.classifySyncResponse === "function"
        ? RuntimeClient.classifySyncResponse(res, {
            noResponse: "Service worker did not respond.",
            openedTab: "Opened YouTube to sync subscriptions.",
            loggedOut: "Sign in to YouTube first to sync.",
            failed: "Could not sync subscriptions.",
            succeeded: "Synced subscriptions \u2014 feed updated.",
          })
        : {
            text: (res && res.error) || "Could not sync subscriptions.",
            tone: "error",
            shouldRefresh: false,
          };

    state.transientStatus = { text: outcome.text, tone: outcome.tone };
    renderAll();
    if (outcome.shouldRefresh) {
      await checkLocalHealth();
    }
  }

  function handleOpenSettings() {
    if (
      typeof chrome !== "undefined" &&
      chrome.runtime &&
      typeof chrome.runtime.openOptionsPage === "function"
    ) {
      try {
        chrome.runtime.openOptionsPage();
        return;
      } catch (_err) {
        // fall through to message
      }
    }
    if (hasChromeRuntime()) {
      sendRuntimeMessage({ type: "OPEN_OPTIONS" }).catch(() => {});
      return;
    }
    if (typeof window.open === "function") {
      window.open("options.html", "_blank", "noopener,noreferrer");
    }
  }

  function handleThemeToggle() {
    const next = state.theme === "light" ? "dark" : "light";
    applyTheme(next);
    persistTheme(next);
  }

  function bindEvents() {
    if (els.masterToggle) {
      els.masterToggle.addEventListener("click", () => {
        handleToggleMaster().catch(() => {});
      });
    }
    if (els.shuffleBtn) {
      els.shuffleBtn.addEventListener("click", () => {
        handleShuffleFeed().catch(() => {});
      });
    }
    if (els.syncBtn) {
      els.syncBtn.addEventListener("click", () => {
        handleSyncSubs().catch(() => {});
      });
    }
    if (els.onboardingSyncBtn) {
      els.onboardingSyncBtn.addEventListener("click", () => {
        handleSyncSubs().catch(() => {});
      });
    }
    if (els.onboardingSeedsBtn) {
      els.onboardingSeedsBtn.addEventListener("click", () => {
        handleOpenSettings();
      });
    }
    if (els.settingsBtn) {
      els.settingsBtn.addEventListener("click", () => {
        handleOpenSettings();
      });
    }
    if (els.themeToggle) {
      els.themeToggle.addEventListener("click", () => {
        handleThemeToggle();
      });
    }

    if (
      typeof chrome !== "undefined" &&
      chrome.storage &&
      chrome.storage.onChanged &&
      typeof chrome.storage.onChanged.addListener === "function"
    ) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (
          areaName === "local" &&
          changes &&
          Object.prototype.hasOwnProperty.call(changes, Helpers.STORAGE_KEY_ENABLED)
        ) {
          const nextEnabled = Helpers.normalizeEnabledState(
            changes[Helpers.STORAGE_KEY_ENABLED].newValue
          );
          if (state.enabled !== nextEnabled) {
            state.enabled = nextEnabled;
            state.transientStatus = null;
            renderAll();
          }
        }
      });
    }
  }

  async function bootstrap() {
    bindEvents();
    if (root.YtDebloatPopupMix && typeof root.YtDebloatPopupMix.createPopupMixController === "function") {
      popupMixController = root.YtDebloatPopupMix.createPopupMixController({
        doc: document,
        onPreviewMix: (mix) => {
          if (hasChromeRuntime()) {
            sendRuntimeMessage({ type: "PREVIEW_MIX", mix }).catch(() => {});
          }
        },
        sendApi: (req) =>
          sendRuntimeMessage({
            type: "API_REQUEST",
            method: req.method || "GET",
            path: req.path,
            body: req.body,
            timeoutMs: DEFAULT_TIMEOUT_MS,
          }),
      });
    }
    state.enabled = await readEnabledState();
    renderAll();
    const tasks = [checkLocalHealth(), refreshActiveTabStatus()];
    if (popupMixController && hasChromeRuntime()) {
      tasks.push(popupMixController.load().catch(() => {}));
    }
    await Promise.all(tasks);
  }

  bootstrap().catch(() => {});
})(typeof globalThis !== "undefined" ? globalThis : this);
