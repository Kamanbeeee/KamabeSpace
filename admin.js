(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const config = window.kamabeConfig || {};
  const ready = /^https:\/\/.+\.supabase\.co\/?$/.test(config.url || "") && !!config.publishableKey && !!window.supabase?.createClient;
  const client = ready ? window.supabase.createClient(config.url, config.publishableKey) : null;
  window.kamabeReactions?.setClient(client);
  let currentUser = null;
  let currentProfile = null;
  let isAdmin = false;
  let items = [];
  let authVersion = 0;
  const imageTypes = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
  const videoTypes = { "video/mp4": "mp4", "video/webm": "webm" };
  let selectedImageUploads = [];
  let selectedVideoUploads = [];
  let selectedThumbnailUpload = null;
  let removedImagePaths = new Set();
  let removedVideoPaths = new Set();
  let removeThumbnail = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function message(error) {
    return error?.message || "処理に失敗しました。もう一度お試しください。";
  }

  function validHttpUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  }

  function publicFileUrl(bucket, path, downloadName) {
    const publicUrl = client.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    if (bucket !== "downloads") return publicUrl;
    const url = new URL(publicUrl);
    url.searchParams.set("download", downloadName || path.split("/").pop());
    return url.href;
  }

  function normalizeItem(row) {
    return {
      id: row.id,
      title: row.title,
      category: row.category,
      description: row.description,
      version: row.version,
      tags: row.tags,
      downloadUrl: row.download_url,
      downloadCount: row.download_count,
      viewCount: row.view_count,
      storagePath: row.storage_path,
      thumbnailPath: row.thumbnail_path || null,
      thumbnailUrl: row.thumbnail_path ? publicFileUrl("item-images", row.thumbnail_path) : null,
      imagePaths: Array.isArray(row.image_paths) ? row.image_paths : [],
      imageUrls: Array.isArray(row.image_paths) ? row.image_paths.map((path) => publicFileUrl("item-images", path)) : [],
      videoPaths: Array.isArray(row.video_paths) ? row.video_paths : [],
      createdAt: row.created_at
    };
  }

  async function loadItems() {
    if (!client) return;
    const { data, error } = await client.from("items").select("*").order("created_at", { ascending: false });
    if (error) {
      window.setCatalogError(`配布物を読み込めませんでした。${message(error)}`);
      return;
    }
    items = data.map(normalizeItem);
    window.setCatalogItems(items);
    renderAdminList();
  }

  window.recordItemDownload = async (id) => {
    if (!client) return null;
    const { data, error } = await client.rpc("record_download", { p_item_id: id });
    if (error) { console.warn("ダウンロード数を記録できませんでした", error); return null; }
    return data === null ? null : Number(data);
  };

  const viewedItems = new Set();
  const pendingViews = new Map();
  window.recordItemView = async (id) => {
    if (!client) return null;
    const key = `kamabe-viewed-${id}`;
    if (viewedItems.has(id)) return null;
    try {
      if (localStorage.getItem(key) === "1") {
        viewedItems.add(id);
        return null;
      }
    } catch { /* storage unavailable */ }
    if (pendingViews.has(id)) return pendingViews.get(id);
    const request = (async () => {
      const { data, error } = await client.rpc("record_view", { p_item_id: id });
      if (error) { console.warn("閲覧数を記録できませんでした", error); return null; }
      if (data === null) return null;
      viewedItems.add(id);
      try { localStorage.setItem(key, "1"); } catch { /* storage unavailable */ }
      return Number(data);
    })();
    pendingViews.set(id, request);
    try { return await request; }
    finally { pendingViews.delete(id); }
  };

  function renderAuth() {
    $("login-open").textContent = currentUser ? "マイページ" : "ログイン";
    $("admin-panel").hidden = !isAdmin;
    if (!isAdmin) setAdminExpanded(false);
    if (isAdmin) {
      $("admin-user").textContent = currentUser.email || "管理者";
      renderAdminList();
    }
  }

  function setAdminExpanded(expanded) {
    $("admin-content").hidden = !expanded;
    $("admin-panel").classList.toggle("is-expanded", expanded);
    $("admin-toggle").setAttribute("aria-expanded", String(expanded));
    $("admin-toggle").textContent = expanded ? "管理を閉じる" : "管理を開く";
  }

  async function refreshAuth() {
    if (!client) return;
    const version = ++authVersion;
    const { data: { user }, error } = await client.auth.getUser();
    if (version !== authVersion) return;
    if (error || !user) {
      currentUser = null;
      currentProfile = null;
      isAdmin = false;
      renderAuth();
      window.dispatchEvent(new Event("kamabe:profile-updated"));
      return;
    }
    const [profileResult, adminResult] = await Promise.all([
      client.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      client.from("site_admin").select("user_id").eq("user_id", user.id).maybeSingle()
    ]);
    if (version !== authVersion) return;
    currentUser = user;
    currentProfile = profileResult.data || null;
    isAdmin = !!adminResult.data;
    renderAuth();
    window.dispatchEvent(new Event("kamabe:profile-updated"));
    if ($("login-dialog").open) $("login-dialog").close();
  }

  function openLogin() {
    $("login-error").textContent = client ? "" : "管理者によるサイトの設定がまだ完了していません。";
    $("login-dialog").showModal();
  }

  function openMyPage() {
    if (!currentUser) return openLogin();
    $("profile-email").textContent = currentUser.email || "";
    $("profile-name").value = currentProfile?.display_name || "";
    $("profile-discord").value = currentProfile?.discord_url || "";
    $("profile-github").value = currentProfile?.github_url || "";
    $("profile-x").value = currentProfile?.x_url || "";
    $("profile-youtube").value = currentProfile?.youtube_url || "";
    $("profile-avatar").value = "";
    $("profile-status").textContent = "";
    renderAvatarPreview();
    updateProfileLink();
    $("my-page-dialog").showModal();
  }

  function updateProfileLink() {
    const link = $("profile-public-link");
    link.hidden = !currentProfile;
    if (currentProfile && currentUser) {
      const url = new URL(window.kamabeSiteRoot || location.href);
      url.searchParams.set("profile", currentUser.id);
      url.hash = "";
      link.href = url.href;
    }
  }

  function renderAvatarPreview() {
    const preview = $("avatar-preview");
    preview.replaceChildren();
    if (!currentProfile?.avatar_path) return;
    const img = el("img", "avatar-large");
    img.src = publicFileUrl("avatars", currentProfile.avatar_path);
    img.alt = "現在のアイコン";
    preview.append(img);
  }

  function validateSocialUrl(value) {
    if (!value) return true;
    return validHttpUrl(value) && new URL(value).protocol === "https:";
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!client || !currentUser) return;
    const status = $("profile-status");
    const button = $("profile-submit");
    const name = $("profile-name").value.trim();
    if (!name || name.length > 40) { status.textContent = "名前を40文字以内で入力してください。"; return; }
    const socials = ["discord", "github", "x", "youtube"];
    const links = Object.fromEntries(socials.map((key) => [key, $(`profile-${key}`).value.trim()]));
    if (Object.values(links).some((url) => !validateSocialUrl(url))) { status.textContent = "リンクには https:// で始まるURLを入力してください。"; return; }
    const file = $("profile-avatar").files[0];
    if (file && (file.size > 2 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type))) {
      status.textContent = "アイコンには2 MB以下のPNG・JPEG・WebP・GIFを選んでください。";
      return;
    }
    button.disabled = true;
    status.textContent = "保存中...";
    let newPath = null;
    try {
      let avatarPath = currentProfile?.avatar_path || null;
      if (file) {
        const ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" }[file.type];
        newPath = `${currentUser.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await client.storage.from("avatars").upload(newPath, file, { upsert: false, contentType: file.type });
        if (error) throw error;
        avatarPath = newPath;
      }
      const payload = { id: currentUser.id, display_name: name, avatar_path: avatarPath,
        discord_url: links.discord, github_url: links.github, x_url: links.x,
        youtube_url: links.youtube, updated_at: new Date().toISOString() };
      const { data, error } = await client.from("profiles").upsert(payload).select().single();
      if (error) throw error;
      const oldPath = currentProfile?.avatar_path;
      currentProfile = data;
      renderAvatarPreview();
      updateProfileLink();
      if (newPath && oldPath && oldPath !== newPath) await client.storage.from("avatars").remove([oldPath]);
      status.textContent = "保存しました。";
      window.dispatchEvent(new Event("kamabe:profile-updated"));
    } catch (error) {
      if (newPath) await client.storage.from("avatars").remove([newPath]);
      status.textContent = message(error);
    } finally {
      button.disabled = false;
    }
  }

  function renderAdminList() {
    const list = $("admin-list");
    list.replaceChildren();
    if (!isAdmin) return;
    if (!items.length) { list.append(el("p", "admin-list-empty", "まだ登録されていません。")); return; }
    for (const item of items) {
      const row = el("div", "admin-list-item");
      const text = el("span", "", `${item.title} · ${item.category}`);
      const actions = el("div", "admin-list-actions");
      const editButton = el("button", "", "編集");
      editButton.type = "button";
      editButton.addEventListener("click", () => startEdit(item));
      const deleteButton = el("button", "delete-button", "削除");
      deleteButton.type = "button";
      deleteButton.addEventListener("click", () => deleteItem(item, editButton, deleteButton));
      actions.append(editButton, deleteButton);
      row.append(text, actions);
      list.append(row);
    }
  }

  async function deleteItem(item, editButton, deleteButton) {
    if (!client || !isAdmin) return;
    const confirmed = window.confirm(`「${item.title}」を削除しますか？\nこの配布物のコメント、ファイル、画像、動画も削除されます。元に戻せません。`);
    if (!confirmed) return;
    const status = $("admin-list-status");
    editButton.disabled = true;
    deleteButton.disabled = true;
    status.textContent = "削除中...";
    try {
      const { data, error } = await client.from("items").delete().eq("id", item.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("削除できませんでした。権限や登録状態を確認してください。");
      if ($("item-id").value === item.id) stopEdit();
      const fileErrors = [];
      if (item.storagePath) {
        const result = await client.storage.from("downloads").remove([item.storagePath]);
        if (result.error) fileErrors.push(result.error);
      }
      const imagePaths = [...new Set([...item.imagePaths, item.thumbnailPath].filter(Boolean))];
      if (imagePaths.length) {
        const result = await client.storage.from("item-images").remove(imagePaths);
        if (result.error) fileErrors.push(result.error);
      }
      if (item.videoPaths.length) {
        const result = await client.storage.from("item-videos").remove(item.videoPaths);
        if (result.error) fileErrors.push(result.error);
      }
      await loadItems();
      status.textContent = fileErrors.length
        ? `配布物とコメントは削除しましたが、保存ファイルの削除に失敗しました。${message(fileErrors[0])}`
        : "配布物を削除しました。";
    } catch (error) {
      status.textContent = message(error);
      editButton.disabled = false;
      deleteButton.disabled = false;
    }
  }

  function renderItemImageEditor(item) {
    const editor = $("item-image-editor");
    editor.replaceChildren();
    const paths = item?.imagePaths || [];
    editor.hidden = !paths.length && !selectedImageUploads.length;
    paths.forEach((path, index) => {
      const option = el("div", "item-image-option");
      const image = el("img");
      const imageUrl = publicFileUrl("item-images", path);
      image.src = imageUrl;
      image.alt = `登録済みの説明用画像${index + 1}`;
      const insert = el("button", "", "説明に挿入");
      insert.type = "button";
      insert.addEventListener("click", () => insertImageMarkdown(imageUrl));
      const label = el("label");
      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.value = path;
      checkbox.checked = removedImagePaths.has(path);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) removedImagePaths.add(path);
        else removedImagePaths.delete(path);
      });
      label.append(checkbox, document.createTextNode("削除"));
      option.append(image, insert, label);
      editor.append(option);
    });
    selectedImageUploads.forEach((upload, index) => {
      const option = el("div", "item-image-option");
      const image = el("img");
      image.src = upload.previewUrl;
      image.alt = `新しく選んだ画像${index + 1}`;
      const insert = el("button", "", "説明に挿入");
      insert.type = "button";
      insert.addEventListener("click", () => insertImageMarkdown(upload.url));
      const remove = el("button", "", "選択を取り消す");
      remove.type = "button";
      remove.addEventListener("click", () => {
        URL.revokeObjectURL(upload.previewUrl);
        selectedImageUploads = selectedImageUploads.filter((entry) => entry !== upload);
        renderItemImageEditor(item);
        renderMarkdownPreview();
      });
      option.append(image, insert, remove, el("span", "image-file-name", upload.file.name));
      editor.append(option);
    });
  }

  function renderThumbnailEditor(item) {
    const editor = $("item-thumbnail-editor");
    editor.replaceChildren();
    editor.hidden = !item?.thumbnailPath && !selectedThumbnailUpload;
    if (item?.thumbnailPath) {
      const option = el("div", "item-image-option");
      const image = el("img");
      image.src = publicFileUrl("item-images", item.thumbnailPath);
      image.alt = "現在のサムネイル";
      const label = el("label");
      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.id = "remove-thumbnail";
      checkbox.checked = removeThumbnail;
      checkbox.addEventListener("change", () => { removeThumbnail = checkbox.checked; });
      label.append(checkbox, document.createTextNode("サムネイルを削除"));
      option.append(image, label);
      editor.append(option);
    }
    if (selectedThumbnailUpload) {
      const option = el("div", "item-image-option");
      const image = el("img");
      image.src = selectedThumbnailUpload.previewUrl;
      image.alt = "新しいサムネイル";
      const remove = el("button", "", "選択を取り消す");
      remove.type = "button";
      remove.addEventListener("click", () => {
        clearSelectedThumbnailUpload();
        $("item-thumbnail").value = "";
        renderThumbnailEditor(item);
      });
      option.append(image, remove, el("span", "image-file-name", selectedThumbnailUpload.file.name));
      editor.append(option);
    }
  }

  function renderItemVideoEditor(item) {
    const editor = $("item-video-editor");
    editor.replaceChildren();
    const paths = item?.videoPaths || [];
    editor.hidden = !paths.length && !selectedVideoUploads.length;
    paths.forEach((path, index) => {
      const option = el("div", "item-image-option");
      const videoUrl = publicFileUrl("item-videos", path);
      const video = el("video");
      video.src = videoUrl;
      video.preload = "metadata";
      video.setAttribute("aria-label", `登録済みの説明用動画${index + 1}`);
      const insert = el("button", "", "説明に挿入");
      insert.type = "button";
      insert.addEventListener("click", () => insertMediaMarkdown("動画", videoUrl));
      const label = el("label");
      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.value = path;
      checkbox.checked = removedVideoPaths.has(path);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) removedVideoPaths.add(path);
        else removedVideoPaths.delete(path);
      });
      label.append(checkbox, document.createTextNode("削除"));
      option.append(video, insert, label);
      editor.append(option);
    });
    selectedVideoUploads.forEach((upload, index) => {
      const option = el("div", "item-image-option");
      const video = el("video");
      video.src = upload.previewUrl;
      video.preload = "metadata";
      video.setAttribute("aria-label", `新しく選んだ動画${index + 1}`);
      const insert = el("button", "", "説明に挿入");
      insert.type = "button";
      insert.addEventListener("click", () => insertMediaMarkdown("動画", upload.url));
      const remove = el("button", "", "選択を取り消す");
      remove.type = "button";
      remove.addEventListener("click", () => {
        URL.revokeObjectURL(upload.previewUrl);
        selectedVideoUploads = selectedVideoUploads.filter((entry) => entry !== upload);
        renderItemVideoEditor(item);
        renderMarkdownPreview();
      });
      option.append(video, insert, remove, el("span", "image-file-name", upload.file.name));
      editor.append(option);
    });
  }

  function insertMediaMarkdown(label, url) {
    const field = $("item-description");
    const snippet = `\n\n![${label}](${url})\n\n`;
    field.setRangeText(snippet, field.selectionStart, field.selectionEnd, "end");
    field.focus();
    renderMarkdownPreview();
  }

  function insertImageMarkdown(url) { insertMediaMarkdown("画像", url); }

  function clearSelectedImageUploads() {
    selectedImageUploads.forEach((upload) => URL.revokeObjectURL(upload.previewUrl));
    selectedImageUploads = [];
  }

  function clearSelectedVideoUploads() {
    selectedVideoUploads.forEach((upload) => URL.revokeObjectURL(upload.previewUrl));
    selectedVideoUploads = [];
  }

  function clearSelectedThumbnailUpload() {
    if (selectedThumbnailUpload) URL.revokeObjectURL(selectedThumbnailUpload.previewUrl);
    selectedThumbnailUpload = null;
  }

  function validImage(file) {
    return !!file && !!imageTypes[file.type] && file.size <= 5 * 1024 * 1024;
  }

  function makeImageUpload(file) {
    const path = `${crypto.randomUUID()}.${imageTypes[file.type]}`;
    return { file, path, url: publicFileUrl("item-images", path), previewUrl: URL.createObjectURL(file) };
  }

  function validVideo(file) {
    return !!file && !!videoTypes[file.type] && file.size <= 50 * 1024 * 1024;
  }

  function makeVideoUpload(file) {
    const path = `${crypto.randomUUID()}.${videoTypes[file.type]}`;
    return { file, path, url: publicFileUrl("item-videos", path), previewUrl: URL.createObjectURL(file) };
  }

  function updateSelectedImageUploads() {
    const files = Array.from($("item-images").files);
    $("item-images").value = "";
    if (files.some((file) => !validImage(file))) {
      $("form-status").textContent = "画像はPNG、JPEG、WebP、GIFのいずれかで、各5 MB以下にしてください。";
      return;
    }
    selectedImageUploads.push(...files.map(makeImageUpload));
    const current = items.find((item) => item.id === $("item-id").value);
    renderItemImageEditor(current);
    renderMarkdownPreview();
  }

  function updateSelectedVideoUploads() {
    const files = Array.from($("item-videos").files);
    $("item-videos").value = "";
    if (files.some((file) => !validVideo(file))) {
      $("form-status").textContent = "動画はMP4またはWebMで、1本50 MB以下にしてください。";
      return;
    }
    selectedVideoUploads.push(...files.map(makeVideoUpload));
    const current = items.find((item) => item.id === $("item-id").value);
    renderItemVideoEditor(current);
    renderMarkdownPreview();
  }

  function updateSelectedThumbnailUpload() {
    const file = $("item-thumbnail").files[0];
    if (!file) return;
    if (!validImage(file)) {
      $("form-status").textContent = "サムネイルはPNG、JPEG、WebP、GIFのいずれかで、5 MB以下にしてください。";
      $("item-thumbnail").value = "";
      return;
    }
    clearSelectedThumbnailUpload();
    selectedThumbnailUpload = makeImageUpload(file);
    renderThumbnailEditor(items.find((item) => item.id === $("item-id").value));
  }

  function renderMarkdownPreview() {
    const preview = $("item-description-preview");
    if (typeof window.renderItemMarkdown === "function") {
      const localMedia = Object.fromEntries([...selectedImageUploads, ...selectedVideoUploads].map((upload) => [upload.url, upload.previewUrl]));
      preview.replaceChildren(window.renderItemMarkdown($("item-description").value, localMedia));
    }
  }

  function startEdit(item) {
    setAdminExpanded(true);
    clearSelectedImageUploads();
    clearSelectedVideoUploads();
    clearSelectedThumbnailUpload();
    removedImagePaths = new Set();
    removedVideoPaths = new Set();
    removeThumbnail = false;
    $("item-id").value = item.id;
    $("item-title").value = item.title;
    $("item-category").value = item.category;
    $("item-description").value = item.description || "";
    renderMarkdownPreview();
    $("item-version").value = item.version || "";
    $("item-tags").value = (item.tags || []).join(", ");
    $("item-url").value = item.downloadUrl;
    $("item-file").value = "";
    $("item-thumbnail").value = "";
    $("item-images").value = "";
    $("item-videos").value = "";
    renderThumbnailEditor(item);
    renderItemImageEditor(item);
    renderItemVideoEditor(item);
    $("item-submit").textContent = "変更を保存";
    $("item-cancel").hidden = false;
    $("form-status").textContent = "";
    $("admin-panel").scrollIntoView({ behavior: "smooth" });
  }

  function stopEdit() {
    $("item-form").reset();
    $("item-id").value = "";
    clearSelectedImageUploads();
    clearSelectedVideoUploads();
    clearSelectedThumbnailUpload();
    removedImagePaths = new Set();
    removedVideoPaths = new Set();
    removeThumbnail = false;
    renderThumbnailEditor(null);
    renderItemImageEditor(null);
    renderItemVideoEditor(null);
    renderMarkdownPreview();
    $("item-submit").textContent = "配布物を追加";
    $("item-cancel").hidden = true;
  }

  async function saveItem(event) {
    event.preventDefault();
    if (!client || !isAdmin) return;
    const status = $("form-status");
    const button = $("item-submit");
    const id = $("item-id").value;
    const old = id ? items.find((item) => item.id === id) : null;
    if (id && !old) { status.textContent = "編集する配布物が見つかりません。"; return; }
    const file = $("item-file").files[0];
    const imageFiles = selectedImageUploads.map((upload) => upload.file);
    const videoFiles = selectedVideoUploads.map((upload) => upload.file);
    const keptImagePaths = (old?.imagePaths || []).filter((path) => !removedImagePaths.has(path));
    const keptVideoPaths = (old?.videoPaths || []).filter((path) => !removedVideoPaths.has(path));
    let url = $("item-url").value.trim();
    if (!file && !validHttpUrl(url)) { status.textContent = "配布ファイルか有効なURLを指定してください。"; return; }
    if (file && file.size > 50 * 1024 * 1024) { status.textContent = "ファイルは50 MB以下にしてください。"; return; }
    if (imageFiles.some((image) => !validImage(image)) || (selectedThumbnailUpload && !validImage(selectedThumbnailUpload.file))) {
      status.textContent = "画像はPNG、JPEG、WebP、GIFのいずれかで、各5 MB以下にしてください。";
      return;
    }
    if (videoFiles.some((video) => !validVideo(video))) {
      status.textContent = "動画はMP4またはWebMで、1本50 MB以下にしてください。";
      return;
    }
    const description = $("item-description").value.trim();
    const allowedImageUrls = new Set([...keptImagePaths, ...selectedImageUploads.map((upload) => upload.path)].map((path) => publicFileUrl("item-images", path)));
    const ownImageBase = `${config.url.replace(/\/$/, "")}/storage/v1/object/public/item-images/`;
    const embeddedImageUrls = [...description.matchAll(/!\[[^\]\n]*\]\((https?:\/\/[^)\s]+)\)/g)].map((match) => match[1]);
    if (embeddedImageUrls.some((imageUrl) => imageUrl.startsWith(ownImageBase) && !allowedImageUrls.has(imageUrl))) {
      status.textContent = "説明内に、削除または選択解除した画像があります。画像を選び直すか、説明からその画像を外してください。";
      return;
    }
    const allowedVideoUrls = new Set([...keptVideoPaths, ...selectedVideoUploads.map((upload) => upload.path)].map((path) => publicFileUrl("item-videos", path)));
    const ownVideoBase = `${config.url.replace(/\/$/, "")}/storage/v1/object/public/item-videos/`;
    if (embeddedImageUrls.some((videoUrl) => videoUrl.startsWith(ownVideoBase) && !allowedVideoUrls.has(videoUrl))) {
      status.textContent = "説明内に、削除または選択解除した動画があります。動画を選び直すか、説明からその動画を外してください。";
      return;
    }
    button.disabled = true;
    status.textContent = file || imageFiles.length || videoFiles.length || selectedThumbnailUpload ? "アップロード中..." : "保存中...";
    let newPath = null;
    const newImagePaths = [];
    const newVideoPaths = [];
    let saved = false;
    try {
      let storagePath = old?.storagePath || null;
      if (file) {
        const safeName = file.name.normalize("NFKC").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "file";
        newPath = `${crypto.randomUUID()}-${safeName}`;
        const { error } = await client.storage.from("downloads").upload(newPath, file, { upsert: false, contentType: file.type || "application/octet-stream" });
        if (error) throw error;
        url = publicFileUrl("downloads", newPath, file.name);
        storagePath = newPath;
      } else if (old && url !== old.downloadUrl) {
        storagePath = null;
      }
      for (const upload of selectedImageUploads) {
        const { error } = await client.storage.from("item-images").upload(upload.path, upload.file, { upsert: false, contentType: upload.file.type });
        if (error) throw error;
        newImagePaths.push(upload.path);
      }
      if (selectedThumbnailUpload) {
        const upload = selectedThumbnailUpload;
        const { error } = await client.storage.from("item-images").upload(upload.path, upload.file, { upsert: false, contentType: upload.file.type });
        if (error) throw error;
        newImagePaths.push(upload.path);
      }
      for (const upload of selectedVideoUploads) {
        const { error } = await client.storage.from("item-videos").upload(upload.path, upload.file, { upsert: false, contentType: upload.file.type });
        if (error) throw error;
        newVideoPaths.push(upload.path);
      }
      const thumbnailPath = selectedThumbnailUpload?.path || (removeThumbnail ? null : old?.thumbnailPath || null);
      const imagePaths = [...keptImagePaths, ...selectedImageUploads.map((upload) => upload.path)];
      const videoPaths = [...keptVideoPaths, ...newVideoPaths];
      const payload = {
        title: $("item-title").value.trim(), category: $("item-category").value.trim(),
        description, version: $("item-version").value.trim(),
        tags: $("item-tags").value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10),
        download_url: url, storage_path: storagePath,
        thumbnail_path: thumbnailPath, image_paths: imagePaths, video_paths: videoPaths, updated_at: new Date().toISOString()
      };
      const query = id ? client.from("items").update(payload).eq("id", id) : client.from("items").insert(payload);
      const { error } = await query;
      if (error) throw error;
      saved = true;
      if (old?.storagePath && old.storagePath !== storagePath) await client.storage.from("downloads").remove([old.storagePath]);
      const unusedImagePaths = [...new Set([...removedImagePaths, ...(old?.thumbnailPath && old.thumbnailPath !== thumbnailPath ? [old.thumbnailPath] : [])])]
        .filter((path) => path !== thumbnailPath && !imagePaths.includes(path));
      if (unusedImagePaths.length) await client.storage.from("item-images").remove(unusedImagePaths);
      if (removedVideoPaths.size) await client.storage.from("item-videos").remove([...removedVideoPaths]);
      stopEdit();
      status.textContent = "保存しました。";
      await loadItems();
    } catch (error) {
      if (!saved && newPath) await client.storage.from("downloads").remove([newPath]);
      if (!saved && newImagePaths.length) await client.storage.from("item-images").remove(newImagePaths);
      if (!saved && newVideoPaths.length) await client.storage.from("item-videos").remove(newVideoPaths);
      status.textContent = message(error);
    } finally {
      button.disabled = false;
    }
  }

  function guestSecret(id) {
    try { return localStorage.getItem(`kamabe-comment-${id}`); } catch { return null; }
  }

  function saveGuestSecret(id, secret) {
    try { localStorage.setItem(`kamabe-comment-${id}`, secret); return true; } catch { return false; }
  }

  function randomSecret() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function profileLinks(profile) {
    const links = el("div", "profile-links");
    for (const [label, key] of [["Discord", "discord_url"], ["GitHub", "github_url"], ["X", "x_url"], ["YouTube", "youtube_url"]]) {
      const url = profile[key];
      if (!validHttpUrl(url || "")) continue;
      const link = el("a", "", `${label} ↗`);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      links.append(link);
    }
    return links;
  }

  async function openPublicProfile(id, fallbackName = "ユーザー") {
    if (!client) return;
    const { data, error } = await client.from("profiles").select("*").eq("id", id).maybeSingle();
    if (error) return;
    const content = $("public-profile-content");
    content.replaceChildren();
    const heading = el("div", "public-profile-heading");
    if (data?.avatar_path) {
      const img = el("img", "avatar-large");
      img.src = publicFileUrl("avatars", data.avatar_path);
      img.alt = "";
      heading.append(img);
    }
    heading.append(el("strong", "", data?.display_name || fallbackName));
    content.append(heading);
    if (data) content.append(profileLinks(data));
    else content.append(el("p", "profile-empty", "プロフィールはまだ設定されていません。"));
    $("public-profile-dialog").showModal();
  }

  async function loadComments(itemId, panel) {
    if (!client) return;
    panel.replaceChildren(el("p", "comments-status", "読み込み中..."));
    const { data, error } = await client.from("comments")
      .select("id,item_id,author_id,author_name,body,created_at,updated_at")
      .eq("item_id", itemId).order("created_at", { ascending: true });
    if (error) { panel.replaceChildren(el("p", "comments-status", `コメントを読み込めませんでした。${message(error)}`)); return; }
    const authorIds = [...new Set(data.map((row) => row.author_id).filter(Boolean))];
    let profiles = new Map();
    if (authorIds.length) {
      const result = await client.from("profiles").select("id,display_name,avatar_path,discord_url,github_url,x_url,youtube_url").in("id", authorIds);
      if (!result.error) profiles = new Map(result.data.map((profile) => [profile.id, profile]));
    }
    panel.replaceChildren();
    const heading = el("h4", "comments-title", `コメント (${data.length})`);
    panel.append(heading);
    if (!data.length) panel.append(el("p", "comments-status", "まだコメントはありません。"));
    for (const row of data) panel.append(renderComment(row, profiles.get(row.author_id), itemId, panel));
    panel.append(createCommentForm(itemId, panel));
    window.kamabeReactions?.load(itemId);
  }

  function renderComment(row, profile, itemId, panel) {
    const article = el("article", "comment");
    const top = el("div", "comment-top");
    if (profile?.avatar_path) {
      const img = el("img", "comment-avatar");
      img.src = publicFileUrl("avatars", profile.avatar_path);
      img.alt = "";
      top.append(img);
    }
    const name = row.author_id
      ? el("button", "comment-author", profile?.display_name || row.author_name || "ユーザー")
      : el("span", "comment-author", row.author_name || "匿名さん");
    if (row.author_id) {
      name.type = "button";
      name.addEventListener("click", () => {
        if (currentUser?.id === row.author_id) openMyPage();
        else openPublicProfile(row.author_id, row.author_name || "ユーザー");
      });
    }
    top.append(name);
    if (!row.author_id) top.append(el("span", "guest-label", "ゲスト"));
    top.append(el("time", "comment-date", new Date(row.created_at).toLocaleDateString("ja-JP")));
    const body = el("p", "comment-body", row.body);
    article.append(top, body);
    if (window.kamabeReactions) article.append(window.kamabeReactions.mount("comment", row.id, itemId));
    if ((currentUser && row.author_id === currentUser.id) || isAdmin || (!row.author_id && guestSecret(row.id))) {
      const actions = el("div", "comment-actions");
      const edit = el("button", "", "編集");
      const remove = el("button", "", "削除");
      edit.type = remove.type = "button";
      edit.addEventListener("click", () => editComment(row, article, itemId, panel));
      remove.addEventListener("click", () => deleteComment(row, itemId, panel));
      actions.append(edit, remove);
      article.append(actions);
    }
    return article;
  }

  function createCommentForm(itemId, panel) {
    const form = el("form", "comment-form");
    const name = el("input", "comment-name");
    name.type = "text";
    name.maxLength = 40;
    name.placeholder = "お名前（省略可）";
    name.setAttribute("aria-label", "お名前（省略可）");
    try { name.value = localStorage.getItem("kamabe-guest-name") || ""; } catch { /* storage unavailable */ }
    if (!currentUser) form.append(name);
    const body = el("textarea", "comment-input");
    body.rows = 3;
    body.maxLength = 1000;
    body.required = true;
    body.placeholder = "コメントを書く";
    body.setAttribute("aria-label", "コメントを書く");
    const status = el("p", "comment-form-status");
    status.setAttribute("role", "status");
    const submit = el("button", "primary-button", "投稿する");
    submit.type = "submit";
    form.append(body, status, submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = body.value.trim();
      if (!text) return;
      submit.disabled = true;
      status.textContent = "投稿中...";
      try {
        if (currentUser) {
          const authorName = currentProfile?.display_name || currentUser.email?.split("@")[0] || "ユーザー";
          const { error } = await client.from("comments").insert({ item_id: itemId, author_id: currentUser.id, author_name: authorName, body: text });
          if (error) throw error;
        } else {
          const authorName = name.value.trim() || "匿名さん";
          const secret = randomSecret();
          const { data: id, error } = await client.rpc("create_guest_comment", { p_item_id: itemId, p_name: authorName, p_body: text, p_secret: secret });
          if (error) throw error;
          if (!saveGuestSecret(id, secret)) status.textContent = "投稿しました。このブラウザでは編集用の鍵を保存できませんでした。";
          try { localStorage.setItem("kamabe-guest-name", name.value.trim()); } catch { /* storage unavailable */ }
        }
        await loadComments(itemId, panel);
      } catch (error) { status.textContent = message(error); }
      finally { submit.disabled = false; }
    });
    return form;
  }

  function editComment(row, article, itemId, panel) {
    const form = el("form", "comment-edit-form");
    let name = null;
    if (!row.author_id && !isAdmin) {
      name = el("input", "comment-name");
      name.type = "text";
      name.maxLength = 40;
      name.value = row.author_name;
      name.setAttribute("aria-label", "お名前");
      form.append(name);
    }
    const body = el("textarea", "comment-input");
    body.rows = 3;
    body.maxLength = 1000;
    body.required = true;
    body.value = row.body;
    body.setAttribute("aria-label", "コメントを編集");
    const status = el("p", "comment-form-status");
    status.setAttribute("role", "status");
    const save = el("button", "primary-button", "保存");
    save.type = "submit";
    const cancel = el("button", "secondary-button", "やめる");
    cancel.type = "button";
    cancel.addEventListener("click", () => loadComments(itemId, panel));
    form.append(body, status, save, cancel);
    article.replaceChildren(form);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = body.value.trim();
      const authorName = name?.value.trim() || row.author_name;
      if (!text || !authorName) { status.textContent = "名前とコメントを入力してください。"; return; }
      save.disabled = true;
      try {
        if (!row.author_id && !isAdmin) {
          const { data, error } = await client.rpc("edit_guest_comment", { p_comment_id: row.id, p_secret: guestSecret(row.id), p_name: authorName, p_body: text });
          if (error || !data) throw error || new Error("編集用の鍵を確認できませんでした。");
        } else {
          const { error } = await client.from("comments").update({ body: text, author_name: authorName, updated_at: new Date().toISOString() }).eq("id", row.id);
          if (error) throw error;
        }
        await loadComments(itemId, panel);
      } catch (error) { status.textContent = message(error); }
      finally { save.disabled = false; }
    });
  }

  async function deleteComment(row, itemId, panel) {
    if (!window.confirm("このコメントを削除しますか？")) return;
    try {
      if (!row.author_id && !isAdmin) {
        const { data, error } = await client.rpc("delete_guest_comment", { p_comment_id: row.id, p_secret: guestSecret(row.id) });
        if (error || !data) throw error || new Error("削除用の鍵を確認できませんでした。");
        try { localStorage.removeItem(`kamabe-comment-${row.id}`); } catch { /* storage unavailable */ }
      } else {
        const { error } = await client.from("comments").delete().eq("id", row.id);
        if (error) throw error;
      }
      await loadComments(itemId, panel);
    } catch (error) { window.alert(message(error)); }
  }

  $("login-open").addEventListener("click", () => currentUser ? openMyPage() : openLogin());
  $("login-close").addEventListener("click", () => $("login-dialog").close());
  $("my-page-close").addEventListener("click", () => $("my-page-dialog").close());
  $("public-profile-close").addEventListener("click", () => $("public-profile-dialog").close());
  $("profile-form").addEventListener("submit", saveProfile);
  $("item-form").addEventListener("submit", saveItem);
  $("admin-toggle").addEventListener("click", () => setAdminExpanded($("admin-content").hidden));
  $("item-description").addEventListener("input", renderMarkdownPreview);
  $("item-thumbnail").addEventListener("change", updateSelectedThumbnailUpload);
  $("item-images").addEventListener("change", updateSelectedImageUploads);
  $("item-videos").addEventListener("change", updateSelectedVideoUploads);
  $("item-cancel").addEventListener("click", () => { stopEdit(); $("form-status").textContent = ""; });
  $("profile-logout").addEventListener("click", async () => { if (client) await client.auth.signOut(); $("my-page-dialog").close(); await refreshAuth(); });
  $("logout-button").addEventListener("click", async () => { if (client) await client.auth.signOut(); await refreshAuth(); });
  $("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) return;
    $("login-error").textContent = "ログイン中...";
    const { error } = await client.auth.signInWithPassword({ email: $("login-email").value.trim(), password: $("login-password").value });
    if (error) { $("login-error").textContent = message(error); return; }
    $("login-password").value = "";
    await refreshAuth();
  });
  $("signup-button").addEventListener("click", async () => {
    if (!client) return;
    if (!$("login-form").reportValidity()) return;
    $("login-error").textContent = "登録中...";
    const { data, error } = await client.auth.signUp({
      email: $("login-email").value.trim(), password: $("login-password").value,
      options: { emailRedirectTo: window.kamabeSiteRoot || location.href.split("#")[0] }
    });
    $("login-error").textContent = error ? message(error) : data.session ? "登録しました。" : "確認メールを開いて登録を完了してください。";
    if (data?.session) { $("login-password").value = ""; await refreshAuth(); }
  });
  window.addEventListener("kamabe:comments-open", (event) => loadComments(event.detail.itemId, event.detail.panel));
  window.addEventListener("kamabe:profile-updated", () => document.querySelectorAll(".comments-panel:not([hidden])").forEach((panel) => {
    const itemId = panel.closest(".item-detail-dialog")?.dataset.itemId;
    if (itemId) loadComments(itemId, panel);
  }));

  if (client) {
    loadItems();
    refreshAuth();
    client.auth.onAuthStateChange(() => { setTimeout(refreshAuth, 0); });
    const profileId = new URL(location.href).searchParams.get("profile");
    if (profileId && /^[0-9a-f-]{36}$/i.test(profileId)) openPublicProfile(profileId);
  }
})();
