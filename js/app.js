import * as db from "./db.js";
import { compressImageFiles } from "./image-processor.js";
import { createCanvasMarker } from "./canvas-marker.js";
import {
  CARE_LEVELS,
  CLINIC,
  LEGACY_LOCATION_TAGS,
  LOCATION_TAGS,
  MEASUREMENT_GROUPS,
  PARTICIPANTS,
  THERAPIST_ROLES,
  emptyMeasurements,
  phrasesFor,
} from "./templates.js";

const LS_ROLE = "reha-home-visit:therapistRole";
const LS_NAME = "reha-home-visit:therapistName";
const AUTOSAVE_MS = 500;

const editor = document.getElementById("editor");
const photoList = document.getElementById("photo-list");
const photoSection = document.getElementById("sec-photos");
const dropzone = document.getElementById("dropzone");
const photoInput = document.getElementById("photo-input");
const listModal = document.getElementById("list-modal");
const markerModal = document.getElementById("marker-modal");
const printRoot = document.getElementById("print-root");
const importInput = document.getElementById("import-input");

const marker = createCanvasMarker(markerModal, { onToggle: syncModalLock });

let report = null;
let dirty = false;
let currentPersisted = false;
let saveVersion = 0;
let saveTimer = 0;
let saveChain = Promise.resolve(true);
let previewTimer = 0;
let hintTimer = 0;
let toastTimer = 0;
let filling = false;
let importingPhotos = false;
let listCache = [];
let listReturnFocus = null;
let markerReturnFocus = null;

