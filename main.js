"use strict";

const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const PROTOCOL = "reha-home-visit";

let launchParamsPromise;
function launchParams() {
  if (!launchParamsPromise) {
    launchParamsPromise = import(pathToFileURL(path.join(__dirname, "js", "launch-params.js")).href);
  }
  return launchParamsPromise;
}

let backupManagerPromise;
function backupManager() {
  if (!backupManagerPromise) {
    backupManagerPromise = import(pathToFileURL(path.join(__dirname, "js", "backup-manager.js")).href);
  }
  return backupManagerPromise;
}

let mainWindow = null;
const launchQueue = [];

function claimLaunchPayload(box) {
  if (!box || typeof box !== "object" || !Array.isArray(box.queue) || !box.queue.length) return null;
  const items = box.queue.splice(0, box.queue.length);
  return items.length === 1 ? items[0] : items;
}

function stageLaunchPayload(data) {
  if (!data || Array.isArray(data)) return;
  launchQueue.push(data);
}

function takeLaunchPayload() {
  return claimLaunchPayload({ queue: launchQueue });
}

function registerProtocol() {
  if (process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR) return;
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

async function deliverPatientData(data) {
  const api = await launchParams();
  const normalized = api.normalizePatient(data);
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
    const batch = !data ? [] : Array.isArray(data) ? data : [data];
    if (!mainWindow || mainWindow.isDestroyed()) return;
    for (const item of batch) mainWindow.webContents.send("patient-data-received", item);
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

function syncPdfFilename(patientId, patientName, stamp) {
  const clean = (value) => String(value || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "")
    .replace(/[ \u3000\t\n\r\f\v]/g, "")
    .replace(/[\s.]+$/g, "")
    .trim();
  const id = clean(patientId);
  const name = clean(patientName);
  const day = clean(stamp);
  if (id) return name ? `${id}_${name}様_家屋調査報告書.pdf` : `${id}_家屋調査報告書.pdf`;
  if (!name) return `家屋調査報告書_${day}.pdf`;
  return `${name}様_家屋調査報告書_${day}.pdf`;
}

function buildPdfFilename(patientName, stamp) {
  return syncPdfFilename("", patientName, stamp);
}

function buildSyncPdfFilename(patientId, patientName, stamp) {
  return syncPdfFilename(patientId, patientName, stamp);
}

function ledgerPdfFilename(patientId, patientName, stamp) {
  return syncPdfFilename(patientId, patientName, stamp || localCompactStamp());
}

const SYNC_PDF_DIR_NAME = "RehaHomeVisitReports";

function syncFolderResolution(requested) {
  const custom = typeof requested === "string" ? requested.trim() : "";
  if (custom) return { folder: custom, fallback: false };
  let documents = "";
  try {
    documents = app.getPath("documents");
  } catch {
    documents = "";
  }
  const base = pdfSaveDirectory();
  const folder = base ? path.join(base, SYNC_PDF_DIR_NAME) : SYNC_PDF_DIR_NAME;
  const documentsUsable = Boolean(documents && canUseDirectory(documents));
  return { folder, fallback: !documentsUsable };
}

function resolveSyncPdfFolder(requested) {
  return syncFolderResolution(requested).folder;
}

async function writeSyncPdf(pdfBuffer, patientId, patientName, syncFolderPath) {
  const resolved = syncFolderResolution(syncFolderPath);
  const dir = resolveSyncPdfFolder(syncFolderPath);
  fs.mkdirSync(dir, { recursive: true });
  const syncFile = fileInsideFolder(dir, syncPdfFilename(patientId, patientName, localCompactStamp()));
  if (!syncFile) throw new Error("連携PDFのファイル名を確認してください。");
  await fs.promises.writeFile(syncFile, pdfBuffer);
  return { syncFilePath: syncFile, syncFolderPath: dir, fallback: resolved.fallback };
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

function autoBackupDir() {
  return path.join(app.getPath("userData"), "auto-backups");
}

function standardBackupDirs() {
  try {
    return [autoBackupDir()];
  } catch {
    return [];
  }
}

function encryptionAvailable() {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

ipcMain.handle("encryption-available", () => ({ available: encryptionAvailable() }));

ipcMain.handle("encrypt-sensitive-data", (_event, plain) => {
  if (typeof plain !== "string") return { ok: false, available: encryptionAvailable(), message: "暗号化する文字列がありません。" };
  if (!encryptionAvailable()) return { ok: true, available: false };
  try {
    const payload = Buffer.from(safeStorage.encryptString(plain)).toString("base64");
    return {
      ok: true,
      available: true,
      envelope: { encrypted: true, format: "electron-safeStorage-v1", payload },
    };
  } catch {
    return { ok: false, available: true, message: "端末の保護機能で暗号化できませんでした。" };
  }
});

ipcMain.handle("decrypt-sensitive-data", (_event, envelope) => {
  if (!envelope || typeof envelope !== "object" || envelope.encrypted !== true) {
    return { ok: true, text: typeof envelope === "string" ? envelope : "" };
  }
  if (!encryptionAvailable()) return { ok: false, message: "この端末では暗号化された報告書を読めません。" };
  try {
    const text = safeStorage.decryptString(Buffer.from(String(envelope.payload || ""), "base64"));
    return { ok: true, text };
  } catch {
    return { ok: false, message: "報告書を復号できませんでした。" };
  }
});

function backupCodec() {
  return {
    available() {
      try {
        return safeStorage.isEncryptionAvailable();
      } catch {
        return false;
      }
    },
    encrypt(plain) {
      return safeStorage.encryptString(plain);
    },
    decrypt(buffer) {
      return safeStorage.decryptString(buffer);
    },
  };
}

function backupIo(dir) {
  return {
    async mkdir() {
      await fs.promises.mkdir(dir, { recursive: true });
    },
    async readdir() {
      return fs.promises.readdir(dir);
    },
    async stat(name) {
      const target = fileInsideFolder(dir, name);
      if (!target) throw new Error("backup path");
      const info = await fs.promises.stat(target);
      return { mtimeMs: info.mtimeMs, size: info.size };
    },
    async readFile(name) {
      const target = fileInsideFolder(dir, name);
      if (!target) throw new Error("backup path");
      return fs.promises.readFile(target, "utf8");
    },
    async remove(name) {
      const target = fileInsideFolder(dir, name);
      if (!target) return;
      await fs.promises.rm(target, { force: true });
    },
    async writeAtomic(name, payload) {
      const target = fileInsideFolder(dir, name);
      if (!target) throw new Error("backup path");
      await writeBackupFile(target, payload);
    },
  };
}

async function writeBackupDir(dir, payload, today) {
  const { writeBackupDirectory, sealBackupPayload } = await backupManager();
  const stored = sealBackupPayload(payload, backupCodec());
  await writeBackupDirectory(backupIo(dir), today, stored);
}

ipcMain.handle("save-auto-backup", async (_event, folder, payload) => {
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
  const { resolveBackupDirs } = await backupManager();
  const dirs = resolveBackupDirs(standardBackupDirs(), folder);
  if (!dirs.length) return { ok: false, message: "バックアップ先を確認してください。" };
  const today = localDayStamp();
  let wrote = 0;
  for (const dir of dirs) {
    try {
      await writeBackupDir(dir, payload, today);
      wrote += 1;
    } catch {
      /* 1か所が書けなくても、残りの退避先へ続ける */
    }
  }
  if (!wrote) return { ok: false, message: "バックアップ先に書き込めませんでした。フォルダの場所と権限を確認してください。" };
  return { ok: true, at: new Date().toISOString(), wrote };
});

ipcMain.handle("list-auto-backups", async () => {
  const { listBackupFiles } = await backupManager();
  try {
    const files = await listBackupFiles(backupIo(autoBackupDir()), backupCodec());
    return { ok: true, files };
  } catch {
    return { ok: true, files: [] };
  }
});

ipcMain.handle("load-auto-backup", async (_event, fileName) => {
  const { readBackupFile, safeBackupFileName } = await backupManager();
  if (!safeBackupFileName(fileName)) return { ok: false, message: "バックアップファイルを特定できません。" };
  return readBackupFile(backupIo(autoBackupDir()), fileName, backupCodec());
});

ipcMain.handle("open-auto-backup-folder", async () => {
  try {
    const dir = autoBackupDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const error = await shell.openPath(dir);
    if (error) return { ok: false, message: "フォルダを開けませんでした。" };
    return { ok: true };
  } catch {
    return { ok: false, message: "フォルダを開けませんでした。" };
  }
});

ipcMain.handle("get-default-sync-pdf-folder", () => {
  const resolved = syncFolderResolution("");
  return { path: resolved.folder, fallback: resolved.fallback };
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
    let syncFilePath = "";
    let syncFolderPath = "";
    let fallback = false;
    let syncWarning = "";
    try {
      const written = await writeSyncPdf(pdfBuffer, request.patientId, request.patientName, request.syncFolderPath);
      syncFilePath = written.syncFilePath;
      syncFolderPath = written.syncFolderPath;
      fallback = written.fallback;
    } catch (error) {
      syncWarning = error && error.message ? String(error.message) : "連携フォルダへ書き出せませんでした。";
    }
    const filename = syncPdfFilename(request.patientId, request.patientName, localCompactStamp());
    const directory = pdfSaveDirectory();
    if (parent.isMinimized()) parent.restore();
    parent.show();
    parent.focus();
    const picked = await dialog.showSaveDialog(parent, {
      title: "別の場所にも名前を付けて保存（キャンセルで連携保存のみ完了）",
      defaultPath: directory ? path.join(directory, filename) : filename,
      filters: [{ name: "PDFファイル", extensions: ["pdf"] }],
    });
    if (picked.canceled || !picked.filePath) {
      if (syncFilePath) return { success: true, syncOnly: true, syncFilePath, syncFolderPath, fallback };
      return { success: false, message: syncWarning || "連携フォルダへ書き出せませんでした。" };
    }
    await fs.promises.writeFile(picked.filePath, pdfBuffer);
    return { success: true, filePath: picked.filePath, syncFilePath, syncFolderPath, fallback, syncWarning };
  } catch (error) {
    const message = error && error.message ? String(error.message) : "PDFを保存できませんでした。";
    return { success: false, message };
  }
});

ipcMain.handle("save-ledger-pdf", async (event, meta) => {
  try {
    const patientId = meta && typeof meta.patientId === "string" ? meta.patientId : "";
    const patientName = meta && typeof meta.patientName === "string" ? meta.patientName : "";
    const pdf = await event.sender.printToPDF({
      pageSize: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      landscape: false,
    });
    const written = await writeSyncPdf(pdf, patientId, patientName, "");
    return { ok: true, syncFilePath: written.syncFilePath, syncFolderPath: written.syncFolderPath, fallback: written.fallback };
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
    launchParams()
      .then((api) => {
        const data = api.parseArgv(argv);
        if (!data) return null;
        focusMainWindow();
        return deliverPatientData(data);
      })
      .catch((error) => {
        console.error(error && error.message ? error.message : "launch parse failed");
      });
  });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    focusMainWindow();
    launchParams()
      .then((api) => deliverPatientData(api.parseProtocolUrl(url)))
      .catch((error) => {
        console.error(error && error.message ? error.message : "launch parse failed");
      });
  });

  app.whenReady().then(() => {
    launchParams()
      .then((api) => {
        const taken = takeLaunchPayload();
        const staged = !taken ? [] : Array.isArray(taken) ? taken : [taken];
        const fromArgv = api.parseArgv(process.argv);
        if (!staged.length) {
          stageLaunchPayload(fromArgv);
          return;
        }
        if (staged.length === 1) {
          stageLaunchPayload(api.mergePatient(staged[0], fromArgv));
          return;
        }
        for (const item of staged) stageLaunchPayload(item);
        const signature = JSON.stringify(fromArgv || null);
        if (fromArgv && !staged.some((item) => JSON.stringify(item) === signature)) stageLaunchPayload(fromArgv);
      })
      .catch((error) => {
        console.error(error && error.message ? error.message : "launch parse failed");
      })
      .finally(() => {
        buildMenu();
        createWindow();

        app.on("activate", () => {
          if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
      });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
