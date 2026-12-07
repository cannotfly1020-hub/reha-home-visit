/** 自動バックアップの待ち時間、保存先の決定、世代の整理。 */

export function createBackupController({ debounceMs, isAvailable, readExtraFolder, save, onStatus, onSaved }) {
  let timer = 0;
  let running = false;
  let again = false;
  const wait = Number(debounceMs) > 0 ? Number(debounceMs) : 3000;

  async function run() {
    if (typeof isAvailable === "function" && !isAvailable()) return { ok: false, reason: "unavailable" };
    if (running) {
      again = true;
      return { ok: false, reason: "running" };
    }
    running = true;
    if (typeof onStatus === "function") onStatus("saving", "バックアップ中…");
    try {
      const extra = typeof readExtraFolder === "function" ? readExtraFolder() : "";
      const result = await save(extra);
      if (!result || result.ok !== true) {
        const message = (result && result.message) || "バックアップ先に書き込めませんでした。";
        if (typeof onStatus === "function") onStatus("error", message);
        return { ok: false, message };
      }
      const at = result.at || new Date().toISOString();
      if (typeof onSaved === "function") onSaved(at, result);
      if (typeof onStatus === "function") onStatus("saved", "バックアップしました");
      return { ok: true, at };
    } catch {
      if (typeof onStatus === "function") onStatus("error", "バックアップ先に書き込めませんでした。");
      return { ok: false, message: "バックアップ先に書き込めませんでした。" };
    } finally {
      running = false;
      if (again) {
        again = false;
        schedule();
      }
    }
  }

  function schedule() {
    if (typeof isAvailable === "function" && !isAvailable()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      run();
    }, wait);
  }

  function cancel() {
    if (timer) clearTimeout(timer);
    timer = 0;
  }

  return { schedule, run, cancel };
}

/** 標準の退避先に、利用者の追加フォルダを重ねる。同じ場所は1回だけ。 */
export function resolveBackupDirs(standardDirs, extra) {
  const dirs = [];
  const push = (value) => {
    const text = String(value || "").trim();
    if (!text || dirs.includes(text)) return;
    dirs.push(text);
  };
  const source = Array.isArray(standardDirs) ? standardDirs : [];
  for (const dir of source) push(dir);
  push(extra);
  return dirs;
}

function parseDay(stamp) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(stamp || ""));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

const BACKUP_FILE_NAME = /^reha-home-visit-backup-(?:latest|\d{4}-\d{2}-\d{2})\.json$/;

/** ファイル名だけを許可する。フォルダ区切りや親参照は捨てる。 */
export function safeBackupFileName(fileName) {
  const name = String(fileName ?? "");
  if (!name || name !== name.trim()) return "";
  if (/[/\\]|\.\.|\0/.test(name)) return "";
  return BACKUP_FILE_NAME.test(name) ? name : "";
}

/** 初期状態の退避先は userData の中だけ。書類フォルダへは出さない。 */
export function installedBackupDirs(userDataDir, extraFolder) {
  const root = String(userDataDir || "").trim().replace(/[\\/]+$/, "");
  const standard = root ? [`${root}/auto-backups`] : [];
  return resolveBackupDirs(standard, extraFolder);
}

export async function writeBackupDirectory(io, todayStamp, payload) {
  await io.mkdir();
  await io.writeAtomic("reha-home-visit-backup-latest.json", payload);
  await io.writeAtomic(`reha-home-visit-backup-${todayStamp}.json`, payload);
  const names = await io.readdir();
  for (const name of expiredBackupNames(names, todayStamp, 7)) {
    if (safeBackupFileName(name)) await io.remove(name);
  }
}

export async function listBackupFiles(io) {
  let names = [];
  try {
    names = await io.readdir();
  } catch {
    return [];
  }
  const rows = [];
  for (const name of names) {
    if (!safeBackupFileName(name)) continue;
    const stat = await io.stat(name);
    let reportCount = null;
    try {
      const data = JSON.parse(await io.readFile(name));
      if (data && Array.isArray(data.reports)) reportCount = data.reports.length;
    } catch {
      reportCount = null;
    }
    rows.push({
      name,
      mtimeMs: Number(stat.mtimeMs) || 0,
      bytes: Number(stat.size) || 0,
      reportCount,
    });
  }
  rows.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
  return rows;
}

export async function readBackupFile(io, fileName) {
  const name = safeBackupFileName(fileName);
  if (!name) return { ok: false, message: "バックアップファイルを特定できません。" };
  let text = "";
  try {
    text = await io.readFile(name);
  } catch {
    return { ok: false, message: "バックアップを読み込めませんでした。" };
  }
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.reports)) {
      return { ok: false, message: "バックアップデータの形式を確認してください。" };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, message: "バックアップデータの形式を確認してください。" };
  }
}