function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = String(value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function createId() {
  if (globalThis.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function cloneReport(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function str(value) {
  return value == null ? "" : String(value);
}

function toTime(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : Date.now();
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function todayISO() {
  const date = new Date();
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatJaDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return iso || "";
  return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
}

function formatTime(ts) {
  const date = new Date(ts);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatDateTime(ts) {
  const date = new Date(ts);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function normalizeDateInput(value) {
  if (value == null) return "";
  const text = String(value).trim();
  if (!text) return "";
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const sep = text.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/);
  if (sep) return `${sep[1]}-${pad(sep[2])}-${pad(sep[3])}`;
  const ja = text.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?/);
  if (ja) return `${ja[1]}-${pad(ja[2])}-${pad(ja[3])}`;
  return "";
}

function foldDigits(value) {
  return String(value)
    .trim()
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, "");
}

function readStoredRole() {
  try {
    const value = localStorage.getItem(LS_ROLE);
    return THERAPIST_ROLES.includes(value) ? value : THERAPIST_ROLES[0];
  } catch {
    return THERAPIST_ROLES[0];
  }
}

function readStoredName() {
  try {
    return localStorage.getItem(LS_NAME) || "";
  } catch {
    return "";
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* プライベートモードなどでは記憶しない */
  }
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

function acceptedLocationTag(value) {
  if (typeof value !== "string") return "";
  const tag = value.trim();
  if (LOCATION_TAGS.includes(tag) || LEGACY_LOCATION_TAGS.includes(tag)) return tag;
  return "";
}

function normalizePhoto(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.originalImage !== "string" || !raw.originalImage.startsWith("data:image/")) return null;
  const annotations = [];
  if (Array.isArray(raw.annotations)) {
    for (const item of raw.annotations) {
      const clean = sanitizeAnnotation(item);
      if (clean) annotations.push(clean);
    }
  }
  const annotatedImage =
    typeof raw.annotatedImage === "string" && raw.annotatedImage.startsWith("data:image/") ? raw.annotatedImage : "";
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : createId(),
    locationTag: acceptedLocationTag(raw.locationTag),
    comment: str(raw.comment),
    originalImage: raw.originalImage,
    annotatedImage,
    annotations,
  };
}

function normalizeReport(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("報告書の形式が正しくありません");
  }
  const measurements = emptyMeasurements();
  const sourceMeasurements = raw.measurements && typeof raw.measurements === "object" ? raw.measurements : {};
  for (const group of MEASUREMENT_GROUPS) {
    const sourceGroup =
      sourceMeasurements[group.id] && typeof sourceMeasurements[group.id] === "object"
        ? sourceMeasurements[group.id]
        : {};
    for (const field of group.fields) {
      measurements[group.id][field.key] = sourceGroup[field.key] == null ? "" : String(sourceGroup[field.key]);
    }
  }
  const participants = Array.isArray(raw.participants)
    ? PARTICIPANTS.filter((name) => raw.participants.includes(name))
    : [];
  const role = THERAPIST_ROLES.includes(raw.therapistRole) ? raw.therapistRole : readStoredRole();
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : createId(),
    createdAt: toTime(raw.createdAt),
    updatedAt: toTime(raw.updatedAt),
    surveyDate: raw.surveyDate == null ? todayISO() : normalizeDateInput(raw.surveyDate),
    patientId: str(raw.patientId),
    patientName: str(raw.patientName),
    patientKana: str(raw.patientKana),
    diseaseName: str(raw.diseaseName),
    careLevel: CARE_LEVELS.includes(raw.careLevel) ? raw.careLevel : "",
    careLevelNote: str(raw.careLevelNote),
    admissionDate: normalizeDateInput(raw.admissionDate),
    participants,
    participantNote: str(raw.participantNote),
    therapistRole: role,
    therapistName: raw.therapistName == null ? readStoredName() : str(raw.therapistName),
    measurements,
    photos: Array.isArray(raw.photos) ? raw.photos.map(normalizePhoto).filter(Boolean) : [],
    housingProposal: str(raw.housingProposal),
    rehabFindings: str(raw.rehabFindings),
  };
}

function createNewReport() {
  return normalizeReport({
    id: createId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    surveyDate: todayISO(),
    therapistRole: readStoredRole(),
    therapistName: readStoredName(),
    measurements: emptyMeasurements(),
    participants: [],
    photos: [],
  });
}

function getPath(obj, path) {
  return path.split(".").reduce((acc, key) => (acc == null ? "" : acc[key]), obj);
}

function setPath(obj, path, value) {
  const keys = path.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (cur[keys[i]] == null || typeof cur[keys[i]] !== "object") cur[keys[i]] = {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
}

function cssEscape(value) {
  if (window.CSS && typeof CSS.escape === "function") return CSS.escape(value);
  return String(value).replace(/"/g, '\\"');
}

function findPhoto(id) {
  return report.photos.find((photo) => photo.id === id) || null;
}

function hasMeasurements(target = report) {
  return MEASUREMENT_GROUPS.some((group) =>
    group.fields.some((field) => String(target.measurements?.[group.id]?.[field.key] || "").trim()),
  );
}

function formatMeasureValue(field, raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (!field.unit) return value;
  if (/cm|㎝|ｃｍ/i.test(value)) return value;
  if (/[a-zA-Zａ-ｚＡ-Ｚ]/.test(value)) return value;
  if (/[0-9０-９]/.test(value)) return `${value} ${field.unit}`;
  return value;
}

function toast(message, kind = "info") {
  const el = document.getElementById("toast");
  el.hidden = false;
  el.dataset.kind = kind;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3400);
}

function setSaveState(state, text) {
  const wrap = document.getElementById("save-state");
  wrap.dataset.state = state;
  document.getElementById("save-text").textContent = text;
}

function showSaved(ts) {
  setSaveState("saved", `自動保存済み ${formatTime(ts)}`);
}

function updateHeading() {
  const name = report.patientName.trim();
  document.title = `${name || "〇〇〇〇"}様 家屋調査報告書`;
  document.getElementById("current-patient").textContent = name ? `${name} 様` : "新しい報告書";
}

function syncModalLock() {
  const anyOpen = !listModal.hidden || !markerModal.hidden;
  document.body.classList.toggle("modal-open", anyOpen);
}

function buildChoices() {
  const care = document.getElementById("care-level");
  care.append(h("option", { value: "" }, "選択してください"));
  for (const level of CARE_LEVELS) care.append(h("option", { value: level }, level));

  const role = document.getElementById("therapist-role");
  for (const item of THERAPIST_ROLES) role.append(h("option", { value: item }, item));

  const participants = document.getElementById("participant-list");
  for (const name of PARTICIPANTS) {
    const input = h("input", { type: "checkbox", "data-participant": name });
    participants.append(h("label", { class: "check" }, [input, name]));
  }
}

function fieldLabel(field) {
  return field.unit ? `${field.label}（${field.unit}）` : field.label;
}

function buildMeasureFields() {
  const root = document.getElementById("measure-root");
  root.replaceChildren();
  for (const group of MEASUREMENT_GROUPS) {
    const grid = h("div", { class: "form-grid" });
    for (const field of group.fields) {
      const input = h("input", {
        type: "text",
        "data-bind": `measurements.${group.id}.${field.key}`,
        placeholder: field.placeholder || "",
        autocomplete: "off",
        inputmode: field.unit === "cm" ? "decimal" : "text",
      });
      const nodes = [h("span", {}, fieldLabel(field)), input];
      if (field.suggestions?.length) {
        const listId = `dl-${group.id}-${field.key}`;
        input.setAttribute("list", listId);
        const dataList = h("datalist", { id: listId });
        for (const suggestion of field.suggestions) dataList.append(h("option", { value: suggestion }));
        nodes.push(dataList);
      }
      grid.append(h("label", { class: "field" }, nodes));
    }
    root.append(h("fieldset", { class: "measure-card" }, [h("legend", {}, group.title), grid]));
  }
}

function fillForm(next) {
  filling = true;
  for (const control of editor.querySelectorAll("[data-bind]")) {
    const value = getPath(next, control.dataset.bind);
    control.value = value == null ? "" : String(value);
  }
  for (const box of editor.querySelectorAll("[data-participant]")) {
    box.checked = next.participants.includes(box.dataset.participant);
  }
  filling = false;
  renderPhotos();
  updateHeading();
  document.getElementById("sec-measure").open = hasMeasurements(next);
}

function applyReport(next, { persisted }) {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = 0;
  }
  saveVersion += 1;
  report = next;
  currentPersisted = persisted;
  dirty = false;
  fillForm(report);
  if (persisted) showSaved(report.updatedAt);
  else setSaveState("idle", "自動保存 待機");
  if (document.body.classList.contains("print-preview")) renderPrint();
  else schedulePreviewRefresh();
  hintExistingPatient(report.patientId.trim());
  window.scrollTo(0, 0);
}

function markDirty() {
  dirty = true;
  saveVersion += 1;
  scheduleSave();
  schedulePreviewRefresh();
}

function scheduleSave() {
  setSaveState("pending", "自動保存 保存待ち");
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    enqueueSave();
  }, AUTOSAVE_MS);
}

