"use strict";

(function initYtDebloatRuntimeClient(root) {
  function resolveChromeApi(chromeOverride) {
    if (chromeOverride && typeof chromeOverride === "object") {
      return chromeOverride;
    }
    if (typeof root.chrome !== "undefined" && root.chrome) {
      return root.chrome;
    }
    if (typeof chrome !== "undefined" && chrome) {
      return chrome;
    }
    return null;
  }

  function hasChromeRuntime(options) {
    const opts = options && typeof options === "object" ? options : {};
    const chromeApi = resolveChromeApi(opts.chrome);
    if (!chromeApi || !chromeApi.runtime) {
      return false;
    }
    if (typeof chromeApi.runtime.id !== "string" || chromeApi.runtime.id.length === 0) {
      return false;
    }
    if (opts.requireSendMessage !== false && typeof chromeApi.runtime.sendMessage !== "function") {
      return false;
    }
    return true;
  }

  function sendRuntimeMessage(payload, options) {
    const opts = options && typeof options === "object" ? options : {};
    const chromeApi = resolveChromeApi(opts.chrome);
    const unavailableError = opts.unavailableError || "Extension messaging unavailable.";
    const noResponseError = opts.noResponseError || "Extension service worker did not respond.";
    const sendFailureError = opts.sendFailureError || "Could not contact extension service worker.";
    const includeProxyEnvelope = Boolean(opts.includeProxyEnvelope);

    const isInvalidatedMsg = (msg) => /Extension context invalidated/i.test(String(msg || ""));
    const makeError = (error, invalidated) => {
      const base = includeProxyEnvelope
        ? { ok: false, status: 0, data: null, error, offline: true }
        : { ok: false, offline: true, error };
      if (invalidated) base.contextInvalidated = true;
      return base;
    };

    return new Promise((resolve) => {
      if (
        chromeApi &&
        chromeApi.runtime &&
        typeof chromeApi.runtime.getManifest === "function" &&
        !chromeApi.runtime.id
      ) {
        resolve(makeError(sendFailureError, true));
        return;
      }
      if (opts.requireRuntimeId && !hasChromeRuntime({ chrome: chromeApi })) {
        resolve(makeError(unavailableError, false));
        return;
      }
      if (!chromeApi || !chromeApi.runtime || typeof chromeApi.runtime.sendMessage !== "function") {
        resolve(makeError(unavailableError, false));
        return;
      }
      try {
        chromeApi.runtime.sendMessage(payload, (response) => {
          if (chromeApi.runtime.lastError) {
            const msg = chromeApi.runtime.lastError.message || noResponseError;
            resolve(makeError(msg, isInvalidatedMsg(msg)));
            return;
          }
          if (!response) {
            resolve(makeError(noResponseError, false));
            return;
          }
          resolve(response);
        });
      } catch (err) {
        const invalidated =
          isInvalidatedMsg(err && err.message ? err.message : err) ||
          Boolean(chromeApi && chromeApi.runtime && !chromeApi.runtime.id);
        resolve(makeError(sendFailureError, invalidated));
      }
    });
  }

  function getLocalExtensionVersion(chromeOverride) {
    try {
      const chromeApi = resolveChromeApi(chromeOverride);
      if (
        chromeApi &&
        chromeApi.runtime &&
        typeof chromeApi.runtime.getManifest === "function"
      ) {
        const manifest = chromeApi.runtime.getManifest();
        return manifest && typeof manifest.version === "string" ? manifest.version : null;
      }
    } catch (_err) {
      // ignore in non-extension contexts
    }
    return null;
  }

  function classifySyncResponse(res, defaults) {
    const d = defaults && typeof defaults === "object" ? defaults : {};
    if (!res) {
      return {
        text: d.noResponse || "Extension service worker did not respond.",
        tone: "error",
        shouldRefresh: false,
      };
    }
    if (res.openedTab) {
      return {
        text: res.message || d.openedTab || "Opened YouTube to sync.",
        tone: "ok",
        shouldRefresh: false,
      };
    }
    if (res.loggedOut) {
      return {
        text: res.error || d.loggedOut || "Sign in to YouTube first to sync.",
        tone: "warn",
        shouldRefresh: false,
      };
    }
    if (!res.ok) {
      return {
        text: res.error || d.failed || "Sync failed.",
        tone: "error",
        shouldRefresh: false,
      };
    }
    const warnOnPartialOrEmpty = d.warnOnPartialOrEmpty !== false;
    const tone =
      res.tone === "error"
        ? "error"
        : warnOnPartialOrEmpty && (res.partial || res.count === 0)
          ? "warn"
          : "ok";
    return {
      text: res.message || d.succeeded || "Sync complete.",
      tone,
      shouldRefresh: true,
    };
  }

  function formatRefreshOutcome(res, labels) {
    const cfg = labels && typeof labels === "object" ? labels : {};
    const data = res && res.data && typeof res.data === "object" ? res.data : {};
    const ok = Boolean(res && res.ok);
    const rateLimited = ok && data.rateLimited === true;
    const failed = typeof data.failedChannels === "number" ? data.failedChannels : 0;
    const remaining = typeof data.remainingChannels === "number" ? data.remainingChannels : 0;
    const refreshedChannels = typeof data.refreshedChannels === "number" ? data.refreshedChannels : 0;
    const videos = typeof data.addedOrUpdated === "number" ? data.addedOrUpdated : 0;
    const partial = Boolean(data.partial || rateLimited || failed || remaining);
    const trailing = cfg.trailingPeriod ? "." : "";
    const subject =
      typeof cfg.subject === "string" && cfg.subject
        ? cfg.subject
        : `Refreshed ${refreshedChannels} channels`;
    const failedSubject =
      typeof cfg.failedSubject === "string" && cfg.failedSubject ? cfg.failedSubject : subject;
    const bgSuffix = remaining ? `, ${remaining} will refresh in background${trailing}` : trailing;

    if (!ok) {
      const fallbackError =
        typeof cfg.errorText === "string" && cfg.errorText
          ? cfg.errorText
          : `Catalog refresh failed \u2014 try again shortly${trailing}`;
      return {
        ok: false,
        partial,
        tone: "error",
        text: cfg.preferErrorText ? fallbackError : (res && res.error) || fallbackError,
      };
    }
    if (rateLimited) {
      const rateSuffix = remaining ? `, ${remaining} will refresh in background${trailing}` : ".";
      return {
        ok: true,
        partial: true,
        tone: "warn",
        text: `${subject} \u2014 temporary YouTube rate limit${rateSuffix}`,
      };
    }
    if (failed) {
      const unavailable = `${failed} feed${failed === 1 ? "" : "s"} unavailable`;
      const noRemSuffix =
        typeof cfg.failedNoRemainingSuffix === "string" ? cfg.failedNoRemainingSuffix : ".";
      const suffix = remaining
        ? `, ${remaining} will refresh in background${trailing}`
        : noRemSuffix;
      return { ok: true, partial: true, tone: "warn", text: `${failedSubject} \u2014 ${unavailable}${suffix}` };
    }
    if (remaining) {
      const remText =
        typeof cfg.remainingText === "function"
          ? cfg.remainingText(subject, remaining)
          : `${subject}${bgSuffix}`;
      return { ok: true, partial: true, tone: "warn", text: remText };
    }
    const successText =
      typeof cfg.successText === "string" && cfg.successText
        ? cfg.successText
        : `Refreshed ${videos} video${videos === 1 ? "" : "s"}.`;
    return { ok: true, partial, tone: partial ? "warn" : "ok", text: successText };
  }

  const exported = {
    hasChromeRuntime,
    sendRuntimeMessage,
    getLocalExtensionVersion,
    classifySyncResponse,
    formatRefreshOutcome,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatRuntimeClient = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
