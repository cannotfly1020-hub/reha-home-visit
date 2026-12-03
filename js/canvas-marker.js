/** 元画像の上に線・矢印・丸・手書きを載せる。座標は圧縮後画像のピクセル。 */

const COLORS = [
  { id: "#e11d48", label: "赤" },
  { id: "#2563eb", label: "青" },
  { id: "#eab308", label: "黄" },
];

const WIDTHS = [
  { id: 8, label: "細" },
  { id: 16, label: "中" },
  { id: 28, label: "太" },
];

const TOOLS = [
  { id: "line", label: "直線" },
  { id: "arrow", label: "矢印" },
  { id: "circle", label: "丸囲み" },
  { id: "freehand", label: "フリーハンド" },
];

export function createCanvasMarker(root, { onToggle } = {}) {
  const canvas = root.querySelector("#marker-canvas");
  const status = root.querySelector("#marker-status");
  let tool = "line";
  let color = "#e11d48";
  let width = 16;
  let image = null;
  let draft = null;
  let session = null;
  let openToken = 0;
  let activePointer = null;
  let raf = 0;

  root.querySelector(".modal-backdrop").addEventListener("click", () => requestClose());
  root.addEventListener("click", onToolbarClick);
  canvas.addEventListener("pointerdown", onPointerDown, { passive: false });
  canvas.addEventListener("pointermove", onPointerMove, { passive: false });
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  window.addEventListener("keydown", (event) => {
    if (root.hidden) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      undo();
    }
  });

  function setPressed(selector, button) {
    for (const el of root.querySelectorAll(selector)) {
      el.setAttribute("aria-pressed", el === button ? "true" : "false");
    }
  }

  function setToolsEnabled(enabled) {
    for (const el of root.querySelectorAll("[data-marker-action='undo'], [data-marker-action='clear'], [data-marker-action='save']")) {
      el.disabled = !enabled;
    }
  }

  function toolMeta() {
    return {
      tool: TOOLS.find((item) => item.id === tool)?.label || tool,
      color: COLORS.find((item) => item.id === color)?.label || "赤",
      width: WIDTHS.find((item) => item.id === width)?.label || "中",
    };
  }

  function setStatus(message) {
    if (message) {
      status.textContent = message;
      return;
    }
    const meta = toolMeta();
    const count = session ? session.annotations.length : 0;
    const size = image ? `${canvas.width}×${canvas.height}` : "";
    status.textContent = `${meta.tool} / ${meta.color} / ${meta.width}　描き込み ${count}件${size ? `　${size}` : ""}`;
  }

  async function open(options) {
    const token = ++openToken;
    session = {
      annotations: cloneData(options.annotations || []),
      onSave: options.onSave,
      onClose: options.onClose,
      dirty: false,
    };
    draft = null;
    image = null;
    activePointer = null;
    root.hidden = false;
    if (typeof onToggle === "function") onToggle();
    setToolsEnabled(false);
    setStatus("写真を読み込んでいます…");
    try {
      const img = await loadImage(options.src);
      if (token !== openToken) return;
      image = img;
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      setToolsEnabled(true);
      redraw();
      setStatus();
      const closeButton = root.querySelector("[data-marker-action='close']");
      if (closeButton) closeButton.focus();
    } catch {
      if (token !== openToken) return;
      window.alert("写真を開けませんでした。");
      dismiss(null);
    }
  }

  function requestClose() {
    if (session?.dirty && !window.confirm("描き込みを保存せずに閉じますか？")) return false;
    dismiss(null);
    return true;
  }

  function save() {
    if (!image || !session) return;
    if (draft) commitDraft();
    redraw();
    const annotatedImage = session.annotations.length ? canvas.toDataURL("image/jpeg", 0.86) : "";
    const annotations = cloneData(session.annotations);
    dismiss({ annotatedImage, annotations });
  }

  function dismiss(payload) {
    openToken += 1;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    const saveCb = session && session.onSave;
    const closeCb = session && session.onClose;
    root.hidden = true;
    image = null;
    draft = null;
    session = null;
    activePointer = null;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (typeof onToggle === "function") onToggle();
    if (payload && saveCb) saveCb(payload);
    if (typeof closeCb === "function") closeCb();
  }

  function undo() {
    if (!session || !image || !session.annotations.length) return;
    session.annotations.pop();
    session.dirty = true;
    redraw();
    setStatus();
  }

  function clearAll() {
    if (!session || !image || !session.annotations.length) return;
    if (!window.confirm("描き込みをすべて消去しますか？")) return;
    session.annotations = [];
    draft = null;
    session.dirty = true;
    redraw();
    setStatus();
  }

  function onToolbarClick(event) {
    const toolBtn = event.target.closest("[data-tool]");
    if (toolBtn) {
      tool = toolBtn.dataset.tool;
      setPressed("[data-tool]", toolBtn);
      setStatus();
      return;
    }
    const colorBtn = event.target.closest("[data-color]");
    if (colorBtn) {
      color = colorBtn.dataset.color;
      setPressed("[data-color]", colorBtn);
      setStatus();
      return;
    }
    const widthBtn = event.target.closest("[data-width]");
    if (widthBtn) {
      width = Number(widthBtn.dataset.width);
      setPressed("[data-width]", widthBtn);
      setStatus();
      return;
    }
    const actionBtn = event.target.closest("[data-marker-action]");
    if (!actionBtn) return;
    const action = actionBtn.dataset.markerAction;
    if (action === "close") requestClose();
    else if (action === "undo") undo();
    else if (action === "clear") clearAll();
    else if (action === "save") save();
  }

  function onPointerDown(event) {
    if (!image || !session || event.button !== 0) return;
    event.preventDefault();
    const point = clampPoint(pointFromEvent(event));
    activePointer = event.pointerId;
    if (tool === "freehand") draft = { tool, color, width, points: [point] };
    else draft = { tool, color, width, x1: point.x, y1: point.y, x2: point.x, y2: point.y };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* ポインタが既に無いときは、キャプチャなしで描く */
    }
    redraw();
  }

  function onPointerMove(event) {
    if (!draft || event.pointerId !== activePointer) return;
    event.preventDefault();
    const coalesced = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : null;
    const events = coalesced && coalesced.length ? coalesced : [event];
    const points = events.map((item) => clampPoint(pointFromEvent(item)));
    if (draft.tool === "freehand") {
      for (const point of points) {
        const last = draft.points[draft.points.length - 1];
        if (Math.hypot(point.x - last.x, point.y - last.y) >= 1.2) draft.points.push(point);
      }
    } else {
      const point = points[points.length - 1];
      draft.x2 = point.x;
      draft.y2 = point.y;
    }
    requestRedraw();
  }

  function onPointerUp(event) {
    if (!draft || event.pointerId !== activePointer) return;
    commitDraft();
  }

  function commitDraft() {
    if (!draft || !session) {
      draft = null;
      activePointer = null;
      redraw();
      return;
    }
    let committed = null;
    if (draft.tool === "freehand") {
      if (draft.points.length >= 2) {
        committed = {
          tool: "freehand",
          color: draft.color,
          width: draft.width,
          points: draft.points.map((point) => ({ x: round(point.x), y: round(point.y) })),
        };
      }
    } else if (draft.tool === "circle") {
      const rx = Math.abs(draft.x2 - draft.x1) / 2;
      const ry = Math.abs(draft.y2 - draft.y1) / 2;
      if (rx >= 4 || ry >= 4) {
        committed = {
          tool: "circle",
          color: draft.color,
          width: draft.width,
          x: round((draft.x1 + draft.x2) / 2),
          y: round((draft.y1 + draft.y2) / 2),
          rx: round(rx),
          ry: round(ry),
        };
      }
    } else {
      const dist = Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1);
      const minDist = draft.tool === "arrow" ? 10 : 4;
      if (dist >= minDist) {
        committed = {
          tool: draft.tool,
          color: draft.color,
          width: draft.width,
          x1: round(draft.x1),
          y1: round(draft.y1),
          x2: round(draft.x2),
          y2: round(draft.y2),
        };
      }
    }
    draft = null;
    activePointer = null;
    if (committed) {
      session.annotations.push(committed);
      session.dirty = true;
    }
    redraw();
    setStatus();
  }

  function requestRedraw() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      redraw();
    });
  }

  function redraw() {
    if (!image) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const annotation of session?.annotations || []) drawShape(ctx, annotation);
    if (draft) drawShape(ctx, draft);
  }

  function pointFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || canvas.width);
    const scaleY = canvas.height / (rect.height || canvas.height);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  function clampPoint(point) {
    return {
      x: Math.min(canvas.width, Math.max(0, point.x)),
      y: Math.min(canvas.height, Math.max(0, point.y)),
    };
  }

  return { open, requestClose, save };
}