function enqueueSave() {
  const run = () => saveNow();
  saveChain = saveChain.then(run, run);
  return saveChain;
}

function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = 0;
  }
  return enqueueSave();
}

async function saveNow() {
  if (!report || !dirty) {
    if (report && currentPersisted) showSaved(report.updatedAt);
    else if (report) setSaveState("idle", "自動保存 待機");
    return true;
  }
  const versionAtStart = saveVersion;
  const savingId = report.id;
  report.updatedAt = Date.now();
  const copy = cloneReport(report);
  setSaveState("saving", "自動保存 保存中…");
  try {
    await db.putReport(copy);
  } catch (error) {
    console.error(error && error.name ? error.name : "save failed");
    if (report && report.id === savingId) setSaveState("error", "自動保存に失敗");
    toast("保存に失敗しました。写真が多すぎるか、ブラウザの保存領域がいっぱいの可能性があります。", "error");
    return false;
  }
  if (!report || report.id !== savingId) return true;
  currentPersisted = true;
  if (saveVersion === versionAtStart) {
    dirty = false;
    showSaved(copy.updatedAt);
  } else if (!saveTimer) {
    scheduleSave();
  }
  hintExistingPatient(report.patientId.trim());
  return true;
}

function schedulePreviewRefresh() {
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    previewTimer = 0;
    renderPrint();
  }, 250);
}

function assignFromControl(control) {
  if (filling || !control?.dataset?.bind || !report) return;
  const path = control.dataset.bind;
  const nextValue = control.value;
  if ((getPath(report, path) ?? "") === nextValue) return;
  setPath(report, path, nextValue);
  if (path === "therapistName") writeLocal(LS_NAME, nextValue);
  if (path === "therapistRole") writeLocal(LS_ROLE, nextValue);
  if (path === "patientName") updateHeading();
  if (path === "patientId") scheduleHint();
  markDirty();
}

function scheduleHint() {
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hintExistingPatient(report.patientId.trim()), 400);
}

async function hintExistingPatient(patientId) {
  const banner = document.getElementById("patient-banner");
  if (!patientId) {
    banner.hidden = true;
    return;
  }
  try {
    const rows = await db.getReportsByPatientId(patientId);
    if (!report || report.patientId.trim() !== patientId) return;
    const others = rows.filter((row) => row.id !== report.id);
    if (!others.length) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    banner.replaceChildren(
      document.createTextNode(`この患者IDの保存済み報告書がほかに${others.length}件あります。`),
      h("button", { type: "button", class: "btn btn-secondary btn-small", id: "btn-banner-list" }, "一覧で見る"),
    );
  } catch {
    banner.hidden = true;
  }
}

function readQuery() {
  const params = new URLSearchParams(window.location.search);
  const keys = [
    "patientId",
    "patientName",
    "patientKana",
    "diseaseName",
    "careType",
    "admissionDate",
    "therapistName",
    "therapistRole",
  ];
  const query = {};
  let any = false;
  for (const key of keys) {
    const value = params.get(key);
    if (value != null && value.trim()) {
      query[key] = value.trim();
      any = true;
    }
  }
  return any ? query : null;
}

function applyQuery(target, query) {
  if (!query) return false;
  if (query.patientId) target.patientId = query.patientId;
  if (query.patientName) target.patientName = query.patientName;
  if (query.patientKana) target.patientKana = query.patientKana;
  if (query.diseaseName) target.diseaseName = query.diseaseName;
  if (query.admissionDate) target.admissionDate = normalizeDateInput(query.admissionDate);
  if (query.careType) {
    const folded = foldDigits(query.careType);
    if (CARE_LEVELS.includes(folded)) target.careLevel = folded;
    else {
      target.careLevel = "その他";
      target.careLevelNote = query.careType;
    }
  }
  if (query.therapistRole && THERAPIST_ROLES.includes(query.therapistRole)) {
    target.therapistRole = query.therapistRole;
    writeLocal(LS_ROLE, query.therapistRole);
  }
  if (query.therapistName) {
    target.therapistName = query.therapistName;
    writeLocal(LS_NAME, query.therapistName);
  }
  return Boolean(
    query.patientId || query.patientName || query.patientKana || query.diseaseName || query.careType || query.admissionDate,
  );
}

function updatePhotoCount() {
  document.getElementById("photo-count-label").textContent = `${report.photos.length}枚`;
  document.getElementById("photo-empty").hidden = report.photos.length > 0;
}

function fillChips(container, photo) {
  container.replaceChildren();
  if (!photo.locationTag) {
    container.append(h("p", { class: "hint" }, "場所を選ぶと、よく使う所見が表示されます。"));
    return;
  }
  for (const phrase of phrasesFor(photo.locationTag)) {
    const button = h(
      "button",
      { type: "button", class: "chip", "data-action": "chip", "data-id": photo.id },
      phrase,
    );
    button.dataset.phrase = phrase;
    container.append(button);
  }
}

