"use strict";

(function initCatalogAlarm(root) {
  const name = "yt-debloat-catalog";
  const catchupName = "yt-debloat-catalog-catchup";
  const periodInMinutes = 4 * 60;
  const CATCHUP_DELAY_MINUTES = 15;
  const RATELIMIT_DELAY_MINUTES = 30;

  async function scheduleCatchupIfNeeded(browser, data) {
    const alarms = browser && browser.alarms;
    if (!alarms || typeof alarms.create !== "function" || !data || !(data.remainingChannels > 0)) {
      return false;
    }
    try {
      await alarms.create(catchupName, {
        delayInMinutes: data.rateLimited ? RATELIMIT_DELAY_MINUTES : CATCHUP_DELAY_MINUTES,
      });
      return true;
    } catch {
      return false;
    }
  }

  async function install(browser) {
    const { alarms, storage } = browser;

    async function refresh() {
      const { skipShorts } = await storage.local.get("skipShorts");
      const res = await root.YtDebloatEngineRouter.handleStandaloneApiRequest("POST", "/api/refresh", { skipShorts });
      if (res && res.data && res.data.remainingChannels > 0) {
        await scheduleCatchupIfNeeded(browser, res.data);
      }
      return res;
    }

    // Register synchronously on worker wake, preserving the existing deadline.
    alarms.onAlarm.addListener(alarm => {
      if (alarm.name === name || alarm.name === catchupName) return refresh().catch(() => {});
    });
    try {
      const alarm = await alarms.get(name);
      if (alarm?.periodInMinutes !== periodInMinutes) {
        await alarms.create(name, { periodInMinutes });
      }
    } catch {
      // The service worker can retry alarm setup on its next wake.
    }
  }

  root.YtDebloatCatalogAlarm = { install, scheduleCatchupIfNeeded };
})(globalThis);
