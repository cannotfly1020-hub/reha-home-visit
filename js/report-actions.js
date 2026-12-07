/** 報告書の保存・新規作成・複製と、印刷・PDF・現場調査票の呼び出し。 */

import { reportsForRestore } from "./backup-manager.js";
import { launchSignature, skipDuplicateInitialLaunch } from "./launch-once.js";
import { applyTherapistToReport, normalizeTherapistRole } from "./launch-params.js";
import { applyLatestPatientFields, fillBlankIdentity, matchPatientReports } from "./report-link.js";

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

export function createReportActions(ctx) {
  let lastLaunchKey = "";
  let appReady = false;
  let launchChain = Promise.resolve();
  const pendingLaunch = [];

  function scheduleSave() {
    ctx.setSaveState("pending", "自動保存 保存待ち");
    if (ctx.getSaveTimer()) clearTimeout(ctx.getSaveTimer());
    ctx.setSaveTimer(setTimeout(() => {
      ctx.setSaveTimer(0);
      enqueueSave();
    }, ctx.autosaveMs));
  }

  function enqueueSave() {
    const run = () => saveNow();
    const chain = ctx.getSaveChain().then(run, run);
    ctx.setSaveChain(chain);
    return chain;
  }

  function flushSave() {
    if (ctx.getSaveTimer()) {
      clearTimeout(ctx.getSaveTimer());
      ctx.setSaveTimer(0);
    }
    return enqueueSave();
  }

  async function saveNow() {
    const report = ctx.getReport();
    if (!report || !ctx.isDirty()) {
      if (report && ctx.isPersisted()) ctx.showSaved(report.updatedAt);
      else if (report) ctx.setSaveState("idle", "自動保存 待機");
      return true;
    }
    const versionAtStart = ctx.getSaveVersion();
    const savingId = report.id;
    report.updatedAt = Date.now();
    const copy = ctx.cloneReport(report);
    ctx.setSaveState("saving", "自動保存 保存中…");
    try {
      await ctx.db.putReport(copy);
      ctx.scheduleAutoBackup();
    } catch (error) {
      console.error(error && error.name ? error.name : "save failed");
      if (ctx.getReport() && ctx.getReport().id === savingId) ctx.setSaveState("error", "自動保存に失敗");
      ctx.toast("保存に失敗しました。写真が多すぎるか、ブラウザの保存領域がいっぱいの可能性があります。", "error");
      return false;
    }
    const current = ctx.getReport();
    if (!current || current.id !== savingId) return true;
    ctx.setPersisted(true);
    if (ctx.getSaveVersion() === versionAtStart) {
      ctx.setDirty(false);
      ctx.showSaved(copy.updatedAt);
    } else if (!ctx.getSaveTimer()) {
      scheduleSave();
    }
    ctx.hintExistingPatient(current.patientId.trim());
    return true;
  }

  async function duplicateById(id) {
    const source = await ctx.db.getReport(id);
    if (!source) {
      ctx.toast("複製元が見つかりません。", "error");
      return;
    }
    const copy = ctx.normalizeReport(ctx.cloneReport(source));
    copy.id = ctx.createId();
    copy.createdAt = Date.now();
    copy.updatedAt = Date.now();
    try {
      await ctx.db.putReport(copy);
    } catch {
      ctx.toast("複製を保存できませんでした。", "error");
      return;
    }
    ctx.applyReport(copy, { persisted: true });
    ctx.closeList();
    ctx.toast("報告書を複製して開きました。");
  }

  async function restoreReports(reports, mode) {
    const report = ctx.getReport();
    if (!reports.length) {
      ctx.toast("報告書が入っていないファイルです。", "error");
      return;
    }
    const chosen = mode === "copy" || mode === "overwrite" ? mode : "";
    let next = reports;
    if (chosen === "copy") {
      const existing = await ctx.db.getAllReports();
      next = reportsForRestore(reports, existing.map((item) => item.id), "copy", ctx.createId);
    } else if (!chosen) {
      const overlap = reports.some((item) => report && item.id === report.id);
      const message = overlap
        ? `${reports.length}件を復元します。編集中の報告書と同じIDがあるため、ファイルの内容で置き換わります。`
        : `${reports.length}件を復元します。同じIDの報告書は上書きされます。`;
      if (!window.confirm(message)) return;
    }
    try {
      await flushSave();
      await ctx.db.putReports(next);
    } catch {
      ctx.toast("復元に失敗しました。", "error");
      return;
    }
    if (chosen === "copy") {
      ctx.toast(`${next.length}件を別の報告書として追加しました。`);
      ctx.hintExistingPatient(ctx.getReport().patientId.trim());
      return;
    }
    ctx.toast(`${next.length}件を復元しました。`);
    const replaced = next.some((item) => report && item.id === report.id);
    if (replaced) {
      const fresh = next.find((item) => item.id === report.id);
      ctx.applyReport(ctx.normalizeReport(ctx.cloneReport(fresh)), { persisted: true });
    } else {
      ctx.hintExistingPatient(ctx.getReport().patientId.trim());
    }
  }

  async function createAndSwitch() {
    const ok = await flushSave();
    if (ok === false) return;
    ctx.applyReport(ctx.createNewReport(), { persisted: false });
    ctx.toast("新しい報告書を作成しました。");
    document.getElementById("patient-name").focus();
  }

  function renderReportDocument() {
    ctx.getPrintFlow().renderReportDocument();
  }

  async function preparePrintSurface(paint) {
    return ctx.getPrintFlow().preparePrintSurface(paint);
  }

  async function savePdfFile() {
    return ctx.getPrintFlow().savePdfFile();
  }

  async function executeFieldSheetPrint() {
    return ctx.getPrintFlow().executeFieldSheetPrint();
  }

  async function doPrint() {
    return ctx.getPrintFlow().doPrint();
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

  function applyLatestTherapist(report, query) {
    if (!report || !query) return false;
    let changed = false;
    const name = String(query.therapistName || "").trim();
    const role = normalizeTherapistRole(query.therapistRole);
    const standard = role === "理学療法士" || role === "作業療法士" ? role : "";
    if (name && report.therapistName !== name) {
      report.therapistName = name;
      changed = true;
    }
    if (standard && report.therapistRole !== standard) {
      report.therapistRole = standard;
      changed = true;
    }
    return changed;
  }

  function wantsFieldSheet(query) {
    return Boolean(query && query.autoPrint === "fieldSheet");
  }

  async function findLinkedReport(query) {
    const patientId = (query.patientId || "").trim();
    const patientName = (query.patientName || "").trim();
    if (!patientId && !patientName) return null;
    let rows = [];
    if (patientId) {
      rows = await ctx.db.getReportsByPatientId(patientId);
      if (!rows.length) rows = await ctx.db.getAllReports();
    } else {
      rows = await ctx.db.getAllReports();
    }
    return matchPatientReports(rows, query);
  }

  async function openLinkedReport(query) {
    if (!query) return;
    const key = queryKey(query);
    const printSheet = wantsFieldSheet(query);
    const report = ctx.getReport();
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
        const next = ctx.normalizeReport(existing);
        const patientUpdated = applyLatestPatientFields(next, query);
        const identityFilled = fillBlankIdentity(next, query);
        const therapistUpdated = applyLatestTherapist(next, query);
        const therapistFilled = applyTherapistToReport(next, query);
        const filled = patientUpdated || identityFilled || therapistUpdated || therapistFilled;
        ctx.applyReport(next, { persisted: !filled });
        ctx.renderPrint();
        if (filled) {
          ctx.markDirty();
          ctx.toast("保存済みの報告書を開き、空欄を補いました。");
        } else {
          ctx.toast("保存済みの報告書を開きました。");
        }
        lastLaunchKey = key;
      } else {
        lastLaunchKey = key;
        const next = ctx.createNewReport(query);
        const linked = ctx.applyQuery(next, query);
        ctx.applyReport(next, { persisted: false });
        ctx.renderPrint();
        if (linked) {
          ctx.markDirty();
          ctx.toast("連携された患者情報を入力しました。");
        }
      }
    }
    if (printSheet) await ctx.printFieldSheet();
  }

  async function createSeparateFromPatient() {
    const report = ctx.getReport();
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
    const next = ctx.createNewReport();
    ctx.applyQuery(next, identity);
    next.therapistName = identity.therapistName;
    next.therapistRole = ctx.roles.includes(identity.therapistRole) ? identity.therapistRole : "";
    ctx.applyReport(next, { persisted: false });
    ctx.renderPrint();
    ctx.markDirty();
    ctx.toast("同じ患者情報で、別の報告書を作成しました。");
  }

  function queueLinkedReport(query) {
    launchChain = launchChain.then(
      () => openLinkedReport(query),
      () => openLinkedReport(query),
    );
  }

  function handleExternalPatient(source) {
    const query = ctx.queryFromObject(source);
    if (!query) return;
    if (!appReady) {
      const signature = launchSignature(query);
      if (pendingLaunch.some((item) => launchSignature(item) === signature)) return;
      pendingLaunch.push(query);
      return;
    }
    queueLinkedReport(query);
  }

  function queriesFromLaunchPayload(raw) {
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return list.map((item) => ctx.queryFromObject(item)).filter(Boolean);
  }

  async function readLaunchQuery() {
    const fromUrl = ctx.readQuery();
    let items = [];
    if (window.electronAPI && typeof window.electronAPI.getInitialPatientData === "function") {
      try {
        items = queriesFromLaunchPayload(await window.electronAPI.getInitialPatientData());
      } catch {
        items = [];
      }
    }
    for (const extra of items.slice(1)) handleExternalPatient(extra);
    return ctx.mergeQuery(fromUrl, items[0] || null);
  }

  function finishLaunch(query) {
    if (query) lastLaunchKey = queryKey(query);
    appReady = true;
    const queued = pendingLaunch.splice(0);
    for (const item of skipDuplicateInitialLaunch(query, queued)) queueLinkedReport(item);
  }

  function clearLaunchKey() {
    lastLaunchKey = "";
  }

  function bindEvents() {
    ctx.photoBoard().attach();
    document.body.addEventListener("click", (event) => {
      const appButton = event.target.closest("[data-app]");
      if (appButton) {
        const action = appButton.dataset.app;
        if (action === "new") createAndSwitch();
        else if (action === "list") ctx.openList();
        else if (action === "settings") ctx.openSettings();
        else if (action === "export") ctx.exportJson();
        else if (action === "import") ctx.importInput().click();
        else if (action === "preview") ctx.setPreviewMode(!document.body.classList.contains("print-preview"));
        else if (action === "field-sheet") ctx.printFieldSheet();
        else if (action === "print") doPrint();
        else if (action === "save-pdf") savePdfFile();
        else if (action === "new-from-patient") createSeparateFromPatient();
        else if (action === "apply-measures") ctx.applyMeasuresToAll();
        else if (action === "pick-sync-pdf") ctx.syncChoose();
        else if (action === "reset-sync-pdf") ctx.syncReset();
        else if (action === "open-sync-pdf") ctx.syncOpen();
        else if (action === "pick-backup") ctx.backupChoose();
        else if (action === "clear-backup") ctx.backupClear();
        else if (action === "refresh-auto-backups") ctx.backupRefresh();
        else if (action === "open-auto-backup-folder") ctx.backupOpenFolder();
        else if (action === "restore-overwrite") ctx.backupOverwrite();
        else if (action === "restore-copy") ctx.backupCopy();
        else if (action === "restore-cancel") ctx.backupCancel();
        else if (action === "protocol-sample") ctx.runProtocolSample();
        return;
      }
      const report = ctx.getReport();
      if (event.target.closest("#btn-banner-list")) ctx.openList(report.patientId.trim());
      if (event.target.closest("[data-list-close]")) ctx.closeList();
      if (event.target.closest("[data-settings-close]")) ctx.closeSettings();
    });

    ctx.editor().addEventListener("input", (event) => {
      ctx.assignFromControl(event.target);
      ctx.syncMeasureChips(event.target);
    });
    ctx.editor().addEventListener("change", (event) => {
      const target = event.target;
      const report = ctx.getReport();
      if (target.dataset && target.dataset.bind) ctx.assignFromControl(target);
      if (target.dataset && target.dataset.participant) {
        const set = new Set(report.participants);
        if (target.checked) set.add(target.dataset.participant);
        else set.delete(target.dataset.participant);
        report.participants = ctx.participants.filter((name) => set.has(name));
        ctx.markDirty();
      }
    });

    document.getElementById("measure-root").addEventListener("click", (event) => {
      const chip = event.target.closest("[data-measure-chip]");
      if (!chip) return;
      const input = [...ctx.editor().querySelectorAll("[data-bind]")].find((item) => item.dataset.bind === chip.dataset.bindTarget);
      if (!input) return;
      input.value = chip.dataset.measureChip;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    document.getElementById("list-search").addEventListener("input", () => ctx.renderList());
    document.getElementById("auto-backup-list").addEventListener("click", (event) => {
      const button = event.target.closest("[data-backup-file]");
      if (button) ctx.restoreBackupFile(button.dataset.backupFile);
    });
    document.getElementById("list-body").addEventListener("click", (event) => {
      const button = event.target.closest("[data-list-action]");
      if (!button) return;
      const id = button.dataset.id;
      const action = button.dataset.listAction;
      if (action === "load") ctx.loadById(id);
      else if (action === "dup") duplicateById(id);
      else if (action === "del") ctx.deleteById(id);
    });

    ctx.importInput().addEventListener("change", () => {
      const input = ctx.importInput();
      const file = input.files && input.files[0];
      input.value = "";
      if (file) ctx.importFile(file);
    });

    document.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!ctx.markerModal().hidden) {
          ctx.marker().save();
          return;
        }
        flushSave().then((ok) => {
          if (ok) ctx.toast("保存しました。");
        });
        return;
      }
      if (event.key === "Escape") {
        const passwordModal = document.getElementById("export-password-modal");
        if (passwordModal && !passwordModal.hidden) return;
        if (!ctx.markerModal().hidden) {
          ctx.marker().requestClose();
          return;
        }
        if (!ctx.settingsModal().hidden) {
          ctx.closeSettings();
          return;
        }
        if (!ctx.listModal().hidden) ctx.closeList();
      }
    });

    window.addEventListener("beforeprint", () => {
      ctx.renderPrint();
      const printRoot = ctx.printRoot();
      if ("inert" in printRoot) printRoot.inert = false;
    });
    window.addEventListener("afterprint", () => {
      const previewing = document.body.classList.contains("print-preview");
      const printRoot = ctx.printRoot();
      if ("inert" in printRoot) printRoot.inert = !previewing;
    });
    window.addEventListener("beforeunload", (event) => {
      if (!ctx.isDirty() && !ctx.getSaveTimer()) return;
      enqueueSave();
      event.preventDefault();
      event.returnValue = "";
    });
    window.addEventListener("pagehide", () => {
      if (ctx.isDirty() || ctx.getSaveTimer()) flushSave();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden" && (ctx.isDirty() || ctx.getSaveTimer())) flushSave();
    });
  }

  return {
    scheduleSave,
    enqueueSave,
    flushSave,
    saveNow,
    duplicateById,
    restoreReports,
    createAndSwitch,
    renderReportDocument,
    preparePrintSurface,
    savePdfFile,
    executeFieldSheetPrint,
    doPrint,
    openLinkedReport,
    createSeparateFromPatient,
    readLaunchQuery,
    finishLaunch,
    handleExternalPatient,
    clearLaunchKey,
    wantsFieldSheet,
    bindEvents,
  };
}