function renderPhotoCard(photo, index, total) {
  const img = h("img", {
    class: "photo-thumb",
    src: photo.annotatedImage || photo.originalImage,
    alt: `現場写真 ${index + 1}`,
  });
  img.addEventListener("click", () => openMarkerFor(photo.id));
  const thumb = h("div", { class: "thumb-wrap" }, [
    img,
    photo.annotations.length ? h("span", { class: "mark-badge" }, "描き込みあり") : null,
  ]);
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
  const card = h("article", { class: photo.locationTag ? "photo-card has-tag" : "photo-card", "data-photo-id": photo.id }, [
    h("div", {}, [thumb, h("p", { class: "photo-zoom-hint" }, "クリックで拡大して描き込み")]),
    h("div", { class: "photo-main" }, [
      select,
      textarea,
      chips,
      h("div", { class: "photo-tools" }, [
        h(
          "button",
          { type: "button", class: "btn btn-secondary btn-small", "data-action": "mark", "data-id": photo.id },
          "赤線・矢印を描き込む",
        ),
        up,
        down,
        h(
          "button",
          { type: "button", class: "btn btn-danger btn-small", "data-action": "delete", "data-id": photo.id },
          "削除",
        ),
      ]),
    ]),
  ]);
  return card;
}

function renderPhotos() {
  photoList.replaceChildren();
  report.photos.forEach((photo, index) => {
    photoList.append(renderPhotoCard(photo, index, report.photos.length));
  });
  updatePhotoCount();
}

function insertChip(photoId, phrase) {
  const photo = findPhoto(photoId);
  if (!photo || !phrase) return;
  photo.comment = photo.comment.trim() ? `${photo.comment.replace(/\s+$/, "")}\n${phrase}` : phrase;
  const textarea = document.querySelector(`[data-photo-id="${cssEscape(photoId)}"] textarea`);
  if (textarea) {
    textarea.value = photo.comment;
    textarea.focus();
    const end = photo.comment.length;
    textarea.setSelectionRange(end, end);
  }
  markDirty();
}

function movePhoto(id, direction) {
  const index = report.photos.findIndex((photo) => photo.id === id);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= report.photos.length) return;
  const [item] = report.photos.splice(index, 1);
  report.photos.splice(next, 0, item);
  renderPhotos();
  const action = direction < 0 ? "up" : "down";
  const button = document.querySelector(`[data-photo-id="${cssEscape(id)}"] [data-action="${action}"]`);
  if (button && !button.disabled) button.focus();
  markDirty();
}

function deletePhoto(id) {
  const index = report.photos.findIndex((photo) => photo.id === id);
  if (index < 0) return;
  if (!window.confirm(`写真 ${index + 1} を削除しますか？`)) return;
  report.photos.splice(index, 1);
  renderPhotos();
  markDirty();
}

function openMarkerFor(photoId) {
  const photo = findPhoto(photoId);
  if (!photo) return;
  markerReturnFocus = document.activeElement;
  marker.open({
    src: photo.originalImage,
    annotations: cloneReport(photo.annotations || []),
    onSave: (result) => {
      const current = findPhoto(photoId);
      if (!current) return;
      current.annotations = result.annotations;
      current.annotatedImage = result.annotatedImage;
      renderPhotos();
      markDirty();
      markerReturnFocus = document.querySelector(`[data-photo-id="${cssEscape(photoId)}"] [data-action="mark"]`);
    },
    onClose: () => {
      if (markerReturnFocus && markerReturnFocus.isConnected && typeof markerReturnFocus.focus === "function") {
        markerReturnFocus.focus();
      }
    },
  });
}

function isImageFile(file) {
  if (file.type && file.type.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|bmp|heic|heif|avif)$/i.test(file.name || "");
}

async function addFiles(fileList) {
  if (importingPhotos) return;
  const incoming = [...fileList];
  const files = incoming.filter(isImageFile);
  const skipped = incoming.length - files.length;
  if (!files.length) {
    toast("画像ファイルを選択してください。", "error");
    return;
  }
  importingPhotos = true;
  const status = dropzone.querySelector(".drop-status");
  dropzone.classList.add("is-busy");
  dropzone.setAttribute("aria-busy", "true");
  try {
    const { results, errors } = await compressImageFiles(files, {
      onProgress({ index, total }) {
        status.textContent = `圧縮中 ${index + 1} / ${total}`;
      },
    });
    for (const item of results) {
      report.photos.push({
        id: createId(),
        locationTag: "",
        comment: "",
        originalImage: item.originalImage,
        annotatedImage: "",
        annotations: [],
      });
    }
    if (results.length) {
      renderPhotos();
      markDirty();
    }
    const failed = errors.length + skipped;
    if (results.length && failed) toast(`${results.length}枚を追加しました。読み込めないファイルが${failed}件あります。`);
    else if (results.length) toast(`${results.length}枚を追加しました。`);
    else toast("画像を読み込めませんでした。JPEG、PNG、WebPなどを選んでください。", "error");
  } finally {
    importingPhotos = false;
    dropzone.classList.remove("is-busy");
    dropzone.removeAttribute("aria-busy");
    status.textContent = "長辺1200pxのJPEGに自動圧縮します";
  }
}

function matchesQuery(item, query) {
  if (!query) return true;
  const hay = [item.patientName, item.patientKana, item.patientId, item.surveyDate, formatJaDate(item.surveyDate), (item.surveyDate || "").replaceAll("-", "/")]
    .join(" ")
    .toLowerCase();
  return hay.includes(query.toLowerCase());
}

