"use strict";

(function initYtDebloatEngineTopics(root) {
  const DEFAULT_TOPIC_SIMILARITY_THRESHOLD = 0.28;
  const DEFAULT_MAX_TOPIC_TERMS = 4;
  const DESCRIPTION_CHAR_LIMIT = 600;
  const TITLE_WEIGHT = 2;

  const URL_RE = /https?:\/\/\S+/gi;
  const ASCII_ONLY_RE = /^[\x00-\x7f]*$/;
  const ASCII_TOKEN_RE = /[a-z][a-z0-9]+|[0-9]+[a-z][a-z0-9]*/g;
  const UNICODE_TOKEN_RE = /[\p{L}\p{N}]{2,}/gu;
  const ALL_DIGITS_RE =
    /^(?:\p{Nd}|[\u00b2\u00b3\u00b9\u1369-\u1371\u19da\u2070\u2074-\u2079\u2080-\u2089\u2460-\u2468\u2474-\u247c\u2488-\u2490\u24ea\u24f5-\u24fd\u24ff\u2776-\u277e\u2780-\u2788\u278a-\u2792\u{10a40}-\u{10a43}\u{10e60}-\u{10e68}\u{11052}-\u{1105a}\u{1f100}-\u{1f10a}])+$/u;

  // Combined English, German, and YouTube metadata stopwords (lowercase) — exact parity with topics.py
  const STOPWORDS = new Set(
    (
      // English
      "a about above after again against all also am an and any are aren as at be because been " +
      "before being below between both but by can cant could did didn do does doesn doing don done " +
      "dont down during each few for from further get got had has have having he her here hers " +
      "herself him himself his how if in into is isn it its itself just like ll made make many " +
      "may me might more most much must my myself no nor not now of off on once one only or other " +
      "our ours ourselves out over own re same she should so some such than that the their theirs " +
      "them themselves then there these they this those through to too two under until up us use " +
      "used using ve very was wasn we were weren what when where which while who whom why will " +
      "with won would you your yours yourself yourselves " +
      // YouTube / web boilerplate
      "best channel clip clips com ep episode full hd http https live new official part shorts " +
      "subscribe teaser top trailer video videos watch www youtu youtube " +
      // German
      "ab aber alle allem allen aller alles als ander andere anderem anderen anderer anderes " +
      "anderm andern anders auch auf aus bei beim bin bis bist da dabei dadurch dafür dagegen " +
      "daher damit dann daran darauf daraus darin darüber darum das dass daß dasselbe davon dazu " +
      "dein deine deinem deinen deiner deines dem demselben den denn denselben der deren derer " +
      "derselbe derselben des desselben dessen dich die dies diese dieselbe dieselben diesem " +
      "diesen dieser dieses dir doch dort du durch ein eine einem einen einer eines einig einige " +
      "einigem einigen einiger einiges einmal er es etwas euch euer eure eurem euren eurer eures " +
      "folge fuer für ganz gegen gewesen hab habe haben hat hatte hatten hier hin hinter ich ihm " +
      "ihn ihnen ihr ihre ihrem ihren ihrer ihres im immer indem ins ist ja jede jedem jeden " +
      "jeder jedes jetzt kann kein keine keinem keinen keiner keines können könnte machen man " +
      "manche manchem manchen mancher manches mehr mein meine meinem meinen meiner meines mich " +
      "mir mit muss muß musste nach neu neue neuen neuer neues nicht nichts noch nun nur ob oder " +
      "ohne sehr sein seine seinem seinen seiner seines selbst sich sie sind solche solchem " +
      "solchen solcher solches soll sollte sondern sonst teil über ueber um und uns unser unsere " +
      "unserem unseren unserer unseres unter viel viele vom von vor während war waren warst weg " +
      "weil weiter welche welchem welchen welcher welches wenn wer werde werden wie wieder wir " +
      "wird wirst wo wollen wollte würde würden zu zum zur zwar zwischen"
    ).split(" ")
  );

  function tokenizeText(text) {
    if (typeof text !== "string" || !text) {
      return [];
    }
    let cleaned = text.toLowerCase();
    if (cleaned.includes("http")) {
      cleaned = cleaned.replace(URL_RE, " ");
    }
    if (ASCII_ONLY_RE.test(cleaned)) {
      const matches = cleaned.match(ASCII_TOKEN_RE);
      if (!matches) {
        return [];
      }
      const out = [];
      for (let i = 0; i < matches.length; i += 1) {
        const tok = matches[i];
        if (!STOPWORDS.has(tok)) {
          out.push(tok);
        }
      }
      return out;
    }
    cleaned = cleaned.normalize("NFC");
    const matches = cleaned.match(UNICODE_TOKEN_RE);
    if (!matches) {
      return [];
    }
    const out = [];
    for (let i = 0; i < matches.length; i += 1) {
      const tok = matches[i];
      if (!STOPWORDS.has(tok) && !ALL_DIGITS_RE.test(tok)) {
        out.push(tok);
      }
    }
    return out;
  }

  function countTokens(text, weight, counts) {
    const tokens = tokenizeText(text);
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i];
      counts[tok] = (counts[tok] || 0) + weight;
    }
  }

  function sliceCodePoints(text, limit) {
    if (text.length <= limit) {
      return text;
    }
    let idx = 0;
    let count = 0;
    while (idx < text.length && count < limit) {
      idx += text.codePointAt(idx) > 0xffff ? 2 : 1;
      count += 1;
    }
    return text.slice(0, idx);
  }

  function buildTermCounts(title, description) {
    const counts = Object.create(null);
    const hasDesc = typeof description === "string" && description.trim().length > 0;
    const titleWeight = hasDesc ? TITLE_WEIGHT : 1;

    if (typeof title === "string" && title) {
      countTokens(title, titleWeight, counts);
    }
    if (hasDesc) {
      countTokens(sliceCodePoints(description, DESCRIPTION_CHAR_LIMIT), 1, counts);
    }
    return counts;
  }

  function cosineSimilarity(vecA, vecB, opts) {
    if (!vecA || !vecB || typeof vecA !== "object" || typeof vecB !== "object") {
      return 0.0;
    }
    const normalized = typeof opts === "boolean" ? opts : Boolean(opts && opts.normalized);
    const keysA = Object.keys(vecA);
    const keysB = Object.keys(vecB);
    if (keysA.length === 0 || keysB.length === 0) {
      return 0.0;
    }

    // Iterate over the smaller vector for sparse speed.
    const iterateA = keysA.length <= keysB.length;
    const smallKeys = iterateA ? keysA : keysB;
    const smallVec = iterateA ? vecA : vecB;
    const largeVec = iterateA ? vecB : vecA;

    let dot = 0.0;
    let hasCommon = false;
    for (let i = 0; i < smallKeys.length; i += 1) {
      const term = smallKeys[i];
      if (Object.prototype.hasOwnProperty.call(largeVec, term)) {
        const aVal = smallVec[term];
        const bVal = largeVec[term];
        if (typeof aVal === "number" && typeof bVal === "number") {
          dot += aVal * bVal;
          hasCommon = true;
        }
      }
    }

    if (!hasCommon || dot <= 0.0) {
      return 0.0;
    }

    if (normalized) {
      if (!Number.isFinite(dot)) {
        return 0.0;
      }
      return dot >= 1.0 ? 1.0 : dot;
    }

    let normASq = 0.0;
    for (let i = 0; i < keysA.length; i += 1) {
      const w = vecA[keysA[i]];
      if (typeof w === "number") {
        normASq += w * w;
      }
    }
    let normBSq = 0.0;
    for (let i = 0; i < keysB.length; i += 1) {
      const w = vecB[keysB[i]];
      if (typeof w === "number") {
        normBSq += w * w;
      }
    }
    if (normASq <= 0.0 || normBSq <= 0.0) {
      return 0.0;
    }
    const denom = Math.sqrt(normASq * normBSq);
    if (denom <= 0.0 || !Number.isFinite(denom)) {
      return 0.0;
    }
    const sim = dot / denom;
    if (!Number.isFinite(sim) || sim <= 0.0) {
      return 0.0;
    }
    return sim >= 1.0 ? 1.0 : sim;
  }

  function extractTopTerms(vector, opts) {
    const limit =
      typeof opts === "number"
        ? opts
        : opts && typeof opts.limit === "number"
          ? opts.limit
          : DEFAULT_MAX_TOPIC_TERMS;
    if (!vector || typeof vector !== "object" || limit <= 0) {
      return [];
    }
    const entries = Object.entries(vector);
    if (entries.length === 0) {
      return [];
    }
    entries.sort((a, b) => {
      if (b[1] !== a[1]) {
        return b[1] - a[1];
      }
      return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
    });
    const out = [];
    const count = Math.min(limit, entries.length);
    for (let i = 0; i < count; i += 1) {
      out.push(entries[i][0]);
    }
    return out;
  }

  function parseDocumentEntry(item) {
    if (!item) {
      return null;
    }
    if (Array.isArray(item)) {
      return { docId: String(item[0]), title: item[1], description: item[2] };
    }
    if (typeof item === "object") {
      const rawId = item.doc_id !== undefined ? item.doc_id : item.video_id;
      if (rawId === undefined || rawId === null) {
        return null;
      }
      return { docId: String(rawId), title: item.title, description: item.description };
    }
    return null;
  }

  function buildNormalizedVector(counts, idf) {
    const terms = Object.keys(counts);
    if (terms.length === 0) {
      return Object.create(null);
    }
    const vec = Object.create(null);
    let normSq = 0.0;
    for (let j = 0; j < terms.length; j += 1) {
      const term = terms[j];
      const weight = counts[term] * idf[term];
      vec[term] = weight;
      normSq += weight * weight;
    }
    if (normSq <= 0.0 || !Number.isFinite(normSq)) {
      return Object.create(null);
    }
    const invNorm = 1.0 / Math.sqrt(normSq);
    for (let j = 0; j < terms.length; j += 1) {
      const term = terms[j];
      vec[term] *= invNorm;
    }
    return vec;
  }

  // High-frequency generic / polysemous words (EN + DE) that must not bridge two unrelated videos alone.
  const AMBIGUOUS_SINGLE_TERMS = new Set(
    (
      "actually against almost always amazing another answer anyone around awesome backfire because " +
      "before behind better between biggest building business change classic closer company country " +
      "culture different digital edition electric energy engine episode everyone everything exposed " +
      "family finally flight friend friends future garage history however inside instead machine " +
      "market master modern moment moments mystery nation nature nothing outside people person " +
      "planet problem problems project question really reality reason record records report review " +
      "rocket season secret series service simple society someone something sound sounds special " +
      "stories studio system together truth ultimate universe update version visual without " +
      "bericht besser dritte einfach erste folge geheim geschichte größte größer kleine kleinste " +
      "leben letzte machen menschen musik neueste problem projekt richtig schlecht schnell spiel " +
      "stark studio system wichtig wirklich zweite"
    ).split(" ")
  );

  function extractBigrams(text) {
    const tokens = tokenizeText(text);
    const out = new Set();
    for (let i = 0; i < tokens.length - 1; i += 1) {
      out.add(tokens[i] + " " + tokens[i + 1]);
    }
    return out;
  }

  function buildDocPhraseInfo(title, description) {
    const titleStr = typeof title === "string" ? title : "";
    const descStr =
      typeof description === "string" && description.trim().length > 0
        ? sliceCodePoints(description, DESCRIPTION_CHAR_LIMIT)
        : "";
    const titleTokens = tokenizeText(titleStr);
    const titleTerms = new Set(titleTokens);
    const bigrams = new Set();
    for (let i = 0; i < titleTokens.length - 1; i += 1) {
      bigrams.add(titleTokens[i] + " " + titleTokens[i + 1]);
    }
    if (descStr) {
      const descTokens = tokenizeText(descStr);
      for (let i = 0; i < descTokens.length - 1; i += 1) {
        bigrams.add(descTokens[i] + " " + descTokens[i + 1]);
      }
    }
    return { titleTerms, bigrams };
  }

  class TfidfTopicIndex {
    constructor(docCount, idf, vectors, df, docTexts) {
      this.docCount = docCount || 0;
      this.idf = idf || Object.create(null);
      this.vectors = vectors || Object.create(null);
      this.df = df || Object.create(null);
      this._docTexts = docTexts || Object.create(null);
      this._phraseCache = Object.create(null);
    }

    static fit(documents) {
      const docCounts = Object.create(null);
      const docTexts = Object.create(null);
      const docIds = [];

      if (documents && typeof documents[Symbol.iterator] === "function") {
        for (const item of documents) {
          const entry = parseDocumentEntry(item);
          if (!entry) {
            continue;
          }
          if (!Object.prototype.hasOwnProperty.call(docCounts, entry.docId)) {
            docIds.push(entry.docId);
          }
          docCounts[entry.docId] = buildTermCounts(entry.title, entry.description);
          docTexts[entry.docId] = [entry.title || "", entry.description || ""];
        }
      }

      const nDocs = docIds.length;
      if (nDocs === 0) {
        return new TfidfTopicIndex(0, Object.create(null), Object.create(null), Object.create(null), Object.create(null));
      }

      const df = Object.create(null);
      for (let i = 0; i < nDocs; i += 1) {
        const terms = Object.keys(docCounts[docIds[i]]);
        for (let j = 0; j < terms.length; j += 1) {
          const term = terms[j];
          df[term] = (df[term] || 0) + 1;
        }
      }

      const idf = Object.create(null);
      const numerator = nDocs + 1.0;
      const dfTerms = Object.keys(df);
      for (let i = 0; i < dfTerms.length; i += 1) {
        const term = dfTerms[i];
        idf[term] = Math.log(numerator / (df[term] + 1.0)) + 1.0;
      }

      const vectors = Object.create(null);
      for (let i = 0; i < nDocs; i += 1) {
        const docId = docIds[i];
        vectors[docId] = buildNormalizedVector(docCounts[docId], idf);
      }

      return new TfidfTopicIndex(nDocs, idf, vectors, df, docTexts);
    }

    vectorFor(docId) {
      const key = String(docId);
      if (Object.prototype.hasOwnProperty.call(this.vectors, key)) {
        return this.vectors[key];
      }
      return Object.create(null);
    }

    phraseInfoFor(docId) {
      const key = String(docId);
      if (Object.prototype.hasOwnProperty.call(this._phraseCache, key)) {
        return this._phraseCache[key];
      }
      const raw = Object.prototype.hasOwnProperty.call(this._docTexts, key)
        ? this._docTexts[key]
        : ["", ""];
      const info = buildDocPhraseInfo(raw[0], raw[1]);
      this._phraseCache[key] = info;
      return info;
    }

    similarity(docIdA, docIdB) {
      return cosineSimilarity(this.vectorFor(docIdA), this.vectorFor(docIdB), {
        normalized: true,
      });
    }

    relatedSimilarity(docIdA, docIdB) {
      const vecA = this.vectorFor(docIdA);
      const vecB = this.vectorFor(docIdB);
      const keysA = Object.keys(vecA);
      const keysB = Object.keys(vecB);
      if (keysA.length === 0 || keysB.length === 0) return 0.0;
      const iterateA = keysA.length <= keysB.length;
      const smallKeys = iterateA ? keysA : keysB;
      const smallVec = iterateA ? vecA : vecB;
      const largeVec = iterateA ? vecB : vecA;
      let dot = 0.0;
      let sharedCount = 0;
      let loneTerm = null;
      for (let i = 0; i < smallKeys.length; i += 1) {
        const term = smallKeys[i];
        if (Object.prototype.hasOwnProperty.call(largeVec, term)) {
          const aVal = smallVec[term];
          const bVal = largeVec[term];
          if (typeof aVal === "number" && typeof bVal === "number" && aVal > 0 && bVal > 0) {
            dot += aVal * bVal;
            sharedCount += 1;
            loneTerm = term;
          }
        }
      }
      if (sharedCount === 0 || !Number.isFinite(dot) || dot <= 0.0) return 0.0;
      const unigramSim = dot >= 1.0 ? 1.0 : dot;
      const infoA = this.phraseInfoFor(docIdA);
      const infoB = this.phraseInfoFor(docIdB);
      if (sharedCount === 1) {
        if (!loneTerm || loneTerm.length < 6 || AMBIGUOUS_SINGLE_TERMS.has(loneTerm)) return 0.0;
        if (!infoA.titleTerms.has(loneTerm) || !infoB.titleTerms.has(loneTerm)) return 0.0;
        if (this.docCount >= 10) {
          const termDf = this.df[loneTerm] || 0;
          if (termDf > Math.max(3, Math.floor(this.docCount * 0.04))) return 0.0;
        }
        return unigramSim >= 0.1 ? unigramSim : 0.0;
      }
      let sharedBigrams = 0;
      const smallBg = infoA.bigrams.size <= infoB.bigrams.size ? infoA.bigrams : infoB.bigrams;
      const largeBg = infoA.bigrams.size <= infoB.bigrams.size ? infoB.bigrams : infoA.bigrams;
      for (const bg of smallBg) {
        if (largeBg.has(bg)) sharedBigrams += 1;
      }
      if (sharedBigrams === 0 && unigramSim < 0.1) return 0.0;
      const boost = sharedBigrams > 0 ? Math.min(0.3, sharedBigrams * 0.14) : 0.0;
      return Math.min(1.0, unigramSim + boost);
    }

    topTerms(docId, opts) {
      return extractTopTerms(this.vectorFor(docId), opts);
    }
  }

  const exported = {
    DEFAULT_TOPIC_SIMILARITY_THRESHOLD,
    DEFAULT_MAX_TOPIC_TERMS,
    STOPWORDS,
    AMBIGUOUS_SINGLE_TERMS,
    tokenizeText,
    extractBigrams,
    buildTermCounts,
    cosineSimilarity,
    extractTopTerms,
    TfidfTopicIndex,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  if (root && typeof root === "object") {
    root.YtDebloatEngineTopics = exported;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
