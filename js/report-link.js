/** URL連携で既存報告書を選ぶ処理と、台帳用PDFのファイル名。画面には依存しない。 */

import { CARE_LEVELS } from "./templates.js";

function blank(value) {
  return String(value || "").trim() === "";
}

function foldDigits(value) {
  return String(value)
    .trim()
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, "");
}

function normalizeDateInput(value) {
  if (value == null) return "";
  const text = String(value).trim();
  if (!text) return "";
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const pad = (part) => String(part).padStart(2, "0");
  const sep = text.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/);
  if (sep) return `${sep[1]}-${pad(sep[2])}-${pad(sep[3])}`;
  const ja = text.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?/);
  if (ja) return `${ja[1]}-${pad(ja[2])}-${pad(ja[3])}`;
  return "";
}

/** patientId があればそれで、空なら patientName で一致する最新の報告書。 */
export function matchPatientReports(reports, query) {
  const patientId = String(query?.patientId || "").trim();
  const patientName = String(query?.patientName || "").trim();
  const list = Array.isArray(reports) ? reports : [];
  const matched = list.filter((row) => {
    if (!row || typeof row !== "object") return false;
    if (patientId) return String(row.patientId || "").trim() === patientId;
    if (patientName) return String(row.patientName || "").trim() === patientName;
    return false;
  });
  if (!matched.length) return null;
  matched.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
  return matched[0];
}

/** 基本情報の空欄だけを URL の値で埋める。入っている値は残す。 */
export function fillBlankIdentity(report, query) {
  if (!report || !query) return false;
  let changed = false;
  const assign = (key, value) => {
    const text = value == null ? "" : String(value).trim();
    if (!text || !blank(report[key])) return;
    report[key] = text;
    changed = true;
  };
  assign("patientId", query.patientId);
  assign("patientName", query.patientName);
  assign("patientKana", query.patientKana);
  assign("diseaseName", query.diseaseName);
  if (blank(report.admissionDate)) {
    const date = normalizeDateInput(query.admissionDate);
    if (date) {
      report.admissionDate = date;
      changed = true;
    }
  }
  if (query.careType && blank(report.careLevel)) {
    const folded = foldDigits(query.careType);
    if (CARE_LEVELS.includes(folded)) {
      report.careLevel = folded;
    } else {
      report.careLevel = "その他";
      if (blank(report.careLevelNote)) report.careLevelNote = String(query.careType).trim();
    }
    changed = true;
  }
  return changed;
}

/** 再送された患者基本情報は、入っている値も最新の内容へ更新する。 */
export function applyLatestPatientFields(report, query) {
  if (!report || !query) return false;
  let changed = false;
  const assign = (key, value) => {
    const text = value == null ? "" : String(value).trim();
    if (!text || String(report[key] || "") === text) return;
    report[key] = text;
    changed = true;
  };
  assign("patientName", query.patientName);
  assign("patientKana", query.patientKana);
  assign("diseaseName", query.diseaseName);
  if (query.admissionDate) {
    const date = normalizeDateInput(query.admissionDate);
    if (date && report.admissionDate !== date) {
      report.admissionDate = date;
      changed = true;
    }
  }
  if (query.careType) {
    const folded = foldDigits(query.careType);
    const note = String(query.careType).trim();
    if (CARE_LEVELS.includes(folded)) {
      if (report.careLevel !== folded) {
        report.careLevel = folded;
        changed = true;
      }
    } else if (report.careLevel !== "その他" || report.careLevelNote !== note) {
      report.careLevel = "その他";
      report.careLevelNote = note;
      changed = true;
    }
  }
  return changed;
}

const INVALID_FILENAME = /[\\/:*?"<>|]/g;

/** 保存ダイアログの初期ファイル名。氏名が空なら日付だけの名前にする。 */
export function dialogPdfFilename(patientName, stamp) {
  const safe = String(patientName || "").replace(INVALID_FILENAME, "").trim();
  const day = String(stamp || "").replace(INVALID_FILENAME, "").trim();
  if (!safe) return `家屋調査報告書_${day}.pdf`;
  return `${safe}様_家屋調査報告書_${day}.pdf`;
}

function compactPdfPart(value) {
  return String(value || "")
    .replace(INVALID_FILENAME, "")
    .replace(/[ \u3000\t\n\r\f\v]/g, "")
    .replace(/[\s.]+$/g, "")
    .trim();
}

/** 連携PDFと同じ名前。患者IDがあるときは日付を付けず、空白は除く。 */
export function ledgerPdfFilename(patientId, patientName, stamp = "") {
  const id = compactPdfPart(patientId);
  const name = compactPdfPart(patientName);
  const day = compactPdfPart(stamp);
  if (id) return name ? `${id}_${name}様_家屋調査報告書.pdf` : `${id}_家屋調査報告書.pdf`;
  if (!name) return `家屋調査報告書_${day}.pdf`;
  return `${name}様_家屋調査報告書_${day}.pdf`;
}
