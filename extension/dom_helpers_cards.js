"use strict";

if (typeof globalThis.YtDebloatDomain === "undefined" && typeof require === "function") {
  globalThis.YtDebloatDomain = require("./domain_shared.js");
}
if (typeof globalThis.YtDebloatHelpersCore === "undefined" && typeof require === "function") {
  globalThis.YtDebloatHelpersCore = require("./dom_helpers_core.js");
}

(function initYtDebloatHelpersCards(root) {
  const Domain = root.YtDebloatDomain;

  function createCardHelpers(deps) {
    const {
      sanitizeVideoId,
      buildSafeWatchUrl,
      sanitizeThumbnailUrl,
      formatBucketLabel,
      formatBucketClass,
      normalizeBucket,
      normalizeFilterKey,
      formatDuration,
      formatPublishedDate,
      formatViewCount,
      formatSeedContext,
      createEl,
      createPlaceholderThumbSvg,
    } = deps;
    const {
      hasSplitDecay,
      normalizeChannelWeight,
      isDefaultChannelWeight,
      formatWeightPercent,
      computeNextWeightStep,
      applyWeightToCard,
      computeWeightStepperState,
      describeDecayRow,
      formatPublishedAge,
    } = Domain;

    function formatTopicTerms(why) {
      if (!why || !Array.isArray(why.topic_terms)) {
        return [];
      }
      return why.topic_terms
        .filter((term) => typeof term === "string" && term.trim())
        .map((term) => term.trim())
        .slice(0, 4);
    }

    function setButtonDisabledState(btn, isDisabled) {
      if (!btn) {
        return;
      }
      const disabled = Boolean(isDisabled);
      btn.disabled = disabled;
      if (disabled) {
        btn.setAttribute("disabled", "");
      } else if (typeof btn.removeAttribute === "function") {
        btn.removeAttribute("disabled");
      }
    }

    function attachTooltipHandlers(el, opts) {
      if (typeof opts.onTooltipShow === "function") {
        el.addEventListener("mouseenter", () => opts.onTooltipShow(el));
        el.addEventListener("focus", () => opts.onTooltipShow(el));
      }
      if (typeof opts.onTooltipHide === "function") {
        el.addEventListener("mouseleave", () => opts.onTooltipHide());
        el.addEventListener("blur", () => opts.onTooltipHide());
      }
    }

    function syncWeightStepperElement(stepperEl, weight, channelId, channelName, isPending) {
      if (!stepperEl) {
        return;
      }
      const stepperState = computeWeightStepperState(weight, channelId, channelName, isPending);

      if (stepperEl.classList) {
        if (stepperState.isDown) stepperEl.classList.add("is-down");
        else stepperEl.classList.remove("is-down");
        if (stepperState.isUp) stepperEl.classList.add("is-up");
        else stepperEl.classList.remove("is-up");
        if (!stepperState.hasChannel) stepperEl.classList.add("is-disabled");
        else stepperEl.classList.remove("is-disabled");
      }
      stepperEl.setAttribute("data-weight", String(stepperState.weight));

      const q = (sel) => (typeof stepperEl.querySelector === "function" ? stepperEl.querySelector(sel) : null);
      const lessBtn = q(".ytd-weight-less");
      const moreBtn = q(".ytd-weight-more");
      const readout = q(".ytd-weight-readout");

      if (readout) {
        readout.textContent = stepperState.readoutText;
        if (readout.classList) {
          if (stepperState.readoutHidden) readout.classList.add("is-hidden");
          else readout.classList.remove("is-hidden");
        }
      }

      if (lessBtn) {
        setButtonDisabledState(lessBtn, stepperState.lessDisabled);
        lessBtn.setAttribute("data-tooltip", stepperState.lessTooltip);
        lessBtn.setAttribute("aria-label", stepperState.lessTooltip);
      }

      if (moreBtn) {
        setButtonDisabledState(moreBtn, stepperState.moreDisabled);
        moreBtn.setAttribute("data-tooltip", stepperState.moreTooltip);
        moreBtn.setAttribute("aria-label", stepperState.moreTooltip);
      }
    }

    function buildWeightStepper(doc, card, options) {
      const opts = options || {};
      const layout = opts.layout === "watch" ? "watch" : "home";
      const channelId = typeof opts.channelId === "string" ? opts.channelId.trim() : "";
      const channelName = opts.channelName || channelId || "Unknown channel";
      const weight = normalizeChannelWeight(card && card.why && card.why.channel_weight);
      const isPending = Boolean(opts.isPending);

      const stepper = createEl(doc, "div", {
        className:
          layout === "watch"
            ? "ytd-weight-stepper ytd-weight-stepper-watch"
            : "ytd-weight-stepper",
        "data-channel-id": channelId,
        "data-channel-label": channelName,
        role: "group",
        "aria-label": `Channel frequency for ${channelName}`,
      });

      const lessBtn = createEl(
        doc,
        "button",
        {
          type: "button",
          className: "ytd-weight-btn ytd-weight-less",
          "data-action": "weight-less",
          "data-weight-dir": "less",
        },
        "\u2212"
      );

      const readout = createEl(doc, "span", {
        className: "ytd-weight-readout is-hidden",
        "aria-live": "polite",
      });

      const moreBtn = createEl(
        doc,
        "button",
        {
          type: "button",
          className: "ytd-weight-btn ytd-weight-more",
          "data-action": "weight-more",
          "data-weight-dir": "more",
        },
        "+"
      );

      const wireStepBtn = (btn, dir) => {
        if (typeof opts.onWeightStep === "function") {
          btn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (typeof opts.onTooltipHide === "function") {
              opts.onTooltipHide();
            }
            opts.onWeightStep(card, dir, opts.article || null);
          });
        }
        attachTooltipHandlers(btn, opts);
      };

      wireStepBtn(lessBtn, "less");
      wireStepBtn(moreBtn, "more");

      stepper.appendChild(lessBtn);
      stepper.appendChild(readout);
      stepper.appendChild(moreBtn);
      syncWeightStepperElement(stepper, weight, channelId, channelName, isPending);
      return stepper;
    }

    function buildSplitDecayRow(doc, why) {
      const desc = describeDecayRow(why);
      if (!desc.hasCustomWeight) {
        return null;
      }
      const rowEl = createEl(doc, "p", { className: "ytd-why-meta ytd-why-decay-row" });
      rowEl.appendChild(createEl(doc, "span", null, "Channel Weight "));
      rowEl.appendChild(
        createEl(
          doc,
          "span",
          {
            className:
              desc.weightDirection === "down" ? "ytd-why-weight-down" : "ytd-why-weight-up",
          },
          desc.weightText
        )
      );
      return rowEl;
    }

    function buildWhyPopoverContent(doc, card, onClose) {
      const fragment = doc.createDocumentFragment();
      const why = (card && card.why) || {};
      const bucketLabel = formatBucketLabel(why.bucket);
      const bucketClass = formatBucketClass(why.bucket);

      const header = createEl(doc, "div", { className: "ytd-why-header" });
      header.appendChild(
        createEl(doc, "span", { className: `ytd-badge ${bucketClass}` }, bucketLabel)
      );

      const closeBtn = createEl(
        doc,
        "button",
        {
          type: "button",
          className: "ytd-why-close",
          "aria-label": "Close explanation",
        },
        "\u00d7"
      );
      if (typeof onClose === "function") {
        closeBtn.addEventListener("click", onClose);
      }
      header.appendChild(closeBtn);
      fragment.appendChild(header);

      const leadText =
        (typeof why.explanation === "string" && why.explanation.trim()) ||
        (typeof why.reason === "string" && why.reason.trim()) ||
        "Selected by your anti-bubble mix rules.";
      fragment.appendChild(createEl(doc, "p", { className: "ytd-why-reason" }, leadText));

      const seedText = formatSeedContext(why);
      if (seedText) {
        fragment.appendChild(createEl(doc, "p", { className: "ytd-why-seed" }, seedText));
      }

      const topicTerms = formatTopicTerms(why);
      if (topicTerms.length > 0) {
        const topicsRow = createEl(doc, "div", {
          className: "ytd-why-topics",
          "aria-label": "Video topics",
        });
        topicsRow.appendChild(createEl(doc, "span", { className: "ytd-why-topics-label" }, "Topics:"));
        for (const term of topicTerms) {
          topicsRow.appendChild(createEl(doc, "span", { className: "ytd-why-topic-tag" }, term));
        }
        fragment.appendChild(topicsRow);
      }

      const weightRow = buildSplitDecayRow(doc, why);
      if (weightRow) {
        fragment.appendChild(weightRow);
      }
      return fragment;
    }

    function buildThumbnailBadge(doc, card, meta, opts) {
      if (opts.neutral) {
        const neutralLabel =
          (typeof opts.neutralLabel === "string" && opts.neutralLabel.trim()) ||
          (card && typeof card.category_label === "string" && card.category_label.trim()) ||
          "Explore";
        return createEl(
          doc,
          "span",
          { className: "ytd-badge ytd-thumb-badge badge-neutral" },
          neutralLabel
        );
      }

      const { normalizedBucket, bucketLabel, bucketClass, isFilterActive } = meta;
      const badgeBtn = createEl(
        doc,
        "button",
        {
          type: "button",
          className: isFilterActive
            ? `ytd-badge ytd-thumb-badge ${bucketClass} is-active`
            : `ytd-badge ytd-thumb-badge ${bucketClass}`,
          "data-bucket": normalizedBucket,
          "aria-pressed": isFilterActive ? "true" : "false",
          "aria-label": isFilterActive
            ? `Showing ${bucketLabel} videos. Click to show all videos`
            : `Filter feed by ${bucketLabel}`,
          "data-tooltip": isFilterActive
            ? `Showing ${bucketLabel} \u2014 click to show All`
            : `Click to filter by ${bucketLabel}`,
        },
        bucketLabel
      );
      if (typeof opts.onCategoryClick === "function") {
        badgeBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          opts.onCategoryClick(normalizedBucket, card, badgeBtn);
        });
      }
      attachTooltipHandlers(badgeBtn, opts);
      return badgeBtn;
    }

    function buildCardThumbnail(doc, card, meta, opts) {
      const { safeWatchUrl, safeThumbUrl, videoTitle, durationText } = meta;

      const thumbBox = createEl(doc, "div", { className: "ytd-thumb-box" });
      const thumbTag = safeWatchUrl ? "a" : "div";
      const thumbAttrs = { className: "ytd-thumb-wrap" };
      if (safeWatchUrl) {
        thumbAttrs.href = safeWatchUrl;
        thumbAttrs["aria-label"] = `Watch ${videoTitle}`;
      }
      const thumbWrap = createEl(doc, thumbTag, thumbAttrs);

      if (safeThumbUrl) {
        const img = createEl(doc, "img", {
          className: "ytd-thumb-img",
          src: safeThumbUrl,
          alt: videoTitle,
          loading: "lazy",
          decoding: "async",
          referrerpolicy: "no-referrer",
        });
        img.addEventListener("error", () => {
          if (img.parentNode === thumbWrap) {
            thumbWrap.replaceChild(createPlaceholderThumbSvg(doc), img);
          }
        });
        thumbWrap.appendChild(img);
      } else {
        thumbWrap.appendChild(createPlaceholderThumbSvg(doc));
      }

      if (durationText) {
        thumbWrap.appendChild(createEl(doc, "span", { className: "ytd-duration" }, durationText));
      }
      thumbBox.appendChild(thumbWrap);
      thumbBox.appendChild(buildThumbnailBadge(doc, card, meta, opts));
      return thumbBox;
    }

    function buildSeedToggleButton(doc, card, meta, opts) {
      const isSeeded = Boolean(card && card.is_seed);
      const seedTip = isSeeded
        ? "Pinned as Seed \u2014 click to remove"
        : "Add as Seed to steer your Seeds bucket";
      const seedBtn = createEl(
        doc,
        "button",
        {
          type: "button",
          className: isSeeded ? "ytd-seed-btn is-seeded" : "ytd-seed-btn",
          "data-action": "seed",
          "aria-pressed": isSeeded ? "true" : "false",
          "aria-label": isSeeded
            ? `Remove ${meta.videoTitle} from Seeds`
            : `Add ${meta.videoTitle} as a Seed`,
          "data-tooltip": seedTip,
        },
        isSeeded ? "Seeded" : "+ Seed"
      );
      seedBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        opts.onSeedToggle(card, seedBtn);
      });
      attachTooltipHandlers(seedBtn, opts);
      return seedBtn;
    }

    function buildWhyButton(doc, card, meta, opts) {
      const whyBtn = createEl(
        doc,
        "button",
        {
          type: "button",
          className: "ytd-why-btn",
          "aria-expanded": "false",
          "aria-haspopup": "dialog",
          "aria-label": `Why ${meta.videoTitle} is recommended`,
        },
        "Why?"
      );
      if (typeof opts.onWhy === "function") {
        whyBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          opts.onWhy(card, whyBtn);
        });
      }
      return whyBtn;
    }

    function appendListViewDetails(doc, body, card, opts) {
      const rawDesc = card && typeof card.description === "string" ? card.description.trim() : "";
      if (rawDesc) {
        body.appendChild(createEl(doc, "p", { className: "ytd-list-desc" }, rawDesc));
      }
      if (!opts.neutral) {
        const why = (card && card.why) || {};
        const summary =
          (typeof why.explanation === "string" && why.explanation.trim()) ||
          (typeof why.reason === "string" && why.reason.trim()) ||
          "";
        if (summary) {
          body.appendChild(createEl(doc, "p", { className: "ytd-list-why" }, summary));
        }
      }
    }

    function buildCardBody(doc, card, meta, weightStepper, opts) {
      const { layout, safeWatchUrl, videoTitle, channelName } = meta;
      const body = createEl(doc, "div", { className: "ytd-card-body" });
      const titleTag = safeWatchUrl ? "a" : "span";
      const titleAttrs = { className: "ytd-card-title" };
      if (safeWatchUrl) {
        titleAttrs.href = safeWatchUrl;
      }
      body.appendChild(createEl(doc, titleTag, titleAttrs, videoTitle));
      body.appendChild(createEl(doc, "span", { className: "ytd-channel-name" }, channelName));

      const metaRow = createEl(doc, "div", { className: "ytd-card-meta" });
      const ageText =
        typeof formatPublishedAge === "function"
          ? formatPublishedAge(card && card.published_at)
          : "";
      const exactDate =
        opts.viewMode === "list" && typeof formatPublishedDate === "function"
          ? formatPublishedDate(card && card.published_at)
          : "";
      const viewsText =
        opts.viewMode === "list" && typeof formatViewCount === "function"
          ? formatViewCount(card && card.view_count)
          : "";
      const fullAgeText = [ageText, exactDate, viewsText].filter(Boolean).join(" \u00b7 ");
      metaRow.appendChild(
        createEl(doc, "span", { className: "ytd-published-age" }, fullAgeText || "\u00a0")
      );
      if (layout === "home" && !opts.neutral) {
        metaRow.appendChild(weightStepper);
      }
      if (!opts.neutral && meta.safeVideoId && typeof opts.onSeedToggle === "function") {
        metaRow.appendChild(buildSeedToggleButton(doc, card, meta, opts));
      }
      if (!opts.neutral) {
        metaRow.appendChild(buildWhyButton(doc, card, meta, opts));
      }
      body.appendChild(metaRow);
      if (opts.viewMode === "list" && layout === "home") {
        appendListViewDetails(doc, body, card, opts);
      }
      return body;
    }

    function buildCardActionButton(doc, config, opts) {
      const btn = createEl(
        doc,
        "button",
        {
          type: "button",
          className: config.className || "ytd-action-btn",
          "data-action": config.action,
          disabled: Boolean(config.disabled),
          "aria-label": config.ariaLabel,
          "data-tooltip": config.tooltip,
        },
        config.label
      );
      if (config.hasTooltips) {
        attachTooltipHandlers(btn, opts);
      }
      if (!config.disabled && typeof config.onClick === "function") {
        btn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          config.onClick();
        });
      }
      return btn;
    }

    function buildCardActions(doc, card, article, meta, weightStepper, opts) {
      const { layout, safeVideoId, videoTitle, channelId, channelName } = meta;
      const actions = createEl(doc, "div", { className: "ytd-card-actions" });
      const hasTooltips =
        typeof opts.onTooltipShow === "function" && typeof opts.onTooltipHide === "function";
      const actionDefs = [
        {
          action: "ignore",
          label: "Hide",
          disabled: !safeVideoId,
          ariaLabel: `Hide ${videoTitle} and don't learn from it`,
          tooltip: "Hide this video from your feed without affecting future picks",
          onClick: typeof opts.onIgnore === "function" ? () => opts.onIgnore(card, article) : null,
        },
        {
          action: "snooze",
          label: "Snooze 30d",
          disabled: !channelId,
          ariaLabel: `Snooze ${channelName} for 30 days`,
          tooltip: "Pause this channel from your feed for 30 days",
          onClick: typeof opts.onSnooze === "function" ? () => opts.onSnooze(card, article) : null,
        },
        {
          action: "block",
          className: "ytd-action-btn is-danger",
          label: "Block",
          disabled: !channelId,
          ariaLabel: `Block channel ${channelName}`,
          tooltip: "Permanently block this channel from your feed",
          onClick: typeof opts.onBlock === "function" ? () => opts.onBlock(card, article) : null,
        },
      ];

      if (layout === "watch") {
        actions.appendChild(weightStepper);
      }
      for (const def of actionDefs) {
        actions.appendChild(buildCardActionButton(doc, { ...def, hasTooltips }, opts));
      }
      return actions;
    }

    function extractCardMeta(card, opts) {
      const layout = opts.layout === "watch" ? "watch" : "home";
      const isNeutral = Boolean(opts.neutral);
      const safeVideoId = sanitizeVideoId(card && card.video_id);
      const safeWatchUrl = buildSafeWatchUrl(safeVideoId, isNeutral ? { neutral: true } : undefined);
      const safeThumbUrl = sanitizeThumbnailUrl(card && card.thumbnail_url);
      const rawCardTitle = card ? card["title"] : null;
      const videoTitle =
        typeof rawCardTitle === "string" && rawCardTitle.trim()
          ? rawCardTitle.trim()
          : safeVideoId || "Untitled video";
      const channelName =
        card && typeof card.channel_title === "string" && card.channel_title.trim()
          ? card.channel_title.trim()
          : (card && typeof card.channel_id === "string" && card.channel_id.trim()) ||
            "Unknown channel";
      const channelId =
        card && typeof card.channel_id === "string" && card.channel_id.trim()
          ? card.channel_id.trim()
          : "";
      const bucket = card && card.why ? card.why.bucket : "";
      const normalizedBucket = normalizeBucket(bucket);
      return {
        layout,
        safeVideoId,
        safeWatchUrl,
        safeThumbUrl,
        videoTitle,
        channelName,
        channelId,
        normalizedBucket,
        bucketLabel: formatBucketLabel(bucket),
        bucketClass: formatBucketClass(bucket),
        isFilterActive: normalizeFilterKey(opts.activeFilter) === normalizedBucket,
        durationText: formatDuration(card && card.duration_seconds),
      };
    }

    function assembleListCardLayout(doc, article, thumb, body, actions, card, isNeutral) {
      article.appendChild(thumb);
      const rightCol = createEl(doc, "div", { className: "ytd-card-list-right" });
      rightCol.appendChild(body);
      if (!isNeutral) {
        const footer = createEl(doc, "div", { className: "ytd-list-footer" });
        const terms = formatTopicTerms(card && card.why).slice(0, 4);
        const tags = createEl(doc, "div", { className: "ytd-list-topics" });
        for (const t of terms) {
          tags.appendChild(createEl(doc, "span", { className: "ytd-why-topic-tag" }, t));
        }
        footer.appendChild(tags);
        footer.appendChild(actions);
        rightCol.appendChild(footer);
      }
      article.appendChild(rightCol);
      return article;
    }

    function buildVideoCard(doc, card, options) {
      const opts = options || {};
      const isNeutral = Boolean(opts.neutral);
      const meta = extractCardMeta(card, opts);
      const { layout, safeVideoId, channelId, channelName, normalizedBucket } = meta;
      const isListHome = layout === "home" && opts.viewMode === "list";
      const baseCardClass =
        layout === "watch"
          ? "ytd-card ytd-card-watch"
          : isListHome
            ? "ytd-card ytd-card-home ytd-card-list"
            : "ytd-card ytd-card-home";
      const article = createEl(doc, "article", {
        className: isNeutral ? `${baseCardClass} ytd-card-neutral` : baseCardClass,
        "data-video-id": safeVideoId || "",
        "data-channel-id": channelId,
        "data-bucket": isNeutral ? "explore" : normalizedBucket,
        "data-neutral": isNeutral ? "true" : null,
      });

      const pendingSet = opts.pendingWeightChannels;
      const weightStepper = isNeutral
        ? null
        : buildWeightStepper(doc, card, {
            layout,
            channelId,
            channelName,
            article,
            isPending: Boolean(pendingSet && channelId && pendingSet.has(channelId)),
            onWeightStep: opts.onWeightStep,
            onTooltipShow: opts.onTooltipShow,
            onTooltipHide: opts.onTooltipHide,
          });

      const thumb = buildCardThumbnail(doc, card, meta, opts);
      const body = buildCardBody(doc, card, meta, weightStepper, opts);
      const actions = isNeutral
        ? null
        : buildCardActions(doc, card, article, meta, weightStepper, opts);
      if (isListHome) {
        return assembleListCardLayout(doc, article, thumb, body, actions, card, isNeutral);
      }
      const mainRow = createEl(doc, "div", {
        className: layout === "watch" ? "ytd-card-top-watch" : "ytd-card-top-home",
      });
      mainRow.appendChild(thumb);
      mainRow.appendChild(body);
      article.appendChild(mainRow);
      if (actions) article.appendChild(actions);
      return article;
    }

    return {
      formatTopicTerms,
      hasSplitDecay,
      normalizeChannelWeight,
      isDefaultChannelWeight,
      formatWeightPercent,
      computeNextWeightStep,
      applyWeightToCard,
      setButtonDisabledState,
      syncWeightStepperElement,
      buildWeightStepper,
      buildSplitDecayRow,
      buildWhyPopoverContent,
      buildCardThumbnail,
      buildCardBody,
      buildCardActions,
      buildVideoCard,
    };
  }

  const exported = { createCardHelpers };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.YtDebloatHelpersCards = exported;
})(typeof globalThis !== "undefined" ? globalThis : this);
