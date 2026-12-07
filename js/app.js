import * as db from "./db.js";
import { compressImageFiles } from "./image-processor.js";
import { createCanvasMarker } from "./canvas-marker.js";
import { createCropper } from "./cropper.js";
import { normalizePhoto } from "./photo-model.js";
import { buildFieldSheetHtml } from "./field-sheet-print.js";
import { createFieldSheetController, withFieldSheetPrint } from "./field-sheet-session.js";
import { launchSignature, skipDuplicateInitialLaunch } from "./launch-once.js";
import { fillBlankIdentity, matchPatientReports } from "./report-link.js";
import {
  applyTherapistToReport,
  patientQueryFromSearch,
  resolveTherapistInfo,
  therapistPersistFlags,
} from "./launch-params.js";
import { formatSurveyProfile, normalizeSurveyProfile, placeComment } from "./survey-mapper.js";
import { createPrintController, printBodyClass } from "./print-controller.js";
import { createBackupController } from "./backup-manager.js";
import {
  CARE_LEVELS,
  CLINIC,
  LOCATION_TAGS,
  MEASUREMENT_GROUPS,
  PARTICIPANTS,
  THERAPIST_ROLES,
  emptyMeasurements,
  phrasesFor,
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

function rememberTherapist(query) {
  const flags = therapistPersistFlags(query);
  if (flags.name) writeLocal(LS_NAME, String(query.therapistName).trim());
  if (flags.role) writeLocal(LS_ROLE, query.therapistRole);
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
  rememberTherapist(query);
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
  const anyOpen = !listModal.hidden || !settingsModal.hidden || !markerModal.hidden || !cropModal.hidden;
  document.body.classList.toggle("modal-open", anyOpen);
}

function buildChoices() {
  const care = document.getElementById("care-level");
  care.append(h("option", { value: "" }, "選択してください"));
  for (const level of CARE_LEVELS) care.append(h("option", { value: level }, level));

  const role = document.getElementById("therapist-role");
  role.append(h("option", { value: "" }, "未選択"));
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
      const label = h("label", {}, [h("span", {}, fieldLabel(field)), input]);
      const nodes = [label];
      if (field.suggestions?.length) {
        const listId = `dl-${group.id}-${field.key}`;
        input.setAttribute("list", listId);
        const dataList = h("datalist", { id: listId });
        const chips = h("div", { class: "quick-chips" });
        for (const suggestion of field.suggestions) {
          dataList.append(h("option", { value: suggestion }));
          const chip = h(
            "button",
            { type: "button", class: "chip quick-chip", "data-measure-chip": suggestion },
            suggestion,
          );
          chip.dataset.bindTarget = `measurements.${group.id}.${field.key}`;
          chips.append(chip);
        }
        label.append(dataList);
        nodes.push(chips);
      }
      grid.append(h("div", { class: "field" }, nodes));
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

function canAutoBackup() {
  return Boolean(
    window.electronAPI &&
      typeof window.electronAPI.selectBackupFolder === "function" &&
      typeof window.electronAPI.saveAutoBackup === "function",
  );
}

let defaultSyncPdfFolder = "";
const backupJobs = createBackupController({
  debounceMs: BACKUP_DEBOUNCE_MS,
  isAvailable: () => canAutoBackup(),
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
  onStatus: (state, text) => setBackupStatus(state, text),
  onSaved(at) {
    writeLocal(LS_BACKUP_AT, at);
    const timeEl = document.getElementById("backup-time");
    if (timeEl) timeEl.textContent = formatDateTime(Date.parse(at));
  },
});

function setBackupStatus(state, text) {
  const status = document.getElementById("backup-status");
  if (!status) return;
  status.dataset.state = state;
  status.textContent = text;
}

function renderBackupSettings() {
  const desktop = canAutoBackup();
  const note = document.getElementById("backup-browser-note");
  const panel = document.getElementById("backup-desktop");
  if (note) note.hidden = desktop;
  if (panel) panel.hidden = !desktop;
  const folder = readLocal(LS_BACKUP_FOLDER);
  const pathEl = document.getElementById("backup-path");
  const timeEl = document.getElementById("backup-time");
  if (pathEl) pathEl.textContent = folder || "未設定（標準の退避先のみ）";
  const at = readLocal(LS_BACKUP_AT);
  if (timeEl) timeEl.textContent = at ? formatDateTime(Date.parse(at)) : "まだありません";
  const clearButton = document.getElementById("backup-clear");
  if (clearButton) clearButton.hidden = !folder;
}

function scheduleAutoBackup() {
  backupJobs.schedule();
}

function runAutoBackup() {
  return backupJobs.run();
}

async function chooseBackupFolder() {
  if (!canAutoBackup()) return;
  let result;
  try {
    result = await window.electronAPI.selectBackupFolder();
  } catch {
    setBackupStatus("error", "フォルダを選べませんでした。");
    return;
  }
  if (!result || result.canceled || !result.path) return;
  writeLocal(LS_BACKUP_FOLDER, result.path);
  renderBackupSettings();
  setBackupStatus("saving", "最初のバックアップを書き出しています…");
  runAutoBackup();
}

function clearBackupFolder() {
  backupJobs.cancel();
  removeLocal(LS_BACKUP_FOLDER);
  renderBackupSettings();
  setBackupStatus("idle", "追加の保存先を解除しました。標準の退避先への控えは続きます");
}

function canSyncPdfFolder() {
  return Boolean(
    window.electronAPI &&
      typeof window.electronAPI.selectSyncPdfFolder === "function" &&
      typeof window.electronAPI.getDefaultSyncPdfFolder === "function",
  );
}

function renderSyncPdfSettings() {
  const desktop = canSyncPdfFolder();
  const note = document.getElementById("sync-pdf-browser-note");
  const panel = document.getElementById("sync-pdf-desktop");
  if (note) note.hidden = desktop;
  if (panel) panel.hidden = !desktop;
  const custom = readLocal(LS_SYNC_PDF_FOLDER);
  const pathEl = document.getElementById("sync-pdf-path");
  if (pathEl) pathEl.textContent = custom || defaultSyncPdfFolder || "初期フォルダ";
  const status = document.getElementById("sync-pdf-status");
  if (!status) return;
  status.dataset.state = "idle";
  status.textContent = custom ? "変更したフォルダを使います。" : "初期フォルダを使います。";
}

async function loadDefaultSyncPdfFolder() {
  if (!canSyncPdfFolder()) {
    defaultSyncPdfFolder = "";
    renderSyncPdfSettings();
    return;
  }
  try {
    const result = await window.electronAPI.getDefaultSyncPdfFolder();
    defaultSyncPdfFolder = result && typeof result.path === "string" ? result.path : "";
  } catch {
    defaultSyncPdfFolder = "";
  }
  renderSyncPdfSettings();
}

async function chooseSyncPdfFolder() {
  if (!canSyncPdfFolder()) return;
  let result;
  try {
    result = await window.electronAPI.selectSyncPdfFolder();
  } catch (error) {
    const detail = error && error.message ? String(error.message) : "";
    toast(detail ? `フォルダを選べませんでした（${detail}）` : "フォルダを選べませんでした。", "error");
    return;
  }
  if (!result || result.canceled || !result.path) return;
  writeLocal(LS_SYNC_PDF_FOLDER, result.path);
  renderSyncPdfSettings();
}

function resetSyncPdfFolder() {
  removeLocal(LS_SYNC_PDF_FOLDER);
  renderSyncPdfSettings();
}

async function openSyncPdfFolder() {
  if (!window.electronAPI || typeof window.electronAPI.openSyncPdfFolder !== "function") return;
  try {
    const result = await window.electronAPI.openSyncPdfFolder(readLocal(LS_SYNC_PDF_FOLDER));
    if (result && result.ok === false) {
      const status = document.getElementById("sync-pdf-status");
      if (status) {
        status.dataset.state = "error";
        status.textContent = result.message || "フォルダを開けませんでした。";
      }
    }
  } catch (error) {
    const status = document.getElementById("sync-pdf-status");
    if (status) {
      status.dataset.state = "error";
      status.textContent = error && error.message ? String(error.message) : "フォルダを開けませんでした。";
    }
  }
}

function openSettings() {
  renderBackupSettings();
  renderSyncPdfSettings();
  loadDefaultSyncPdfFolder();
  if (!document.getElementById("backup-status").textContent) {
    setBackupStatus("idle", "標準の退避先へ、保存のたびに控えを残します");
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

function renderSlot(photo, slot, role) {
  const label = role === "sub" ? "サブ" : "メイン";
  const img = h("img", {
    class: "photo-thumb",
    src: slotDisplay(slot),
    alt: `${label}写真`,
  });
  img.addEventListener("click", () => openMarkerFor(photo.id, role));
  const actions = [
    h(
      "button",
      { type: "button", class: "btn btn-secondary btn-small", "data-action": "crop", "data-id": photo.id, "data-slot": role },
      "拡大・トリミング",
    ),
    h(
      "button",
      { type: "button", class: "btn btn-secondary btn-small", "data-action": "mark", "data-id": photo.id, "data-slot": role },
      "描き込み",
    ),
  ];
  if (role === "sub") {
    actions.push(
      h(
        "button",
        { type: "button", class: "btn btn-danger btn-small", "data-action": "remove-sub", "data-id": photo.id },
        "サブを削除",
      ),
    );
  }
  return h("div", { class: "photo-slot" }, [
    h("p", { class: "slot-label" }, label),
    h("div", { class: "thumb-wrap" }, [
      img,
      slot.annotations.length ? h("span", { class: "mark-badge" }, "描き込みあり") : null,
    ]),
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
  const applyMeasure = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-small", "data-action": "apply-measure", "data-id": photo.id },
    "📋 調査票メモを反映",
  );
  const up = h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "up", "data-id": photo.id }, "上へ");
  const down = h("button", { type: "button", class: "btn btn-secondary btn-small", "data-action": "down", "data-id": photo.id }, "下へ");
  if (index === 0) up.disabled = true;
  if (index === total - 1) down.disabled = true;
  const sideButton = photo.sub
    ? h(
        "button",
        { type: "button", class: "btn btn-secondary btn-small", "data-action": "swap", "data-id": photo.id },
        "左右を入れ替え",
      )
    : h(
        "button",
        { type: "button", class: "btn btn-secondary btn-small", "data-action": "add-sub", "data-id": photo.id },
        "＋ 横に写真を追加",
      );
  const cardClass = ["photo-card", photo.locationTag ? "has-tag" : "", photo.sub ? "has-sub" : ""].filter(Boolean).join(" ");
  const card = h("article", { class: cardClass, "data-photo-id": photo.id }, [
    h("div", { class: "photo-side" }, [
      h("div", { class: "slot-row" }, [renderSlot(photo, photo.main, "main"), photo.sub ? renderSlot(photo, photo.sub, "sub") : null]),
      sideButton,
      h("p", { class: "photo-zoom-hint" }, "写真をクリックすると描き込めます"),
    ]),
    h("div", { class: "photo-main" }, [
      select,
      textarea,
      applyMeasure,
      chips,
      h("div", { class: "photo-tools" }, [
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

function writePhotoComment(photo, { focus = false } = {}) {
  const textarea = document.querySelector(`[data-photo-id="${cssEscape(photo.id)}"] textarea`);
  if (!textarea) return;
  textarea.value = photo.comment;
  if (!focus) return;
  const end = photo.comment.length;
  textarea.focus();
  textarea.setSelectionRange(end, end);
}

function applyMeasureToPhoto(photo, { silent = false } = {}) {
  if (!photo.locationTag) {
    if (!silent) toast("場所を選んでから調査票メモを反映してください");
    return "notag";
  }
  const memo = placeComment(photo.locationTag, report.measurements);
  if (!memo) {
    if (!silent) toast("該当場所の調査票メモが未入力です");
    return "empty";
  }
  if (photo.comment.includes(memo)) {
    if (!silent) toast("このカードには同じ調査票メモがすでに入っています");
    return "duplicate";
  }
  photo.comment = photo.comment.trim() ? `${photo.comment.replace(/\s+$/, "")}\n${memo}` : memo;
  writePhotoComment(photo, { focus: !silent });
  return "applied";
}

function applyMeasureFor(photoId) {
  const photo = findPhoto(photoId);
  if (!photo) return;
  if (applyMeasureToPhoto(photo) === "applied") markDirty();
}

function applyMeasuresToAll() {
  if (!report.photos.length) {
    toast("写真カードがまだありません");
    return;
  }
  let applied = 0;
  for (const photo of report.photos) {
    if (applyMeasureToPhoto(photo, { silent: true }) === "applied") applied += 1;
  }
  if (!applied) {
    const hasMemo = report.photos.some((photo) => placeComment(photo.locationTag, report.measurements));
    toast(hasMemo ? "反映できる新しい調査票メモはありません" : "該当場所の調査票メモが未入力です");
    return;
  }
  markDirty();
  toast(`${applied}件のカードに調査票メモを反映しました`);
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

function openMarkerFor(photoId, role = "main") {
  const photo = findPhoto(photoId);
  const slot = slotOf(photo, role);
  if (!slot) return;
  const title = document.getElementById("marker-title");
  title.textContent = role === "sub" ? "写真マーキング（サブ）" : "写真マーキング（メイン）";
  markerReturnFocus = document.activeElement;
  marker.open({
    src: slot.originalImage,
    annotations: cloneReport(slot.annotations || []),
    onSave: (result) => {
      const current = slotOf(findPhoto(photoId), role);
      if (!current) return;
      current.annotations = result.annotations;
      current.annotatedImage = result.annotatedImage;
      renderPhotos();
      markDirty();
      markerReturnFocus = document.querySelector(
        `[data-photo-id="${cssEscape(photoId)}"] [data-action="mark"][data-slot="${role}"]`,
      );
    },
    onClose: () => {
      title.textContent = "写真マーキング";
      if (markerReturnFocus && markerReturnFocus.isConnected && typeof markerReturnFocus.focus === "function") {
        markerReturnFocus.focus();
      }
    },
  });
}

function openCropFor(photoId, role = "main") {
  const photo = findPhoto(photoId);
  const slot = slotOf(photo, role);
  if (!slot) return;
  const title = document.getElementById("crop-title");
  title.textContent = role === "sub" ? "拡大・トリミング（サブ）" : "拡大・トリミング（メイン）";
  markerReturnFocus = document.activeElement;
  cropper.open({
    src: slot.rawImage,
    initialCrop: slot.crop,
    onApply: (result) => {
      const current = slotOf(findPhoto(photoId), role);
      if (!current || sameCrop(current.crop, result.crop)) return;
      current.originalImage = result.dataUrl;
      current.crop = result.crop;
      current.annotations = [];
      current.annotatedImage = "";
      renderPhotos();
      markDirty();
    },
    onReset: () => {
      const current = slotOf(findPhoto(photoId), role);
      if (!current) return;
      const unchanged = current.originalImage === current.rawImage && !current.annotations.length && !current.crop;
      current.originalImage = current.rawImage;
      current.crop = null;
      current.annotations = [];
      current.annotatedImage = "";
      renderPhotos();
      if (!unchanged) markDirty();
      toast("元の画像に戻しました。");
    },
    onClose: () => {
      title.textContent = "拡大・トリミング";
      if (markerReturnFocus && markerReturnFocus.isConnected && typeof markerReturnFocus.focus === "function") {
        markerReturnFocus.focus();
      }
    },
  });
}

function swapPhotoSlots(photoId) {
  const photo = findPhoto(photoId);
  if (!photo?.sub) return;
  const main = photo.main;
  photo.main = photo.sub;
  photo.sub = main;
  renderPhotos();
  markDirty();
}

function removeSubPhoto(photoId) {
  const photo = findPhoto(photoId);
  if (!photo?.sub) return;
  if (!window.confirm("横の写真を削除しますか？")) return;
  photo.sub = null;
  renderPhotos();
  markDirty();
}

function pickSubPhoto(photoId) {
  const photo = findPhoto(photoId);
  if (!photo || photo.sub || importingPhotos) return;
  subTargetId = photoId;
  subPhotoInput.click();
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
      report.photos.push(newPhoto(slotFromImage(item.originalImage)));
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

async function addSubPhoto(photoId, fileList) {
  if (importingPhotos) return;
  const incoming = [...fileList].filter(isImageFile);
  if (!incoming.length) {
    toast("画像ファイルを選択してください。", "error");
    return;
  }
  const photo = findPhoto(photoId);
  if (!photo) return;
  if (photo.sub) {
    toast("横の写真はすでにあります。入れ替えるときは、一度サブを削除してください。");
    return;
  }
  importingPhotos = true;
  try {
    const { results, errors } = await compressImageFiles(incoming);
    const current = findPhoto(photoId);
    if (!current || current.sub) {
      if (current?.sub) toast("横の写真はすでにあります。入れ替えるときは、一度サブを削除してください。");
      return;
    }
    if (!results.length) {
      toast("画像を読み込めませんでした。JPEG、PNG、WebPなどを選んでください。", "error");
      return;
    }
    current.sub = slotFromImage(results[0].originalImage);
    for (const item of results.slice(1)) {
      report.photos.push(newPhoto(slotFromImage(item.originalImage)));
    }
    renderPhotos();
    markDirty();
    if (errors.length) toast("横の写真を追加しました。読み込めないファイルがあります。");
    else toast(results.length > 1 ? "横の写真を追加し、残りは新しいカードにしました。" : "横の写真を追加しました。");
  } finally {
    importingPhotos = false;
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
  if (isPrintingFieldSheet) return;
  renderReportDocument();
}

function renderReportDocument() {
  printRoot.classList.remove("is-field-sheet");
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
  const life = buildLifeSection();
  if (life) blocks.push(life);
  blocks.push(buildPhotoSection(), buildFindings());
  printRoot.replaceChildren(...blocks);
  const previewing = document.body.classList.contains("print-preview");
  printRoot.setAttribute("aria-hidden", previewing ? "false" : "true");
  if ("inert" in printRoot) printRoot.inert = !previewing;
}

function signedTherapist(role, name) {
  const safeRole = THERAPIST_ROLES.includes(role) ? role : "";
  const safeName = String(name || "").trim() || "〇〇 〇〇";
  return safeRole ? `${safeRole}　${safeName}` : safeName;
}

function buildTitle() {
  const name = report.patientName.trim() || "〇〇〇〇";
  return h("header", { class: "print-doc-head" }, [
    h("h1", { class: "print-title" }, `${name}様 家屋調査報告書`),
    h("div", { class: "print-sign" }, [
      h("p", {}, `${CLINIC.name} ${CLINIC.department}`),
      h("p", { class: "print-sign-name" }, signedTherapist(report.therapistRole, report.therapistName)),
    ]),
  ]);
}

function buildInfoTable() {
  const care = [report.careLevel, report.careLevelNote.trim()].filter(Boolean).join("　");
  const people = report.participants.slice();
  if (report.participantNote.trim()) people.push(report.participantNote.trim());
  const therapist = signedTherapist(report.therapistRole, report.therapistName);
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

function buildLifeSection() {
  const text = formatSurveyProfile(report.survey);
  if (!text) return null;
  return h("section", { class: "print-block" }, [
    h("h2", {}, "生活環境"),
    ...text.split("\n").map((line) => h("p", { class: "print-prose" }, line)),
  ]);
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
    const mainImage = h("img", { src: slotDisplay(photo.main), alt: `${tag}の写真` });
    const images = photo.sub
      ? h("div", { class: "print-photo-pair" }, [mainImage, h("img", { src: slotDisplay(photo.sub), alt: `${tag}の拡大写真` })])
      : mainImage;
    const text = h("div", {}, [
      h("div", {}, [h("span", { class: "print-photo-no" }, String(index + 1)), h("span", { class: "print-badge" }, tag)]),
      h("p", { class: "print-comment" }, photo.comment.trim()),
    ]);
    const tr = h("tr", {}, [h("td", { class: "print-photo-img" }, images), h("td", { class: "print-photo-text" }, text)]);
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

function waitForPrintImage(img) {
  const decode = () => (typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve());
  if (img.complete && img.naturalWidth > 0) return decode();
  return new Promise((resolve) => {
    const finish = () => {
      img.removeEventListener("load", finish);
      img.removeEventListener("error", finish);
      decode().then(resolve, resolve);
    };
    if (img.complete) {
      finish();
      return;
    }
    img.addEventListener("load", finish);
    img.addEventListener("error", finish);
  });
}

async function decodePrintImages() {
  const images = [...printRoot.querySelectorAll("img")];
  await Promise.all(images.map((img) => waitForPrintImage(img)));
}

async function preparePrintSurface(paint = renderPrint) {
  paint();
  document.body.classList.add("is-pdf-capture");
  if ("inert" in printRoot) printRoot.inert = false;
  printRoot.setAttribute("aria-hidden", "false");
  await decodePrintImages();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    document.body.classList.remove("is-pdf-capture");
    const previewing = document.body.classList.contains("print-preview");
    if ("inert" in printRoot) printRoot.inert = !previewing;
    printRoot.setAttribute("aria-hidden", previewing ? "false" : "true");
  };
}

const printJobs = createPrintController();

async function runPrintJob(mode, task) {
  try {
    const outcome = await printJobs.run(mode, {
      onBegin() {
        document.body.classList.remove("is-printing-report", "is-printing-survey");
        const className = printBodyClass(mode);
        if (className) document.body.classList.add(className);
      },
      async prepare() {
        if (mode === "survey") return preparePrintSurface(paintFieldSheet);
        return preparePrintSurface();
      },
      task,
      onEnd() {
        document.body.classList.remove("is-printing-report", "is-printing-survey");
      },
    });
    if (outcome && outcome.ok === false) toast("別の出力が進行中です。", "error");
    return outcome;
  } catch {
    toast("出力を完了できませんでした。", "error");
    return { ok: false };
  }
}

async function saveLedgerPdf() {
  if (!report) return;
  if (!report.patientId.trim() && !report.patientName.trim()) {
    toast("患者IDか氏名を入れてからPDFを出力してください。", "error");
    return;
  }
  const ok = await flushSave();
  if (ok === false) return;
  if (!currentPersisted) {
    markDirty();
    const saved = await flushSave();
    if (saved === false) return;
  }
  await runPrintJob("pdf", async () => {
    let notice = "";
    let kind = "info";
    try {
      if (!window.electronAPI || typeof window.electronAPI.saveLedgerPdf !== "function") {
        notice = "報告書は保存しました。フォルダへのPDF出力はインストールしたアプリで行えます。";
        return;
      }
      const result = await window.electronAPI.saveLedgerPdf({
        patientId: report.patientId,
        patientName: report.patientName,
      });
      if (!result || result.ok !== true) {
        notice = (result && result.message) || "PDFを出力できませんでした。";
        kind = "error";
        return;
      }
      notice = "保存し、PDFを出力しました（リハ管理アプリの患者台帳からも開けます）";
    } catch {
      notice = "PDFを出力できませんでした。";
      kind = "error";
    }
    if (notice) toast(notice, kind);
  });
}

async function savePdfFile() {
  const patientName = report && report.patientName ? report.patientName.trim() : "";
  const patientId = report && report.patientId ? report.patientId.trim() : "";
  await runPrintJob("pdf", async () => {
    if (!window.electronAPI || typeof window.electronAPI.savePdf !== "function") {
      toast("印刷ダイアログで『PDFに保存』を選択してください");
      window.print();
      return;
    }
    let notice = "";
    let kind = "info";
    try {
      const result = await window.electronAPI.savePdf({
        patientId,
        patientName,
        syncFolderPath: readLocal(LS_SYNC_PDF_FOLDER),
      });
      if (!result || result.canceled) return;
      if (result.success) {
        notice = result.syncWarning
          ? `PDFを保存しました。連携フォルダには残せませんでした（${result.syncWarning}）`
          : "PDFを保存しました";
      } else {
        notice = result.message || "PDFを保存できませんでした。";
        kind = "error";
      }
    } catch (error) {
      const detail = error && error.message ? String(error.message) : "";
      notice = detail ? `PDFを保存できませんでした（${detail}）` : "PDFを保存できませんでした。";
      kind = "error";
    }
    if (notice) toast(notice, kind);
  });
}

function paintFieldSheet() {
  printRoot.classList.add("is-field-sheet");
  printRoot.innerHTML = buildFieldSheetHtml(report);
  const previewing = document.body.classList.contains("print-preview");
  printRoot.setAttribute("aria-hidden", previewing ? "false" : "true");
  if ("inert" in printRoot) printRoot.inert = !previewing;
}

async function executeFieldSheetPrint() {
  await runPrintJob("survey", async () => {
    if (window.electronAPI && typeof window.electronAPI.printReport === "function") {
      let failed = false;
      try {
        const result = await window.electronAPI.printReport();
        failed = Boolean(result && result.ok === false && !result.cancelled && result.message);
      } catch {
        failed = true;
      }
      if (failed) toast("現場調査票を印刷できませんでした。", "error");
      return;
    }
    window.print();
  });
}

async function printFieldSheet() {
  if (!report) return;
  await withFieldSheetPrint(fieldSheetState, executeFieldSheetPrint, renderPrint);
}

async function doPrint() {
  await runPrintJob("report", async () => {
    if (window.electronAPI && typeof window.electronAPI.printReport === "function") {
      let failed = false;
      try {
        const result = await window.electronAPI.printReport();
        failed = Boolean(result && result.ok === false && !result.cancelled && result.message);
      } catch {
        failed = true;
      }
      if (failed) toast("印刷を開始できませんでした。", "error");
      return;
    }
    window.print();
  });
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
      else if (action === "settings") openSettings();
      else if (action === "export") exportBackup();
      else if (action === "import") importInput.click();
      else if (action === "preview") setPreviewMode(!document.body.classList.contains("print-preview"));
      else if (action === "field-sheet") printFieldSheet();
      else if (action === "print") doPrint();
      else if (action === "save-pdf") savePdfFile();
      else if (action === "new-from-patient") createSeparateFromPatient();
      else if (action === "apply-measures") applyMeasuresToAll();
      else if (action === "pick-sync-pdf") chooseSyncPdfFolder();
      else if (action === "reset-sync-pdf") resetSyncPdfFolder();
      else if (action === "open-sync-pdf") openSyncPdfFolder();
      else if (action === "pick-backup") chooseBackupFolder();
      else if (action === "clear-backup") clearBackupFolder();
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

  photoList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const id = button.dataset.id;
    const action = button.dataset.action;
    if (action === "chip") insertChip(id, button.dataset.phrase);
    else if (action === "apply-measure") applyMeasureFor(id);
    else if (action === "up") movePhoto(id, -1);
    else if (action === "down") movePhoto(id, 1);
    else if (action === "delete") deletePhoto(id);
    else if (action === "mark") openMarkerFor(id, button.dataset.slot || "main");
    else if (action === "crop") openCropFor(id, button.dataset.slot || "main");
    else if (action === "add-sub") pickSubPhoto(id);
    else if (action === "swap") swapPhotoSlots(id);
    else if (action === "remove-sub") removeSubPhoto(id);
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

  document.getElementById("measure-root").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-measure-chip]");
    if (!chip) return;
    const input = [...editor.querySelectorAll("[data-bind]")].find((item) => item.dataset.bind === chip.dataset.bindTarget);
    if (!input) return;
    input.value = chip.dataset.measureChip;
    input.dispatchEvent(new Event("input", { bubbles: true }));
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
  subPhotoInput.addEventListener("change", () => {
    const targetId = subTargetId;
    subTargetId = "";
    if (targetId && subPhotoInput.files && subPhotoInput.files.length) addSubPhoto(targetId, subPhotoInput.files);
    subPhotoInput.value = "";
  });

  photoSection.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    const card = event.target.closest ? event.target.closest(".photo-card") : null;
    dropzone.classList.toggle("is-dragover", !card);
    for (const item of photoList.querySelectorAll(".photo-card")) {
      const photo = findPhoto(item.dataset.photoId);
      item.classList.toggle("is-drop", item === card && Boolean(photo) && !photo.sub);
    }
  });
  photoSection.addEventListener("dragleave", (event) => {
    if (!photoSection.contains(event.relatedTarget)) clearPhotoDropState();
  });
  photoSection.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const card = event.target.closest ? event.target.closest(".photo-card") : null;
    clearPhotoDropState();
    if (!event.dataTransfer.files.length) return;
    if (card) addSubPhoto(card.dataset.photoId, event.dataTransfer.files);
    else addFiles(event.dataTransfer.files);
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

function hasFiles(event) {
  return Boolean(event.dataTransfer && [...event.dataTransfer.types].includes("Files"));
}

function clearPhotoDropState() {
  dropzone.classList.remove("is-dragover");
  for (const item of photoList.querySelectorAll(".photo-card")) item.classList.remove("is-drop");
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
      rememberTherapist(query);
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

async function init() {
  buildChoices();
  buildMeasureFields();
  renderBackupSettings();
  renderSyncPdfSettings();
  loadDefaultSyncPdfFolder();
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