function renderList() {
  const query = document.getElementById("list-search").value.trim();
  const filtered = listCache.filter((item) => matchesQuery(item, query));
  const body = document.getElementById("list-body");
  document.getElementById("list-count").textContent = `${filtered.length}件 / 全${listCache.length}件`;
  body.replaceChildren();
  if (!filtered.length) {
    body.append(
      h(
        "p",
        { class: "empty-photos" },
        listCache.length ? "一致する報告書がありません。" : "保存済みの報告書はまだありません。",
      ),
    );
    return;
  }
  for (const item of filtered) {
    const name = item.patientName && item.patientName.trim() ? item.patientName.trim() : "（氏名未入力）";
    const current = report && item.id === report.id;
    const article = h("article", { class: current ? "list-item is-current" : "list-item" }, [
      h("div", {}, [
        h("h3", {}, name),
        item.patientKana ? h("p", { class: "list-kana" }, item.patientKana) : null,
        h(
          "p",
          { class: "list-meta" },
          [
            formatJaDate(item.surveyDate) || "調査日未入力",
            item.patientId ? `ID ${item.patientId}` : "ID未入力",
            `写真${(item.photos || []).length}枚`,
            `更新 ${formatDateTime(item.updatedAt)}`,
            current ? "編集中" : "",
          ]
            .filter(Boolean)
            .join(" · "),
        ),
        item.diseaseName ? h("p", { class: "list-disease" }, item.diseaseName) : null,
      ]),
      h("div", { class: "list-actions" }, [
        h("button", { type: "button", class: "btn btn-primary btn-small", "data-list-action": "load", "data-id": item.id }, "読み込む"),
        h("button", { type: "button", class: "btn btn-secondary btn-small", "data-list-action": "dup", "data-id": item.id }, "複製"),
        h("button", { type: "button", class: "btn btn-danger btn-small", "data-list-action": "del", "data-id": item.id }, "削除"),
      ]),
    ]);
    body.append(article);
  }
}

function closeList() {
  listModal.hidden = true;
  syncModalLock();
  if (listReturnFocus && typeof listReturnFocus.focus === "function") listReturnFocus.focus();
}

async function openList(prefill = "") {
  listReturnFocus = document.activeElement;
  try {
    await flushSave();
  } catch {
    /* saveNow 側で通知済み */
  }
  try {
    listCache = await db.getAllReports();
  } catch {
    toast("一覧を読み込めませんでした。", "error");
    return;
  }
  const search = document.getElementById("list-search");
  search.value = prefill || "";
  renderList();
  listModal.hidden = false;
  syncModalLock();
  search.focus();
  if (prefill) search.select();
}

async function loadById(id) {
  if (report && id === report.id) {
    closeList();
    return;
  }
  const source = await db.getReport(id);
  if (!source) {
    toast("報告書が見つかりません。", "error");
    return;
  }
  const ok = await flushSave();
  if (ok === false) return;
  applyReport(normalizeReport(source), { persisted: true });
  closeList();
  toast("報告書を読み込みました。");
}

async function duplicateById(id) {
  const source = await db.getReport(id);
  if (!source) {
    toast("複製元が見つかりません。", "error");
    return;
  }
  const copy = normalizeReport(cloneReport(source));
  copy.id = createId();
  copy.createdAt = Date.now();
  copy.updatedAt = Date.now();
  try {
    await db.putReport(copy);
  } catch {
    toast("複製を保存できませんでした。", "error");
    return;
  }
  applyReport(copy, { persisted: true });
  closeList();
  toast("報告書を複製して開きました。");
}

async function deleteById(id) {
  const item = listCache.find((row) => row.id === id);
  const name = item && item.patientName && item.patientName.trim() ? item.patientName.trim() : "氏名未入力";
  const when = item ? formatJaDate(item.surveyDate) : "";
  const label = when ? `${name}（${when}）` : name;
  if (!window.confirm(`${label}の報告書を削除しますか？この操作は元に戻せません。`)) return;
  try {
    await db.deleteReport(id);
  } catch {
    toast("削除に失敗しました。", "error");
    return;
  }
  listCache = listCache.filter((row) => row.id !== id);
  renderList();
  if (report && report.id === id) applyReport(createNewReport(), { persisted: false });
  else hintExistingPatient(report.patientId.trim());
  toast("報告書を削除しました。");
}

function timestampForFile(date = new Date()) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function exportBackup() {
  const ok = await flushSave();
  if (ok === false) return;
  let all = [];
  try {
    all = await db.getAllReports();
  } catch {
    toast("バックアップを読み出せませんでした。", "error");
    return;
  }
  if (!all.length) {
    toast("保存済みの報告書がありません。");
    return;
  }
  downloadJson(`reha-home-visit-backup-${timestampForFile()}.json`, {
    app: "reha-home-visit",
    version: 1,
    exportedAt: new Date().toISOString(),
    reports: all,
  });
  toast(`${all.length}件を書き出しました。`);
}

function parseBackup(text) {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data && data.reports;
  if (!Array.isArray(list)) throw new Error("形式が違います");
  const map = new Map();
  for (const item of list) {
    const normalized = normalizeReport(item);
    map.set(normalized.id, normalized);
  }
  return [...map.values()];
}

