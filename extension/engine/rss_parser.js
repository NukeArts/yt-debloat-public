"use strict";

(function initRss(root) {
  const domain = root.YtDebloatDomain || require("../domain_shared.js");
  const { isValidChannelId } = root.YtDebloatSubExtractorParsers || require("../sub_extractor_parsers.js");
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

  function decode(value) {
    return value.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (_, key) => {
      if (key[0] !== "#") return entities[key.toLowerCase()];
      const code = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code) : "";
    });
  }

  function cleanText(value) {
    return decode(decode(value)).replace(/<[^<>]*>/g, "").replace(/\s+/g, " ").trim();
  }

  function isoDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d(T|$)/.test(value)) return null;
    const time = Date.parse(value);
    return Number.isFinite(time) ? new Date(time).toISOString() : null;
  }

  function videoFromEntry(entry, feed, options) {
    let linkedId;
    for (const href of entry.links) {
      if (options.skipShorts !== false && /\/shorts\//i.test(href)) return null;
      try {
        const url = new URL(href, "https://www.youtube.com");
        linkedId ||= url.searchParams.get("v") || url.pathname.match(/^\/shorts\/([^/]+)/)?.[1];
      } catch {
        // A bad alternate link need not invalidate an explicit video ID.
      }
    }
    const video_id = domain.sanitizeVideoId(
      entry.videoId || entry.id?.match(/^yt:video:(.+)$/)?.[1] || linkedId
    );
    const channel_id = entry.channelId || feed.channelId || options.fallbackChannelId;
    const channel_title = entry.name || feed.title || cleanText(options.channelTitle || "");
    const published_at = isoDate(entry.published);
    if (!video_id || !isValidChannelId(channel_id) || !channel_title || !entry.title || !published_at) return null;
    return {
      video_id, channel_id, channel_title, published_at, title: entry.title,
      ...(entry.description ? { description: entry.description.slice(0, 360) } : {}),
      ...(typeof entry.viewCount === "number" ? { view_count: entry.viewCount } : {}),
      thumbnail_url: domain.sanitizeThumbnailUrl(entry.thumbnail),
      source_bucket: "subscriptions",
    };
  }

  // Read only the Atom subset used by YouTube. Keep a bounded stack of open
  // tags, never expand custom entities or interpret markup as executable code.
  function parseAtomRss(xml, options = {}) {
    const invalid = { videos: [], error: "Invalid Atom feed." };
    if (typeof xml !== "string" || xml.length > 2 * 1024 * 1024) return invalid;
    const token = /<!--[^]*?-->|<\?[^]*?\?>|<!\[CDATA\[[^]*?\]\]>|<([/]?)([\w:.-]+)((?:[^<>"']|"[^"]*"|'[^']*')*)>|[^<]+/gy;
    const stack = [];
    const feed = Object.create(null);
    const videos = [];
    const seen = new Set();
    let entry = null;
    let field = null;
    let started = false;
    let offset = 0;
    while (offset < xml.length) {
      const match = token.exec(xml);
      if (!match) return invalid;
      offset = token.lastIndex;
      const [raw, closing, tag, attrs] = match;
      if (!tag) {
        if (raw.startsWith("<!--") || raw.startsWith("<?")) continue;
        if (!stack.length && raw.trim()) return invalid;
        if (field) field.text += raw.startsWith("<![CDATA[") ? raw.slice(9, -3) : raw;
        continue;
      }
      const name = tag.split(":").pop();
      if (closing) {
        if (attrs.trim() || stack.pop() !== tag) return invalid;
        if (field && field.depth === stack.length) {
          (entry || feed)[field.name] = cleanText(field.text);
          field = null;
        }
        if (name === "entry") {
          const video = videoFromEntry(entry, feed, options);
          if (video && !seen.has(video.video_id)) {
            seen.add(video.video_id);
            videos.push(video);
          }
          entry = null;
        }
        continue;
      }
      if (!stack.length) {
        if (started || name !== "feed") return invalid;
        started = true;
      }
      if (stack.length >= 64) return invalid;
      if (attrs.endsWith("/") && name !== "link" && name !== "thumbnail" && name !== "statistics") continue;
      if (name === "entry") {
        if (stack.length !== 1) return invalid;
        entry = { links: [] };
      } else if (entry && name === "link") {
        entry.links.push(decode(attrs.match(/\shref\s*=\s*["']([^"']*)["']/)?.[1] || ""));
      } else if (entry && name === "thumbnail") {
        entry.thumbnail = decode(attrs.match(/\surl\s*=\s*["']([^"']*)["']/)?.[1] || "");
      } else if (entry && name === "statistics") {
        const v = Number(attrs.match(/\sviews\s*=\s*["'](\d+)["']/)?.[1]);
        if (Number.isFinite(v) && v >= 0) entry.viewCount = Math.floor(v);
      } else if (!field && (
        (stack.length === (entry ? 2 : 1) && ["videoId", "channelId", "id", "title", "published"].includes(name)) ||
        (name === "name" && entry && stack.at(-1)?.split(":").pop() === "author") ||
        (name === "description" && entry && stack.at(-1)?.split(":").pop() === "group")
      )) {
        field = { name, depth: stack.length, text: "" };
      }
      if (!attrs.endsWith("/")) stack.push(tag);
    }
    if (!started || stack.length) return invalid;
    return { feedTitle: feed.title || null, videos, error: null };
  }

  async function fetchChannelRss(channel, request, options) {
    const path = "/feeds/videos.xml?channel_id=" + encodeURIComponent(channel.channel_id);
    const result = parseAtomRss(await request(path), {
      ...options, fallbackChannelId: channel.channel_id, channelTitle: channel.title,
    });
    if (result.error) throw new Error(result.error);
    return result.videos;
  }

  const api = { parseAtomRss, fetchChannelRss, cleanText, isoDate };
  root.YtDebloatEngineRss = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
