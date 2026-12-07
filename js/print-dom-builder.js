/** 報告書と現場調査票の印字DOM。余白の計算もここにある。画面フォームは form-ui-builder.js。 */

import { buildFieldSheetHtml } from "./field-sheet-print.js";
import { createPrintController, printBodyClass } from "./print-controller.js";
import { CLINIC, MEASUREMENT_GROUPS, THERAPIST_ROLES } from "./templates.js";
import { formatSurveyProfile } from "./survey-mapper.js";

const A4 = { width: 210, height: 297 };

export function formatMeasureValue(field, raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (!field.unit) return value;
  if (/cm|㎝|ｃｍ/i.test(value)) return value;
  if (/[a-zA-Zａ-ｚＡ-Ｚ]/.test(value)) return value;
  if (/[0-9０-９]/.test(value)) return `${value} ${field.unit}`;
  return value;
}

export function signedTherapistLine(role, name) {
  const safeRole = THERAPIST_ROLES.includes(role) ? role : "";
  const safeName = String(name || "").trim() || "〇〇 〇〇";
  return safeRole ? `${safeRole}　${safeName}` : safeName;
}

function quad(top, right, bottom, left) {
  return { top, right, bottom, left };
}

/** 「10mm 12mm」や「5mm」を四辺のミリに分ける。 */
export function parseMargin(value) {
  const parts = String(value || "")
    .trim()
    .split(/\s+/)
    .map((part) => Number(String(part).replace(/mm$/, "")));
  if (parts.length === 1 && Number.isFinite(parts[0])) return quad(parts[0], parts[0], parts[0], parts[0]);
  if (parts.length === 2 && parts.every(Number.isFinite)) return quad(parts[0], parts[1], parts[0], parts[1]);
  if (parts.length === 4 && parts.every(Number.isFinite)) return quad(parts[0], parts[1], parts[2], parts[3]);
  return null;
}

export function printableSize(page, margin) {
  return {
    width: page.width - margin.left - margin.right,
    height: page.height - margin.top - margin.bottom,
  };
}

function pageBlock(css, selector) {
  const pattern = selector === "fieldsheet" ? /@page fieldsheet\s*\{([^}]*)\}/ : /@page\s*\{([^}]*)\}/;
  const match = String(css || "").match(pattern);
  return match ? match[1] : "";
}

/** @page の余白から、A4縦の有効印字領域を求める。 */
export function pageSpecFromCss(css, selector) {
  const block = pageBlock(css, selector);
  const marginMatch = block.match(/margin:\s*([^;]+);/);
  const margin = parseMargin(marginMatch ? marginMatch[1] : "");
  if (!margin) return null;
  const area = printableSize(A4, margin);
  return { page: A4, margin, ...area };
}

export function reportBlockPlan(report) {
  const source = report && typeof report === "object" ? report : {};
  const photos = Array.isArray(source.photos) ? source.photos : [];
  const blocks = ["title", "info"];
  if (hasFilledMeasures(source)) blocks.push("measures");
  if (formatSurveyProfile(source.survey)) blocks.push("life");
  blocks.push(photos.length ? "photos" : "photos-empty");
  blocks.push("findings");
  return blocks;
}

function hasFilledMeasures(report) {
  return MEASUREMENT_GROUPS.some((group) =>
    group.fields.some((field) => formatMeasureValue(field, report.measurements?.[group.id]?.[field.key] || "")),
  );
}

function slotDisplay(slot) {
  if (!slot) return "";
  return slot.annotatedImage || slot.originalImage || "";
}

export function mountReport(report, h, formatJaDate) {
  const blocks = [];
  const plan = reportBlockPlan(report);
  if (!String(report.patientName || "").trim()) {
    blocks.push(
      h(
        "p",
        { class: "preview-only print-warn" },
        "氏名が空欄です。このまま印刷すると標題は「〇〇〇〇様 家屋調査報告書」になります。",
      ),
    );
  }
  for (const name of plan) {
    if (name === "title") blocks.push(buildTitle(report, h));
    else if (name === "info") blocks.push(buildInfoTable(report, h, formatJaDate));
    else if (name === "measures") blocks.push(buildMeasureSection(report, h));
    else if (name === "life") blocks.push(buildLifeSection(report, h));
    else if (name === "photos" || name === "photos-empty") blocks.push(buildPhotoSection(report, h));
    else if (name === "findings") blocks.push(buildFindings(report, h));
  }
  return blocks;
}