function drawShape(ctx, shape) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (shape.tool === "line") {
    strokeLine(ctx, shape.x1, shape.y1, shape.x2, shape.y2, shape.color, shape.width);
  } else if (shape.tool === "arrow") {
    drawArrow(ctx, shape.x1, shape.y1, shape.x2, shape.y2, shape.color, shape.width);
  } else if (shape.tool === "circle") {
    let x;
    let y;
    let rx;
    let ry;
    if (shape.rx != null) {
      x = shape.x;
      y = shape.y;
      rx = shape.rx;
      ry = shape.ry;
    } else {
      x = (shape.x1 + shape.x2) / 2;
      y = (shape.y1 + shape.y2) / 2;
      rx = Math.abs(shape.x2 - shape.x1) / 2;
      ry = Math.abs(shape.y2 - shape.y1) / 2;
    }
    if (rx >= 0.5 || ry >= 0.5) {
      ctx.beginPath();
      ctx.lineWidth = shape.width;
      ctx.strokeStyle = shape.color;
      ctx.ellipse(x, y, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (shape.tool === "freehand" && shape.points?.length) {
    ctx.strokeStyle = shape.color;
    ctx.fillStyle = shape.color;
    ctx.lineWidth = shape.width;
    if (shape.points.length === 1) {
      ctx.beginPath();
      ctx.arc(shape.points[0].x, shape.points[0].y, Math.max(shape.width / 2, 1), 0, Math.PI * 2);
      ctx.fill();
    } else {
      strokeSmooth(ctx, shape.points);
    }
  }
  ctx.restore();
}

function strokeLine(ctx, x1, y1, x2, y2, color, width) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawArrow(ctx, x1, y1, x2, y2, color, width) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(22, width * 3.2);
  const shaftX = x2 - Math.cos(angle) * headLen * 0.72;
  const shaftY = y2 - Math.sin(angle) * headLen * 0.72;
  strokeLine(ctx, x1, y1, shaftX, shaftY, color, width);
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - Math.PI / 7),
    y2 - headLen * Math.sin(angle - Math.PI / 7),
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + Math.PI / 7),
    y2 - headLen * Math.sin(angle + Math.PI / 7),
  );
  ctx.closePath();
  ctx.fill();
}

function strokeSmooth(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 2) {
    ctx.lineTo(points[1].x, points[1].y);
  } else {
    for (let i = 1; i < points.length - 1; i += 1) {
      const xc = (points[i].x + points[i + 1].x) / 2;
      const yc = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, xc, yc);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
}

function round(value) {
  return Math.round(value * 10) / 10;
}

function cloneData(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (img.naturalWidth) resolve(img);
      else reject(new Error("画像を読み込めません"));
    };
    img.onload = finish;
    img.onerror = () => {
      if (settled) return;
      settled = true;
      reject(new Error("画像を読み込めません"));
    };
    img.src = src;
    if (img.complete) finish();
  });
}
