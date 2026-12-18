"use strict";

(function initYtDebloatSubExtractorParsers(root) {
  const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
  const CHANNEL_HREF_RE = /\/channel\/(UC[A-Za-z0-9_-]{22})(?:[/?#]|$)/;
  const MAX_CONTINUATION_PAGES = 10;
  const MAX_CHANNELS = 1000;
  const FEED_CHANNELS_URL = "https://www.youtube.com/feed/channels";
  const BROWSE_API_URL = "https://www.youtube.com/youtubei/v1/browse";
  const LOGGED_OUT_ERROR = "Sign in to YouTube first to sync subscriptions";

  function isValidChannelId(rawId) {
    return typeof rawId === "string" && CHANNEL_ID_RE.test(rawId.trim());
  }

  function normalizeChannelTitle(rawTitle, channelId) {
    if (typeof rawTitle === "string") {
      const cleaned = rawTitle.trim();
      if (cleaned) {
        return cleaned;
      }
    }
    return channelId;
  }

  function extractTextFromField(field) {
    if (typeof field === "string") {
      return field.trim();
    }
    if (field && typeof field === "object") {
      if (typeof field.simpleText === "string") {
        return field.simpleText.trim();
      }
      if (Array.isArray(field.runs)) {
        const joined = field.runs
          .map((part) => (part && typeof part.text === "string" ? part.text : ""))
          .join("")
          .trim();
        if (joined) {
          return joined;
        }
      }
    }
    return "";
  }

  function extractBalancedJsonObject(text, openBraceIdx) {
    if (typeof text !== "string" || openBraceIdx < 0 || text[openBraceIdx] !== "{") {
      return null;
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = openBraceIdx; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          return {
            raw: text.slice(openBraceIdx, i + 1),
            endIndex: i + 1,
          };
        }
      }
    }
    return null;
  }

  function extractJsStringLiteral(text, quoteIdx) {
    if (typeof text !== "string" || quoteIdx < 0) {
      return null;
    }
    const quote = text[quoteIdx];
    if (quote !== '"' && quote !== "'") {
      return null;
    }
    let out = "";
    let i = quoteIdx + 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "\\") {
        if (i + 1 >= text.length) {
          return null;
        }
        const next = text[i + 1];
        if (next === "x" && i + 3 < text.length) {
          const hex = text.slice(i + 2, i + 4);
          const code = parseInt(hex, 16);
          if (!Number.isNaN(code)) {
            out += String.fromCharCode(code);
            i += 4;
            continue;
          }
        } else if (next === "u" && i + 5 < text.length) {
          const hex = text.slice(i + 2, i + 6);
          const code = parseInt(hex, 16);
          if (!Number.isNaN(code)) {
            out += String.fromCharCode(code);
            i += 6;
            continue;
          }
        } else if (next === "n") {
          out += "\n";
        } else if (next === "r") {
          out += "\r";
        } else if (next === "t") {
          out += "\t";
        } else {
          out += next;
        }
        i += 2;
        continue;
      }
      if (ch === quote) {
        return { value: out, endIndex: i + 1 };
      }
      out += ch;
      i += 1;
    }
    return null;
  }

  function skipWhitespace(text, startIdx) {
    let idx = startIdx;
    while (idx < text.length && /\s/.test(text[idx])) {
      idx += 1;
    }
    return idx;
  }

  function tryParseJsonObject(rawJson) {
    if (typeof rawJson !== "string" || !rawJson) {
      return null;
    }
    try {
      const parsed = JSON.parse(rawJson);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (_err) {
      return null;
    }
  }

  function mergeYtCfgBlock(cfg, rawJson, keys) {
    const parsed = tryParseJsonObject(rawJson);
    if (!parsed) {
      return;
    }
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(parsed, k)) {
        cfg[k] = parsed[k];
      }
    }
  }

  function extractYtInitialData(html) {
    if (typeof html !== "string" || !html) {
      return null;
    }
    const markerRe =
      /(?:(?:var|let|const)\s+ytInitialData|window\s*\[\s*["']ytInitialData["']\s*\]|window\.ytInitialData)\s*=/g;
    let match;
    while ((match = markerRe.exec(html)) !== null) {
      const idx = skipWhitespace(html, match.index + match[0].length);
      if (idx >= html.length) {
        continue;
      }
      let rawJson = null;
      if (html[idx] === "{") {
        const balanced = extractBalancedJsonObject(html, idx);
        rawJson = balanced ? balanced.raw : null;
      } else if (html.slice(idx, idx + 11) === "JSON.parse(") {
        const strIdx = skipWhitespace(html, idx + 11);
        const lit = extractJsStringLiteral(html, strIdx);
        rawJson = lit ? lit.value : null;
      }
      const parsed = tryParseJsonObject(rawJson);
      if (parsed) {
        return parsed;
      }
    }
    return null;
  }

  function extractYtCfg(html) {
    const cfg = {};
    if (typeof html !== "string" || !html) {
      return cfg;
    }
    const keys = [
      "INNERTUBE_API_KEY",
      "INNERTUBE_CONTEXT",
      "INNERTUBE_CLIENT_NAME",
      "INNERTUBE_CLIENT_VERSION",
      "LOGGED_IN",
      "DELEGATED_SESSION_ID",
      "SESSION_INDEX",
    ];
    const setRe = /ytcfg\.set\s*\(/g;
    let match;
    while ((match = setRe.exec(html)) !== null) {
      const idx = skipWhitespace(html, match.index + match[0].length);
      if (idx >= html.length) {
        continue;
      }
      if (html[idx] === "{") {
        const balanced = extractBalancedJsonObject(html, idx);
        if (balanced) {
          mergeYtCfgBlock(cfg, balanced.raw, keys);
        }
      } else if (html[idx] === '"' || html[idx] === "'") {
        const singleKeyMatch = html
          .slice(idx, idx + 120)
          .match(/^["']LOGGED_IN["']\s*,\s*(true|false)\s*\)/);
        if (singleKeyMatch) {
          cfg.LOGGED_IN = singleKeyMatch[1] === "true";
        }
      }
    }
    return cfg;
  }

  const CONSENT_ERROR =
    "Accept YouTube's cookie prompt on youtube.com first, or start without subscriptions using Discovery / Explore.";

  function isConsentRedirectUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
    try {
      const host = new URL(rawUrl, "https://www.youtube.com").hostname.toLowerCase();
      return host === "consent.youtube.com" || host === "consent.google.com";
    } catch (_err) {
      return false;
    }
  }

  function isNoChannelRedirectUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
    try {
      const p = new URL(rawUrl, "https://www.youtube.com").pathname.toLowerCase();
      return p.startsWith("/create_channel");
    } catch (_err) {
      return false;
    }
  }

  function isLoginRedirectUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) {
      return false;
    }
    try {
      const parsed = new URL(rawUrl, "https://www.youtube.com");
      const host = parsed.hostname.toLowerCase();
      if (host === "accounts.google.com" || host.endsWith(".accounts.google.com")) {
        return true;
      }
      if (/^\/(?:servicelogin|signin|v3\/signin|accountchooser)/i.test(parsed.pathname)) {
        return true;
      }
    } catch (_err) {
      return false;
    }
    return false;
  }

  function walkJsonTree(payload, visitor) {
    if (!payload || typeof payload !== "object" || typeof visitor !== "function") {
      return;
    }
    const seen = new WeakSet();
    const stack = [payload];

    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== "object" || seen.has(node)) {
        continue;
      }
      seen.add(node);

      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i -= 1) {
          stack.push(node[i]);
        }
        continue;
      }

      if (visitor(node) === false) {
        return;
      }

      const values = Object.values(node);
      for (let i = values.length - 1; i >= 0; i -= 1) {
        const val = values[i];
        if (val && typeof val === "object") {
          stack.push(val);
        }
      }
    }
  }

  function hasSignInPromo(payload, cfg) {
    if (!payload || typeof payload !== "object") {
      return false;
    }
    const loggedInTrue = Boolean(cfg && cfg.LOGGED_IN === true);
    let found = false;
    walkJsonTree(payload, (node) => {
      if (node.signInPromoRenderer && typeof node.signInPromoRenderer === "object") {
        found = true;
        return false;
      }
      if (node.backgroundPromoRenderer && typeof node.backgroundPromoRenderer === "object") {
        if (!loggedInTrue) {
          found = true;
          return false;
        }
        const promoStr = JSON.stringify(node.backgroundPromoRenderer);
        if (promoStr.includes("signInEndpoint") || promoStr.includes("accounts.google.com")) {
          found = true;
          return false;
        }
      }
      return undefined;
    });
    return found;
  }

  function extractRendererChannel(renderer) {
    if (!renderer || typeof renderer !== "object") {
      return null;
    }
    let rawId = "";
    if (typeof renderer.channelId === "string" && renderer.channelId.trim()) {
      rawId = renderer.channelId.trim();
    } else if (
      renderer.navigationEndpoint &&
      renderer.navigationEndpoint.browseEndpoint &&
      typeof renderer.navigationEndpoint.browseEndpoint.browseId === "string"
    ) {
      rawId = renderer.navigationEndpoint.browseEndpoint.browseId.trim();
    }
    if (!isValidChannelId(rawId)) {
      return null;
    }
    const rawTitle = extractTextFromField(renderer.title);
    return {
      channel_id: rawId,
      title: normalizeChannelTitle(rawTitle, rawId),
    };
  }

  function extractContinuationToken(node) {
    if (!node || typeof node !== "object") {
      return null;
    }
    if (node.continuationItemRenderer && typeof node.continuationItemRenderer === "object") {
      const cir = node.continuationItemRenderer;
      const cmdToken =
        cir.continuationEndpoint &&
        cir.continuationEndpoint.continuationCommand &&
        cir.continuationEndpoint.continuationCommand.token;
      if (typeof cmdToken === "string" && cmdToken.trim()) {
        return cmdToken.trim();
      }
      const btnToken =
        cir.button &&
        cir.button.buttonRenderer &&
        cir.button.buttonRenderer.command &&
        cir.button.buttonRenderer.command.continuationCommand &&
        cir.button.buttonRenderer.command.continuationCommand.token;
      if (typeof btnToken === "string" && btnToken.trim()) {
        return btnToken.trim();
      }
    }
    if (
      node.nextContinuationData &&
      typeof node.nextContinuationData === "object" &&
      typeof node.nextContinuationData.continuation === "string" &&
      node.nextContinuationData.continuation.trim()
    ) {
      return node.nextContinuationData.continuation.trim();
    }
    return null;
  }

  function collectChannelsAndTokens(payload) {
    const channels = [];
    const tokens = [];
    walkJsonTree(payload, (node) => {
      if (node.channelRenderer && typeof node.channelRenderer === "object") {
        const ch = extractRendererChannel(node.channelRenderer);
        if (ch) {
          channels.push(ch);
        }
      }
      if (node.gridChannelRenderer && typeof node.gridChannelRenderer === "object") {
        const ch = extractRendererChannel(node.gridChannelRenderer);
        if (ch) {
          channels.push(ch);
        }
      }
      const token = extractContinuationToken(node);
      if (token) {
        tokens.push(token);
      }
    });
    return { channels, tokens };
  }

  function mergeChannels(channelMap, candidates, maxChannels) {
    const cap =
      typeof maxChannels === "number" && maxChannels > 0 ? Math.floor(maxChannels) : MAX_CHANNELS;
    let capped = false;

    for (const item of candidates || []) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const rawId = typeof item.channel_id === "string" ? item.channel_id.trim() : "";
      if (!isValidChannelId(rawId)) {
        continue;
      }
      const cleanTitle = normalizeChannelTitle(item.title, rawId);
      if (channelMap.has(rawId)) {
        const existing = channelMap.get(rawId);
        if (existing.title === rawId && cleanTitle !== rawId) {
          channelMap.set(rawId, { channel_id: rawId, title: cleanTitle });
        }
        continue;
      }
      if (channelMap.size >= cap) {
        capped = true;
        continue;
      }
      channelMap.set(rawId, { channel_id: rawId, title: cleanTitle });
    }
    return capped;
  }


  const exported = {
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
    extractTextFromField,
    extractBalancedJsonObject,
    extractJsStringLiteral,
    tryParseJsonObject,
    mergeYtCfgBlock,
    extractYtInitialData,
    extractYtCfg,
    isConsentRedirectUrl,
    isNoChannelRedirectUrl,
    isLoginRedirectUrl,
    walkJsonTree,
    hasSignInPromo,
    extractRendererChannel,
    extractContinuationToken,
    collectChannelsAndTokens,
    mergeChannels,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatSubExtractorParsers = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