async function importBackup(file) {
  let reports;
  try {
    reports = parseBackup(await file.text());
  } catch {
    toast("JSONを読み取れませんでした。バックアップファイルか確認してください。", "error");
    return;
  }
  if (!reports.length) {
    toast("報告書が入っていないファイルです。", "error");
    return;
  }
  const overlap = reports.some((item) => report && item.id === report.id);
  const message = overlap
    ? `${reports.length}件を復元します。編集中の報告書と同じIDがあるため、ファイルの内容で置き換わります。`
    : `${reports.length}件を復元します。同じIDの報告書は上書きされます。`;
  if (!window.confirm(message)) return;
  try {
    await flushSave();
    await db.putReports(reports);
  } catch {
    toast("復元に失敗しました。", "error");
    return;
  }
  toast(`${reports.length}件を復元しました。`);
  if (overlap) {
    const fresh = reports.find((item) => item.id === report.id);
    applyReport(normalizeReport(cloneReport(fresh)), { persisted: true });
  } else {
    hintExistingPatient(report.patientId.trim());
  }
}

function syncPreviewButtons() {
  const on = document.body.classList.contains("print-preview");
  for (const button of document.querySelectorAll("[data-app='preview']")) {
    button.textContent = on ? "編集に戻る" : "印刷プレビュー";
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.classList.toggle("is-active", on);
  }
}

function setPreviewMode(on) {
  document.body.classList.toggle("print-preview", on);
  syncPreviewButtons();
  renderPrint();
  window.scrollTo(0, 0);
}

function renderPrint() {
  if (!report) return;
  const blocks = [];
  if (!report.patientName.trim()) {
    blocks.push(
      h(
        "p",
        { class: "preview-only print-warn" },
        "氏名が空欄です。このまま印刷すると標題は「〇〇〇〇様 家屋調査報告書」になります。",
      ),
    );
  }
  if (!report.photos.length) {
    /* 写真なしの注意はプレビューだけ。印刷物には出さない。 */
  }
  blocks.push(buildTitle(), buildInfoTable());
  const measures = buildMeasureSection();
  if (measures) blocks.push(measures);
  blocks.push(buildPhotoSection(), buildFindings());
  printRoot.replaceChildren(...blocks);
  const previewing = document.body.classList.contains("print-preview");
  printRoot.setAttribute("aria-hidden", previewing ? "false" : "true");
  if ("inert" in printRoot) printRoot.inert = !previewing;
}

function buildTitle() {
  const name = report.patientName.trim() || "〇〇〇〇";
  const role = THERAPIST_ROLES.includes(report.therapistRole) ? report.therapistRole : "理学療法士";
  const therapist = report.therapistName.trim() || "〇〇 〇〇";
  return h("header", { class: "print-doc-head" }, [
    h("h1", { class: "print-title" }, `${name}様 家屋調査報告書`),
    h("div", { class: "print-sign" }, [
      h("p", {}, `${CLINIC.name} ${CLINIC.department}`),
      h("p", { class: "print-sign-name" }, `${role}　${therapist}`),
    ]),
  ]);
}

function buildInfoTable() {
  const care = [report.careLevel, report.careLevelNote.trim()].filter(Boolean).join("　");
  const people = report.participants.slice();
  if (report.participantNote.trim()) people.push(report.participantNote.trim());
  const therapist = `${report.therapistRole || "理学療法士"}　${report.therapistName.trim() || "〇〇 〇〇"}`;
  const table = h("table", { class: "print-table print-info" }, [
    h("tbody", {}, [
      infoPair("調査日", formatJaDate(report.surveyDate), "患者ID", report.patientId),
      infoPair("氏名", report.patientName, "フリガナ", report.patientKana),
      infoSpan("疾患名", report.diseaseName),
      infoPair("介護度", care, "入院日", formatJaDate(report.admissionDate)),
      infoSpan("参加者", people.join("、")),
      infoSpan("担当", therapist),
    ]),
  ]);
  return h("section", { class: "print-block" }, [h("h2", {}, "基本情報"), table]);
}

function infoPair(th1, td1, th2, td2) {
  return h("tr", {}, [h("th", {}, th1), h("td", {}, td1 || ""), h("th", {}, th2), h("td", {}, td2 || "")]);
}

function infoSpan(label, value) {
  return h("tr", {}, [h("th", {}, label), h("td", { colspan: "3" }, value || "")]);
}

function buildMeasureSection() {
  const rows = [];
  for (const group of MEASUREMENT_GROUPS) {
    const filled = group.fields
      .map((field) => ({
        field,
        value: formatMeasureValue(field, report.measurements[group.id]?.[field.key] || ""),
      }))
      .filter((item) => item.value);
    filled.forEach((item, index) => {
      rows.push({ group, item, first: index === 0, span: filled.length });
    });
  }
  if (!rows.length) return null;
  const tbody = h("tbody");
  for (const row of rows) {
    const tr = h("tr");
    if (row.first) tr.append(h("th", { rowspan: String(row.span), class: "place" }, row.group.title));
    tr.append(h("th", { class: "item" }, row.item.field.label), h("td", {}, row.item.value));
    tbody.append(tr);
  }
  return h("section", { class: "print-block" }, [
    h("h2", {}, "実測寸法・環境評価"),
    h("table", { class: "print-table print-measure" }, tbody),
  ]);
}