export function surveyPrintHtml(report) {
  return buildFieldSheetHtml(report);
}

function buildTitle(report, h) {
  const name = String(report.patientName || "").trim() || "〇〇〇〇";
  return h("header", { class: "print-doc-head" }, [
    h("h1", { class: "print-title" }, `${name}様 家屋調査報告書`),
    h("div", { class: "print-sign" }, [
      h("p", {}, `${CLINIC.name} ${CLINIC.department}`),
      h("p", { class: "print-sign-name" }, signedTherapistLine(report.therapistRole, report.therapistName)),
    ]),
  ]);
}

function buildInfoTable(report, h, formatJaDate) {
  const care = [report.careLevel, String(report.careLevelNote || "").trim()].filter(Boolean).join("　");
  const people = Array.isArray(report.participants) ? report.participants.slice() : [];
  if (String(report.participantNote || "").trim()) people.push(String(report.participantNote).trim());
  const table = h("table", { class: "print-table print-info" }, [
    h("tbody", {}, [
      infoPair(h, "調査日", formatJaDate(report.surveyDate), "患者ID", report.patientId),
      infoPair(h, "氏名", report.patientName, "フリガナ", report.patientKana),
      infoSpan(h, "疾患名", report.diseaseName),
      infoPair(h, "介護度", care, "入院日", formatJaDate(report.admissionDate)),
      infoSpan(h, "参加者", people.join("、")),
      infoSpan(h, "担当", signedTherapistLine(report.therapistRole, report.therapistName)),
    ]),
  ]);
  return h("section", { class: "print-block" }, [h("h2", {}, "基本情報"), table]);
}

function infoPair(h, th1, td1, th2, td2) {
  return h("tr", {}, [h("th", {}, th1), h("td", {}, td1 || ""), h("th", {}, th2), h("td", {}, td2 || "")]);
}

function infoSpan(h, label, value) {
  return h("tr", {}, [h("th", {}, label), h("td", { colspan: "3" }, value || "")]);
}

function buildLifeSection(report, h) {
  const text = formatSurveyProfile(report.survey);
  if (!text) return null;
  return h("section", { class: "print-block" }, [
    h("h2", {}, "生活環境"),
    ...text.split("\n").map((line) => h("p", { class: "print-prose" }, line)),
  ]);
}

