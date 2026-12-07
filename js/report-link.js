/** URL連携で既存報告書を選ぶ処理と、台帳用PDFのファイル名。画面には依存しない。 */

import { CARE_LEVELS, THERAPIST_ROLES } from "./templates.js";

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
  assign("therapistName", query.therapistName);
  if (blank(report.therapistRole) && THERAPIST_ROLES.includes(query.therapistRole)) {
    report.therapistRole = query.therapistRole;
    changed = true;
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

/** 同じ患者IDなら常に同じファイル名になり、保存のたびに上書きできる。 */
export function ledgerPdfFilename(patientId, patientName) {
  const id = String(patientId || "").replace(INVALID_FILENAME, "").trim();
  const name = String(patientName || "").replace(INVALID_FILENAME, "").trim() || "氏名未入力";
  if (id) return `${id}_${name}_家屋調査報告書.pdf`;
  return `${name}_家屋調査報告書.pdf`;
}
