import * as db from "./db.js";
import { compressImageFiles } from "./image-processor.js";
import { createCanvasMarker } from "./canvas-marker.js";
import { createCropper } from "./cropper.js";
import { normalizePhoto } from "./photo-model.js";
import { createFieldSheetController, withFieldSheetPrint } from "./field-sheet-session.js";
import { launchSignature, skipDuplicateInitialLaunch } from "./launch-once.js";
import { fillBlankIdentity, matchPatientReports } from "./report-link.js";
import { applyTherapistToReport, patientQueryFromSearch, resolveTherapistInfo } from "./launch-params.js";
import { normalizeSurveyProfile, placeComment } from "./survey-mapper.js";
import { createBackupController, reportsForRestore } from "./backup-manager.js";
import { createBackupDesk, createSyncFolderControls } from "./storage-sync-ui.js";
import { createPhotoBoard } from "./photo-card-renderer.js";
import { createPrintFlow, fillChoiceFields, fillMeasureFields, fillSavedReportList } from "./print-dom-builder.js";
import {
  CARE_LEVELS,
  MEASUREMENT_GROUPS,
  PARTICIPANTS,
  THERAPIST_ROLES,
  emptyMeasurements,
} from "./templates.js";

const LS_ROLE = "reha-home-visit:therapistRole";
const LS_NAME = "reha-home-visit:therapistName";
const LS_BACKUP_FOLDER = "reha-home-visit:backupFolder";
const LS_BACKUP_AT = "reha-home-visit:backupAt";
const LS_SYNC_PDF_FOLDER = "reha-home-visit:syncPdfFolder";
const AUTOSAVE_MS = 500;
const BACKUP_DEBOUNCE_MS = 3000;

const editor = document.getElementById("editor");
const photoList = document.getElementById("photo-list");
const photoSection = document.getElementById("sec-photos");
const dropzone = document.getElementById("dropzone");
const photoInput = document.getElementById("photo-input");
const subPhotoInput = document.getElementById("sub-photo-input");
const listModal = document.getElementById("list-modal");
const settingsModal = document.getElementById("settings-modal");
const markerModal = document.getElementById("marker-modal");
const cropModal = document.getElementById("crop-modal");
const printRoot = document.getElementById("print-root");
const importInput = document.getElementById("import-input");

const marker = createCanvasMarker(markerModal, { onToggle: syncModalLock });
const cropper = createCropper(cropModal, { onToggle: syncModalLock });
let subTargetId = "";

let report = null;
let dirty = false;
let currentPersisted = false;
let saveVersion = 0;
let saveTimer = 0;
let saveChain = Promise.resolve(true);
let previewTimer = 0;
let isPrintingFieldSheet = false;
const fieldSheetState = {
  get printing() {
    return isPrintingFieldSheet;
  },
  set printing(value) {
    isPrintingFieldSheet = value;
  },
  get timer() {
    return previewTimer;
  },
  set timer(value) {
    previewTimer = value;
  },
};
const fieldSheetSession = createFieldSheetController({
  isPrinting() {
    return isPrintingFieldSheet;
  },
  setPrinting(value) {
    isPrintingFieldSheet = value;
  },
  getTimer() {
    return previewTimer;
  },
  setTimer(value) {
    previewTimer = value;
  },
  hasReport() {
    return Boolean(report);
  },
  renderPrint() {
    renderPrint();
  },
  runPrint() {
    return executeFieldSheetPrint();
  },
});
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
function readLocal(key) {
  try {
    return localStorage.getItem(key) || "";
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
function removeLocal(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* プライベートモードなどでは記憶しない */
  }
}
function slotFromImage(dataUrl) {
  return {
    rawImage: dataUrl,
    originalImage: dataUrl,
    annotatedImage: "",
    annotations: [],
    crop: null,
  };
}
function newPhoto(slot) {
  return {
    id: createId(),
    locationTag: "",
    comment: "",
    main: slot,
    sub: null,
  };
}
function slotOf(photo, role) {
  if (!photo) return null;
  return role === "sub" ? photo.sub : photo.main;
}
function slotDisplay(slot) {
  return slot.annotatedImage || slot.originalImage;
}
function sameCrop(left, right) {
  if (!left && !right) return true;
  if (!left || !right || left.ratio !== right.ratio) return false;
  return (
    Math.abs(left.zoom - right.zoom) < 0.02 &&
    Math.abs(left.sx - right.sx) < 2 &&
    Math.abs(left.sy - right.sy) < 2 &&
    Math.abs(left.sw - right.sw) < 2 &&
    Math.abs(left.sh - right.sh) < 2
  );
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
  const role = THERAPIST_ROLES.includes(raw.therapistRole) ? raw.therapistRole : "";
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
    therapistName: raw.therapistName == null ? "" : str(raw.therapistName),
    survey: normalizeSurveyProfile(raw.survey),
    measurements,
    photos: Array.isArray(raw.photos) ? raw.photos.map(normalizePhoto).filter(Boolean) : [],
    housingProposal: str(raw.housingProposal),
    rehabFindings: str(raw.rehabFindings),
  };
}
function savedTherapistPrefs() {
  return { therapistName: readStoredName(), therapistRole: readStoredRole() };
}
function createNewReport(query) {
  const next = normalizeReport({
    id: createId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    surveyDate: todayISO(),
    measurements: emptyMeasurements(),
    participants: [],
    photos: [],
  });
  const resolved = resolveTherapistInfo(query, savedTherapistPrefs());
  next.therapistName = resolved.therapistName;
  next.therapistRole = resolved.therapistRole;
  return next;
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
  const anyOpen = !listModal.hidden || !settingsModal.hidden || !markerModal.hidden || !cropModal.hidden;
  document.body.classList.toggle("modal-open", anyOpen);
}
function buildChoices() {
  fillChoiceFields(h, { careLevels: CARE_LEVELS, roles: THERAPIST_ROLES, participants: PARTICIPANTS });
}

