/** 長辺1200px・JPEG品質0.82へ揃える。EXIFの向きは createImageBitmap 側に任せる。 */

const MAX_LONG_SIDE = 1200;
const JPEG_QUALITY = 0.82;

export async function compressImageFiles(files, options = {}) {
  const list = [...files];
  const results = [];
  const errors = [];
  for (let index = 0; index < list.length; index += 1) {
    const file = list[index];
    if (typeof options.onProgress === "function") {
      options.onProgress({ index, total: list.length, name: file.name });
    }
    try {
      const originalImage = await compressImageFile(file);
      results.push({ originalImage, name: file.name });
    } catch {
      errors.push({ name: file.name || `画像${index + 1}` });
    }
  }
  return { results, errors };
}

/** 取り込み済みJPEGから、指定範囲を長辺1200px以内で切り出す。 */
export async function cropImageDataUrl(dataUrl, rect) {
  const image = await loadHtmlImage(dataUrl);
  const sourceW = image.naturalWidth || image.width;
  const sourceH = image.naturalHeight || image.height;
  if (!sourceW || !sourceH) throw new Error("寸法を取得できません");
  const sx = clamp(rect.sx, 0, sourceW - 1);
  const sy = clamp(rect.sy, 0, sourceH - 1);
  const sw = clamp(rect.sw, 1, sourceW - sx);
  const sh = clamp(rect.sh, 1, sourceH - sy);
  const scale = Math.min(1, MAX_LONG_SIDE / Math.max(sw, sh));
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
  const url = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  if (!url.startsWith("data:image/jpeg")) throw new Error("切り抜きに失敗しました");
  return url;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export async function compressImageFile(file) {
  const source = await decodeImage(file);
  try {
    const srcW = source.width || source.naturalWidth;
    const srcH = source.height || source.naturalHeight;
    if (!srcW || !srcH) throw new Error("寸法を取得できません");
    const scale = Math.min(1, MAX_LONG_SIDE / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, width, height);
    const url = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    if (!url.startsWith("data:image/jpeg")) throw new Error("変換に失敗しました");
    return url;
  } finally {
    if (typeof source.close === "function") source.close();
  }
}

async function decodeImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      try {
        return await createImageBitmap(file);
      } catch {
        /* HTMLImageElement へ落とす */
      }
    }
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    return await loadHtmlImage(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadHtmlImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("画像を読み込めません"));
    img.src = url;
  });
}
