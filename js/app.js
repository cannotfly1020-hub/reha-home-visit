import * as db from "./db.js";
import { compressImageFiles } from "./image-processor.js";
import { createCanvasMarker } from "./canvas-marker.js";
import { createCropper } from "./cropper.js";
import { normalizePhoto } from "./photo-model.js";
import { createFieldSheetController, withFieldSheetPrint } from "./field-sheet-session.js";
import { patientQueryFromSearch, resolveTherapistInfo } from "./launch-params.js";
import { normalizeSurveyProfile, placeComment } from "./survey-mapper.js";
import { createBackupController } from "./backup-manager.js";
import { createReportActions } from "./report-actions.js";
import { createBackupDesk, createJsonTransfer, createSyncFolderControls } from "./storage-sync-ui.js";
import { createPhotoBoard } from "./photo-card-renderer.js";
import { createPrintFlow } from "./print-dom-builder.js";
import { fillChoiceFields, fillMeasureFields, fillSavedReportList, h } from "./form-ui-builder.js";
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
    return actions.executeFieldSheetPrint();
  },
});
let hintTimer = 0;
let toastTimer = 0;
let filling = false;
let importingPhotos = false;
let listCache = [];
let listReturnFocus = null;
let markerReturnFocus = null;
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
  const passwordModal = document.getElementById("export-password-modal");
  const anyOpen = !listModal.hidden || !settingsModal.hidden || !markerModal.hidden || !cropModal.hidden || Boolean(passwordModal && !passwordModal.hidden);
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
  actions.scheduleSave();
  schedulePreviewRefresh();
}
const actions = createReportActions({
  db,
  autosaveMs: AUTOSAVE_MS,
  roles: THERAPIST_ROLES,
  participants: PARTICIPANTS,
  toast,
  setSaveState,
  showSaved,
  scheduleAutoBackup,
  hintExistingPatient,
  applyReport,
  createNewReport,
  cloneReport,
  createId,
  normalizeReport,
  getReport: () => report,
  isDirty: () => dirty,
  setDirty(value) { dirty = value; },
  isPersisted: () => currentPersisted,
  setPersisted(value) { currentPersisted = value; },
  getSaveVersion: () => saveVersion,
  getSaveTimer: () => saveTimer,
  setSaveTimer(value) { saveTimer = value; },
  getSaveChain: () => saveChain,
  setSaveChain(value) { saveChain = value; },
  markDirty,
  renderPrint,
  printFieldSheet,
  closeList,
  openList,
  openSettings,
  closeSettings,
  exportJson: () => jsonTransfer.exportJson(),
  importFile: (file) => jsonTransfer.importFile(file),
  importInput: () => importInput,
  setPreviewMode,
  applyMeasuresToAll,
  syncChoose: () => syncFolders.choose(),
  syncReset: () => syncFolders.reset(),
  syncOpen: () => syncFolders.open(),
  backupChoose: () => backupDesk.choose(),
  backupClear: () => backupDesk.clear(),
  backupRefresh: () => backupDesk.refreshList(),
  backupOpenFolder: () => backupDesk.openFolder(),
  backupOverwrite: () => backupDesk.chooseOverwrite(),
  backupCopy: () => backupDesk.chooseCopy(),
  backupCancel: () => backupDesk.cancelRestore(),
  restoreBackupFile: (name) => backupDesk.restore(name),
  runProtocolSample,
  assignFromControl,
  syncMeasureChips,
  renderList,
  loadById,
  deleteById,
  editor: () => editor,
  photoBoard: () => photoBoard,
  marker: () => marker,
  markerModal: () => markerModal,
  settingsModal: () => settingsModal,
  listModal: () => listModal,
  printRoot: () => printRoot,
  getPrintFlow: () => printFlow,
  readQuery,
  queryFromObject,
  mergeQuery,
  applyQuery,
});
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
  restoreReports: (reports, mode) => actions.restoreReports(reports, mode),
});
const jsonTransfer = createJsonTransfer({
  toast,
  flushSave: () => actions.flushSave(),
  loadReports: () => db.getAllReports(),
  parseReports: parseBackup,
  restoreReports: (reports, mode) => actions.restoreReports(reports, mode),
  onToggle: syncModalLock,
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
  actions.clearLaunchKey();
  await actions.openLinkedReport(SAMPLE_PATIENT);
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
    await actions.flushSave();
  } catch {
    /* saveNow 側で通知済み */
  }
  try {
    listCache = await db.getAllReports();
  } catch (error) {
    toast((error && error.message) || "一覧を読み込めませんでした。", "error");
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
  const ok = await actions.flushSave();
  if (ok === false) return;
  applyReport(normalizeReport(source), { persisted: true });
  closeList();
  toast("報告書を読み込みました。");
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
function parseBackup(data) {
  const source = typeof data === "string" ? JSON.parse(data) : data;
  const list = Array.isArray(source) ? source : source && source.reports;
  if (!Array.isArray(list)) throw new Error("形式が違います");
  const map = new Map();
  for (const item of list) {
    const normalized = normalizeReport(item);
    map.set(normalized.id, normalized);
  }
  return [...map.values()];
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
  actions.renderReportDocument();
}

function executeFieldSheetPrint() {
  return actions.executeFieldSheetPrint();
}
async function printFieldSheet() {
  if (!report) return;
  await withFieldSheetPrint(fieldSheetState, executeFieldSheetPrint, renderPrint);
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
if (window.electronAPI && typeof window.electronAPI.onPatientDataReceived === "function") {
  window.electronAPI.onPatientDataReceived((source) => actions.handleExternalPatient(source));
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
  h, formatJaDate, toast, flushSave: () => actions.flushSave(), markDirty,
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
  actions.bindEvents();
  const query = await actions.readLaunchQuery();
  try {
    await db.openDB();
  } catch {
    const next = createNewReport(query);
    applyQuery(next, query);
    applyReport(next, { persisted: false });
    renderPrint();
    if (actions.wantsFieldSheet(query)) await printFieldSheet();
    actions.finishLaunch(query);
    toast("この環境では報告書を保存できません。印刷はできます。", "error");
    const boot = document.getElementById("boot-error");
    boot.hidden = false;
    boot.textContent = "保存機能を使えない環境です。アプリを開き直すか、Chrome または Edge で開いてください。";
    return;
  }
  if (query) await actions.openLinkedReport(query);
  else {
    applyReport(createNewReport(), { persisted: false });
    renderPrint();
  }
  actions.finishLaunch(query);
}

init().catch((error) => {
  console.error(error && error.name ? error.name : "boot failed");
  const boot = document.getElementById("boot-error");
  if (boot) {
    boot.hidden = false;
    boot.textContent = "起動に失敗しました。アプリを開き直してください。";
  }
});
