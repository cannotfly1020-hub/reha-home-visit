"use strict";

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");
const fs = require("fs");
const path = require("path");

const PROTOCOL = "reha-home-visit";
const PATIENT_KEYS = [
  "patientId",
  "patientName",
  "patientKana",
  "diseaseName",
  "careType",
  "admissionDate",
  "therapistName",
  "therapistRole",
];
const FIELD_LIMIT = 400;

let mainWindow = null;
const launchPayloadBox = { payload: null };

function claimLaunchPayload(box) {
  if (!box || typeof box !== "object") return null;
  const payload = box.payload == null ? null : box.payload;
  box.payload = null;
  return payload;
}

function stageLaunchPayload(data) {
  launchPayloadBox.payload = data || null;
}

function takeLaunchPayload() {
  return claimLaunchPayload(launchPayloadBox);
}

function cleanField(value) {
  if (value == null) return "";
  return String(value).replace(/\s+/g, " ").trim().slice(0, FIELD_LIMIT);
}

function normalizePatient(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = {};
  for (const key of PATIENT_KEYS) {
    const text = cleanField(raw[key]);
    if (text) data[key] = text;
  }
  const autoPrint = cleanField(raw.autoPrint);
  if (autoPrint) data.autoPrint = autoPrint;
  return Object.keys(data).length ? data : null;
}

function mergePatient(primary, extra) {
  return normalizePatient({ ...(extra || {}), ...(primary || {}) });
}

function parseJsonPatient(text) {
  const source = String(text || "").trim();
  if (!source.startsWith("{")) return null;
  try {
    return normalizePatient(JSON.parse(source));
  } catch {
    return null;
  }
}

function parseBase64Patient(text) {
  const source = String(text || "").trim();
  if (source.length < 8 || source.length > 20000 || !/^[A-Za-z0-9+/_=-]+$/.test(source)) return null;
  try {
    const normalized = source.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Buffer.from(normalized, "base64").toString("utf8").trim();
    return parseJsonPatient(decoded);
  } catch {
    return null;
  }
}

function parsePatientDataValue(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const candidates = [raw];
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded !== raw) candidates.push(decoded);
  } catch {
    /* すでに復号済みの文字列でも続ける */
  }
  for (const candidate of candidates) {
    const parsed = parseJsonPatient(candidate) || parseBase64Patient(candidate);
    if (parsed) return parsed;
  }
  return null;
}

function parseProtocolUrl(raw) {
  if (typeof raw !== "string" || !raw.startsWith(`${PROTOCOL}://`)) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const data = {};
  for (const key of PATIENT_KEYS) {
    const text = cleanField(url.searchParams.get(key));
    if (text) data[key] = text;
  }
  const autoPrint = cleanField(url.searchParams.get("autoPrint"));
  if (autoPrint) data.autoPrint = autoPrint;
  return Object.keys(data).length ? data : null;
}

function parseArgv(argv) {
  const data = {};
  const args = Array.isArray(argv) ? argv : [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (typeof arg !== "string") continue;
    if (arg.startsWith(`${PROTOCOL}://`)) {
      Object.assign(data, parseProtocolUrl(arg) || {});
      continue;
    }
    if (!arg.startsWith("--")) continue;
    const body = arg.slice(2);
    const eq = body.indexOf("=");
    const key = eq === -1 ? body : body.slice(0, eq);
    let value = eq === -1 ? "" : body.slice(eq + 1);
    if (eq === -1) {
      const next = args[index + 1];
      if (typeof next === "string" && !next.startsWith("-")) {
        value = next;
        index += 1;
      }
    }
    if (key === "patientData") {
      Object.assign(data, parsePatientDataValue(value) || {});
      continue;
    }
    if (!PATIENT_KEYS.includes(key) && key !== "autoPrint") continue;
    const text = cleanField(value);
    if (text) data[key] = text;
  }
  return Object.keys(data).length ? data : null;
}

