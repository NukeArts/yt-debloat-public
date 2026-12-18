"use strict";

if (
  typeof globalThis.YtDebloatSubExtractorParsers === "undefined" &&
  typeof require === "function"
) {
  globalThis.YtDebloatSubExtractorParsers = require("./sub_extractor_parsers.js");
}
if (
  typeof globalThis.YtDebloatLikedExtractor === "undefined" &&
  typeof require === "function"
) {
  globalThis.YtDebloatLikedExtractor = require("./liked_extractor.js");
}

(function initYtDebloatSubExtractor(root) {
  const Parsers = root.YtDebloatSubExtractorParsers || {};
  const LikedExtractor = root.YtDebloatLikedExtractor || {};
  const {
    CHANNEL_ID_RE,
    CHANNEL_HREF_RE,
    MAX_CONTINUATION_PAGES,
    MAX_CHANNELS,
    FEED_CHANNELS_URL,
    BROWSE_API_URL,
    LOGGED_OUT_ERROR,
    CONSENT_ERROR,
    isValidChannelId,
    normalizeChannelTitle,
    extractBalancedJsonObject,
    extractYtInitialData,
    extractYtCfg,
    isConsentRedirectUrl,
    isNoChannelRedirectUrl,
    isLoginRedirectUrl,
    walkJsonTree,
    hasSignInPromo,
    collectChannelsAndTokens,
    mergeChannels,
  } = Parsers;
  const {
    LIKED_PLAYLIST_URL,
    LIKED_LOGGED_OUT_ERROR,
    parseDurationSeconds,
    collectLikedVideosAndTokens,
    makeLikedExtractResult,
  } = LikedExtractor;

  function isFeedChannelsPath(locationLike) {
    let pathname = "";
    if (typeof locationLike === "string") {
      try {
        pathname = new URL(locationLike, "https://www.youtube.com").pathname;
      } catch (_err) {
        pathname = locationLike;
      }
    } else if (locationLike && typeof locationLike.pathname === "string") {
      pathname = locationLike.pathname;
    } else if (locationLike && typeof locationLike.href === "string") {
      try {
        pathname = new URL(locationLike.href).pathname;
      } catch (_err) {
        pathname = "";
      }
    }
    return pathname === "/feed/channels" || pathname.startsWith("/feed/channels/");
  }

  function findChannelIdInNode(el) {
    if (typeof el.querySelectorAll === "function") {
      const links = el.querySelectorAll("a");
      for (const link of links) {
        const href =
          (link && typeof link.getAttribute === "function" && link.getAttribute("href")) ||
          (link && typeof link.href === "string" ? link.href : "");
        const match = href ? href.match(CHANNEL_HREF_RE) : null;
        if (match && match[1]) {
          return match[1];
        }
      }
    }

    if (typeof el.getAttribute === "function") {
      const attrId = el.getAttribute("data-channel-id");
      if (attrId && isValidChannelId(attrId)) {
        return attrId.trim();
      }
    }

    const dataId =
      el.data && typeof el.data.channelId === "string" ? el.data.channelId.trim() : "";
    if (dataId) {
      return dataId;
    }
    if (el.__data && el.__data.data && typeof el.__data.data.channelId === "string") {
      return el.__data.data.channelId.trim();
    }
    return "";
  }

  function extractChannelFromNode(el) {
    if (!el) {
      return null;
    }
    const channelId = findChannelIdInNode(el);
    if (!isValidChannelId(channelId)) {
      return null;
    }

    let rawTitle = "";
    if (typeof el.querySelector === "function") {
      const titleEl =
        el.querySelector("#channel-title") ||
        el.querySelector("ytd-channel-name") ||
        el.querySelector("#text");
      if (titleEl && typeof titleEl.textContent === "string") {
        rawTitle = titleEl.textContent.trim();
      }
    }

    return {
      channel_id: channelId,
      title: normalizeChannelTitle(rawTitle, channelId),
    };
  }

  function extractChannelsFromDom(doc, maxChannels) {
    if (!doc || typeof doc.querySelectorAll !== "function") {
      return [];
    }
    const candidates = [];
    for (const selector of ["ytd-channel-renderer", "ytd-grid-channel-renderer"]) {
      const found = doc.querySelectorAll(selector);
      if (!found || !found.length) {
        continue;
      }
      for (const el of found) {
        const channel = extractChannelFromNode(el);
        if (channel) {
          candidates.push(channel);
        }
      }
    }

    const channelMap = new Map();
    mergeChannels(channelMap, candidates, maxChannels);
    return Array.from(channelMap.values());
  }

  function buildBrowseHeaders(cfg) {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (cfg && cfg.INNERTUBE_CLIENT_NAME !== undefined && cfg.INNERTUBE_CLIENT_NAME !== null) {
      headers["X-YouTube-Client-Name"] = String(cfg.INNERTUBE_CLIENT_NAME);
    }
    if (cfg && typeof cfg.INNERTUBE_CLIENT_VERSION === "string" && cfg.INNERTUBE_CLIENT_VERSION) {
      headers["X-YouTube-Client-Version"] = cfg.INNERTUBE_CLIENT_VERSION;
    }
    if (cfg && typeof cfg.DELEGATED_SESSION_ID === "string" && cfg.DELEGATED_SESSION_ID) {
      headers["X-Goog-PageId"] = cfg.DELEGATED_SESSION_ID;
    }
    if (cfg && cfg.SESSION_INDEX !== undefined && cfg.SESSION_INDEX !== null) {
      headers["X-Goog-AuthUser"] = String(cfg.SESSION_INDEX);
    }
    return headers;
  }

  function buildBrowseContext(cfg) {
    if (cfg && cfg.INNERTUBE_CONTEXT && typeof cfg.INNERTUBE_CONTEXT === "object") {
      return cfg.INNERTUBE_CONTEXT;
    }
    return {
      client: {
        clientName: "WEB",
        clientVersion:
          (cfg &&
            typeof cfg.INNERTUBE_CLIENT_VERSION === "string" &&
            cfg.INNERTUBE_CLIENT_VERSION) ||
          "2.20260101.00.00",
      },
    };
  }

  function makeExtractResult(overrides) {
    return Object.assign(
      {
        ok: false,
        loggedOut: false,
        channels: [],
        pagesFetched: 0,
        truncated: false,
        source: "none",
        warnings: [],
        error: null,
      },
      overrides || {}
    );
  }

  function tryDomFallback(ctx) {
    const { onFeedChannelsPage, doc, maxChannels, warnings, warnMsg, extra } = ctx || {};
    if (!onFeedChannelsPage) {
      return null;
    }
    const domChannels = extractChannelsFromDom(doc, maxChannels);
    if (domChannels.length === 0) {
      return null;
    }
    if (warnMsg) {
      warnings.push(warnMsg);
    }
    return makeExtractResult(
      Object.assign(
        {
          ok: true,
          channels: domChannels,
          source: "dom_fallback",
          warnings,
        },
        extra || {}
      )
    );
  }

  function resolveFetchImpl(opts) {
    if (opts && typeof opts.fetch === "function") {
      return opts.fetch;
    }
    return typeof root.fetch === "function" ? root.fetch.bind(root) : null;
  }

  function makePageFetchResult(overrides) {
    return Object.assign(
      {
        ok: false,
        loggedOut: false,
        networkError: false,
        readError: false,
        status: 0,
        error: null,
        html: "",
        cfg: {},
        initialData: null,
      },
      overrides || {}
    );
  }

  const AUTHED_TIMEOUT_MS = 15000;
  const AUTHED_PAGE_MAX = 12 * 1024 * 1024;
  const BROWSE_JSON_MAX = 6 * 1024 * 1024;

  const isTrustedYouTubeOrigin = (rawUrl) => {
    try { return new URL(String(rawUrl || "")).origin === "https://www.youtube.com"; } catch (_e) { return false; }
  };

  async function fetchWithTimeout(fetchImpl, url, init) {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const t = ctrl && typeof setTimeout === "function" ? setTimeout(() => ctrl.abort(), AUTHED_TIMEOUT_MS) : null;
    try {
      return await fetchImpl(url, ctrl ? Object.assign({}, init, { signal: ctrl.signal }) : init);
    } finally {
      if (t !== null && typeof clearTimeout === "function") clearTimeout(t);
    }
  }

  const exceedsCap = (resp, cap) => {
    const n = resp && resp.headers && typeof resp.headers.get === "function" ? Number(resp.headers.get("content-length")) : NaN;
    return Number.isFinite(n) && n > cap;
  };

  async function fetchYouTubeAuthedPage(fetchImpl, url, loggedOutError) {
    let resp;
    try {
      resp = await fetchWithTimeout(fetchImpl, url, { method: "GET", credentials: "include", cache: "no-store" });
    } catch (_err) {
      return makePageFetchResult({ networkError: true });
    }
    const status = resp && typeof resp.status === "number" ? resp.status : 0;
    const responseUrl = resp && typeof resp.url === "string" && resp.url ? resp.url : url;
    if (typeof isConsentRedirectUrl === "function" && isConsentRedirectUrl(responseUrl)) {
      return makePageFetchResult({ status, error: CONSENT_ERROR || "Accept YouTube's cookie prompt on youtube.com first." });
    }
    if (status === 401 || status === 403 || isLoginRedirectUrl(responseUrl)) {
      return makePageFetchResult({ loggedOut: true, status, error: loggedOutError || LOGGED_OUT_ERROR });
    }
    if (typeof isNoChannelRedirectUrl === "function" && isNoChannelRedirectUrl(responseUrl)) {
      return makePageFetchResult({ ok: true, status, html: "", cfg: { LOGGED_IN: true }, initialData: {} });
    }
    if (!isTrustedYouTubeOrigin(responseUrl)) {
      return makePageFetchResult({ status, error: "YouTube request redirected outside www.youtube.com." });
    }
    if (!resp || !resp.ok) return makePageFetchResult({ status });
    if (exceedsCap(resp, AUTHED_PAGE_MAX)) return makePageFetchResult({ readError: true, status });

    let html = "";
    try {
      html = await resp.text();
      if (typeof html !== "string" || html.length > AUTHED_PAGE_MAX) return makePageFetchResult({ readError: true, status });
    } catch (_err) {
      return makePageFetchResult({ readError: true, status });
    }
    const cfg = extractYtCfg(html);
    const initialData = extractYtInitialData(html);
    if (cfg && cfg.LOGGED_IN === false) {
      return makePageFetchResult({ loggedOut: true, status, error: loggedOutError || LOGGED_OUT_ERROR, html, cfg, initialData });
    }
    return makePageFetchResult({ ok: true, status, html, cfg, initialData });
  }

  async function postBrowseContinuation(fetchImpl, cfg, token) {
    const apiKey = cfg && typeof cfg.INNERTUBE_API_KEY === "string" && cfg.INNERTUBE_API_KEY.trim() ? cfg.INNERTUBE_API_KEY.trim() : "";
    const browseUrl = apiKey ? `${BROWSE_API_URL}?key=${encodeURIComponent(apiKey)}` : BROWSE_API_URL;
    let resp;
    try {
      resp = await fetchWithTimeout(fetchImpl, browseUrl, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: buildBrowseHeaders(cfg),
        body: JSON.stringify({ context: buildBrowseContext(cfg), continuation: token }),
      });
    } catch (_err) {
      return { ok: false, status: 0, networkError: true, parseError: false, payload: null };
    }
    const status = resp && typeof resp.status === "number" ? resp.status : 0;
    const responseUrl = resp && typeof resp.url === "string" && resp.url ? resp.url : browseUrl;
    if (!resp || !resp.ok || !isTrustedYouTubeOrigin(responseUrl) || exceedsCap(resp, BROWSE_JSON_MAX)) {
      return { ok: false, status, networkError: false, parseError: false, payload: null };
    }
    try {
      let payload;
      if (typeof resp.text === "function") {
        const raw = await resp.text();
        if (typeof raw !== "string" || raw.length > BROWSE_JSON_MAX) throw new Error("Response too large");
        payload = JSON.parse(raw);
      } else if (typeof resp.json === "function") {
        payload = await resp.json();
      } else {
        throw new Error("Response body reader unavailable");
      }
      return { ok: true, status, networkError: false, parseError: false, payload };
    } catch (_err) {
      return { ok: false, status, networkError: false, parseError: true, payload: null };
    }
  }

  async function fetchContinuationPages(ctx) {
    const { fetchImpl, cfg, tokenQueue, channelMap, maxPages, maxChannels, warnings } = ctx || {};
    const seenTokens = new Set();
    let pagesFetched = 0;
    let truncated = false;

    while (tokenQueue.length > 0 && pagesFetched < maxPages && channelMap.size < maxChannels) {
      const token = tokenQueue.shift();
      if (typeof token !== "string" || !token || seenTokens.has(token)) {
        continue;
      }
      seenTokens.add(token);
      pagesFetched += 1;

      const cont = await postBrowseContinuation(fetchImpl, cfg, token);
      if (!cont.ok) {
        if (cont.networkError) {
          warnings.push(
            `Continuation page ${pagesFetched} failed (network error); kept collected channels.`
          );
        } else if (cont.parseError) {
          warnings.push(
            `Continuation page ${pagesFetched} returned malformed JSON; kept collected channels.`
          );
        } else {
          warnings.push(
            `Continuation page ${pagesFetched} returned HTTP ${cont.status}; kept collected channels.`
          );
        }
        break;
      }

      const contPass = collectChannelsAndTokens(cont.payload);
      if (mergeChannels(channelMap, contPass.channels, maxChannels)) {
        truncated = true;
      }
      for (const nextTok of contPass.tokens) {
        if (nextTok && !seenTokens.has(nextTok)) {
          tokenQueue.push(nextTok);
        }
      }
    }

    if (tokenQueue.some((t) => t && !seenTokens.has(t))) {
      truncated = true;
    }

    return { pagesFetched, truncated };
  }

  function resolveSubscriptionOptions(options) {
    const opts = options && typeof options === "object" ? options : {};
    return {
      fetchImpl: resolveFetchImpl(opts),
      doc: opts.document || (typeof root.document !== "undefined" ? root.document : null),
      loc: opts.location || (typeof root.location !== "undefined" ? root.location : null),
      maxPages:
        typeof opts.maxPages === "number" && opts.maxPages >= 0
          ? Math.min(MAX_CONTINUATION_PAGES, Math.floor(opts.maxPages))
          : MAX_CONTINUATION_PAGES,
      maxChannels:
        typeof opts.maxChannels === "number" && opts.maxChannels > 0
          ? Math.min(MAX_CHANNELS, Math.floor(opts.maxChannels))
          : MAX_CHANNELS,
    };
  }

  function resolveSubscriptionFailure(page, onFeedChannelsPage, doc, maxChannels, warnings) {
    if (page.loggedOut) {
      return makeExtractResult({ loggedOut: true, warnings, error: page.error || LOGGED_OUT_ERROR });
    }
    if (page.networkError) {
      return (
        tryDomFallback({
          onFeedChannelsPage,
          doc,
          maxChannels,
          warnings,
          warnMsg: "Failed to fetch /feed/channels; used live DOM fallback.",
        }) || makeExtractResult({ warnings, error: "Could not fetch YouTube subscriptions page." })
      );
    }
    if (page.readError) {
      return makeExtractResult({ warnings, error: "Failed to read YouTube subscriptions page." });
    }
    return (
      tryDomFallback({
        onFeedChannelsPage,
        doc,
        maxChannels,
        warnings,
        warnMsg: `YouTube returned HTTP ${page.status}; used live DOM fallback.`,
      }) ||
      makeExtractResult({
        warnings,
        error: page.error || `YouTube subscriptions page returned HTTP ${page.status}.`,
      })
    );
  }

  function resolveMissingInitialData(page, pagesFetched, truncated, warnings) {
    const rawHtml = typeof page.html === "string" ? page.html : "";
    if (/consent\.youtube\.com|consent\.google\.com|action=["']https:\/\/consent\./i.test(rawHtml)) {
      return makeExtractResult({
        pagesFetched,
        warnings,
        error: CONSENT_ERROR || "Accept YouTube's cookie prompt on youtube.com first.",
      });
    }
    if (/accounts\.google\.com\/ServiceLogin|accounts\.google\.com\/v3\/signin/i.test(rawHtml)) {
      return makeExtractResult({ loggedOut: true, pagesFetched, warnings, error: LOGGED_OUT_ERROR });
    }
    if (page.cfg && page.cfg.LOGGED_IN === true) {
      return makeExtractResult({ ok: true, channels: [], pagesFetched, truncated, source: "empty_account", warnings });
    }
    return makeExtractResult({ pagesFetched, warnings, error: "Could not parse YouTube subscriptions data." });
  }

  async function extractSubscriptions(options) {
    const { fetchImpl, doc, loc, maxPages, maxChannels } = resolveSubscriptionOptions(options);
    const warnings = [];
    const onFeedChannelsPage = isFeedChannelsPath(loc);

    if (!fetchImpl) {
      return (
        tryDomFallback({ onFeedChannelsPage, doc, maxChannels, warnings, warnMsg: "" }) ||
        makeExtractResult({ warnings, error: "Fetch API unavailable." })
      );
    }

    const page = await fetchYouTubeAuthedPage(fetchImpl, FEED_CHANNELS_URL, LOGGED_OUT_ERROR);
    if (!page.ok) {
      return resolveSubscriptionFailure(page, onFeedChannelsPage, doc, maxChannels, warnings);
    }

    const channelMap = new Map();
    const tokenQueue = [];
    let truncated = false;

    if (page.initialData) {
      const firstPass = collectChannelsAndTokens(page.initialData);
      if (mergeChannels(channelMap, firstPass.channels, maxChannels)) {
        truncated = true;
      }
      for (const tok of firstPass.tokens) {
        tokenQueue.push(tok);
      }
      if (channelMap.size === 0 && hasSignInPromo(page.initialData, page.cfg)) {
        return makeExtractResult({ loggedOut: true, warnings, error: LOGGED_OUT_ERROR });
      }
    }

    const contResult = await fetchContinuationPages({
      fetchImpl,
      cfg: page.cfg,
      tokenQueue,
      channelMap,
      maxPages,
      maxChannels,
      warnings,
    });
    const pagesFetched = contResult.pagesFetched;
    truncated = truncated || contResult.truncated;

    if (channelMap.size === 0) {
      const domRes = tryDomFallback({
        onFeedChannelsPage, doc, maxChannels, warnings, warnMsg: "",
        extra: { pagesFetched, truncated },
      });
      if (domRes) {
        return domRes;
      }
      if (!page.initialData) {
        return resolveMissingInitialData(page, pagesFetched, truncated, warnings);
      }
    }

    return makeExtractResult({
      ok: true,
      channels: Array.from(channelMap.values()),
      pagesFetched,
      truncated,
      source: "ytInitialData",
      warnings,
    });
  }

  async function extractLikedVideos(options) {
    return LikedExtractor.extractLikedVideos(options, {
      resolveFetchImpl,
      fetchYouTubeAuthedPage,
      postBrowseContinuation,
    });
  }

  const exported = {
    CHANNEL_ID_RE,
    MAX_CONTINUATION_PAGES,
    MAX_CHANNELS,
    FEED_CHANNELS_URL,
    LIKED_PLAYLIST_URL,
    BROWSE_API_URL,
    LOGGED_OUT_ERROR,
    LIKED_LOGGED_OUT_ERROR,
    isValidChannelId,
    normalizeChannelTitle,
    extractBalancedJsonObject,
    extractYtInitialData,
    extractYtCfg,
    isLoginRedirectUrl,
    walkJsonTree,
    hasSignInPromo,
    collectChannelsAndTokens,
    mergeChannels,
    isFeedChannelsPath,
    extractChannelFromNode,
    extractChannelsFromDom,
    makeExtractResult,
    makeLikedExtractResult,
    tryDomFallback,
    fetchYouTubeAuthedPage,
    postBrowseContinuation,
    fetchContinuationPages,
    extractSubscriptions,
    parseDurationSeconds,
    collectLikedVideosAndTokens,
    extractLikedVideos,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatSubExtractor = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
