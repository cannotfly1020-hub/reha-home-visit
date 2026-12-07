/** 写真カードと定型文チップ、サブ写真の表示。 */

import { LOCATION_TAGS, phrasesFor } from "./templates.js";

export function photoCardFacts(photo, index, total) {
  const tag = photo && photo.locationTag ? photo.locationTag : "";
  return {
    id: photo ? photo.id : "",
    hasSub: Boolean(photo && photo.sub),
    phraseCount: tag ? phrasesFor(tag).length : 0,
    canMoveUp: index > 0,
    canMoveDown: index < total - 1,
  };
}

export function createPhotoBoard(ctx) {
  const { h } = ctx;

  function fillChips(container, photo) {
    container.replaceChildren();
    if (!photo.locationTag) {
      container.append(h("p", { class: "hint" }, "場所を選ぶと、よく使う所見が表示されます。"));
      return;
    }
    for (const phrase of phrasesFor(photo.locationTag)) {
      const button = h("button", { type: "button", class: "chip", "data-action": "chip", "data-id": photo.id }, phrase);
      button.dataset.phrase = phrase;
      container.append(button);
    }
  }

  function renderSlot(photo, slot, role) {
    const label = role === "sub" ? "サブ" : "メイン";
    const img = h("img", { class: "photo-thumb", src: ctx.slotDisplay(slot), alt: `${label}写真` });
    img.addEventListener("click", () => openMarkerFor(photo.id, role));
    const actions = [
      h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "crop", "data-id": photo.id, "data-slot": role }, "拡大・トリミング"),
      h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "mark", "data-id": photo.id, "data-slot": role }, "描き込み"),
    ];
    if (role === "sub") {
      actions.push(h("button", { type: "button", class: "btn btn-danger btn-small", "data-action": "remove-sub", "data-id": photo.id }, "サブを削除"));
    }
    return h("div", { class: "photo-slot" }, [
      h("p", { class: "slot-label" }, label),
      h("div", { class: "thumb-wrap" }, [img, slot.annotations.length ? h("span", { class: "mark-badge" }, "描き込みあり") : null]),
      h("div", { class: "slot-actions" }, actions),
    ]);
  }

  function renderPhotoCard(photo, index, total) {
    const select = h("select", { "data-field": "location", "data-id": photo.id, "aria-label": "場所" });
    select.append(h("option", { value: "" }, "場所を選択"));
    const tags = LOCATION_TAGS.slice();
    if (photo.locationTag && !tags.includes(photo.locationTag)) tags.push(photo.locationTag);
    for (const tag of tags) {
      const option = h("option", { value: tag }, tag);
      if (photo.locationTag === tag) option.selected = true;
      select.append(option);
    }
    const textarea = h("textarea", {
      "data-field": "comment",
      "data-id": photo.id,
      rows: "5",
      placeholder: "所見・提案を入力。下の定型文をクリックして追記できます。",
    });
    textarea.value = photo.comment;
    const chips = h("div", { class: "chips" });
    fillChips(chips, photo);
    const up = h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "up", "data-id": photo.id }, "上へ");
    const down = h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "down", "data-id": photo.id }, "下へ");
    if (index === 0) up.disabled = true;
    if (index === total - 1) down.disabled = true;
    const sideButton = photo.sub
      ? h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "swap", "data-id": photo.id }, "左右を入れ替え")
      : h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "add-sub", "data-id": photo.id }, "＋ 横に写真を追加");
    const cardClass = ["photo-card", photo.locationTag ? "has-tag" : "", photo.sub ? "has-sub" : ""].filter(Boolean).join(" ");
    return h("article", { class: cardClass, "data-photo-id": photo.id }, [
      h("div", { class: "photo-side" }, [
        h("div", { class: "slot-row" }, [renderSlot(photo, photo.main, "main"), photo.sub ? renderSlot(photo, photo.sub, "sub") : null]),
        sideButton,
        h("p", { class: "photo-zoom-hint" }, "写真をクリックすると描き込めます"),
      ]),
      h("div", { class: "photo-main" }, [
        select,
        textarea,
        h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "apply-measure", "data-id": photo.id }, "📋 調査票メモを反映"),
        chips,
        h("div", { class: "photo-tools" }, [
          up,
          down,
          h("button", { type: "button", class: "btn btn-danger btn-small", "data-action": "delete", "data-id": photo.id }, "削除"),
        ]),
      ]),
    ]);
  }

  function render() {
    const report = ctx.getReport();
    const list = ctx.photoList();
    list.replaceChildren();
    report.photos.forEach((photo, index) => list.append(renderPhotoCard(photo, index, report.photos.length)));
    ctx.updatePhotoCount();
  }

  function writePhotoComment(photo, { focus = false } = {}) {
    const textarea = document.querySelector(`[data-photo-id="${ctx.cssEscape(photo.id)}"] textarea`);
    if (!textarea) return;
    textarea.value = photo.comment;
    if (!focus) return;
    const end = photo.comment.length;
    textarea.focus();
    textarea.setSelectionRange(end, end);
  }

  function applyMeasureToPhoto(photo, { silent = false } = {}) {
    const report = ctx.getReport();
    if (!photo.locationTag) {
      if (!silent) ctx.toast("場所を選んでから調査票メモを反映してください");
      return "notag";
    }
    const memo = ctx.placeComment(photo.locationTag, report.measurements);
    if (!memo) {
      if (!silent) ctx.toast("該当場所の調査票メモが未入力です");
      return "empty";
    }
    if (photo.comment.includes(memo)) {
      if (!silent) ctx.toast("このカードには同じ調査票メモがすでに入っています");
      return "duplicate";
    }
    photo.comment = photo.comment.trim() ? `${photo.comment.replace(/\s+$/, "")}\n${memo}` : memo;
    writePhotoComment(photo, { focus: !silent });
    return "applied";
  }

  function applyFor(photoId) {
    const photo = ctx.findPhoto(photoId);
    if (!photo) return;
    if (applyMeasureToPhoto(photo) === "applied") ctx.markDirty();
  }

  function applyAll() {
    const report = ctx.getReport();
    if (!report.photos.length) {
      ctx.toast("写真カードがまだありません");
      return;
    }
    let applied = 0;
    for (const photo of report.photos) {
      if (applyMeasureToPhoto(photo, { silent: true }) === "applied") applied += 1;
    }
    if (!applied) {
      const hasMemo = report.photos.some((photo) => ctx.placeComment(photo.locationTag, report.measurements));
      ctx.toast(hasMemo ? "反映できる新しい調査票メモはありません" : "該当場所の調査票メモが未入力です");
      return;
    }
    ctx.markDirty();
    ctx.toast(`${applied}件のカードに調査票メモを反映しました`);
  }

  function insertChip(photoId, phrase) {
    const photo = ctx.findPhoto(photoId);
    if (!photo || !phrase) return;
    photo.comment = photo.comment.trim() ? `${photo.comment.replace(/\s+$/, "")}\n${phrase}` : phrase;
    const textarea = document.querySelector(`[data-photo-id="${ctx.cssEscape(photoId)}"] textarea`);
    if (textarea) {
      textarea.value = photo.comment;
      textarea.focus();
      const end = photo.comment.length;
      textarea.setSelectionRange(end, end);
    }
    ctx.markDirty();
  }

  function move(id, direction) {
    const report = ctx.getReport();
    const index = report.photos.findIndex((photo) => photo.id === id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= report.photos.length) return;
    const [item] = report.photos.splice(index, 1);
    report.photos.splice(next, 0, item);
    render();
    const action = direction < 0 ? "up" : "down";
    const button = document.querySelector(`[data-photo-id="${ctx.cssEscape(id)}"] [data-action="${action}"]`);
    if (button && !button.disabled) button.focus();
    ctx.markDirty();
  }

  function remove(id) {
    const report = ctx.getReport();
    const index = report.photos.findIndex((photo) => photo.id === id);
    if (index < 0) return;
    if (!window.confirm(`写真 ${index + 1} を削除しますか？`)) return;
    report.photos.splice(index, 1);
    render();
    ctx.markDirty();
  }

  function openMarkerFor(photoId, role = "main") {
    const photo = ctx.findPhoto(photoId);
    const slot = ctx.slotOf(photo, role);
    if (!slot) return;
    const title = document.getElementById("marker-title");
    title.textContent = role === "sub" ? "写真マーキング（サブ）" : "写真マーキング（メイン）";
    ctx.setMarkerReturnFocus(document.activeElement);
    ctx.marker().open({
      src: slot.originalImage,
      annotations: ctx.cloneReport(slot.annotations || []),
      onSave: (result) => {
        const current = ctx.slotOf(ctx.findPhoto(photoId), role);
        if (!current) return;
        current.annotations = result.annotations;
        current.annotatedImage = result.annotatedImage;
        render();
        ctx.markDirty();
        ctx.setMarkerReturnFocus(document.querySelector(`[data-photo-id="${ctx.cssEscape(photoId)}"] [data-action="mark"][data-slot="${role}"]`));
      },
      onClose: () => {
        title.textContent = "写真マーキング";
        const back = ctx.markerReturnFocus();
        if (back && back.isConnected && typeof back.focus === "function") back.focus();
      },
    });
  }

  function openCropFor(photoId, role = "main") {
    const photo = ctx.findPhoto(photoId);
    const slot = ctx.slotOf(photo, role);
    if (!slot) return;
    const title = document.getElementById("crop-title");
    title.textContent = role === "sub" ? "拡大・トリミング（サブ）" : "拡大・トリミング（メイン）";
    ctx.setMarkerReturnFocus(document.activeElement);
    ctx.cropper().open({
      src: slot.rawImage,
      initialCrop: slot.crop,
      onApply: (result) => {
        const current = ctx.slotOf(ctx.findPhoto(photoId), role);
        if (!current || ctx.sameCrop(current.crop, result.crop)) return;
        current.originalImage = result.dataUrl;
        current.crop = result.crop;
        current.annotations = [];
        current.annotatedImage = "";
        render();
        ctx.markDirty();
      },
      onReset: () => {
        const current = ctx.slotOf(ctx.findPhoto(photoId), role);
        if (!current) return;
        const unchanged = current.originalImage === current.rawImage && !current.annotations.length && !current.crop;
        current.originalImage = current.rawImage;
        current.crop = null;
        current.annotations = [];
        current.annotatedImage = "";
        render();
        if (!unchanged) ctx.markDirty();
        ctx.toast("元の画像に戻しました。");
      },
      onClose: () => {
        title.textContent = "拡大・トリミング";
        const back = ctx.markerReturnFocus();
        if (back && back.isConnected && typeof back.focus === "function") back.focus();
      },
    });
  }

  function swap(photoId) {
    const photo = ctx.findPhoto(photoId);
    if (!photo?.sub) return;
    const main = photo.main;
    photo.main = photo.sub;
    photo.sub = main;
    render();
    ctx.markDirty();
  }

  function removeSub(photoId) {
    const photo = ctx.findPhoto(photoId);
    if (!photo?.sub) return;
    if (!window.confirm("横の写真を削除しますか？")) return;
    photo.sub = null;
    render();
    ctx.markDirty();
  }

  function pickSub(photoId) {
    const photo = ctx.findPhoto(photoId);
    if (!photo || photo.sub || ctx.importing()) return;
    ctx.setSubTarget(photoId);
    ctx.subInput().click();
  }

  function isImageFile(file) {
    if (file.type && file.type.startsWith("image/")) return true;
    return /\.(png|jpe?g|gif|webp|bmp|heic|heif|avif)$/i.test(file.name || "");
  }

  async function addFiles(fileList) {
    if (ctx.importing()) return;
    const incoming = [...fileList];
    const files = incoming.filter(isImageFile);
    const skipped = incoming.length - files.length;
    if (!files.length) {
      ctx.toast("画像ファイルを選択してください。", "error");
      return;
    }
    ctx.setImporting(true);
    const dropzone = ctx.dropzone();
    const status = dropzone.querySelector(".drop-status");
    dropzone.classList.add("is-busy");
    dropzone.setAttribute("aria-busy", "true");
    try {
      const { results, errors } = await ctx.compress(files, {
        onProgress({ index, total }) {
          status.textContent = `圧縮中 ${index + 1} / ${total}`;
        },
      });
      const report = ctx.getReport();
      for (const item of results) report.photos.push(ctx.newPhoto(ctx.slotFromImage(item.originalImage)));
      if (results.length) {
        render();
        ctx.markDirty();
      }
      const failed = errors.length + skipped;
      if (results.length && failed) ctx.toast(`${results.length}枚を追加しました。読み込めないファイルが${failed}件あります。`);
      else if (results.length) ctx.toast(`${results.length}枚を追加しました。`);
      else ctx.toast("画像を読み込めませんでした。JPEG、PNG、WebPなどを選んでください。", "error");
    } finally {
      ctx.setImporting(false);
      dropzone.classList.remove("is-busy");
      dropzone.removeAttribute("aria-busy");
      status.textContent = "長辺1200pxのJPEGに自動圧縮します";
    }
  }

  async function addSub(photoId, fileList) {
    if (ctx.importing()) return;
    const incoming = [...fileList].filter(isImageFile);
    if (!incoming.length) {
      ctx.toast("画像ファイルを選択してください。", "error");
      return;
    }
    const photo = ctx.findPhoto(photoId);
    if (!photo) return;
    if (photo.sub) {
      ctx.toast("横の写真はすでにあります。入れ替えるときは、一度サブを削除してください。");
      return;
    }
    ctx.setImporting(true);
    try {
      const { results, errors } = await ctx.compress(incoming);
      const current = ctx.findPhoto(photoId);
      if (!current || current.sub) {
        if (current?.sub) ctx.toast("横の写真はすでにあります。入れ替えるときは、一度サブを削除してください。");
        return;
      }
      if (!results.length) {
        ctx.toast("画像を読み込めませんでした。JPEG、PNG、WebPなどを選んでください。", "error");
        return;
      }
      const report = ctx.getReport();
      current.sub = ctx.slotFromImage(results[0].originalImage);
      for (const item of results.slice(1)) report.photos.push(ctx.newPhoto(ctx.slotFromImage(item.originalImage)));
      render();
      ctx.markDirty();
      if (errors.length) ctx.toast("横の写真を追加しました。読み込めないファイルがあります。");
      else ctx.toast(results.length > 1 ? "横の写真を追加し、残りは新しいカードにしました。" : "横の写真を追加しました。");
    } finally {
      ctx.setImporting(false);
    }
  }

  function refreshChips(container, photo) {
    fillChips(container, photo);
  }

  function hasFiles(event) {
    return Boolean(event.dataTransfer && [...event.dataTransfer.types].includes("Files"));
  }

  function clearPhotoDropState() {
    ctx.dropzone().classList.remove("is-dragover");
    for (const item of ctx.photoList().querySelectorAll(".photo-card")) item.classList.remove("is-drop");
  }

  function attach() {
    const list = ctx.photoList();
    const zone = ctx.dropzone();
    const section = ctx.photoSection();
    const input = ctx.photoInput();
    const subInput = ctx.subInput();
    list.addEventListener("click", (event) => {
      const button = event.target.closest("[data-action]");
      if (!button) return;
      const id = button.dataset.id;
      const action = button.dataset.action;
      if (action === "chip") insertChip(id, button.dataset.phrase);
      else if (action === "apply-measure") applyFor(id);
      else if (action === "up") move(id, -1);
      else if (action === "down") move(id, 1);
      else if (action === "delete") remove(id);
      else if (action === "mark") openMarkerFor(id, button.dataset.slot || "main");
      else if (action === "crop") openCropFor(id, button.dataset.slot || "main");
      else if (action === "add-sub") pickSub(id);
      else if (action === "swap") swap(id);
      else if (action === "remove-sub") removeSub(id);
    });
    list.addEventListener("input", (event) => {
      const target = event.target;
      if (target.dataset.field !== "comment") return;
      const photo = ctx.findPhoto(target.dataset.id);
      if (!photo || photo.comment === target.value) return;
      photo.comment = target.value;
      ctx.markDirty();
    });
    list.addEventListener("change", (event) => {
      const target = event.target;
      if (target.dataset.field !== "location") return;
      const photo = ctx.findPhoto(target.dataset.id);
      if (!photo) return;
      photo.locationTag = target.value;
      const card = target.closest(".photo-card");
      card.classList.toggle("has-tag", Boolean(photo.locationTag));
      fillChips(card.querySelector(".chips"), photo);
      ctx.markDirty();
    });
    ctx.addPhotoButton().addEventListener("click", () => input.click());
    zone.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      input.click();
    });
    zone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        input.click();
      }
    });
    input.addEventListener("change", () => {
      if (input.files && input.files.length) addFiles(input.files);
      input.value = "";
    });
    subInput.addEventListener("change", () => {
      const targetId = ctx.subTarget();
      ctx.setSubTarget("");
      if (targetId && subInput.files && subInput.files.length) addSub(targetId, subInput.files);
      subInput.value = "";
    });
    section.addEventListener("dragover", (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      const card = event.target.closest ? event.target.closest(".photo-card") : null;
      zone.classList.toggle("is-dragover", !card);
      for (const item of list.querySelectorAll(".photo-card")) {
        const photo = ctx.findPhoto(item.dataset.photoId);
        item.classList.toggle("is-drop", item === card && Boolean(photo) && !photo.sub);
      }
    });
    section.addEventListener("dragleave", (event) => {
      if (!section.contains(event.relatedTarget)) clearPhotoDropState();
    });
    section.addEventListener("drop", (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const card = event.target.closest ? event.target.closest(".photo-card") : null;
      clearPhotoDropState();
      if (!event.dataTransfer.files.length) return;
      if (card) addSub(card.dataset.photoId, event.dataTransfer.files);
      else addFiles(event.dataTransfer.files);
    });
    window.addEventListener("dragover", (event) => {
      if (hasFiles(event)) event.preventDefault();
    });
    window.addEventListener("drop", (event) => {
      if (!hasFiles(event)) return;
      if (!event.target.closest || !event.target.closest("#sec-photos")) event.preventDefault();
    });
  }

  return {
    render,
    applyFor,
    applyAll,
    refreshChips,
    attach,
    renderPhotoCard,
  };
}
