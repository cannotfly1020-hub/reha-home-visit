/** データ管理モーダルの退避先・復元・手動JSONと、連携PDFフォルダの操作。印刷DOMは扱わない。 */

import { isEncryptedExport, openExportPayload, sealExportPayload } from "./export-crypto.js";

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

export function createBackupDesk(ctx) {
  let pending = null;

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
    showEncryptionWarning();
  }

  function showEncryptionWarning() {
    const el = document.getElementById("os-encryption-warning");
    if (!el) return;
    const api = window.electronAPI;
    if (!api || typeof api.encryptionAvailable !== "function") {
      el.hidden = false;
      return;
    }
    api.encryptionAvailable().then((result) => {
      el.hidden = Boolean(result && result.available);
    }).catch(() => {
      el.hidden = false;
    });
  }

  function hideChoice() {
    pending = null;
    const box = document.getElementById("backup-restore-choice");
    if (box) box.hidden = true;
  }

  function showChoice(reports) {
    pending = reports;
    const box = document.getElementById("backup-restore-choice");
    const message = document.getElementById("backup-restore-message");
    if (message) {
      message.textContent = `${reports.length}件のうち、同じIDの報告書がすでにあります。上書きするか、別の報告書として追加するかを選んでください。`;
    }
    if (box) box.hidden = false;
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
    const reports = loaded.data.reports;
    let ids = [];
    try {
      ids = typeof ctx.existingIds === "function" ? await ctx.existingIds() : [];
    } catch {
      ids = [];
    }
    const known = new Set((ids || []).map((id) => String(id)));
    if (reports.some((item) => known.has(String(item.id)))) {
      showChoice(reports);
      return;
    }
    await ctx.restoreReports(reports, "overwrite");
  }

  async function finish(mode) {
    const reports = pending;
    hideChoice();
    if (!reports) return;
    await ctx.restoreReports(reports, mode);
  }

  return {
    available,
    setStatus,
    render,
    choose,
    clear,
    refreshList,
    openFolder,
    restore,
    chooseOverwrite() {
      return finish("overwrite");
    },
    chooseCopy() {
      return finish("copy");
    },
    cancelRestore() {
      hideChoice();
    },
  };
}

