/** 写真カードの正規化。旧い1枚形式と、メイン／サブの2枚形式の両方を受け取る。 */

import { LEGACY_LOCATION_TAGS, LOCATION_TAGS } from "./templates.js";

function createPhotoId() {
  if (globalThis.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

function sanitizeColor(value) {
  return /^#[0-9a-fA-F]{6}$/.test(value || "") ? value : "#e11d48";
}

function sanitizeWidth(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 16;
  return Math.max(1, Math.min(64, Math.round(n)));
}

function sanitizeAnnotation(raw) {
  if (!raw || typeof raw !== "object") return null;
  const tool = raw.tool;
  if (!["line", "arrow", "circle", "freehand"].includes(tool)) return null;
  const color = sanitizeColor(raw.color);
  const width = sanitizeWidth(raw.width);
  if (tool === "freehand") {
    const points = Array.isArray(raw.points)
      ? raw.points
          .map((point) => {
            const x = num(point?.x);
            const y = num(point?.y);
            return x == null || y == null ? null : { x, y };
          })
          .filter(Boolean)
          .slice(0, 5000)
      : [];
    if (points.length < 2) return null;
    return { tool, color, width, points };
  }
  if (tool === "circle") {
    const x = num(raw.x);
    const y = num(raw.y);
    const rx = num(raw.rx);
    const ry = num(raw.ry);
    if ([x, y, rx, ry].some((value) => value == null)) return null;
    return { tool, color, width, x, y, rx, ry };
  }
  const x1 = num(raw.x1);
  const y1 = num(raw.y1);
  const x2 = num(raw.x2);
  const y2 = num(raw.y2);
  if ([x1, y1, x2, y2].some((value) => value == null)) return null;
  return { tool, color, width, x1, y1, x2, y2 };
}

export function acceptedLocationTag(value) {
  if (typeof value !== "string") return "";
  const tag = value.trim();
  if (LOCATION_TAGS.includes(tag) || LEGACY_LOCATION_TAGS.includes(tag)) return tag;
  return "";
}

function imageUrl(value) {
  return typeof value === "string" && value.startsWith("data:image/") ? value : "";
}

function sanitizeAnnotations(list) {
  const annotations = [];
  if (!Array.isArray(list)) return annotations;
  for (const item of list) {
    const clean = sanitizeAnnotation(item);
    if (clean) annotations.push(clean);
  }
  return annotations;
}

function sanitizeCrop(crop) {
  if (!crop || typeof crop !== "object") return null;
  const ratio = crop.ratio === "1:1" || crop.ratio === "free" || crop.ratio === "4:3" ? crop.ratio : "4:3";
  const zoom = Number(crop.zoom);
  const sx = Number(crop.sx);
  const sy = Number(crop.sy);
  const sw = Number(crop.sw);
  const sh = Number(crop.sh);
  if (![zoom, sx, sy, sw, sh].every((value) => Number.isFinite(value))) return null;
  if (sw < 8 || sh < 8 || sx < -1 || sy < -1) return null;
  return {
    ratio,
    zoom: Math.min(3, Math.max(1, Math.round(zoom * 100) / 100)),
    sx: Math.round(sx * 10) / 10,
    sy: Math.round(sy * 10) / 10,
    sw: Math.round(sw * 10) / 10,
    sh: Math.round(sh * 10) / 10,
  };
}

function normalizeSlot(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rawImage = imageUrl(raw.rawImage) || imageUrl(raw.originalImage);
  const originalImage = imageUrl(raw.originalImage) || rawImage;
  if (!rawImage || !originalImage) return null;
  return {
    rawImage,
    originalImage,
    annotatedImage: imageUrl(raw.annotatedImage),
    annotations: sanitizeAnnotations(raw.annotations),
    crop: sanitizeCrop(raw.crop),
  };
}

export function normalizePhoto(raw) {
  if (!raw || typeof raw !== "object") return null;
  const main = normalizeSlot(raw.main) || normalizeSlot(raw);
  if (!main) return null;
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : createPhotoId(),
    locationTag: acceptedLocationTag(raw.locationTag),
    comment: raw.comment == null ? "" : String(raw.comment),
    main,
    sub: normalizeSlot(raw.sub),
  };
}
