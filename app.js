(() => {
  "use strict";

  const data = window.siteData || { items: [] };
  let items = Array.isArray(data.items) ? data.items.filter(isValidItem) : [];
  const grid = document.getElementById("catalog-grid");
  const filterList = document.getElementById("filter-list");
  const searchInput = document.getElementById("search-input");
  const emptyState = document.getElementById("empty-state");
  const resetButton = document.getElementById("reset-button");
  const detailDialog = document.getElementById("item-detail-dialog");
  const detailContent = document.getElementById("item-detail-content");
  const detailMeta = document.getElementById("item-detail-meta");
  const siteRoot = new URL(".", document.currentScript?.src || location.href);
  window.kamabeSiteRoot = siteRoot.href;
  const forwardedPath = new URLSearchParams(location.search).get("__item_path");
  if (forwardedPath && !forwardedPath.includes("/")) {
    const params = new URLSearchParams(location.search);
    params.delete("__item_path");
    history.replaceState(null, "", `${siteRoot.pathname}${forwardedPath}${params.size ? `?${params}` : ""}${location.hash}`);
  }
  let activeCategory = "すべて";

  if (data.name) {
    document.title = `${data.name} | 配布物`;
    document.querySelector(".brand-name").textContent = data.name;
    document.getElementById("footer-name").textContent = data.name;
  }

  let categories = ["すべて", ...new Set(items.map((item) => item.category))];
  document.getElementById("item-count").textContent = String(items.length);

  function isValidItem(item) {
    return item && typeof item.title === "string" && typeof item.category === "string" && typeof item.downloadUrl === "string" && item.title.trim() && item.category.trim() && safeUrl(item.downloadUrl);
  }

  function safeUrl(url) {
    try {
      const parsed = new URL(url, location.href);
      return parsed.protocol === "http:" || parsed.protocol === "https:" || (location.protocol === "file:" && parsed.protocol === "file:");
    } catch {
      return false;
    }
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function renderDescription(markdown, previewMedia = {}) {
    const description = createElement("div", "item-description markdown-body");
    const source = markdown || "詳細を確認してダウンロードしてください。";
    if (!window.marked?.parse || !window.DOMPurify?.sanitize) {
      description.textContent = source;
      description.classList.add("is-plain-text");
      return description;
    }
    description.innerHTML = window.DOMPurify.sanitize(window.marked.parse(source, { gfm: true, breaks: true }), {
      ALLOWED_TAGS: ["p", "br", "strong", "em", "del", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code", "a", "img", "hr", "table", "thead", "tbody", "tr", "th", "td"],
      ALLOWED_ATTR: ["href", "src", "alt", "title"]
    });
    for (const link of description.querySelectorAll("a")) {
      if (!link.getAttribute("href") || !safeUrl(link.getAttribute("href"))) {
        link.replaceWith(document.createTextNode(link.textContent));
      } else {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
    }
    for (const image of description.querySelectorAll("img")) {
      const sourceUrl = image.getAttribute("src") || "";
      if (!sourceUrl || !safeUrl(sourceUrl)) {
        image.replaceWith(document.createTextNode(image.alt || "画像"));
        continue;
      }
      if (image.alt === "動画") {
        const video = createElement("video", "item-inline-video");
        video.src = previewMedia[sourceUrl] || sourceUrl;
        video.controls = true;
        video.preload = "metadata";
        video.playsInline = true;
        video.setAttribute("aria-label", "説明用動画");
        image.replaceWith(video);
        continue;
      }
      if (previewMedia[sourceUrl]) image.src = previewMedia[sourceUrl];
      image.loading = "lazy";
    }
    return description;
  }
  window.renderItemMarkdown = renderDescription;

  function renderFilters() {
    filterList.replaceChildren();
    for (const category of categories) {
      const button = createElement("button", `filter-button${category === activeCategory ? " is-active" : ""}`, category);
      button.type = "button";
      button.setAttribute("aria-pressed", String(category === activeCategory));
      button.addEventListener("click", () => {
        activeCategory = category;
        renderFilters();
        renderItems();
      });
      filterList.append(button);
    }
  }

  window.setCatalogItems = (nextItems) => {
    items = Array.isArray(nextItems) ? nextItems.filter(isValidItem) : [];
    categories = ["すべて", ...new Set(items.map((item) => item.category))];
    if (!categories.includes(activeCategory)) activeCategory = "すべて";
    document.getElementById("item-count").textContent = String(items.length);
    document.getElementById("catalog-error").hidden = true;
    renderFilters();
    renderItems();
    if (detailDialog.open) {
      const current = items.find((item) => item.id === detailDialog.dataset.itemId);
      if (current) renderDetail(current);
      else detailDialog.close();
    }
    syncRoute();
  };

  window.setCatalogError = (message) => {
    const error = document.getElementById("catalog-error");
    error.textContent = message;
    error.hidden = false;
  };

  function renderItems() {
    const query = searchInput.value.trim().toLocaleLowerCase("ja");
    const visible = items.filter((item) => {
      const categoryMatches = activeCategory === "すべて" || item.category === activeCategory;
      const tags = Array.isArray(item.tags) ? item.tags.join(" ") : "";
      const queryMatches = `${item.title} ${item.description || ""} ${item.category} ${tags}`.toLocaleLowerCase("ja").includes(query);
      return categoryMatches && queryMatches;
    });
    grid.replaceChildren(...visible.map(createCard));
    emptyState.hidden = visible.length !== 0;
    if (!visible.length) {
      const searching = items.length > 0;
      document.getElementById("empty-title").textContent = searching ? "見つかりませんでした" : "配布物を準備中です";
      document.getElementById("empty-description").textContent = searching ? "検索キーワードやカテゴリを変えてお試しください。" : "公開までしばらくお待ちください。";
      resetButton.hidden = !searching;
    }
  }

  function createCard(item) {
    const card = createElement("article", "item-card");
    card.dataset.itemId = item.id || "";
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.setAttribute("aria-label", `${item.title}の詳細を開く`);
    card.addEventListener("click", () => openDetail(item, true));
    card.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openDetail(item, true);
    });
    const meta = createElement("div", "item-meta");
    meta.append(createElement("span", "item-category", item.category));
    if (item.version) meta.append(createElement("span", "item-version", `v${item.version}`));
    const arrow = createElement("span", "item-card-arrow", "↗");
    arrow.setAttribute("aria-hidden", "true");
    meta.append(arrow);
    if (item.thumbnailUrl && safeUrl(item.thumbnailUrl)) {
      const image = createElement("img", "item-card-image");
      image.src = item.thumbnailUrl;
      image.alt = `${item.title}のサムネイル`;
      image.loading = "lazy";
      card.append(image);
    }
    const title = createElement("h3", "item-title", item.title);
    const counts = createElement("div", "item-card-counts");
    if (item.id) counts.append(createElement("span", "item-view-count", `閲覧 ${Number(item.viewCount) || 0}回`));
    if (item.id) counts.append(createElement("span", "item-download-count", `ダウンロード ${Number(item.downloadCount) || 0}回`));
    card.append(meta, title, counts);
    return card;
  }

  function createGallery(item) {
    const gallery = createElement("div", "item-gallery");
    for (const [index, url] of (Array.isArray(item.imageUrls) ? item.imageUrls : []).entries()) {
      if (!safeUrl(url)) continue;
      if ((item.description || "").includes(url)) continue;
      const imageLink = createElement("a", "item-image-link");
      imageLink.href = url;
      imageLink.target = "_blank";
      imageLink.rel = "noopener noreferrer";
      imageLink.setAttribute("aria-label", `${item.title}の紹介画像${index + 1}を開く`);
      const image = createElement("img", "item-image");
      image.src = url;
      image.alt = `${item.title}の紹介画像${index + 1}`;
      image.loading = "lazy";
      imageLink.append(image);
      gallery.append(imageLink);
    }
    return gallery;
  }

  function renderDetail(item) {
    detailDialog.dataset.itemId = item.id || "";
    detailMeta.replaceChildren(createElement("span", "item-category", item.category));
    if (item.version) detailMeta.append(createElement("span", "item-version", `v${item.version}`));
    const title = createElement("h2", "detail-title", item.title);
    title.id = "item-detail-title";
    const counts = createElement("div", "detail-counts");
    if (item.id) counts.append(createElement("span", "item-view-count", `閲覧 ${Number(item.viewCount) || 0}回`));
    if (item.id) counts.append(createElement("span", "item-download-count", `ダウンロード ${Number(item.downloadCount) || 0}回`));
    const gallery = createGallery(item);
    const description = renderDescription(item.description);
    const tags = createElement("div", "item-tags");
    for (const tag of (Array.isArray(item.tags) ? item.tags : []).slice(0, 4)) tags.append(createElement("span", "item-tag", `#${tag}`));
    const link = createElement("a", "detail-download-link", "ダウンロード ↗");
    link.href = item.downloadUrl;
    if (item.id) {
      link.addEventListener("click", () => {
        if (typeof window.recordItemDownload !== "function") return;
        window.recordItemDownload(item.id).then((count) => {
          if (!Number.isSafeInteger(count)) return;
          item.downloadCount = count;
          updateCounts(item.id, ".item-download-count", `ダウンロード ${count}回`);
        });
      });
    }
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (new URL(item.downloadUrl, location.href).origin !== location.origin) {
      link.setAttribute("aria-label", `${item.title}をダウンロード（新しいタブで開く）`);
    } else {
      link.setAttribute("download", "");
      link.setAttribute("aria-label", `${item.title}をダウンロード（新しいタブで開く）`);
    }
    const content = [title, counts];
    if (gallery.childElementCount) content.push(gallery);
    content.push(description, tags, link);
    if (item.id && window.kamabeReactions) content.push(window.kamabeReactions.mount("item", item.id, item.id));
    if (item.id) {
      const commentsButton = createElement("button", "comments-button", "コメントを見る");
      commentsButton.type = "button";
      commentsButton.dataset.itemId = item.id;
      const commentsPanel = createElement("div", "comments-panel");
      commentsPanel.hidden = true;
      commentsButton.addEventListener("click", () => {
        const opening = commentsPanel.hidden;
        commentsPanel.hidden = !opening;
        commentsButton.textContent = opening ? "コメントを閉じる" : "コメントを見る";
        if (opening) window.dispatchEvent(new CustomEvent("kamabe:comments-open", { detail: { itemId: item.id, panel: commentsPanel } }));
      });
      content.push(commentsButton, commentsPanel);
    }
    detailContent.replaceChildren(...content);
  }

  function updateCounts(id, selector, value) {
    for (const node of document.querySelectorAll(selector)) {
      const owner = node.closest(".item-card, .item-detail-dialog");
      if (owner?.dataset.itemId === id) node.textContent = value;
    }
  }

  function itemSlug(item) {
    return item.title.trim().replace(/[\\/?#%]/g, "-").replace(/\s+/g, "-").slice(0, 80);
  }

  function itemPath(item) {
    const suffix = item.id ? `~${item.id.slice(0, 8)}` : "";
    return `${siteRoot.pathname}${encodeURIComponent(itemSlug(item) + suffix)}`;
  }

  function routeItem() {
    if (!location.pathname.startsWith(siteRoot.pathname)) return null;
    const path = location.pathname.slice(siteRoot.pathname.length).replace(/\/$/, "");
    if (!path || path.includes("/")) return null;
    let segment;
    try { segment = decodeURIComponent(path); } catch { return null; }
    const idPrefix = segment.match(/~([0-9a-f]{8})$/i)?.[1];
    if (idPrefix) return items.find((item) => item.id?.startsWith(idPrefix)) || null;
    return items.find((item) => itemSlug(item) === segment) || null;
  }

  function syncRoute() {
    if (location.pathname === siteRoot.pathname) {
      if (detailDialog.open) detailDialog.close();
      return;
    }
    const item = routeItem();
    if (!item) return;
    if (detailDialog.open && detailDialog.dataset.itemId === item.id) return;
    openDetail(item, false);
  }

  function openDetail(item, updateUrl = false) {
    if (updateUrl) history.pushState(null, "", itemPath(item));
    renderDetail(item);
    if (item.id) window.kamabeReactions?.load(item.id);
    if (!detailDialog.open) detailDialog.showModal();
    document.title = `${item.title} | ${data.name || "KamabeSpace"}`;
    if (item.id && typeof window.recordItemView === "function") {
      window.recordItemView(item.id).then((count) => {
        if (!Number.isSafeInteger(count)) return;
        item.viewCount = count;
        updateCounts(item.id, ".item-view-count", `閲覧 ${count}回`);
      });
    }
  }

  document.getElementById("item-detail-close").addEventListener("click", () => detailDialog.close());
  detailDialog.addEventListener("close", () => {
    document.title = `${data.name || "KamabeSpace"} | 配布物`;
    if (location.pathname !== siteRoot.pathname) history.replaceState(null, "", siteRoot.pathname);
  });
  window.addEventListener("popstate", syncRoute);

  resetButton.addEventListener("click", () => {
    activeCategory = "すべて";
    searchInput.value = "";
    renderFilters();
    renderItems();
  });
  searchInput.addEventListener("input", renderItems);
  renderFilters();
  renderItems();
  syncRoute();
})();