function buildPhotoSection() {
  if (!report.photos.length) {
    return h("p", { class: "preview-only print-warn" }, "写真はまだありません。");
  }
  const section = h("section", { class: "print-block" }, [h("h2", {}, "現場写真")]);
  report.photos.forEach((photo, index) => {
    const tag = photo.locationTag || "場所未設定";
    const img = h("img", { src: photo.annotatedImage || photo.originalImage, alt: `${tag}の写真` });
    const text = h("div", {}, [
      h("div", {}, [h("span", { class: "print-photo-no" }, String(index + 1)), h("span", { class: "print-badge" }, tag)]),
      h("p", { class: "print-comment" }, photo.comment.trim()),
    ]);
    const tr = h("tr", {}, [h("td", { class: "print-photo-img" }, img), h("td", { class: "print-photo-text" }, text)]);
    section.append(h("table", { class: "print-photo-table" }, h("tbody", {}, tr)));
  });
  return section;
}

function buildFindings() {
  return h("section", { class: "print-block" }, [
    h("h2", {}, "住宅改修・福祉用具の提案"),
    h("div", { class: "print-prose" }, report.housingProposal.trim()),
    h("h2", {}, "リハビリ総合所見"),
    h("div", { class: "print-prose" }, report.rehabFindings.trim()),
  ]);
}

async function decodePrintImages() {
  const images = [...printRoot.querySelectorAll("img")];
  await Promise.all(
    images.map((img) => {
      if (typeof img.decode === "function") return img.decode().catch(() => {});
      return Promise.resolve();
    }),
  );
}

async function doPrint() {
  renderPrint();
  await decodePrintImages();
  if (window.electronAPI && typeof window.electronAPI.printReport === "function") {
    try {
      const result = await window.electronAPI.printReport();
      if (result && result.ok === false && !result.cancelled && result.message) {
        toast("印刷を開始できませんでした。", "error");
      }
    } catch {
      toast("印刷を開始できませんでした。", "error");
    }
    return;
  }
  window.print();
}

async function createAndSwitch() {
  const ok = await flushSave();
  if (ok === false) return;
  applyReport(createNewReport(), { persisted: false });
  toast("新しい報告書を作成しました。");
  document.getElementById("patient-name").focus();
}

function bindEvents() {
  document.body.addEventListener("click", (event) => {
    const appButton = event.target.closest("[data-app]");
    if (appButton) {
      const action = appButton.dataset.app;
      if (action === "new") createAndSwitch();
      else if (action === "list") openList();
      else if (action === "export") exportBackup();
      else if (action === "import") importInput.click();
      else if (action === "preview") setPreviewMode(!document.body.classList.contains("print-preview"));
      else if (action === "print") doPrint();
      return;
    }
    if (event.target.closest("#btn-banner-list")) openList(report.patientId.trim());
    if (event.target.closest("[data-list-close]")) closeList();
  });

  editor.addEventListener("input", (event) => assignFromControl(event.target));
  editor.addEventListener("change", (event) => {
    const target = event.target;
    if (target.dataset && target.dataset.bind) assignFromControl(target);
    if (target.dataset && target.dataset.participant) {
      const set = new Set(report.participants);
      if (target.checked) set.add(target.dataset.participant);
      else set.delete(target.dataset.participant);
      report.participants = PARTICIPANTS.filter((name) => set.has(name));
      markDirty();
    }
  });

  photoList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const id = button.dataset.id;
    const action = button.dataset.action;
    if (action === "chip") insertChip(id, button.dataset.phrase);
    else if (action === "up") movePhoto(id, -1);
    else if (action === "down") movePhoto(id, 1);
    else if (action === "delete") deletePhoto(id);
    else if (action === "mark") openMarkerFor(id);
  });

  photoList.addEventListener("input", (event) => {
    const target = event.target;
    if (target.dataset.field !== "comment") return;
    const photo = findPhoto(target.dataset.id);
    if (!photo || photo.comment === target.value) return;
    photo.comment = target.value;
    markDirty();
  });

  photoList.addEventListener("change", (event) => {
    const target = event.target;
    if (target.dataset.field !== "location") return;
    const photo = findPhoto(target.dataset.id);
    if (!photo) return;
    photo.locationTag = target.value;
    const card = target.closest(".photo-card");
    card.classList.toggle("has-tag", Boolean(photo.locationTag));
    fillChips(card.querySelector(".chips"), photo);
    markDirty();
  });

  document.getElementById("btn-add-photo").addEventListener("click", () => photoInput.click());
  dropzone.addEventListener("click", (event) => {
    if (event.target.closest("button")) return;
    photoInput.click();
  });
  dropzone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      photoInput.click();
    }
  });
  photoInput.addEventListener("change", () => {
    if (photoInput.files && photoInput.files.length) addFiles(photoInput.files);
    photoInput.value = "";
  });

  photoSection.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dropzone.classList.add("is-dragover");
  });
  photoSection.addEventListener("dragleave", (event) => {
    if (!photoSection.contains(event.relatedTarget)) dropzone.classList.remove("is-dragover");
  });
  photoSection.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dropzone.classList.remove("is-dragover");
    if (event.dataTransfer.files.length) addFiles(event.dataTransfer.files);
  });
  window.addEventListener("dragover", (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  window.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    if (!event.target.closest || !event.target.closest("#sec-photos")) event.preventDefault();
  });

  document.getElementById("list-search").addEventListener("input", renderList);
  document.getElementById("list-body").addEventListener("click", (event) => {
    const button = event.target.closest("[data-list-action]");
    if (!button) return;
    const id = button.dataset.id;
    const action = button.dataset.listAction;
    if (action === "load") loadById(id);
    else if (action === "dup") duplicateById(id);
    else if (action === "del") deleteById(id);
  });

  importInput.addEventListener("change", () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = "";
    if (file) importBackup(file);
  });

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (!markerModal.hidden) {
        marker.save();
        return;
      }
      flushSave().then((ok) => {
        if (ok) toast("保存しました。");
      });
      return;
    }
    if (event.key === "Escape") {
      if (!markerModal.hidden) {
        marker.requestClose();
        return;
      }
      if (!listModal.hidden) closeList();
    }
  });

  window.addEventListener("beforeprint", () => {
    renderPrint();
    if ("inert" in printRoot) printRoot.inert = false;
  });
  window.addEventListener("afterprint", () => {
    const previewing = document.body.classList.contains("print-preview");
    if ("inert" in printRoot) printRoot.inert = !previewing;
  });
  window.addEventListener("beforeunload", (event) => {
    if (!dirty && !saveTimer) return;
    enqueueSave();
    event.preventDefault();
    event.returnValue = "";
  });
  window.addEventListener("pagehide", () => {
    if (dirty || saveTimer) flushSave();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && (dirty || saveTimer)) flushSave();
  });
}

