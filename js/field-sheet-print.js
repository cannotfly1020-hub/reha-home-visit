/** 現場持ち出し用の手書き調査票。A4縦1枚のHTMLを返す。画面の保存データは変えない。 */

import { CLINIC, MEASUREMENT_GROUPS, PARTICIPANTS } from "./templates.js";

const BLOCK_TITLES = {
  entrance: "玄関・アプローチ",
  corridor: "廊下・居室",
  toilet: "トイレ",
  bath: "浴室・脱衣所",
  bedroom: "寝室・起居",
};

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function text(value) {
  return String(value ?? "").trim();
}

function jaDate(value) {
  const source = text(value);
  const match = source.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return source;
  return `${match[1]}年${Number(match[2])}月${Number(match[3])}日`;
}

function filled(value) {
  return value ? `<b>${esc(value)}</b>` : `<span class="fs-blank"></span>`;
}

function infoCell(label, value) {
  return `<div class="fs-cell"><span class="fs-k">${esc(label)}</span>${filled(value)}</div>`;
}

function measureBox(label, value, unit) {
  const shown = text(value);
  return `<span class="fs-measure"><span class="fs-mlabel">${esc(label)}</span><span class="fs-box${shown ? " is-filled" : ""}">${esc(shown)}</span><span class="fs-unit">${esc(unit || "cm")}</span></span>`;
}

function chips(label, suggestions, value) {
  const current = text(value);
  const options = Array.isArray(suggestions) ? suggestions : [];
  const known = new Set(options);
  const list = options.map((item) => {
    const on = item === current;
    return `<span class="fs-chip${on ? " is-on" : ""}">${esc(item)}</span>`;
  });
  if (current && !known.has(current)) list.push(`<span class="fs-chip is-on">${esc(current)}</span>`);
  return `<span class="fs-choices"><span class="fs-mlabel">${esc(label)}</span>${list.join("")}</span>`;
}

function textLine(label, value) {
  const shown = text(value);
  return `<span class="fs-textline"><span class="fs-mlabel">${esc(label)}</span><span class="fs-underline${shown ? " is-filled" : ""}">${esc(shown)}</span></span>`;
}

function groupValues(report, groupId) {
  const source = report && report.measurements && report.measurements[groupId];
  return source && typeof source === "object" ? source : {};
}

function groupBlock(group, report) {
  const values = groupValues(report, group.id);
  const fields = group.fields.map((field) => {
    const value = values[field.key];
    if (field.unit) return measureBox(field.label, value, field.unit);
    if (Array.isArray(field.suggestions)) return chips(field.label, field.suggestions, value);
    return textLine(field.label, value);
  });
  const title = BLOCK_TITLES[group.id] || group.title;
  return `<section class="fs-block"><div class="fs-main"><h2>${esc(title)}</h2><div class="fs-fields">${fields.join("")}</div></div><div class="fs-grid" aria-hidden="true"><span>手すり・動線</span></div></section>`;
}

function extraBlock() {
  const boxes = [
    measureBox("階段段差", "", "cm"),
    measureBox("蹴上", "", "cm"),
    measureBox("台所の幅", "", "cm"),
    measureBox("洗面台高", "", "cm"),
  ].join("");
  const places = ["階段", "台所", "洗面所", "屋外", "居室"]
    .map((item) => `<span class="fs-chip">${esc(item)}</span>`)
    .join("");
  return `<section class="fs-block"><div class="fs-main"><h2>階段・キッチン・洗面・その他</h2><div class="fs-fields">${boxes}<span class="fs-choices"><span class="fs-mlabel">箇所</span>${places}</span></div></div><div class="fs-grid" aria-hidden="true"><span>手すり・動線</span></div></section>`;
}

function people(report) {
  const selected = new Set(Array.isArray(report.participants) ? report.participants : []);
  const marks = PARTICIPANTS.map((name) => `<span class="fs-person${selected.has(name) ? " is-on" : ""}">${esc(name)}</span>`).join("");
  const note = text(report.participantNote);
  return `<div class="fs-people"><span class="fs-k">参加者</span>${marks}${note ? `<span class="fs-note">${esc(note)}</span>` : ""}</div>`;
}

function noteBox(title, value) {
  return `<section class="fs-note-box"><h2>${esc(title)}</h2><div class="fs-ruled">${esc(text(value))}</div></section>`;
}

export function buildFieldSheetHtml(report) {
  const source = report && typeof report === "object" ? report : {};
  const care = [text(source.careLevel), text(source.careLevelNote)].filter(Boolean).join(" ");
  const role = text(source.therapistRole);
  const therapist = text(source.therapistName);
  const sign = [role, therapist].filter(Boolean).join("　");
  const blocks = MEASUREMENT_GROUPS.map((group) => groupBlock(group, source)).join("");
  return `<article class="field-sheet">
    <header class="fs-head">
      <h1>家屋調査 現場調査票（実測メモ）</h1>
      <div class="fs-sign">
        <p>${esc(CLINIC.name)} ${esc(CLINIC.department)}</p>
        <p>${sign ? esc(sign) : `<span class="fs-blank fs-blank-name"></span>`}</p>
      </div>
    </header>
    <section class="fs-identity">
      ${infoCell("患者氏名", text(source.patientName) ? `${text(source.patientName)} 様` : "")}
      ${infoCell("患者ID", source.patientId)}
      ${infoCell("フリガナ", source.patientKana)}
      ${infoCell("調査日", jaDate(source.surveyDate))}
      ${infoCell("疾患名", source.diseaseName)}
      ${infoCell("介護度", care)}
      ${infoCell("入院日", jaDate(source.admissionDate))}
    </section>
    ${people(source)}
    <div class="fs-blocks">${blocks}${extraBlock()}</div>
    <footer class="fs-foot">
      ${noteBox("住宅改修・福祉用具の現場メモ", source.housingProposal)}
      ${noteBox("リハ課題", source.rehabFindings)}
    </footer>
  </article>`;
}
