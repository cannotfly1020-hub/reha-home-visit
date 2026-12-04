/** 拡大率と切り抜き枠。座標は表示上のCSSピクセル。確定時だけ元画像から切り出す。 */

import { cropImageDataUrl } from "./image-processor.js";

const MIN_FRAME = 48;

export function createCropper(root, { onToggle } = {}) {
  const canvas = root.querySelector("#crop-canvas");
  const zoomInput = root.querySelector("#crop-zoom");
  const zoomLabel = root.querySelector("#crop-zoom-label");
  const ctx = canvas.getContext("2d");
  let image = null;
  let session = null;
  let openToken = 0;
  let stageW = 0;
  let stageH = 0;
  let iw = 1;
  let ih = 1;
  let zoom = 1;
  let ratio = "4:3";
  let frame = { x: 0, y: 0, w: 1, h: 1 };
  let ix = 0;
  let iy = 0;
  let drawW = 1;
  let drawH = 1;
  let drag = null;

  root.addEventListener("click", onClick);
  zoomInput.addEventListener("input", () => {
    if (!image || !session) return;
    setZoom(Number(zoomInput.value));
    session.dirty = true;
  });
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  window.addEventListener("keydown", (event) => {
    if (root.hidden || event.key !== "Escape") return;
    event.preventDefault();
    requestClose();
  });
  window.addEventListener("resize", () => {
    if (root.hidden || !image) return;
    const rect = sourceRect();
    measure();
    layoutFromRect(rect);
    draw();
  });

  function open(options) {
    const token = ++openToken;
    session = {
      src: options.src,
      onApply: options.onApply,
      onReset: options.onReset,
      onClose: options.onClose,
      dirty: false,
    };
    image = null;
    drag = null;
    root.hidden = false;
    if (typeof onToggle === "function") onToggle();
    setBusy(true);
    loadImage(options.src)
      .then(async (img) => {
        if (token !== openToken) return;
        image = img;
        iw = img.naturalWidth || img.width;
        ih = img.naturalHeight || img.height;
        const initial = options.initialCrop;
        ratio = initial?.ratio || "4:3";
        zoom = clamp(initial?.zoom || 1, 1, 3);
        syncRatioButtons();
        syncZoomControls();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (token !== openToken) return;
        measure();
        if (initial && Number.isFinite(initial.sw) && Number.isFinite(initial.sh)) {
          layoutFromRect(initial);
        } else {
          layoutFresh();
        }
        setBusy(false);
        draw();
        const closeButton = root.querySelector("[data-crop-action='close']");
        if (closeButton) closeButton.focus();
      })
      .catch(() => {
        if (token !== openToken) return;
        window.alert("写真を開けませんでした。");
        dismiss(null);
      });
  }

  function requestClose() {
    if (session?.dirty && !window.confirm("切り抜きを確定せずに閉じますか？")) return;
    dismiss(null);
  }

  function dismiss(payload) {
    openToken += 1;
    const applyCb = session && session.onApply;
    const closeCb = session && session.onClose;
    root.hidden = true;
    image = null;
    drag = null;
    session = null;
    canvas.classList.remove("is-dragging");
    if (typeof onToggle === "function") onToggle();
    if (payload && applyCb) applyCb(payload);
    if (typeof closeCb === "function") closeCb();
  }

  function onClick(event) {
    const ratioButton = event.target.closest("[data-crop-ratio]");
    if (ratioButton && image && session) {
      const nextRatio = ratioButton.dataset.cropRatio;
      if (nextRatio === ratio) return;
      if (nextRatio === "free") {
        ratio = "free";
        syncRatioButtons();
        session.dirty = true;
        draw();
        return;
      }
      const center = sourceCenter();
      ratio = nextRatio;
      syncRatioButtons();
      layoutFresh();
      focusSourcePoint(center.x, center.y);
      session.dirty = true;
      draw();
      return;
    }
    const action = event.target.closest("[data-crop-action]")?.dataset.cropAction;
    if (action === "close") requestClose();
    else if (action === "reset") resetOriginal();
    else if (action === "apply") applyCrop();
  }

  function resetOriginal() {
    if (!session) return;
    const cb = session.onReset;
    session.dirty = false;
    dismiss(null);
    if (typeof cb === "function") cb();
  }

  async function applyCrop() {
    if (!image || !session) return;
    const rect = clampedSourceRect();
    const full =
      rect.sx <= 1 && rect.sy <= 1 && rect.sw >= iw - 2 && rect.sh >= ih - 2;
    setBusy(true);
    try {
      const dataUrl = full ? session.src : await cropImageDataUrl(session.src, rect);
      const crop = full
        ? null
        : {
            ratio,
            zoom: Math.round(zoom * 100) / 100,
            sx: Math.round(rect.sx * 10) / 10,
            sy: Math.round(rect.sy * 10) / 10,
            sw: Math.round(rect.sw * 10) / 10,
            sh: Math.round(rect.sh * 10) / 10,
          };
      session.dirty = false;
      dismiss({ dataUrl, crop });
    } catch {
      window.alert("切り抜きに失敗しました。");
      setBusy(false);
    }
  }

  function setBusy(busy) {
    const apply = root.querySelector("[data-crop-action='apply']");
    if (apply) apply.disabled = busy;
  }

  function setZoom(next) {
    const center = sourceCenter();
    zoom = clamp(next, 1, 3);
    syncZoomControls();
    placeImage();
    if (ratio !== "free") frame = fixedFrame();
    focusSourcePoint(center.x, center.y);
    if (ratio === "free") clampFrame();
    draw();
  }

  function syncZoomControls() {
    zoomInput.value = String(zoom);
    zoomLabel.textContent = `${zoom.toFixed(1)}倍`;
  }

  function syncRatioButtons() {
    for (const button of root.querySelectorAll("[data-crop-ratio]")) {
      button.setAttribute("aria-pressed", button.dataset.cropRatio === ratio ? "true" : "false");
    }
  }

  function measure() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 640;
    const height = canvas.clientHeight || 420;
    stageW = width;
    stageH = height;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function containScale() {
    const box = stageBox();
    return Math.min(box.w / iw, box.h / ih);
  }

  function stageBox() {
    return {
      x: 20,
      y: 20,
      w: Math.max(MIN_FRAME, stageW - 40),
      h: Math.max(MIN_FRAME, stageH - 40),
    };
  }

  function placeImage() {
    const scale = containScale() * zoom;
    drawW = iw * scale;
    drawH = ih * scale;
  }

  function fixedFrame() {
    const contain = containScale();
    const baseW = iw * contain;
    const baseH = ih * contain;
    const target = ratio === "1:1" ? 1 : 4 / 3;
    let w = baseW;
    let h = w / target;
    if (h > baseH) {
      h = baseH;
      w = h * target;
    }
    return {
      x: (stageW - w) / 2,
      y: (stageH - h) / 2,
      w: Math.max(1, w),
      h: Math.max(1, h),
    };
  }

  function layoutFresh() {
    placeImage();
    ix = (stageW - drawW) / 2;
    iy = (stageH - drawH) / 2;
    frame = ratio === "free" ? { x: ix, y: iy, w: drawW, h: drawH } : fixedFrame();
    clampFrame();
    clampPan();
  }

  function layoutFromRect(rect) {
    placeImage();
    if (ratio === "free") {
      const scale = drawW / iw;
      frame = {
        x: 0,
        y: 0,
        w: Math.max(MIN_FRAME, rect.sw * scale),
        h: Math.max(MIN_FRAME, rect.sh * scale),
      };
      frame.x = (stageW - frame.w) / 2;
      frame.y = (stageH - frame.h) / 2;
    } else {
      frame = fixedFrame();
    }
    focusSourcePoint(rect.sx + rect.sw / 2, rect.sy + rect.sh / 2);
    if (ratio === "free") clampFrame();
  }

  function focusSourcePoint(sx, sy) {
    const scale = drawW / iw;
    ix = frame.x + frame.w / 2 - sx * scale;
    iy = frame.y + frame.h / 2 - sy * scale;
    clampPan();
  }

  function sourceCenter() {
    const scale = drawW / iw || 1;
    return {
      x: (frame.x + frame.w / 2 - ix) / scale,
      y: (frame.y + frame.h / 2 - iy) / scale,
    };
  }

  function sourceRect() {
    const scale = drawW / iw || 1;
    return {
      sx: (frame.x - ix) / scale,
      sy: (frame.y - iy) / scale,
      sw: frame.w / scale,
      sh: frame.h / scale,
    };
  }

  function clampedSourceRect() {
    const rect = sourceRect();
    const sx = clamp(rect.sx, 0, iw - 1);
    const sy = clamp(rect.sy, 0, ih - 1);
    const sw = clamp(rect.sw, 1, iw - sx);
    const sh = clamp(rect.sh, 1, ih - sy);
    return { sx, sy, sw, sh };
  }

  function clampPan() {
    const minX = frame.x + frame.w - drawW;
    const maxX = frame.x;
    const minY = frame.y + frame.h - drawH;
    const maxY = frame.y;
    if (minX <= maxX) ix = clamp(ix, minX, maxX);
    else ix = (stageW - drawW) / 2;
    if (minY <= maxY) iy = clamp(iy, minY, maxY);
    else iy = (stageH - drawH) / 2;
  }

  function clampFrame() {
    const bounds = intersection(
      { x: ix, y: iy, w: drawW, h: drawH },
      { x: 8, y: 8, w: Math.max(MIN_FRAME, stageW - 16), h: Math.max(MIN_FRAME, stageH - 16) },
    );
    if (bounds.w < 8 || bounds.h < 8) return;
    frame.w = clamp(frame.w, Math.min(MIN_FRAME, bounds.w), bounds.w);
    frame.h = clamp(frame.h, Math.min(MIN_FRAME, bounds.h), bounds.h);
    frame.x = clamp(frame.x, bounds.x, bounds.x + bounds.w - frame.w);
    frame.y = clamp(frame.y, bounds.y, bounds.y + bounds.h - frame.h);
  }

  function onPointerDown(event) {
    if (!image || !session) return;
    event.preventDefault();
    const point = pointerPoint(event);
    const handle = ratio === "free" ? hitHandle(point.x, point.y) : "";
    const inside = pointInFrame(point.x, point.y);
    drag = {
      mode: handle ? "resize" : ratio === "free" && inside ? "frame" : "pan",
      handle,
      x: point.x,
      y: point.y,
      ix,
      iy,
      frame: { ...frame },
    };
    canvas.classList.add("is-dragging");
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* キャプチャできない環境でも、移動量は pointermove で追う */
    }
  }

  function onPointerMove(event) {
    if (!image) return;
    const point = pointerPoint(event);
    if (!drag) {
      canvas.style.cursor = cursorFor(point);
      return;
    }
    event.preventDefault();
    const dx = point.x - drag.x;
    const dy = point.y - drag.y;
    if (drag.mode === "pan") {
      ix = drag.ix + dx;
      iy = drag.iy + dy;
      clampPan();
    } else if (drag.mode === "frame") {
      frame = { ...drag.frame, x: drag.frame.x + dx, y: drag.frame.y + dy };
      clampFrame();
    } else {
      frame = resizeFrame(drag.handle, drag.frame, point.x, point.y);
      clampFrame();
    }
    session.dirty = true;
    draw();
  }

  function endDrag(event) {
    if (!drag) return;
    drag = null;
    canvas.classList.remove("is-dragging");
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      /* 未取得のときは何もしない */
    }
    draw();
  }

  function resizeFrame(handle, start, x, y) {
    let left = start.x;
    let top = start.y;
    let right = start.x + start.w;
    let bottom = start.y + start.h;
    if (handle.includes("n")) top = y;
    if (handle.includes("s")) bottom = y;
    if (handle.includes("w")) left = x;
    if (handle.includes("e")) right = x;
    if (right - left < MIN_FRAME) {
      if (handle.includes("w")) left = right - MIN_FRAME;
      else right = left + MIN_FRAME;
    }
    if (bottom - top < MIN_FRAME) {
      if (handle.includes("n")) top = bottom - MIN_FRAME;
      else bottom = top + MIN_FRAME;
    }
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  function hitHandle(x, y) {
    const size = 14;
    const points = {
      nw: [frame.x, frame.y],
      n: [frame.x + frame.w / 2, frame.y],
      ne: [frame.x + frame.w, frame.y],
      e: [frame.x + frame.w, frame.y + frame.h / 2],
      se: [frame.x + frame.w, frame.y + frame.h],
      s: [frame.x + frame.w / 2, frame.y + frame.h],
      sw: [frame.x, frame.y + frame.h],
      w: [frame.x, frame.y + frame.h / 2],
    };
    for (const [name, point] of Object.entries(points)) {
      if (Math.abs(x - point[0]) <= size && Math.abs(y - point[1]) <= size) return name;
    }
    return "";
  }

  function cursorFor(point) {
    if (ratio !== "free") return "grab";
    const handle = hitHandle(point.x, point.y);
    if (handle === "n" || handle === "s") return "ns-resize";
    if (handle === "e" || handle === "w") return "ew-resize";
    if (handle === "nw" || handle === "se") return "nwse-resize";
    if (handle === "ne" || handle === "sw") return "nesw-resize";
    if (pointInFrame(point.x, point.y)) return "move";
    return "grab";
  }

  function pointInFrame(x, y) {
    return x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h;
  }

  function pointerPoint(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function draw() {
    ctx.clearRect(0, 0, stageW, stageH);
    ctx.fillStyle = "#1b2c31";
    ctx.fillRect(0, 0, stageW, stageH);
    if (!image) return;
    ctx.drawImage(image, ix, iy, drawW, drawH);
    ctx.save();
    ctx.fillStyle = "rgba(12, 24, 28, 0.55)";
    ctx.beginPath();
    ctx.rect(0, 0, stageW, stageH);
    ctx.rect(frame.x, frame.y, frame.w, frame.h);
    ctx.fill("evenodd");
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const step of [1, 2]) {
      const x = frame.x + (frame.w * step) / 3;
      const y = frame.y + (frame.h * step) / 3;
      ctx.moveTo(x, frame.y);
      ctx.lineTo(x, frame.y + frame.h);
      ctx.moveTo(frame.x, y);
      ctx.lineTo(frame.x + frame.w, y);
    }
    ctx.stroke();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(frame.x + 1, frame.y + 1, frame.w - 2, frame.h - 2);
    if (ratio === "free") drawHandles();
  }

  function drawHandles() {
    const points = [
      [frame.x, frame.y],
      [frame.x + frame.w / 2, frame.y],
      [frame.x + frame.w, frame.y],
      [frame.x + frame.w, frame.y + frame.h / 2],
      [frame.x + frame.w, frame.y + frame.h],
      [frame.x + frame.w / 2, frame.y + frame.h],
      [frame.x, frame.y + frame.h],
      [frame.x, frame.y + frame.h / 2],
    ];
    ctx.fillStyle = "#ffffff";
    for (const [x, y] of points) {
      ctx.fillRect(x - 5, y - 5, 10, 10);
      ctx.strokeStyle = "#0f766e";
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 5, y - 5, 10, 10);
    }
  }

  return { open };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function intersection(a, b) {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  return { x, y, w: right - x, h: bottom - y };
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("画像を読み込めません"));
    img.src = src;
  });
}