function hasFiles(event) {
  return Boolean(event.dataTransfer && [...event.dataTransfer.types].includes("Files"));
}

const LAUNCH_KEYS = [
  "patientId",
  "patientName",
  "patientKana",
  "diseaseName",
  "careType",
  "admissionDate",
  "therapistName",
  "therapistRole",
];

let appReady = false;
let lastLaunchKey = "";
let launchChain = Promise.resolve();
const pendingLaunch = [];

function queryFromObject(source) {
  if (!source || typeof source !== "object") return null;
  const query = {};
  let any = false;
  for (const key of LAUNCH_KEYS) {
    const value = source[key];
    if (typeof value !== "string") continue;
    const text = value.trim();
    if (!text) continue;
    query[key] = text;
    any = true;
  }
  return any ? query : null;
}

function mergeQuery(base, extra) {
  if (!base && !extra) return null;
  return { ...(base || {}), ...(extra || {}) };
}

function queryKey(query) {
  return JSON.stringify(LAUNCH_KEYS.map((key) => (query && query[key]) || ""));
}

async function openLinkedReport(query) {
  if (!query) return;
  const key = queryKey(query);
  if (key === lastLaunchKey) return;
  const ok = await flushSave();
  if (ok === false) return;
  lastLaunchKey = key;
  const next = createNewReport();
  const linked = applyQuery(next, query);
  applyReport(next, { persisted: false });
  renderPrint();
  if (linked) {
    markDirty();
    toast("連携された患者情報を入力しました。");
  }
}

function queueLinkedReport(query) {
  launchChain = launchChain.then(
    () => openLinkedReport(query),
    () => openLinkedReport(query),
  );
}

function handleExternalPatient(source) {
  const query = queryFromObject(source);
  if (!query) return;
  if (!appReady) {
    pendingLaunch.push(query);
    return;
  }
  queueLinkedReport(query);
}

if (window.electronAPI && typeof window.electronAPI.onPatientDataReceived === "function") {
  window.electronAPI.onPatientDataReceived(handleExternalPatient);
}

async function readLaunchQuery() {
  const fromUrl = readQuery();
  let fromElectron = null;
  if (window.electronAPI && typeof window.electronAPI.getInitialPatientData === "function") {
    try {
      fromElectron = queryFromObject(await window.electronAPI.getInitialPatientData());
    } catch {
      fromElectron = null;
    }
  }
  return mergeQuery(fromUrl, fromElectron);
}

function finishLaunch(query) {
  if (query) lastLaunchKey = queryKey(query);
  appReady = true;
  const queued = pendingLaunch.splice(0);
  for (const item of queued) queueLinkedReport(item);
}

async function init() {
  buildChoices();
  buildMeasureFields();
  bindEvents();
  const query = await readLaunchQuery();
  const next = createNewReport();
  const linked = applyQuery(next, query);
  if (readQuery()) {
    const url = new URL(window.location.href);
    url.search = "";
    history.replaceState(null, "", `${url.pathname}${url.hash}`);
  }
  applyReport(next, { persisted: false });
  renderPrint();
  try {
    await db.openDB();
  } catch {
    finishLaunch(query);
    toast("この環境では報告書を保存できません。印刷はできます。", "error");
    const boot = document.getElementById("boot-error");
    boot.hidden = false;
    boot.textContent = "保存機能を使えない環境です。アプリを開き直すか、Chrome または Edge で開いてください。";
    return;
  }
  finishLaunch(query);
  if (linked) {
    markDirty();
    toast("連携された患者情報を入力しました。");
  }
}

init().catch((error) => {
  console.error(error && error.name ? error.name : "boot failed");
  const boot = document.getElementById("boot-error");
  if (boot) {
    boot.hidden = false;
    boot.textContent = "起動に失敗しました。アプリを開き直してください。";
  }
});