function registerProtocol() {
  try {
    if (process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
    } else {
      app.setAsDefaultProtocolClient(PROTOCOL);
    }
  } catch (error) {
    console.error(error && error.message ? error.message : "protocol registration failed");
  }
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function deliverPatientData(data) {
  const normalized = normalizePatient(data);
  if (!normalized) return;
  const contents = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
  const pageReady = Boolean(contents && !contents.isDestroyed() && !contents.isLoading());
  if (!pageReady) {
    stageLaunchPayload(normalized);
    return;
  }
  contents.send("patient-data-received", normalized);
}

function printContents(contents) {
  const owner = BrowserWindow.fromWebContents(contents);
  if (owner && !owner.isDestroyed()) {
    if (owner.isMinimized()) owner.restore();
    owner.show();
    owner.focus();
  }
  return new Promise((resolve, reject) => {
    contents.print({ silent: false, printBackground: true }, (success, failureReason) => {
      if (success) resolve();
      else reject(new Error(failureReason || "print failed"));
    });
  });
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template = [];

  if (isMac) {
    template.push({
      label: app.name,
      submenu: [
        { label: "家屋調査報告書について", role: "about" },
        { type: "separator" },
        { label: "隠す", role: "hide" },
        { label: "ほかを隠す", role: "hideOthers" },
        { label: "すべて表示", role: "unhide" },
        { type: "separator" },
        { label: "終了", role: "quit" },
      ],
    });
  }

  template.push({
    label: "ファイル",
    submenu: [
      {
        label: "現場調査票",
        click: () => {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          mainWindow.webContents.executeJavaScript("document.querySelector('#btn-print-field-sheet')?.click()");
        },
      },
      {
        label: "印刷",
        accelerator: "CmdOrCtrl+P",
        click: () => {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          mainWindow.webContents.executeJavaScript("document.querySelector('[data-app=\"print\"]')?.click()");
        },
      },
      {
        label: "PDF保存",
        click: () => {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          mainWindow.webContents.executeJavaScript("document.querySelector('[data-app=\"save-pdf\"]')?.click()");
        },
      },
      ...(isMac ? [] : [{ type: "separator" }, { label: "終了", role: "quit" }]),
    ],
  });

  template.push({
    label: "編集",
    submenu: [
      { label: "元に戻す", role: "undo" },
      { label: "やり直す", role: "redo" },
      { type: "separator" },
      { label: "切り取り", role: "cut" },
      { label: "コピー", role: "copy" },
      { label: "貼り付け", role: "paste" },
      { label: "すべてを選択", role: "selectAll" },
    ],
  });

  const viewSubmenu = [
    { label: "再読み込み", role: "reload" },
    { label: "強制再読み込み", role: "forceReload" },
    { type: "separator" },
    { label: "実際のサイズ", role: "resetZoom" },
    { label: "拡大", role: "zoomIn" },
    { label: "縮小", role: "zoomOut" },
    { type: "separator" },
    { label: "全画面表示", role: "togglefullscreen" },
  ];
  if (!app.isPackaged) {
    viewSubmenu.push({ type: "separator" }, { label: "開発者ツール", role: "toggleDevTools" });
  }
  template.push({ label: "表示", submenu: viewSubmenu });

  if (!isMac) {
    template.push({
      label: "ヘルプ",
      submenu: [
        {
          label: "家屋調査報告書について",
          click: async () => {
            const { dialog } = require("electron");
            await dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "家屋調査報告書",
              message: "reha-home-visit",
              detail: `伊藤内科医院 リハビリテーション部\n家屋調査報告書作成アプリ ${app.getVersion()}`,
            });
          },
        },
      ],
    });
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: "#f4f7f8",
    title: "家屋調査報告書",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.webContents.on("did-finish-load", () => {
    const data = takeLaunchPayload();
    if (data && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("patient-data-received", data);
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

function fileInsideFolder(folder, filename) {
  const root = path.resolve(folder);
  const target = path.resolve(root, filename);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return "";
  return target;
}

function localDayStamp(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function localCompactStamp(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}${month}${day}`;
}

function buildPdfFilename(patientName, stamp) {
  const safe = String(patientName || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "")
    .replace(/[\s.]+$/g, "")
    .trim();
  const day = String(stamp || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "")
    .trim();
  if (!safe) return `家屋調査報告書_${day}.pdf`;
  return `${safe}様_家屋調査報告書_${day}.pdf`;
}

function buildSyncPdfFilename(patientId, patientName, stamp) {
  const id = String(patientId || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "")
    .replace(/[\s.]+$/g, "")
    .trim();
  const name = String(patientName || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "")
    .replace(/[ \u3000\t\n\r\f\v]/g, "")
    .replace(/[\s.]+$/g, "")
    .trim();
  const day = String(stamp || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "")
    .trim();
  if (id) {
    return name ? `${id}_${name}様_家屋調査報告書.pdf` : `${id}_家屋調査報告書.pdf`;
  }
  if (!name) return `家屋調査報告書_${day}.pdf`;
  return `${name}様_家屋調査報告書_${day}.pdf`;
}

const SYNC_PDF_DIR_NAME = "家屋調査報告書PDF";

function defaultSyncPdfFolder() {
  const base = pdfSaveDirectory();
  if (!base) return SYNC_PDF_DIR_NAME;
  return path.join(base, SYNC_PDF_DIR_NAME);
}

function resolveSyncPdfFolder(requested) {
  const custom = typeof requested === "string" ? requested.trim() : "";
  if (custom) return custom;
  return defaultSyncPdfFolder();
}

function readSavePdfRequest(payload) {
  if (typeof payload === "string") {
    return { patientId: "", patientName: payload, syncFolderPath: "" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { patientId: "", patientName: "", syncFolderPath: "" };
  }
  return {
    patientId: typeof payload.patientId === "string" ? payload.patientId : "",
    patientName: typeof payload.patientName === "string" ? payload.patientName : "",
    syncFolderPath: typeof payload.syncFolderPath === "string" ? payload.syncFolderPath : "",
  };
}

function ledgerPdfFilename(patientId, patientName) {
  const clean = (value) => String(value || "").replace(/[\\/:*?"<>|]/g, "").trim();
  const id = clean(patientId);
  const name = clean(patientName) || "氏名未入力";
  if (id) return `${id}_${name}_家屋調査報告書.pdf`;
  return `${name}_家屋調査報告書.pdf`;
}

function canUseDirectory(dir) {
  if (!dir || typeof dir !== "string") return false;
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function pdfSaveDirectory() {
  const names = ["documents", "desktop", "home"];
  for (const name of names) {
    try {
      const dir = app.getPath(name);
      if (canUseDirectory(dir)) return dir;
    } catch {
      /* 書類フォルダが無い、または病院PCのリダイレクト先に届かない */
    }
  }
  return "";
}

async function writeBackupFile(filePath, payload) {
  const temporary = `${filePath}.writing`;
  await fs.promises.writeFile(temporary, payload, "utf8");
  try {
    await fs.promises.rename(temporary, filePath);
  } catch (error) {
    const code = error && error.code;
    if (code !== "EEXIST" && code !== "EPERM") throw error;
    await fs.promises.rm(filePath, { force: true });
    await fs.promises.rename(temporary, filePath);
  }
}

ipcMain.handle("select-backup-folder", async () => {
  try {
    const parent = BrowserWindow.getFocusedWindow() || mainWindow;
    const options = {
      title: "自動バックアップ先のフォルダ",
      buttonLabel: "このフォルダに保存",
      properties: ["openDirectory", "createDirectory"],
    };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths || !result.filePaths[0]) {
      return { canceled: true, path: "" };
    }
    return { canceled: false, path: result.filePaths[0] };
  } catch {
    return { canceled: true, path: "", message: "フォルダを選べませんでした。" };
  }
});

ipcMain.handle("save-auto-backup", async (_event, folder, payload) => {
  const target = typeof folder === "string" ? folder.trim() : "";
  if (!target) return { ok: false, message: "バックアップ先のフォルダが設定されていません。" };
  if (typeof payload !== "string" || !payload) return { ok: false, message: "バックアップするデータがありません。" };
  if (payload.length > 150 * 1024 * 1024) return { ok: false, message: "データが大きすぎてバックアップできませんでした。" };
  try {
    const data = JSON.parse(payload);
    if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.reports)) {
      return { ok: false, message: "バックアップデータの形式を確認してください。" };
    }
  } catch {
    return { ok: false, message: "バックアップデータの形式を確認してください。" };
  }
  try {
    const stat = await fs.promises.stat(target);
    if (!stat.isDirectory()) return { ok: false, message: "バックアップ先がフォルダではありません。" };
    await fs.promises.access(target, fs.constants.W_OK);
    const latest = fileInsideFolder(target, "reha-home-visit-backup-latest.json");
    const daily = fileInsideFolder(target, `reha-home-visit-backup-${localDayStamp()}.json`);
    if (!latest || !daily) return { ok: false, message: "バックアップ先を確認してください。" };
    await writeBackupFile(latest, payload);
    await writeBackupFile(daily, payload);
    return { ok: true, at: new Date().toISOString() };
  } catch {
    return { ok: false, message: "バックアップ先に書き込めませんでした。フォルダの場所と権限を確認してください。" };
  }
});

ipcMain.handle("get-default-sync-pdf-folder", () => {
  return { path: defaultSyncPdfFolder() };
});

ipcMain.handle("select-sync-pdf-folder", async () => {
  try {
    const parent = BrowserWindow.getFocusedWindow() || mainWindow;
    const options = {
      title: "連携PDFフォルダ",
      buttonLabel: "このフォルダを使う",
      properties: ["openDirectory", "createDirectory"],
    };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths || !result.filePaths[0]) {
      return { canceled: true, path: "" };
    }
    return { canceled: false, path: result.filePaths[0] };
  } catch {
    return { canceled: true, path: "", message: "フォルダを選べませんでした。" };
  }
});

ipcMain.handle("open-sync-pdf-folder", async (_event, folder) => {
  try {
    const target = resolveSyncPdfFolder(folder);
    fs.mkdirSync(target, { recursive: true });
    const errorMessage = await shell.openPath(target);
    if (errorMessage) return { ok: false, message: errorMessage, path: target };
    return { ok: true, path: target };
  } catch (error) {
    const message = error && error.message ? String(error.message) : "フォルダを開けませんでした。";
    return { ok: false, message };
  }
});

ipcMain.handle("save-pdf", async (event, payload) => {
  const parent = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!parent || parent.isDestroyed()) {
    return { success: false, message: "保存先を表示するウィンドウがありません。" };
  }
  const request = readSavePdfRequest(payload);
  try {
    const filename = buildPdfFilename(request.patientName, localCompactStamp());
    const directory = pdfSaveDirectory();
    if (parent.isMinimized()) parent.restore();
    parent.show();
    parent.focus();
    const picked = await dialog.showSaveDialog(parent, {
      title: "PDFとして保存",
      defaultPath: directory ? path.join(directory, filename) : filename,
      filters: [{ name: "PDFファイル", extensions: ["pdf"] }],
    });
    if (picked.canceled || !picked.filePath) return { canceled: true };
    const pdfBuffer = await event.sender.printToPDF({
      printBackground: true,
      pageSize: "A4",
      landscape: false,
      preferCSSPageSize: false,
      margins: { top: 0.39, bottom: 0.39, left: 0.47, right: 0.47 },
    });
    if (!pdfBuffer || !pdfBuffer.length) {
      return { success: false, message: "PDFが空でした。報告書の内容を確認して、もう一度保存してください。" };
    }
    await fs.promises.writeFile(picked.filePath, pdfBuffer);
    let syncWarning = "";
    try {
      const folder = resolveSyncPdfFolder(request.syncFolderPath);
      fs.mkdirSync(folder, { recursive: true });
      const syncName = buildSyncPdfFilename(request.patientId, request.patientName, localCompactStamp());
      const syncFile = fileInsideFolder(folder, syncName);
      if (!syncFile) throw new Error("連携PDFのファイル名を確認してください。");
      await fs.promises.writeFile(syncFile, pdfBuffer);
    } catch (error) {
      syncWarning = error && error.message ? String(error.message) : "連携フォルダへ書き出せませんでした。";
    }
    return { success: true, filePath: picked.filePath, syncWarning };
  } catch (error) {
    const message = error && error.message ? String(error.message) : "PDFを保存できませんでした。";
    return { success: false, message };
  }
});

ipcMain.handle("save-ledger-pdf", async (event, meta) => {
  try {
    const patientId = meta && typeof meta.patientId === "string" ? meta.patientId : "";
    const patientName = meta && typeof meta.patientName === "string" ? meta.patientName : "";
    const filename = ledgerPdfFilename(patientId, patientName);
    const dir = path.join(app.getPath("documents"), "RehaHomeVisitReports");
    fs.mkdirSync(dir, { recursive: true });
    const filePath = fileInsideFolder(dir, filename);
    if (!filePath) return { ok: false, message: "PDFのファイル名を確認してください。" };
    const pdf = await event.sender.printToPDF({
      pageSize: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      landscape: false,
    });
    await fs.promises.writeFile(filePath, pdf);
    return { ok: true };
  } catch {
    return { ok: false, message: "PDFを出力できませんでした。" };
  }
});

ipcMain.handle("get-initial-patient-data", () => takeLaunchPayload());
ipcMain.handle("print-report", async (event) => {
  try {
    await printContents(event.sender);
    return { ok: true };
  } catch (error) {
    const message = error && error.message ? String(error.message) : "print failed";
    const cancelled = /cancel/i.test(message);
    return { ok: false, cancelled, message: cancelled ? "" : message };
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  registerProtocol();

  app.on("second-instance", (_event, argv) => {
    const incoming = parseArgv(argv);
    if (incoming) deliverPatientData(incoming);
    focusMainWindow();
  });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    const incoming = parseProtocolUrl(url);
    if (incoming) deliverPatientData(incoming);
    focusMainWindow();
  });

  app.whenReady().then(() => {
    stageLaunchPayload(mergePatient(takeLaunchPayload(), parseArgv(process.argv)));
    buildMenu();
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
