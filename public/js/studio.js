async function startApp() {
    // 전체본은 선택 여부와 무관하게, 미리 등록한 ZIP을 직접 내려받습니다.
    const fullDownloadLink = document.querySelector("#download-full");
    fullDownloadLink?.addEventListener("click", async event => {
      event.preventDefault();
      if (fullDownloadLink.getAttribute("aria-disabled") === "true") return;
      const downloadStatus = document.querySelector("#status");
      fullDownloadLink.setAttribute("aria-disabled", "true");
      downloadStatus.textContent = "";
      try {
        const response = await fetch(fullDownloadLink.href, { method: "HEAD", cache: "no-store" });
        if (!response.ok) {
          throw new Error(response.status === 404
            ? "전체본 파일을 준비 중입니다. 잠시 후 다시 이용해 주세요."
            : "전체본 다운로드에 실패했습니다. 잠시 후 다시 시도해 주세요.");
        }
        // 대용량 ZIP을 메모리에 담지 않고 브라우저 다운로드로 전달합니다.
        window.location.assign(fullDownloadLink.href);
      } catch (error) {
        downloadStatus.textContent = error.message || "전체본 다운로드에 실패했습니다.";
      } finally {
        fullDownloadLink.removeAttribute("aria-disabled");
      }
    });
    const sourceCategories = window.CIS_CATEGORIES;
    let catalog;
    try {
      const response = await fetch("/api/catalog", { cache: "no-store" });
      if (!response.ok) throw new Error("주제 자료를 불러오지 못했습니다.");
      catalog = await response.json();
    } catch (error) {
      const status = document.querySelector("#status");
      if (status) status.textContent = error.message || "서버에 연결하지 못했습니다.";
      return;
    }
    const slides = Array.isArray(catalog.slides) ? catalog.slides : [];
    const availableTopicIds = new Set(catalog.availableTopicIds || []);
    const coverSlide = {
      id: "cis-cover-2027",
      title: "2027 인카금융서비스 CIS 표지",
      thumbnail: "/images/cis-cover-2027.jpg",
    };
    const menu =
      document.querySelector("#topic-menu");

    const status =
      document.querySelector("#status");

    const downloadButton =
      document.querySelector("#download");

    const clearButton =
      document.querySelector("#clear-selection");

    const finalCisTrack =
      document.querySelector("#final-cis-track");

    const finalCisCount =
      document.querySelector("#final-cis-count");

    const finalCisEmpty =
      document.querySelector("#final-cis-empty");

    const finalCisSummary =
      document.querySelector("#final-cis-summary");

    const slidePreviewModal =
      document.querySelector("#slide-preview-modal");

    const slidePreviewImage =
      document.querySelector("#slide-preview-image");

    const slidePreviewTitle =
      document.querySelector("#slide-preview-title");

    const slidePreviewClose =
      document.querySelector("#slide-preview-close");

    const slidePreviewPosition =
      document.querySelector("#slide-preview-position");

    const slidePreviewPrev =
      document.querySelector("#slide-preview-prev");

    const slidePreviewNext =
      document.querySelector("#slide-preview-next");

    let slidePreviewReturnFocus = null;
    let slidePreviewSlides = [];
    let slidePreviewIndex = 0;
    let slidePreviewIsFinal = false;

    if (
      !Array.isArray(sourceCategories) ||
      !Array.isArray(slides)
    ) {
      status.textContent =
        "주제 설정이나 서버 자료 목록을 불러오지 못했습니다.";

      return;
    }

    /* categories.js is the single source for topic names and order. */
    const categories = sourceCategories.map(category => ({
      ...category,
      children: category.children.map(topic => ({ ...topic })),
    }));

    function escapeHtml(value) {
      return String(value).replace(
        /[&<>"']/g,
        character => ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character]
      );
    }

    /*
     * 선택된 소주제 ID 목록
     *
     * 배열 순서가 최종 PPT 묶음 순서가 된다.
     */
    const initialTopicId = categories[0]?.children[0]?.id;
    const selectedTopicOrder = initialTopicId && availableTopicIds.has(initialTopicId) ? [initialTopicId] : [];
    const finalGroupOrder = [...selectedTopicOrder];
    let finalGroupPointerMoved = false;
    let finalRemoveIntentId = null;
    let finalRemovePointer = null;

    /*
     * 최초 진입 시 모바일(700px 이하)은 모두 접고, 그 외에는 01번만 펼친다.
     * 이후 화면 크기가 바뀌어도 사용자가 변경한 펼침 상태를 유지한다.
     * 접기/펼치기는 선택 상태에 영향을 주지 않는다.
     */
    const expandedCategoryIds = new Set(
      categories[0] ? [categories[0].id] : []
    );

    /*
     * 현재 미리보기로 펼쳐진 소주제
     */
    let previewTopicId = categories[0]?.children[0]?.id || null;
    let initialPreviewOnly = selectedTopicOrder.length === 0;

    let isDownloading = false;
    const loadingDialog = document.querySelector("#download-loading");
    const loadingDescription = document.querySelector("#download-loading-description");
    const loadingMessages = [
      "선택한 슬라이드를 연결하고 있어요.",
      "ZIP에 최종 CIS와 폰트가 함께 담겨요.",
      "폰트를 설치한 뒤 PPT를 열어 주세요.",
    ];
    let loadingMessageTimer = null;
    function showDownloadLoading() {
      if (!loadingDialog || loadingDialog.open) return;
      // 재다운로드할 때 첫 문구부터 시작하고 타이머 중복을 방지합니다.
      clearInterval(loadingMessageTimer);
      let messageIndex = 0;
      loadingDescription.textContent = loadingMessages[messageIndex];
      loadingDialog.showModal();
      loadingMessageTimer = setInterval(() => {
        messageIndex = (messageIndex + 1) % loadingMessages.length;
        loadingDescription.textContent = loadingMessages[messageIndex];
      }, 4000);
    }
    function hideDownloadLoading() {
      clearInterval(loadingMessageTimer);
      loadingMessageTimer = null;
      if (loadingDialog?.open) loadingDialog.close();
    }
    loadingDialog?.addEventListener("cancel", event => event.preventDefault());

    /*
     * 소주제 ID로 소주제 정보를 찾기 위한 목록
     */
    const topicById = new Map();

    categories.forEach(category => {
      category.children.forEach(topic => {
        topicById.set(topic.id, {
          ...topic,
          parentName: category.name,
        });
      });
    });

    /*
     * 특정 소주제에 연결된 전체 슬라이드 반환
     */
    function getTopicSlides(topicId) {
      return slides.filter(slide =>
        slide.topicIds.includes(topicId)
      );
    }

    /*
     * 현재 선택된 소주제인지 확인
     */
    function isTopicSelected(topicId) {
      return selectedTopicOrder.includes(
        topicId
      );
    }

    /*
     * 선택한 소주제의 슬라이드를
     * 묶음 순서대로 펼친다.
     *
     * 임시 데이터에서 같은 PPT가 여러 소주제에
     * 연결된 경우 동일 슬라이드는 한 번만 포함한다.
     */
    function getSelectedSlides() {
      const usedSlideIds = new Set();
      const result = [];

      selectedTopicOrder.forEach(topicId => {
        getTopicSlides(topicId).forEach(slide => {
          if (usedSlideIds.has(slide.id)) {
            return;
          }

          usedSlideIds.add(slide.id);
          result.push(slide);
        });
      });

      return result;
    }

    /*
     * 카테고리 메뉴 생성
     */
    // Selection IDs are independent; a fresh selection always joins the end.
    let pendingTopicFeedback = null;
    function setTopicSelected(topicId, selected) {
      const index = selectedTopicOrder.indexOf(topicId);
      if (selected) {
        if (index >= 0) return;
        pendingTopicFeedback = { id: topicId, x: window.scrollX, y: window.scrollY };
        selectedTopicOrder.push(topicId);
        // 사용자가 직접 선택한 소주제만 기록합니다.
        window.gtag?.("event", "select_cis_topic", { topic_id: topicId });
        const previousGroupIndex = finalGroupOrder.indexOf(topicId);
        if (previousGroupIndex >= 0) finalGroupOrder.splice(previousGroupIndex, 1);
        finalGroupOrder.push(topicId);
      } else if (index >= 0) {
        if (pendingTopicFeedback?.id === topicId) pendingTopicFeedback = null;
        selectedTopicOrder.splice(index, 1);
      }
      setFinalRemoveIntent(null);
    }

    // Derived from the same allocated groups used by final preview and download.
    // No exclusion flags or ownership cache survive a selection change.
    function getTopicInclusion(topicId, groups) {
      const ownedCount = groups.find(group => group.id === topicId)?.slides.length || 0;
      const owners = isTopicSelected(topicId) ? groups
        .filter(group => group.id !== topicId)
        .map(group => ({ id: group.id, name: group.name,
          count: group.slides.filter(slide => slide.topicIds.includes(topicId)).length }))
        .filter(owner => owner.count > 0) : [];
      const sharedCount = owners.reduce((sum, owner) => sum + owner.count, 0);
      const name = topicById.get(topicId)?.name || topicId;
      const ownerNames = owners.map(owner => `“${owner.name}”(${owner.count}장)`).join(', ');
      const message = sharedCount === 0 ? '' : ownedCount === 0
        ? `선택된 “${name}”의 ${sharedCount}장은 모두 ${ownerNames} 그룹에 이미 포함되어 별도 카드는 만들지 않습니다. PPT에는 한 번만 포함됩니다.`
        : `“${name}”의 ${sharedCount}장은 ${ownerNames} 그룹에 이미 포함되어 있습니다. 최종본에는 나머지 ${ownedCount}장만 별도 카드로 표시합니다.`;
      return { ownedCount, sharedCount, owners, message };
    }
    function renderMenu(finalGroups = getSelectedFinalGroups()) {
      menu.innerHTML = categories
        .map((category, categoryIndex) => `
          <section
            class="topic-group ${
              expandedCategoryIds.has(category.id)
                ? "expanded"
                : ""
            }"
            data-category-id="${escapeHtml(category.id)}"
          >
            <div class="topic-row">
              <button
                type="button"
                class="main-topic-title"
                data-toggle-category-id="${escapeHtml(category.id)}"
                aria-expanded="${expandedCategoryIds.has(category.id)}"
                aria-label="${escapeHtml(category.name)} ${
                  expandedCategoryIds.has(category.id) ? "접기" : "펼치기"
                }"
              >
                <span class="main-topic-text"><span class="main-topic-number">${String(categoryIndex + 1).padStart(2, "0")}.</span><span class="main-topic-name">${escapeHtml(category.name)}</span></span>
                <span class="accordion-indicator" aria-hidden="true">${expandedCategoryIds.has(category.id) ? "− 접기" : "+ 펼쳐보기"}</span>
              </button>

              <div class="topic-options">
                ${category.children
                  .map(topic => {
                    const topicSlides =
                      getTopicSlides(topic.id);

                    const selected =
                      isTopicSelected(topic.id);
                    const initialActive = initialPreviewOnly && topic.id === previewTopicId;
                    const inclusion = getTopicInclusion(topic.id, finalGroups);

                    return `
                      <button
                        type="button"
                        class="topic-option ${
                          selected
                            ? "selected"
                            : ""
                        } ${
                          selected || initialActive
                            ? "previewing"
                            : ""
                        }"
                        data-topic-id="${escapeHtml(
                          topic.id
                        )}"
                        aria-pressed="${
                          selected
                        }"
                        ${inclusion.message ? `aria-describedby="topic-inclusion-${escapeHtml(topic.id)}" title="${escapeHtml(inclusion.message)}"` : ''}
                        ${availableTopicIds.has(topic.id) ? "" : "disabled"}
                      >
                        <span class="topic-option-label">${escapeHtml(topic.name)}<small>(${topicSlides.length}장)</small></span>

                        <span
                          class="mobile-select-button"
                          data-mobile-select-topic-id="${escapeHtml(
                            topic.id
                          )}"
                        >
                          ${selected ? "선택됨" : "+ 선택"}
                        </span>
                      </button>
                    `;
                  })
                  .join("")}
              </div>
            </div>

            <div
              class="category-preview"
              data-category-preview-id="${escapeHtml(category.id)}"
            ></div>
          </section>
        `)
        .join("");
    }

    /*
     * 선택한 소주제의 슬라이드 미리보기
     *
     * 슬라이드별 체크박스는 표시하지 않는다.
     */
    function renderPreview(finalGroups = getSelectedFinalGroups()) {
      categories.forEach(category => {
        const preview = menu.querySelector(
          `[data-category-preview-id="${CSS.escape(category.id)}"]`
        );

        if (!preview) {
          return;
        }

        // Reverse a display-only copy; allocation and PPT ordering stay unchanged.
        const selectedTopics = [...selectedTopicOrder].reverse()
          .filter(topicId =>
            category.children.some(topic => topic.id === topicId)
          )
          .map(topicId => topicById.get(topicId))
          .filter(Boolean);

        if (initialPreviewOnly && previewTopicId && category.children.some(topic => topic.id === previewTopicId)) {
          const topic = topicById.get(previewTopicId);
          if (topic) selectedTopics.push(topic);
        }

        if (selectedTopics.length === 0) {
          preview.innerHTML = `<p class="category-preview-empty">소주제를 선택하면 해당 슬라이드가 이곳에 표시됩니다.</p>`;
          return;
        }

        const inclusionNotes = selectedTopics.map(topic => ({ topic,
          inclusion: getTopicInclusion(topic.id, finalGroups) })).filter(item => item.inclusion.message);
        const notices = inclusionNotes.length ? `<div class="topic-inclusion-notices" role="status">
          ${inclusionNotes.map(({ topic, inclusion }) => `<p class="topic-inclusion-note"
            id="topic-inclusion-${escapeHtml(topic.id)}" data-topic-inclusion="${escapeHtml(topic.id)}"
            data-owned-count="${inclusion.ownedCount}" data-shared-count="${inclusion.sharedCount}">${escapeHtml(inclusion.message)}</p>`).join('')}
        </div>` : '';
        preview.innerHTML = notices + selectedTopics
          .map(topic => {
            const topicSlides = getTopicSlides(topic.id);

            return `
              <section class="category-preview-group${pendingTopicFeedback?.id === topic.id ? ' is-new-selection' : ''}" data-selected-topic-id="${escapeHtml(topic.id)}">
                <div class="category-preview-head">
                  <strong>${escapeHtml(topic.name)}</strong>
                  <span class="slide-click-hint">*각 슬라이드를 클릭하면 크게 볼 수 있습니다</span>
                </div>

                <div
                  class="category-preview-track"
                  tabindex="0"
                  role="region"
                  aria-label="${escapeHtml(topic.name)} 슬라이드 미리보기"
                >
                  ${topicSlides.length === 0 ? '<p class="category-preview-empty">주제별 PPT와 썸네일을 등록하면 미리보기가 표시됩니다.</p>' : topicSlides
                    .map(slide => `
                      <article class="category-slide-card">
                        <img
                          class="slide-preview-trigger"
                          src="${escapeHtml(slide.thumbnail)}"
                          alt="${escapeHtml(slide.title)}"
                          loading="lazy"
                          tabindex="0"
                          role="button"
                          aria-label="${escapeHtml(slide.title)} 크게 보기"
                          data-slide-preview-src="${escapeHtml(slide.thumbnail)}"
                          data-slide-preview-title="${escapeHtml(slide.title)}"
                          data-slide-preview-slide-id="${escapeHtml(slide.id)}"
                          data-slide-preview-topic-id="${escapeHtml(topic.id)}"
                        >
                        <span>${escapeHtml(slide.title)}</span>
                      </article>
                    `)
                    .join("")}
                </div>
              </section>
            `;
          })
          .join("");
      });
      if (pendingTopicFeedback) {
        const { id, x, y } = pendingTopicFeedback;
        const item = menu.querySelector(`[data-selected-topic-id="${CSS.escape(id)}"]`);
        // Only scroll an actual vertical list scroller, never scrollIntoView.
        for (let parent = item?.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
          if (parent.scrollHeight > parent.clientHeight && /^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)) {
            parent.scrollTop = 0;
            break;
          }
        }
        if (window.scrollX !== x || window.scrollY !== y) window.scrollTo({ left: x, top: y, behavior: 'instant' });
        pendingTopicFeedback = null;
      }
    }

    /* 선택 상태에 맞춰 다운로드 버튼을 갱신한다. */
    function renderSelection() {
      const selectedSlides = getSelectedSlides();
      downloadButton.disabled = isDownloading || selectedSlides.length === 0;
      clearButton.disabled = isDownloading || selectedSlides.length === 0;
    }

    /*
     * 실제 병합 결과와 동일한 순서로
     * 최종 CIS 전체 슬라이드를 표시한다.
     */
    // Each selected slide belongs to one real subtopic; shared slides stay unique.
    function getSelectedFinalGroups() {
      const groups = new Map();
      getSelectedSlides().forEach(slide => {
        const topicId = selectedTopicOrder.find(id => slide.topicIds.includes(id))
          || slide.topicIds.find(id => topicById.has(id))
          || slide.topicIds[0] || "unclassified";
        if (!groups.has(topicId)) {
          const topic = topicById.get(topicId)
            || sourceCategories.flatMap(category => category.children).find(item => item.id === topicId);
          groups.set(topicId, { id: topicId, name: topic?.name || "미분류", slides: [] });
        }
        groups.get(topicId).slides.push(slide);
      });
      const order = finalGroupOrder.filter(id => groups.has(id));
      for (const id of groups.keys()) if (!order.includes(id)) order.push(id);
      finalGroupOrder.splice(0, finalGroupOrder.length, ...order);
      return order.map(id => groups.get(id));
    }

    function getFinalOrderedSlides() {
      return [coverSlide, ...getSelectedFinalGroups().flatMap(group => group.slides)];
    }

    function renderFinalCisGroups(groups = getSelectedFinalGroups()) {
      setFinalRemoveIntent(null);
      const selectedSlideCount = groups.reduce((sum, group) => sum + group.slides.length, 0);
      const totalSlideCount = selectedSlideCount + 1;
      finalCisCount.textContent = String(totalSlideCount);
      finalCisEmpty.hidden = true;
      finalCisTrack.hidden = false;
      finalCisSummary.hidden = false;
      const coverCard = `
        <article class="final-cis-slide final-cover-card" aria-label="고정 표지 1장">
          <div class="final-group-stack">
            <div class="final-cis-slide-image final-cover-image">
              <img class="slide-preview-trigger" src="${coverSlide.thumbnail}"
                alt="${escapeHtml(coverSlide.title)}" draggable="false" tabindex="0" role="button"
                aria-label="2027 CIS 표지 크게 보기"
                data-slide-preview-src="${coverSlide.thumbnail}"
                data-slide-preview-title="${escapeHtml(coverSlide.title)}"
                data-slide-preview-slide-id="${coverSlide.id}"
                data-final-group-preview="cover">
              <span class="final-cover-badge">고정 표지</span>
            </div>
          </div>
          <div class="final-cis-slide-copy"><strong title="${escapeHtml(coverSlide.title)}">2027 CIS 표지</strong></div>
        </article>`;
      finalCisTrack.innerHTML = coverCard + groups.map((group, index) => {
        const slide = group.slides[0];
        return `
          <article class="final-cis-slide final-group-card${group.slides.length > 1 ? ' has-multiple' : ''}${group.slides.length > 2 ? ' has-many' : ''}"
            data-final-group-id="${escapeHtml(group.id)}" aria-label="${escapeHtml(group.name)} ${group.slides.length}장">
            <div class="final-group-stack">
              <div class="final-cis-slide-image">
                <img class="slide-preview-trigger" src="${escapeHtml(slide.thumbnail)}"
                  alt="${escapeHtml(slide.title)}" loading="lazy" draggable="false" tabindex="0" role="button"
                  aria-label="${escapeHtml(group.name)} 선택 슬라이드 크게 보기"
                  data-slide-preview-src="${escapeHtml(slide.thumbnail)}"
                  data-slide-preview-title="${escapeHtml(slide.title)}"
                  data-slide-preview-slide-id="${escapeHtml(slide.id)}"
                  data-final-group-preview="${escapeHtml(group.id)}">
                <button type="button" class="final-group-remove" data-final-remove="${escapeHtml(group.id)}"
                  aria-label="${escapeHtml(group.name)} 그룹 선택 해제" title="그룹 선택 해제" ${isDownloading ? 'disabled' : ''}></button>
              </div>
            </div>
            <div class="final-cis-slide-copy">
              <strong title="${escapeHtml(group.name)} (${group.slides.length}장)">${escapeHtml(group.name)} (${group.slides.length}장)</strong>
            </div>
            <div class="final-group-actions">
              <button type="button" class="final-group-move" data-final-move="left"
                aria-label="${escapeHtml(group.name)} 앞으로 이동" ${index === 0 || isDownloading ? 'disabled' : ''}>←</button>
              <button type="button" class="final-group-handle" data-final-drag
                aria-label="${escapeHtml(group.name)} 첫 슬라이드 보기. 드래그, 좌우 방향키 또는 Home, End 키로 순서 변경" aria-haspopup="dialog"
                title="클릭: 첫 슬라이드 보기 / 드래그 또는 방향키: 순서 변경" ${isDownloading ? 'disabled' : ''}>⠿ 이동</button>
              <button type="button" class="final-group-move" data-final-move="right"
                aria-label="${escapeHtml(group.name)} 뒤로 이동" ${index === groups.length - 1 || isDownloading ? 'disabled' : ''}>→</button>
            </div>
          </article>`;
      }).join("");
      finalCisSummary.textContent = `표지 1장 · 선택한 슬라이드 ${selectedSlideCount}장`;
    }

    function announceFinalGroup(message) {
      document.querySelector('#final-group-status').textContent = message;
    }

    function moveFinalGroup(id, targetIndex) {
      if (isDownloading) return;
      const groups = getSelectedFinalGroups();
      const fromIndex = finalGroupOrder.indexOf(id);
      if (fromIndex < 0 || targetIndex < 0 || targetIndex >= groups.length || fromIndex === targetIndex) return;
      finalGroupOrder.splice(fromIndex, 1);
      finalGroupOrder.splice(targetIndex, 0, id);
      renderFinalCisGroups();
      const handle = finalCisTrack.querySelector(`[data-final-group-id="${CSS.escape(id)}"] [data-final-drag]`);
      handle?.focus({ preventScroll: true });
      handle?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      announceFinalGroup(`${groups[fromIndex].name}, ${targetIndex + 1}번째로 이동했습니다.`);
    }

    /*
     * 전체 화면 갱신
     */
    function renderAll() {
      const finalGroups = getSelectedFinalGroups();
      renderMenu(finalGroups);
      renderPreview(finalGroups);
      renderSelection();
      renderFinalCisGroups(finalGroups);
      renderSearch();
    }

    function renderCurrentSlidePreview() {
      const slide = slidePreviewSlides[slidePreviewIndex];

      if (!slide) {
        return;
      }

      slidePreviewImage.src = slide.thumbnail;
      slidePreviewImage.alt = slide.title || "슬라이드 미리보기";
      slidePreviewTitle.textContent = slide.title || "슬라이드 미리보기";
      slidePreviewPosition.textContent =
        `${slidePreviewIndex + 1} / ${slidePreviewSlides.length}`;

      const hasMultipleSlides = slidePreviewSlides.length > 1;
      slidePreviewPrev.hidden = !hasMultipleSlides;
      slidePreviewNext.hidden = !hasMultipleSlides;
      slidePreviewPosition.hidden = !hasMultipleSlides;
      slidePreviewPrev.disabled = slidePreviewIsFinal && slidePreviewIndex === 0;
      slidePreviewNext.disabled = slidePreviewIsFinal && slidePreviewIndex === slidePreviewSlides.length - 1;
    }

    function moveSlidePreview(direction) {
      if (slidePreviewSlides.length <= 1) {
        return;
      }

      const nextIndex = slidePreviewIndex + direction;
      if (slidePreviewIsFinal && (nextIndex < 0 || nextIndex >= slidePreviewSlides.length)) return;
      slidePreviewIndex = (nextIndex + slidePreviewSlides.length) % slidePreviewSlides.length;

      renderCurrentSlidePreview();
    }

    function openSlidePreview(trigger, returnFocus = trigger) {
      const imageSource = trigger.dataset.slidePreviewSrc;
      const imageTitle = trigger.dataset.slidePreviewTitle || "슬라이드 미리보기";
      const slideId = trigger.dataset.slidePreviewSlideId;
      const topicId = trigger.dataset.slidePreviewTopicId;

      if (!imageSource) {
        return;
      }

      slidePreviewReturnFocus = returnFocus;
      slidePreviewIsFinal = Boolean(trigger.dataset.finalGroupPreview);
      slidePreviewSlides = slidePreviewIsFinal
        ? getFinalOrderedSlides()
        : (topicId ? getTopicSlides(topicId) : []);

      if (slidePreviewSlides.length === 0) {
        slidePreviewSlides = [{
          id: slideId || "preview-slide",
          thumbnail: imageSource,
          title: imageTitle,
        }];
      }

      const requestedIndex = slidePreviewSlides.findIndex(
        slide => slide.id === slideId
      );

      slidePreviewIndex = requestedIndex >= 0 ? requestedIndex : 0;
      renderCurrentSlidePreview();
      slidePreviewModal.hidden = false;
      document.body.classList.add("slide-preview-open");
      slidePreviewClose.focus();
    }

    function closeSlidePreview() {
      if (slidePreviewModal.hidden) {
        return;
      }

      slidePreviewModal.hidden = true;
      slidePreviewImage.src = "";
      slidePreviewImage.alt = "";
      slidePreviewSlides = [];
      slidePreviewIndex = 0;
      slidePreviewIsFinal = false;
      document.body.classList.remove("slide-preview-open");

      if (slidePreviewReturnFocus?.isConnected) {
        slidePreviewReturnFocus.focus();
      }

      slidePreviewReturnFocus = null;
    }

    document.addEventListener("click", event => {
      const trigger = event.target.closest("[data-slide-preview-src]");

      if (trigger) {
        event.preventDefault();
        event.stopPropagation();
        openSlidePreview(trigger);
        return;
      }

      if (event.target === slidePreviewModal) {
        closeSlidePreview();
      }
    }, true);

    document.addEventListener("keydown", event => {
      if (
        (event.key === "Enter" || event.key === " ") &&
        event.target.matches("[data-slide-preview-src]")
      ) {
        event.preventDefault();
        openSlidePreview(event.target);
        return;
      }

      if (event.key === "Escape" && !slidePreviewModal.hidden) {
        closeSlidePreview();
        return;
      }

      if (event.key === "ArrowLeft" && !slidePreviewModal.hidden) {
        event.preventDefault();
        moveSlidePreview(-1);
        return;
      }

      if (event.key === "ArrowRight" && !slidePreviewModal.hidden) {
        event.preventDefault();
        moveSlidePreview(1);
      }
    });

    slidePreviewClose.addEventListener("click", closeSlidePreview);
    slidePreviewPrev.addEventListener("click", () => moveSlidePreview(-1));
    slidePreviewNext.addEventListener("click", () => moveSlidePreview(1));

    /*
     * 소주제 선택 및 해제
     */
    menu.addEventListener(
      "click",
      event => {
        const toggleButton =
          event.target.closest(
            "[data-toggle-category-id]"
          );

        if (toggleButton) {
          const categoryId =
            toggleButton.dataset
              .toggleCategoryId;

          if (
            expandedCategoryIds.has(
              categoryId
            )
          ) {
            expandedCategoryIds.delete(
              categoryId
            );
          } else {
            expandedCategoryIds.add(
              categoryId
            );
          }

          renderAll();
          return;
        }

        const button =
          event.target.closest(
            "[data-topic-id]"
          );

        if (!button) {
          return;
        }

        const topicId = button.dataset.topicId;
        initialPreviewOnly = false;
        const currentIndex =
          selectedTopicOrder.indexOf(
            topicId
          );

        setTopicSelected(topicId, currentIndex === -1);
        previewTopicId = selectedTopicOrder[selectedTopicOrder.length - 1] || null;
        renderAll();
      }
    );

    /*
     * 전체 선택 해제
     */
    clearButton.addEventListener(
      "click",
      () => {
        selectedTopicOrder.length = 0;
        previewTopicId = null;
        status.textContent = "";

        renderAll();
      }
    );

    /*
     * 선택한 묶음의 PPT와 폰트 파일을 ZIP으로 다운로드
     */
    downloadButton.addEventListener(
      "click",
      async () => {
        if (isDownloading) {
          return;
        }

        // 최종 묶음 기준으로 중복 없이 다운로드할 소주제를 기록합니다.
        const downloadGroups = getSelectedFinalGroups();
        const ids = downloadGroups.flatMap(group => group.slides).map(slide => slide.id);

        if (ids.length === 0) {
          return;
        }

        isDownloading = true;
        renderSelection();

        status.textContent = "";
        showDownloadLoading();

        try {
          const response = await fetch("/api/download", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids }),
          });
          if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(error.message || "다운로드에 실패했습니다.");
          }
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = "2027 인카금융서비스 CIS.zip";
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          status.textContent = "";
          // ZIP 수신 및 브라우저 다운로드 요청까지 완료된 경우입니다.
          window.gtag?.("event", "cis_download_ready", {
            slide_count: ids.length,
            topic_count: downloadGroups.length
          });
          // ZIP 수신 후 각 소주제를 한 번씩 기록합니다.
          downloadGroups.forEach(group => {
            window.gtag?.("event", "cis_topic_download", {
              topic_id: group.id,
              topic_name: group.name,
              slide_count: group.slides.length
            });
          });
        } catch (error) {
          window.gtag?.("event", "cis_download_failed", { slide_count: ids.length });
          status.textContent = error.message;

        } finally {
          hideDownloadLoading();
          isDownloading = false;
          renderSelection();
        }
      }
    );

    // Removal intent is keyed by topic ID, independently of selected slide data.
    function setFinalRemoveIntent(id) {
      finalRemoveIntentId = id;
      finalCisTrack.querySelectorAll('[data-final-remove]').forEach(button => {
        button.classList.toggle('is-removal-intent', button.dataset.finalRemove === id);
      });
    }

    finalCisTrack.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch' || isDownloading) return;
      const previous = finalRemovePointer;
      finalRemovePointer = { x: event.clientX, y: event.clientY };
      // A rerender may put another button under a stationary pointer.
      if (previous && previous.x === event.clientX && previous.y === event.clientY) return;
      const button = event.target.closest('[data-final-remove]');
      setFinalRemoveIntent(button && !button.disabled ? button.dataset.finalRemove : null);
    });
    finalCisTrack.addEventListener('pointerdown', event => {
      finalRemovePointer = { x: event.clientX, y: event.clientY };
      const button = event.target.closest('[data-final-remove]');
      if (!isDownloading) setFinalRemoveIntent(button && !button.disabled ? button.dataset.finalRemove : null);
    });
    finalCisTrack.addEventListener('pointerleave', () => {
      if (!finalCisTrack.querySelector('[data-final-remove]:focus-visible')) setFinalRemoveIntent(null);
    });
    finalCisTrack.addEventListener('pointercancel', () => setFinalRemoveIntent(null));
    finalCisTrack.addEventListener('focusin', event => {
      const button = event.target.closest('[data-final-remove]');
      if (button?.matches(':focus-visible') && !isDownloading) setFinalRemoveIntent(button.dataset.finalRemove);
      else if (!button) setFinalRemoveIntent(null);
    });
    finalCisTrack.addEventListener('focusout', event => {
      const button = event.target.closest('[data-final-remove]');
      if (button?.dataset.finalRemove === finalRemoveIntentId) setFinalRemoveIntent(null);
    });
    finalCisTrack.addEventListener('click', event => {
      if (isDownloading) return;
      const card = event.target.closest('[data-final-group-id]');
      if (!card) return;
      const id = card.dataset.finalGroupId;
      const remove = event.target.closest('[data-final-remove]');
      if (remove) {
        const groups = getSelectedFinalGroups();
        const index = groups.findIndex(group => group.id === id);
        const group = groups[index];
        if (!group) return;
        const focusGroupId = groups[index + 1]?.id || groups[index - 1]?.id;
        setTopicSelected(id, false);
        if (previewTopicId === id) previewTopicId = selectedTopicOrder.at(-1) || null;
        initialPreviewOnly = false;
        renderAll();
        const focusHandle = focusGroupId
          ? finalCisTrack.querySelector(`[data-final-group-id="${CSS.escape(focusGroupId)}"] [data-final-drag]`)
          : null;
        (focusHandle || finalCisTrack.querySelector('[data-final-drag]')
          || menu.querySelector(`[data-topic-id="${CSS.escape(id)}"]`))?.focus({ preventScroll: true });
        announceFinalGroup(`${group.name} 그룹 선택을 해제했습니다.`);
        return;
      }
      const move = event.target.closest('[data-final-move]');
      if (move) {
        moveFinalGroup(id, finalGroupOrder.indexOf(id) + (move.dataset.finalMove === 'left' ? -1 : 1));
        return;
      }
      const jump = event.target.closest('[data-final-drag]');
      if (jump) {
        if (event.detail > 0 && finalGroupPointerMoved) {
          finalGroupPointerMoved = false;
          return;
        }
        finalGroupPointerMoved = false;
        const firstSlide = card.querySelector('[data-final-group-preview]');
        if (firstSlide) openSlidePreview(firstSlide, jump);
      }
    });

    finalCisTrack.addEventListener('keydown', event => {
      const handle = event.target.closest('[data-final-drag]');
      if (!handle || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const id = handle.closest('[data-final-group-id]').dataset.finalGroupId;
      const index = finalGroupOrder.indexOf(id);
      const target = event.key === 'Home' ? 0 : event.key === 'End' ? finalGroupOrder.length - 1
        : index + (event.key === 'ArrowLeft' ? -1 : 1);
      moveFinalGroup(id, target);
    });

    // Dedicated pointer handle keeps normal thumbnail swiping/track scrolling intact.
    let finalDrag = null;
    let finalDragFrame = 0;
    function updateFinalDrag() {
      if (!finalDrag) return;
      const state = finalDrag;
      if (state.moved) {
        const rect = finalCisTrack.getBoundingClientRect();
        const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
        if (state.x < left + 36) finalCisTrack.scrollLeft -= 12;
        else if (state.x > right - 36) finalCisTrack.scrollLeft += 12;
        if (state.y >= rect.top - 40 && state.y <= rect.bottom + 40) {
          const cards = [...finalCisTrack.querySelectorAll('[data-final-group-id]')];
          const nearest = cards.reduce((best, card) => {
            const box = card.getBoundingClientRect();
            const distance = Math.abs(state.x - (box.left + box.width / 2));
            return !best || distance < best.distance ? { card, distance } : best;
          }, null);
          if (nearest) state.target = nearest.card.dataset.finalGroupId;
          cards.forEach(card => card.classList.toggle('is-drop-target', card.dataset.finalGroupId === state.target && state.target !== state.id));
        }
      }
      finalDragFrame = requestAnimationFrame(updateFinalDrag);
    }
    finalCisTrack.addEventListener('pointerdown', event => {
      const handle = event.target.closest('[data-final-drag]');
      if (!handle || isDownloading || event.button !== 0) return;
      finalGroupPointerMoved = false;
      event.stopPropagation();
      event.preventDefault();
      handle.focus({ preventScroll: true });
      finalDrag = { id: handle.closest('[data-final-group-id]').dataset.finalGroupId,
        target: handle.closest('[data-final-group-id]').dataset.finalGroupId,
        handle, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
        x: event.clientX, y: event.clientY, moved: false };
      handle.setPointerCapture(event.pointerId);
      finalDragFrame = requestAnimationFrame(updateFinalDrag);
    });
    finalCisTrack.addEventListener('pointermove', event => {
      if (!finalDrag || event.pointerId !== finalDrag.pointerId) return;
      finalDrag.x = event.clientX;
      finalDrag.y = event.clientY;
      if (Math.hypot(event.clientX - finalDrag.startX, event.clientY - finalDrag.startY) > 6) {
        finalDrag.moved = true;
        finalGroupPointerMoved = true;
      }
      if (finalDrag.moved) {
        finalDrag.handle.closest('[data-final-group-id]').classList.add('is-reordering');
        event.preventDefault();
      }
    }, { passive: false });
    function finishFinalDrag(event, commit) {
      if (!finalDrag || event.pointerId !== finalDrag.pointerId) return;
      cancelAnimationFrame(finalDragFrame);
      if (commit && finalDrag.moved) {
        finalDrag.x = event.clientX;
        finalDrag.y = event.clientY;
        updateFinalDrag();
      }
      const state = finalDrag;
      finalDrag = null;
      cancelAnimationFrame(finalDragFrame);
      if (state.handle.hasPointerCapture(state.pointerId)) state.handle.releasePointerCapture(state.pointerId);
      finalCisTrack.querySelectorAll('.is-reordering,.is-drop-target').forEach(card => card.classList.remove('is-reordering', 'is-drop-target'));
      if (commit && state.moved) moveFinalGroup(state.id, finalGroupOrder.indexOf(state.target));
    }
    finalCisTrack.addEventListener('pointerup', event => finishFinalDrag(event, true));
    finalCisTrack.addEventListener('pointercancel', event => finishFinalDrag(event, false));
    finalCisTrack.addEventListener('lostpointercapture', event => finishFinalDrag(event, false));

    renderAll();
  }

  startApp().catch(error => {
    console.error("CIS STUDIO 초기화 오류:", error);
    // 초기화 오류는 개발자 콘솔에만 기록합니다.
  });
