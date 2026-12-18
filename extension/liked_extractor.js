"use strict";

if (typeof globalThis.YtDebloatSubExtractorParsers === "undefined" && typeof require === "function") {
  globalThis.YtDebloatSubExtractorParsers = require("./sub_extractor_parsers.js");
}

(function initYtDebloatLikedExtractor(root) {
  const Parsers = root.YtDebloatSubExtractorParsers || {};
  const { isValidChannelId, extractTextFromField, walkJsonTree, hasSignInPromo, extractContinuationToken } = Parsers;

  const LIKED_PLAYLIST_URL = "https://www.youtube.com/playlist?list=LL";
  const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  const VIDEO_HREF_RE = /[?&]v=([A-Za-z0-9_-]{11})\b/;
  const CHANNEL_HREF_RE = /\/channel\/(UC[A-Za-z0-9_-]{20,})\b/;
  const MAX_LIKED_VIDEOS = 200;
  const MAX_LIKED_CONTINUATION_PAGES = 3;
  const LIKED_LOGGED_OUT_ERROR = "Sign in to YouTube first to sync liked videos";

  function parseDurationSeconds(raw) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
    if (typeof raw !== "string") return null;
    const cleaned = raw.trim();
    if (!cleaned) return null;
    if (/^\d+$/.test(cleaned)) return parseInt(cleaned, 10);
    const parts = cleaned.split(":").map((p) => p.trim());
    if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
    return parts.reduce((acc, part) => acc * 60 + parseInt(part, 10), 0);
  }

  function isLikedPlaylistLocation(locationLike) {
    const href =
      typeof locationLike === "string"
        ? locationLike
        : locationLike && typeof locationLike.href === "string"
          ? locationLike.href
          : locationLike && typeof locationLike.pathname === "string"
            ? `${locationLike.pathname}${locationLike.search || ""}`
            : "";
    if (!href) return false;
    try {
      const parsed = new URL(href, "https://www.youtube.com");
      return parsed.pathname === "/playlist" && parsed.searchParams.get("list") === "LL";
    } catch (_err) {
      return href.includes("/playlist") && /[?&]list=LL(?:&|$)/.test(href);
    }
  }

  function extractPlaylistVideoRenderer(renderer) {
    if (!renderer || typeof renderer !== "object") return null;
    const vid = typeof renderer.videoId === "string" ? renderer.videoId.trim() : "";
    if (!VIDEO_ID_RE.test(vid)) return null;
    const title = extractTextFromField(renderer.title) || vid;
    const byline = renderer.shortBylineText || renderer.longBylineText;
    const channelTitle = extractTextFromField(byline);
    let channelId = null;
    if (byline && Array.isArray(byline.runs)) {
      for (const run of byline.runs) {
        const cand = run && run.navigationEndpoint && run.navigationEndpoint.browseEndpoint &&
          typeof run.navigationEndpoint.browseEndpoint.browseId === "string"
          ? run.navigationEndpoint.browseEndpoint.browseId.trim() : "";
        if (cand && isValidChannelId(cand)) { channelId = cand; break; }
      }
    }
    const dur = parseDurationSeconds(renderer.lengthSeconds) ??
      parseDurationSeconds(extractTextFromField(renderer.lengthText));
    let thumb = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
    const thumbs = renderer.thumbnail && Array.isArray(renderer.thumbnail.thumbnails)
      ? renderer.thumbnail.thumbnails : [];
    const lastThumb = thumbs[thumbs.length - 1];
    if (lastThumb && typeof lastThumb.url === "string" && lastThumb.url.startsWith("https://")) {
      thumb = lastThumb.url;
    }
    return { video_id: vid, title, channel_id: channelId, channel_title: channelTitle, duration_seconds: dur, thumbnail_url: thumb };
  }

  function extractLockupViewModel(vm) {
    if (!vm || typeof vm !== "object") return null;
    const vid = typeof vm.contentId === "string" ? vm.contentId.trim() : "";
    if (!VIDEO_ID_RE.test(vid)) return null;
    const meta = vm.metadata && vm.metadata.lockupMetadataViewModel;
    const title = (meta && meta.title && typeof meta.title.content === "string" && meta.title.content.trim()) || vid;
    const rows = meta && meta.metadata && meta.metadata.contentMetadataViewModel &&
      Array.isArray(meta.metadata.contentMetadataViewModel.metadataRows)
      ? meta.metadata.contentMetadataViewModel.metadataRows : [];
    const partText = rows[0] && Array.isArray(rows[0].metadataParts) && rows[0].metadataParts[0] && rows[0].metadataParts[0].text;
    const channelTitle = partText && typeof partText.content === "string" ? partText.content.trim() : "";
    const sources = vm.contentImage && vm.contentImage.thumbnailViewModel && vm.contentImage.thumbnailViewModel.image &&
      Array.isArray(vm.contentImage.thumbnailViewModel.image.sources)
      ? vm.contentImage.thumbnailViewModel.image.sources : [];
    const lastSrc = sources[sources.length - 1];
    const thumb = lastSrc && typeof lastSrc.url === "string" && lastSrc.url.startsWith("https://")
      ? lastSrc.url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
    return { video_id: vid, title, channel_id: null, channel_title: channelTitle, duration_seconds: null, thumbnail_url: thumb };
  }

  function collectLikedVideosAndTokens(payload) {
    const videos = [];
    const tokens = [];
    walkJsonTree(payload, (node) => {
      const r = node.playlistVideoRenderer || node.playlistPanelVideoRenderer;
      if (r && typeof r === "object") {
        const item = extractPlaylistVideoRenderer(r);
        if (item) videos.push(item);
      } else if (node.lockupViewModel && typeof node.lockupViewModel === "object") {
        const item = extractLockupViewModel(node.lockupViewModel);
        if (item) videos.push(item);
      }
      const token = extractContinuationToken(node);
      if (token) tokens.push(token);
    });
    return { videos, tokens };
  }

  function extractLikedVideosFromDom(doc, maxVideos) {
    if (!doc || typeof doc.querySelectorAll !== "function") return [];
    const limit = typeof maxVideos === "number" && maxVideos > 0 ? maxVideos : MAX_LIKED_VIDEOS;
    const videoMap = new Map();
    for (const node of doc.querySelectorAll("ytd-playlist-video-renderer, yt-lockup-view-model") || []) {
      if (videoMap.size >= limit) break;
      const link = typeof node.querySelector === "function"
        ? node.querySelector('a#video-title[href*="watch?v="], a[href*="watch?v="]') : null;
      const href = (link && typeof link.getAttribute === "function" && link.getAttribute("href")) ||
        (link && typeof link.href === "string" ? link.href : "");
      const m = href ? href.match(VIDEO_HREF_RE) : null;
      if (!m || !VIDEO_ID_RE.test(m[1]) || videoMap.has(m[1])) continue;
      const vid = m[1];
      const title = (link && typeof link.getAttribute === "function" && link.getAttribute("title")) ||
        (link && typeof link.textContent === "string" ? link.textContent.trim() : "") || vid;
      const chLink = typeof node.querySelector === "function"
        ? node.querySelector("ytd-channel-name a, #channel-name a, a[href*='/channel/']") : null;
      const chHref = chLink ? ((typeof chLink.getAttribute === "function" && chLink.getAttribute("href")) || chLink.href || "") : "";
      const cm = chHref ? chHref.match(CHANNEL_HREF_RE) : null;
      videoMap.set(vid, {
        video_id: vid,
        title: title.trim() || vid,
        channel_id: cm && isValidChannelId(cm[1]) ? cm[1] : null,
        channel_title: chLink && typeof chLink.textContent === "string" ? chLink.textContent.trim() : "",
        duration_seconds: null,
        thumbnail_url: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      });
    }
    return Array.from(videoMap.values());
  }

  function makeLikedExtractResult(overrides) {
    return Object.assign({ ok: false, loggedOut: false, videos: [], error: null }, overrides || {});
  }

  function appendLikedVideos(videoMap, videos) {
    for (const v of videos) {
      if (!videoMap.has(v.video_id) && videoMap.size < MAX_LIKED_VIDEOS) videoMap.set(v.video_id, v);
    }
  }

  function tryLikedDomFallback(doc, loc) {
    if (!isLikedPlaylistLocation(loc)) return null;
    const domVideos = extractLikedVideosFromDom(doc, MAX_LIKED_VIDEOS);
    return domVideos.length > 0 ? makeLikedExtractResult({ ok: true, videos: domVideos }) : null;
  }

  async function fetchLikedContinuations(fetchImpl, page, tokenQueue, videoMap, postContinuation) {
    const apiKey = page.cfg && typeof page.cfg.INNERTUBE_API_KEY === "string" ? page.cfg.INNERTUBE_API_KEY.trim() : "";
    if (!apiKey || typeof postContinuation !== "function") return;
    const seen = new Set();
    for (let p = 0; tokenQueue.length > 0 && p < MAX_LIKED_CONTINUATION_PAGES && videoMap.size < MAX_LIKED_VIDEOS; ) {
      const token = tokenQueue.shift();
      if (!token || seen.has(token)) continue;
      seen.add(token);
      p += 1;
      const cont = await postContinuation(fetchImpl, page.cfg, token);
      if (!cont.ok || !cont.payload) break;
      const nextPass = collectLikedVideosAndTokens(cont.payload);
      appendLikedVideos(videoMap, nextPass.videos);
      for (const tok of nextPass.tokens) if (tok && !seen.has(tok)) tokenQueue.push(tok);
    }
  }

  async function extractLikedVideos(options, deps) {
    const opts = options && typeof options === "object" ? options : {};
    const runtime = (deps && typeof deps === "object" ? deps : null) || root.YtDebloatSubExtractor || {};
    const doc = opts.document || (typeof root.document !== "undefined" ? root.document : null);
    const loc = opts.location || (typeof root.location !== "undefined" ? root.location : null);
    const fetchImpl = typeof runtime.resolveFetchImpl === "function"
      ? runtime.resolveFetchImpl(opts)
      : opts.fetch || (typeof root.fetch === "function" ? root.fetch.bind(root) : null);
    if (!fetchImpl) {
      return tryLikedDomFallback(doc, loc) || makeLikedExtractResult({ error: "Fetch API unavailable." });
    }
    const page = await runtime.fetchYouTubeAuthedPage(fetchImpl, LIKED_PLAYLIST_URL, LIKED_LOGGED_OUT_ERROR);
    if (!page.ok) {
      if (page.loggedOut) return makeLikedExtractResult({ loggedOut: true, error: page.error || LIKED_LOGGED_OUT_ERROR });
      return tryLikedDomFallback(doc, loc) || makeLikedExtractResult({
        error: page.networkError || page.readError
          ? "Could not fetch YouTube Liked Videos playlist."
          : `YouTube returned HTTP ${page.status || "error"} for Liked Videos.`,
      });
    }
    const videoMap = new Map();
    const tokenQueue = [];
    if (page.initialData) {
      const firstPass = collectLikedVideosAndTokens(page.initialData);
      appendLikedVideos(videoMap, firstPass.videos);
      tokenQueue.push(...firstPass.tokens.filter(Boolean));
    }
    await fetchLikedContinuations(fetchImpl, page, tokenQueue, videoMap, runtime.postBrowseContinuation);
    if (videoMap.size === 0) {
      const domRes = tryLikedDomFallback(doc, loc);
      if (domRes) return domRes;
      if (page.initialData && hasSignInPromo(page.initialData, page.cfg)) {
        return makeLikedExtractResult({ loggedOut: true, error: LIKED_LOGGED_OUT_ERROR });
      }
    }
    return makeLikedExtractResult({ ok: true, videos: Array.from(videoMap.values()) });
  }

  const exported = {
    LIKED_PLAYLIST_URL, VIDEO_ID_RE, MAX_LIKED_VIDEOS, LIKED_LOGGED_OUT_ERROR,
    parseDurationSeconds, isLikedPlaylistLocation, extractPlaylistVideoRenderer,
    extractLockupViewModel, extractLikedVideosFromDom, collectLikedVideosAndTokens,
    makeLikedExtractResult, appendLikedVideos, extractLikedVideos,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
  root.YtDebloatLikedExtractor = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