export function createBackupDesk(ctx) {
  function available() {
    const api = window.electronAPI;
    return Boolean(api && typeof api.selectBackupFolder === "function" && typeof api.saveAutoBackup === "function");
  }

  function setStatus(state, text) {
    const status = document.getElementById("backup-status");
    if (!status) return;
    status.dataset.state = state;
    status.textContent = text;
  }

  function render() {
    const desktop = available();
    const note = document.getElementById("backup-browser-note");
    const panel = document.getElementById("backup-desktop");
    if (note) note.hidden = desktop;
    if (panel) panel.hidden = !desktop;
    const folder = ctx.readFolder();
    const pathEl = document.getElementById("backup-path");
    const timeEl = document.getElementById("backup-time");
    if (pathEl) pathEl.textContent = folder || "未設定（アプリ専用の退避先のみ）";
    const at = ctx.readAt();
    if (timeEl) timeEl.textContent = at ? ctx.formatWhen(at) : "まだありません";
    const clearButton = document.getElementById("backup-clear");
    if (clearButton) clearButton.hidden = !folder;
  }

  async function choose() {
    if (!available()) return;
    let result;
    try {
      result = await window.electronAPI.selectBackupFolder();
    } catch {
      setStatus("error", "フォルダを選べませんでした。");
      return;
    }
    if (!result || result.canceled || !result.path) return;
    ctx.writeFolder(result.path);
    render();
    setStatus("saving", "最初のバックアップを書き出しています…");
    ctx.runJobs();
  }

  function clear() {
    ctx.cancelJobs();
    ctx.clearFolder();
    render();
    setStatus("idle", "追加の保存先を解除しました。アプリ専用の退避先への控えは続きます");
  }

  async function refreshList() {
    const container = document.getElementById("auto-backup-list");
    if (!container || !ctx.h) return;
    const api = window.electronAPI;
    if (!api || typeof api.listAutoBackups !== "function") {
      fillAutoBackupList(container, [], ctx.h);
      return;
    }
    try {
      const result = await api.listAutoBackups();
      fillAutoBackupList(container, (result && result.files) || [], ctx.h);
    } catch {
      fillAutoBackupList(container, [], ctx.h);
    }
  }

  async function openFolder() {
    const api = window.electronAPI;
    if (!api || typeof api.openAutoBackupFolder !== "function") return;
    try {
      const result = await api.openAutoBackupFolder();
      if (result && result.ok === false) ctx.toast(result.message || "フォルダを開けませんでした。", "error");
    } catch {
      ctx.toast("フォルダを開けませんでした。", "error");
    }
  }

  async function restore(fileName) {
    const api = window.electronAPI;
    if (!api || typeof api.loadAutoBackup !== "function") return;
    let loaded;
    try {
      loaded = await api.loadAutoBackup(fileName);
    } catch {
      ctx.toast("バックアップを読み込めませんでした。", "error");
      return;
    }
    if (!loaded || loaded.ok === false || !loaded.data || !Array.isArray(loaded.data.reports)) {
      ctx.toast((loaded && loaded.message) || "バックアップを読み込めませんでした。", "error");
      return;
    }
    await ctx.restoreReports(loaded.data.reports);
  }

  return { available, setStatus, render, choose, clear, refreshList, openFolder, restore };
}

export function fillAutoBackupList(container, rows, h) {
  container.replaceChildren();
  if (!rows.length) {
    container.append(h("p", { class: "hint" }, "自動退避はまだありません。"));
    return;
  }
  for (const row of rows) {
    const count = row.reportCount == null ? `${row.bytes}バイト` : `${row.reportCount}件`;
    const button = h(
      "button",
      { type: "button", class: "btn btn-secondary btn-small", "data-backup-file": row.name },
      "この控えを復元",
    );
    container.append(h("p", { class: "settings-line" }, [`${row.name}（${count}）`, button]));
  }
}

/** 直近 keepDays 日より古い日次ファイル名。latest は対象にしない。 */
export function expiredBackupNames(names, todayStamp, keepDays = 7) {
  const today = parseDay(todayStamp);
  if (!today) return [];
  const keep = Number.isFinite(Number(keepDays)) ? Number(keepDays) : 7;
  const expired = [];
  for (const name of names || []) {
    const match = /^reha-home-visit-backup-(\d{4})-(\d{2})-(\d{2})\.json$/.exec(String(name));
    if (!match) continue;
    const file = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    const age = Math.round((today.getTime() - file.getTime()) / 86400000);
    if (age >= keep) expired.push(String(name));
  }
  return expired;
}