function buildMeasureFields() {
  fillMeasureFields(h, MEASUREMENT_GROUPS);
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
  syncAllMeasureChips();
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
  syncSeparateButton();
  window.scrollTo(0, 0);
}
function syncSeparateButton() {
  const box = document.getElementById("separate-report");
  if (!box) return;
  const ready = Boolean(report && (report.patientId.trim() || report.patientName.trim()));
  box.hidden = !ready;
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
    scheduleAutoBackup();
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
const backupJobs = createBackupController({
  debounceMs: BACKUP_DEBOUNCE_MS,
  isAvailable: () => backupDesk.available(),
  readExtraFolder: () => readLocal(LS_BACKUP_FOLDER),
  async save(folder) {
    const all = await db.getAllReports();
    const payload = JSON.stringify({
      app: "reha-home-visit",
      version: 1,
      exportedAt: new Date().toISOString(),
      reports: all,
    });
    return window.electronAPI.saveAutoBackup(folder, payload);
  },
  onStatus: (state, text) => backupDesk.setStatus(state, text),
  onSaved(at) {
    writeLocal(LS_BACKUP_AT, at);
    const timeEl = document.getElementById("backup-time");
    if (timeEl) timeEl.textContent = formatDateTime(Date.parse(at));
  },
});
const backupDesk = createBackupDesk({
  readFolder: () => readLocal(LS_BACKUP_FOLDER),
  writeFolder: (value) => writeLocal(LS_BACKUP_FOLDER, value),
  clearFolder: () => removeLocal(LS_BACKUP_FOLDER),
  readAt: () => readLocal(LS_BACKUP_AT),
  formatWhen: (at) => formatDateTime(Date.parse(at)),
  cancelJobs: () => backupJobs.cancel(),
  runJobs: () => backupJobs.run(),
  toast,
  h,
  existingIds: async () => (await db.getAllReports()).map((item) => item.id),
  restoreReports,
});
const syncFolders = createSyncFolderControls({
  readFolder: () => readLocal(LS_SYNC_PDF_FOLDER),
  writeFolder: (value) => writeLocal(LS_SYNC_PDF_FOLDER, value),
  clearFolder: () => removeLocal(LS_SYNC_PDF_FOLDER),
  toast,
});
function scheduleAutoBackup() {
  backupJobs.schedule();
}
function openSettings() {
  backupDesk.render();
  syncFolders.render();
  syncFolders.loadDefault();
  backupDesk.refreshList();
  if (!document.getElementById("backup-status").textContent) {
    backupDesk.setStatus("idle", "アプリ専用の退避先へ、保存のたびに控えを残します");
  }
  settingsModal.hidden = false;
  syncModalLock();
  const closeButton = settingsModal.querySelector(".modal-head [data-settings-close]");
  if (closeButton) closeButton.focus();
}
function closeSettings() {
  settingsModal.hidden = true;
  syncModalLock();
}

const SAMPLE_PATIENT = {
  patientId: "SAMPLE-001",
  patientName: "山田 太郎",
  patientKana: "ヤマダ タロウ",
  diseaseName: "右大腿骨頸部骨折 術後",
  careType: "要介護2",
  admissionDate: "2026-09-01",
  therapistName: "佐藤 花子",
  therapistRole: "理学療法士",
};
async function runProtocolSample() {
  closeSettings();
  lastLaunchKey = "";
  await openLinkedReport(SAMPLE_PATIENT);
}
function schedulePreviewRefresh() {
  if (isPrintingFieldSheet) return;
  fieldSheetSession.schedulePreviewRefresh();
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
  if (path === "patientId" || path === "patientName") syncSeparateButton();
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
function stripLaunchQuery() {
  try {
    const url = new URL(window.location.href);
    if (!url.search) return;
    url.search = "";
    history.replaceState(null, "", `${url.pathname}${url.hash}`);
  } catch {
    /* 履歴を消せない環境では、読み取った値だけを使う */
  }
}
function readQuery() {
  const query = patientQueryFromSearch(window.location.search);
  stripLaunchQuery();
  return query;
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
  return Boolean(
    query.patientId || query.patientName || query.patientKana || query.diseaseName || query.careType || query.admissionDate,
  );
}
function updatePhotoCount() {
  const count = report.photos.reduce((total, photo) => total + 1 + (photo.sub ? 1 : 0), 0);
  document.getElementById("photo-count-label").textContent = `${count}枚`;
  document.getElementById("photo-empty").hidden = report.photos.length > 0;
}
function renderPhotos() {
  photoBoard.render();
}

function syncMeasureChips(input) {
  if (!input?.dataset?.bind?.startsWith("measurements.")) return;
  const field = input.closest(".field");
  if (!field) return;
  for (const chip of field.querySelectorAll("[data-measure-chip]")) {
    chip.setAttribute("aria-pressed", chip.dataset.measureChip === input.value.trim() ? "true" : "false");
  }
}
function syncAllMeasureChips() {
  for (const input of document.querySelectorAll("#measure-root input[data-bind]")) syncMeasureChips(input);
}
function applyMeasuresToAll() {
  photoBoard.applyAll();
}

function renderList() {
  const query = document.getElementById("list-search").value.trim();
  fillSavedReportList(h, listCache, query, report && report.id, formatJaDate, formatDateTime);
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
  return restoreReports(reports);
}
async function restoreReports(reports, mode) {
  if (!reports.length) {
    toast("報告書が入っていないファイルです。", "error");
    return;
  }
  const chosen = mode === "copy" || mode === "overwrite" ? mode : "";
  let next = reports;
  if (chosen === "copy") {
    const existing = await db.getAllReports();
    next = reportsForRestore(reports, existing.map((item) => item.id), "copy", createId);
  } else if (!chosen) {
    const overlap = reports.some((item) => report && item.id === report.id);
    const message = overlap
      ? `${reports.length}件を復元します。編集中の報告書と同じIDがあるため、ファイルの内容で置き換わります。`
      : `${reports.length}件を復元します。同じIDの報告書は上書きされます。`;
    if (!window.confirm(message)) return;
  }
  try {
    await flushSave();
    await db.putReports(next);
  } catch {
    toast("復元に失敗しました。", "error");
    return;
  }
  if (chosen === "copy") {
    toast(`${next.length}件を別の報告書として追加しました。`);
    hintExistingPatient(report.patientId.trim());
    return;
  }
  toast(`${next.length}件を復元しました。`);
  const replaced = next.some((item) => report && item.id === report.id);
  if (replaced) {
    const fresh = next.find((item) => item.id === report.id);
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
  if (isPrintingFieldSheet) return;
  renderReportDocument();
}
function renderReportDocument() {
  printFlow.renderReportDocument();
}

async function preparePrintSurface(paint = renderPrint) {
  return printFlow.preparePrintSurface(paint);
}

async function savePdfFile() {
  return printFlow.savePdfFile();
}

async function executeFieldSheetPrint() {
  return printFlow.executeFieldSheetPrint();
}

async function printFieldSheet() {
  if (!report) return;
  await withFieldSheetPrint(fieldSheetState, executeFieldSheetPrint, renderPrint);
}
async function doPrint() {
  return printFlow.doPrint();
}

async function createAndSwitch() {
  const ok = await flushSave();
  if (ok === false) return;
  applyReport(createNewReport(), { persisted: false });
  toast("新しい報告書を作成しました。");
  document.getElementById("patient-name").focus();
}
function bindEvents() {
  photoBoard.attach();
  document.body.addEventListener("click", (event) => {
    const appButton = event.target.closest("[data-app]");
    if (appButton) {
      const action = appButton.dataset.app;
      if (action === "new") createAndSwitch();
      else if (action === "list") openList();
      else if (action === "settings") openSettings();
      else if (action === "export") exportBackup();
      else if (action === "import") importInput.click();
      else if (action === "preview") setPreviewMode(!document.body.classList.contains("print-preview"));
      else if (action === "field-sheet") printFieldSheet();
      else if (action === "print") doPrint();
      else if (action === "save-pdf") savePdfFile();
      else if (action === "new-from-patient") createSeparateFromPatient();
      else if (action === "apply-measures") applyMeasuresToAll();
      else if (action === "pick-sync-pdf") syncFolders.choose();
      else if (action === "reset-sync-pdf") syncFolders.reset();
      else if (action === "open-sync-pdf") syncFolders.open();
      else if (action === "pick-backup") backupDesk.choose();
      else if (action === "clear-backup") backupDesk.clear();
      else if (action === "refresh-auto-backups") backupDesk.refreshList();
      else if (action === "open-auto-backup-folder") backupDesk.openFolder();
      else if (action === "restore-overwrite") backupDesk.chooseOverwrite();
      else if (action === "restore-copy") backupDesk.chooseCopy();
      else if (action === "restore-cancel") backupDesk.cancelRestore();
      else if (action === "protocol-sample") runProtocolSample();
      return;
    }
    if (event.target.closest("#btn-banner-list")) openList(report.patientId.trim());
    if (event.target.closest("[data-list-close]")) closeList();
    if (event.target.closest("[data-settings-close]")) closeSettings();
  });

  editor.addEventListener("input", (event) => {
    assignFromControl(event.target);
    syncMeasureChips(event.target);
  });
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

  document.getElementById("measure-root").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-measure-chip]");
    if (!chip) return;
    const input = [...editor.querySelectorAll("[data-bind]")].find((item) => item.dataset.bind === chip.dataset.bindTarget);
    if (!input) return;
    input.value = chip.dataset.measureChip;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  document.getElementById("list-search").addEventListener("input", renderList);
  document.getElementById("auto-backup-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-backup-file]");
    if (button) backupDesk.restore(button.dataset.backupFile);
  });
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
      if (!settingsModal.hidden) {
        closeSettings();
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
  if (typeof source.autoPrint === "string" && source.autoPrint.trim()) {
    query.autoPrint = source.autoPrint.trim();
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
function sameLaunchPatient(current, query) {
  if (!current || !query) return false;
  const patientId = (query.patientId || "").trim();
  if (patientId) return current.patientId.trim() === patientId;
  const patientName = (query.patientName || "").trim();
  if (patientName) return current.patientName.trim() === patientName;
  return false;
}
async function findLinkedReport(query) {
  const patientId = (query.patientId || "").trim();
  const patientName = (query.patientName || "").trim();
  if (!patientId && !patientName) return null;
  let rows = [];
  if (patientId) {
    rows = await db.getReportsByPatientId(patientId);
    if (!rows.length) rows = await db.getAllReports();
  } else {
    rows = await db.getAllReports();
  }
  return matchPatientReports(rows, query);
}
function wantsFieldSheet(query) {
  return Boolean(query && query.autoPrint === "fieldSheet");
}
async function openLinkedReport(query) {
  if (!query) return;
  const key = queryKey(query);
  const printSheet = wantsFieldSheet(query);
  const duplicate = Boolean(report && sameLaunchPatient(report, query) && key === lastLaunchKey);
  if (duplicate && !printSheet) return;
  if (!duplicate) {
    const ok = await flushSave();
    if (ok === false) return;
    let existing = null;
    try {
      existing = await findLinkedReport(query);
    } catch {
      existing = null;
    }
    if (existing) {
      const next = normalizeReport(existing);
      const filled = fillBlankIdentity(next, query) || applyTherapistToReport(next, query);
      applyReport(next, { persisted: !filled });
      renderPrint();
      if (filled) {
        markDirty();
        toast("保存済みの報告書を開き、空欄を補いました。");
      } else {
        toast("保存済みの報告書を開きました。");
      }
      lastLaunchKey = key;
    } else {
      lastLaunchKey = key;
      const next = createNewReport(query);
      const linked = applyQuery(next, query);
      applyReport(next, { persisted: false });
      renderPrint();
      if (linked) {
        markDirty();
        toast("連携された患者情報を入力しました。");
      }
    }
  }
  if (printSheet) await printFieldSheet();
}
async function createSeparateFromPatient() {
  if (!report || (!report.patientId.trim() && !report.patientName.trim())) return;
  const identity = {
    patientId: report.patientId.trim(),
    patientName: report.patientName.trim(),
    patientKana: report.patientKana.trim(),
    diseaseName: report.diseaseName.trim(),
    careType: report.careLevel === "その他" ? report.careLevelNote.trim() || "その他" : report.careLevel,
    admissionDate: report.admissionDate,
    therapistName: report.therapistName.trim(),
    therapistRole: report.therapistRole,
  };
  const ok = await flushSave();
  if (ok === false) return;
  lastLaunchKey = "";
  const next = createNewReport();
  applyQuery(next, identity);
  next.therapistName = identity.therapistName;
  next.therapistRole = THERAPIST_ROLES.includes(identity.therapistRole) ? identity.therapistRole : "";
  applyReport(next, { persisted: false });
  renderPrint();
  markDirty();
  toast("同じ患者情報で、別の報告書を作成しました。");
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
    const signature = launchSignature(query);
    if (pendingLaunch.some((item) => launchSignature(item) === signature)) return;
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
  for (const item of skipDuplicateInitialLaunch(query, queued)) queueLinkedReport(item);
}

const photoBoard = createPhotoBoard({
  h, cssEscape, toast, markDirty, placeComment, findPhoto, cloneReport, slotOf, sameCrop, updatePhotoCount,
  compress: compressImageFiles, newPhoto, slotFromImage, slotDisplay,
  getReport: () => report,
  photoList: () => photoList,
  photoSection: () => photoSection,
  dropzone: () => dropzone,
  photoInput: () => photoInput,
  subInput: () => subPhotoInput,
  addPhotoButton: () => document.getElementById("btn-add-photo"),
  setMarkerReturnFocus(el) { markerReturnFocus = el; },
  markerReturnFocus: () => markerReturnFocus,
  marker: () => marker,
  cropper: () => cropper,
  importing: () => importingPhotos,
  setImporting(value) { importingPhotos = value; },
  subTarget: () => subTargetId,
  setSubTarget(id) { subTargetId = id; },
});
const printFlow = createPrintFlow({
  h, formatJaDate, toast, flushSave, markDirty,
  printRoot: () => printRoot,
  getReport: () => report,
  isPersisted: () => currentPersisted,
  syncFolderPath: () => readLocal(LS_SYNC_PDF_FOLDER),
});

async function init() {
  buildChoices();
  buildMeasureFields();
  backupDesk.render();
  syncFolders.render();
  syncFolders.loadDefault();
  bindEvents();
  const query = await readLaunchQuery();
  try {
    await db.openDB();
  } catch {
    const next = createNewReport(query);
    applyQuery(next, query);
    applyReport(next, { persisted: false });
    renderPrint();
    if (wantsFieldSheet(query)) await printFieldSheet();
    finishLaunch(query);
    toast("この環境では報告書を保存できません。印刷はできます。", "error");
    const boot = document.getElementById("boot-error");
    boot.hidden = false;
    boot.textContent = "保存機能を使えない環境です。アプリを開き直すか、Chrome または Edge で開いてください。";
    return;
  }
  if (query) await openLinkedReport(query);
  else {
    applyReport(createNewReport(), { persisted: false });
    renderPrint();
  }
  finishLaunch(query);
}

init().catch((error) => {
  console.error(error && error.name ? error.name : "boot failed");
  const boot = document.getElementById("boot-error");
  if (boot) {
    boot.hidden = false;
    boot.textContent = "起動に失敗しました。アプリを開き直してください。";
  }
});
