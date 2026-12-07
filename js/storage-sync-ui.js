/** データ管理モーダルの退避先・復元と、連携PDFフォルダの操作。印刷DOMは扱わない。 */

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
    status.textContent = custom ? "変更したフォルダを使います。" : "初期フォルダを使います。";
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
    } catch {
      fallback = "";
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