function buildMeasureSection(report, h) {
  const rows = [];
  for (const group of MEASUREMENT_GROUPS) {
    const filled = group.fields
      .map((field) => ({
        field,
        value: formatMeasureValue(field, report.measurements?.[group.id]?.[field.key] || ""),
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

function buildPhotoSection(report, h) {
  const photos = Array.isArray(report.photos) ? report.photos : [];
  if (!photos.length) {
    return h("p", { class: "preview-only print-warn" }, "写真はまだありません。");
  }
  const section = h("section", { class: "print-block" }, [h("h2", {}, "現場写真")]);
  photos.forEach((photo, index) => {
    const tag = photo.locationTag || "場所未設定";
    const mainImage = h("img", { src: slotDisplay(photo.main), alt: `${tag}の写真` });
    const images = photo.sub
      ? h("div", { class: "print-photo-pair" }, [mainImage, h("img", { src: slotDisplay(photo.sub), alt: `${tag}の拡大写真` })])
      : mainImage;
    const text = h("div", {}, [
      h("div", {}, [h("span", { class: "print-photo-no" }, String(index + 1)), h("span", { class: "print-badge" }, tag)]),
      h("p", { class: "print-comment" }, String(photo.comment || "").trim()),
    ]);
    const tr = h("tr", {}, [h("td", { class: "print-photo-img" }, images), h("td", { class: "print-photo-text" }, text)]);
    section.append(h("table", { class: "print-photo-table" }, h("tbody", {}, tr)));
  });
  return section;
}

function buildFindings(report, h) {
  return h("section", { class: "print-block" }, [
    h("h2", {}, "住宅改修・福祉用具の提案"),
    h("div", { class: "print-prose print-proposal" }, String(report.housingProposal || "").trim()),
    h("h2", {}, "リハビリ総合所見"),
    h("div", { class: "print-prose print-findings" }, String(report.rehabFindings || "").trim()),
  ]);
}

export function createPrintFlow(ctx) {
  const jobs = createPrintController();

  function renderReportDocument() {
    const printRoot = ctx.printRoot();
    const report = ctx.getReport();
    printRoot.classList.remove("is-field-sheet");
    if (!report) return;
    printRoot.replaceChildren(...mountReport(report, ctx.h, ctx.formatJaDate).filter(Boolean));
    syncVisibility();
  }

  function paintFieldSheet() {
    const printRoot = ctx.printRoot();
    const report = ctx.getReport();
    printRoot.classList.add("is-field-sheet");
    printRoot.innerHTML = report ? surveyPrintHtml(report) : "";
    syncVisibility();
  }

  function syncVisibility() {
    const printRoot = ctx.printRoot();
    const previewing = document.body.classList.contains("print-preview");
    printRoot.setAttribute("aria-hidden", previewing ? "false" : "true");
    if ("inert" in printRoot) printRoot.inert = !previewing;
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
    const images = [...ctx.printRoot().querySelectorAll("img")];
    await Promise.all(images.map((img) => waitForPrintImage(img)));
  }

  async function preparePrintSurface(paint = renderReportDocument) {
    paint();
    const printRoot = ctx.printRoot();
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
      syncVisibility();
    };
  }

  async function runPrintJob(mode, task) {
    try {
      const outcome = await jobs.run(mode, {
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
      if (outcome && outcome.ok === false) ctx.toast("別の出力が進行中です。", "error");
      return outcome;
    } catch {
      ctx.toast("出力を完了できませんでした。", "error");
      return { ok: false };
    }
  }

  async function saveLedgerPdf() {
    const report = ctx.getReport();
    if (!report) return;
    if (!report.patientId.trim() && !report.patientName.trim()) {
      ctx.toast("患者IDか氏名を入れてからPDFを出力してください。", "error");
      return;
    }
    const ok = await ctx.flushSave();
    if (ok === false) return;
    if (!ctx.isPersisted()) {
      ctx.markDirty();
      const saved = await ctx.flushSave();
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
        if (result && result.syncFolderPath) notice += ` ${result.syncFolderPath}`;
        if (result && result.fallback && result.syncFolderPath) notice += "（書類フォルダへ書けなかったため、この場所へ保存しました）";
      } catch {
        notice = "PDFを出力できませんでした。";
        kind = "error";
      }
      if (notice) ctx.toast(notice, kind);
    });
  }

  async function savePdfFile() {
    const report = ctx.getReport();
    const patientName = report && report.patientName ? report.patientName.trim() : "";
    const patientId = report && report.patientId ? report.patientId.trim() : "";
    await runPrintJob("pdf", async () => {
      if (!window.electronAPI || typeof window.electronAPI.savePdf !== "function") {
        ctx.toast("印刷ダイアログで『PDFに保存』を選択してください");
        window.print();
        return;
      }
      let notice = "";
      let kind = "info";
      try {
        const result = await window.electronAPI.savePdf({
          patientId,
          patientName,
          syncFolderPath: ctx.syncFolderPath(),
        });
        if (!result || result.canceled) return;
        if (result.success) {
          const where = result.syncFolderPath ? `（${result.syncFolderPath}）` : "";
          if (result.syncOnly) notice = `業務管理連携フォルダへPDFを保存しました${where}`;
          else if (result.syncWarning) notice = `PDFを保存しました。連携フォルダには残せませんでした（${result.syncWarning}）`;
          else notice = result.fallback && where ? `PDFを保存しました${where}` : "PDFを保存しました";
        } else {
          notice = result.message || "PDFを保存できませんでした。";
          kind = "error";
        }
      } catch (error) {
        const detail = error && error.message ? String(error.message) : "";
        notice = detail ? `PDFを保存できませんでした（${detail}）` : "PDFを保存できませんでした。";
        kind = "error";
      }
      if (notice) ctx.toast(notice, kind);
    });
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
        if (failed) ctx.toast("現場調査票を印刷できませんでした。", "error");
        return;
      }
      window.print();
    });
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
        if (failed) ctx.toast("印刷を開始できませんでした。", "error");
        return;
      }
      window.print();
    });
  }

  return {
    renderReportDocument,
    paintFieldSheet,
    preparePrintSurface,
    saveLedgerPdf,
    savePdfFile,
    executeFieldSheetPrint,
    doPrint,
  };
}