export function createSyncFolderControls(ctx) {
  let fallback = "";
  let documentsFallback = false;

  function available() {
    const api = window.electronAPI;
    return Boolean(api && typeof api.selectSyncPdfFolder === "function" && typeof api.getDefaultSyncPdfFolder === "function");
  }

  function render() {
    const desktop = available();
    const note = document.getElementById("sync-pdf-browser-note");
    const panel = document.getElementById("sync-pdf-desktop");
    if (note) note.hidden = desktop;
    if (panel) panel.hidden = !desktop;
    const custom = ctx.readFolder();
    const pathEl = document.getElementById("sync-pdf-path");
    if (pathEl) pathEl.textContent = custom || fallback || "初期フォルダ";
    const status = document.getElementById("sync-pdf-status");
    if (!status) return;
    status.dataset.state = "idle";
    const fallbackNote = documentsFallback ? `書類フォルダへ書けないため ${fallback} を使います。` : "初期フォルダを使います。";
    status.textContent = custom ? "変更したフォルダを使います。" : fallbackNote;
  }

  async function loadDefault() {
    if (!available()) {
      fallback = "";
      render();
      return;
    }
    try {
      const result = await window.electronAPI.getDefaultSyncPdfFolder();
      fallback = result && typeof result.path === "string" ? result.path : "";
      documentsFallback = Boolean(result && result.fallback);
    } catch {
      fallback = "";
      documentsFallback = false;
    }
    render();
  }

  async function choose() {
    if (!available()) return;
    let result;
    try {
      result = await window.electronAPI.selectSyncPdfFolder();
    } catch (error) {
      const detail = error && error.message ? String(error.message) : "";
      ctx.toast(detail ? `フォルダを選べませんでした（${detail}）` : "フォルダを選べませんでした。", "error");
      return;
    }
    if (!result || result.canceled || !result.path) return;
    ctx.writeFolder(result.path);
    render();
  }

  function reset() {
    ctx.clearFolder();
    render();
  }

  async function open() {
    const api = window.electronAPI;
    if (!api || typeof api.openSyncPdfFolder !== "function") return;
    try {
      const result = await api.openSyncPdfFolder(ctx.readFolder());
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

  return { render, loadDefault, choose, reset, open };
}

export function createJsonTransfer(ctx) {
  let resolver = null;
  let allowEmpty = true;

  function box() {
    return document.getElementById("export-password-modal");
  }

  function finish(value) {
    const modal = box();
    if (modal) modal.hidden = true;
    if (typeof ctx.onToggle === "function") ctx.onToggle();
    const done = resolver;
    resolver = null;
    if (done) done(value);
  }

  function submit() {
    const value = document.getElementById("export-password-input").value;
    if (!allowEmpty && !value) {
      document.getElementById("export-password-message").textContent = "パスワードを入力してください。";
      return;
    }
    finish(value);
  }

  function bind() {
    const modal = box();
    if (!modal || modal.dataset.bound === "1") return;
    modal.dataset.bound = "1";
    modal.addEventListener("click", (event) => {
      if (event.target.closest("[data-password-cancel]")) finish(null);
      else if (event.target.closest("[data-password-ok]")) submit();
    });
    modal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        finish(null);
      } else if (event.key === "Enter") {
        event.preventDefault();
        submit();
      }
    });
  }

  function ask({ title, message, allowBlank }) {
    bind();
    const modal = box();
    if (!modal) return Promise.resolve(allowBlank ? "" : null);
    allowEmpty = Boolean(allowBlank);
    document.getElementById("export-password-title").textContent = title;
    document.getElementById("export-password-message").textContent = message;
    const input = document.getElementById("export-password-input");
    input.value = "";
    modal.hidden = false;
    if (typeof ctx.onToggle === "function") ctx.onToggle();
    input.focus();
    return new Promise((resolve) => {
      resolver = resolve;
    });
  }

  function download(filename, data) {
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

  function stamp(date = new Date()) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  }

  async function exportJson() {
    const ok = await ctx.flushSave();
    if (ok === false) return;
    let reports = [];
    try {
      reports = await ctx.loadReports();
    } catch (error) {
      ctx.toast((error && error.message) || "バックアップを読み出せませんでした。", "error");
      return;
    }
    if (!reports.length) {
      ctx.toast("保存済みの報告書がありません。");
      return;
    }
    const password = await ask({
      title: "JSONを書き出す",
      message: "パスワードを入れると AES-GCM で暗号化します。空欄のまま決定すると、従来の平文JSONを書き出します。",
      allowBlank: true,
    });
    if (password == null) return;
    const packed = await sealExportPayload(
      { app: "reha-home-visit", version: 1, exportedAt: new Date().toISOString(), reports },
      password,
    );
    download(`reha-home-visit-backup-${stamp()}.json`, packed);
    ctx.toast(password ? `${reports.length}件を暗号化して書き出しました。` : `${reports.length}件を書き出しました。`);
  }

  async function importFile(file) {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      ctx.toast("JSONを読み取れませんでした。バックアップファイルか確認してください。", "error");
      return;
    }
    if (isEncryptedExport(data)) {
      const password = await ask({
        title: "暗号化したJSONを開く",
        message: "書き出したときのパスワードを入力してください。",
        allowBlank: false,
      });
      if (password == null) return;
      const opened = await openExportPayload(data, password);
      if (!opened.ok) {
        ctx.toast(opened.message, "error");
        return;
      }
      data = opened.data;
    }
    let reports;
    try {
      reports = ctx.parseReports(data);
    } catch {
      ctx.toast("JSONを読み取れませんでした。バックアップファイルか確認してください。", "error");
      return;
    }
    return ctx.restoreReports(reports);
  }

  return { exportJson, importFile };
}
