/** 現場持ち出し用の訪問調査表。A4縦1枚のHTMLを返す。画面の保存データは変えない。 */

import { CLINIC } from "./templates.js";

const CARE_CHIPS = ["申請中", "要支援1", "要支援2", "要介護1", "要介護2", "要介護3", "要介護4", "要介護5", "自立"];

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

function measure(report, group, key) {
  const source = report && report.measurements && report.measurements[group];
  if (!source || typeof source !== "object") return "";
  return text(source[key]);
}

function chip(label, on) {
  return `<span class="fs-chip${on ? " is-checked" : ""}">${esc(label)}</span>`;
}

function dots(items) {
  return items
    .map((item) => (typeof item === "string" ? chip(item, false) : chip(item.label, item.on)))
    .join('<span class="fs-dot">・</span>');
}

function cm(value) {
  const shown = text(value);
  return `<span class="fs-box${shown ? " is-filled" : ""}">${esc(shown)}</span><span class="fs-unit">cm</span>`;
}

function blank(wide) {
  return `<span class="fs-write${wide ? " is-wide" : ""}"></span>`;
}

function choice(first, second, which) {
  return `${chip(first, which === first)}<span class="fs-dot">・</span>${chip(second, which === second)}`;
}

function yesNo(which) {
  return choice("有", "無", which);
}

function noYes(which) {
  return choice("無", "有", which);
}

function handrail(value) {
  if (value === "なし" || value === "無") return yesNo("無");
  if (value === "片側あり" || value === "両側あり" || value === "有") return yesNo("有");
  return yesNo("");
}

const MOVE_CHIPS = ["独歩", "杖", "歩行器", "車椅子"];
const STAY_CHIPS = [
  { label: "1.常に在宅", value: "常に在宅" },
  { label: "2.必要時", value: "必要時" },
  { label: "3.不在", value: "不在" },
];

function surveyOf(source) {
  const survey = source.survey && typeof source.survey === "object" ? source.survey : {};
  const housing = survey.housing && typeof survey.housing === "object" ? survey.housing : {};
  return {
    primary: survey.primaryCaregiver && typeof survey.primaryCaregiver === "object" ? survey.primaryCaregiver : {},
    other: survey.otherCaregiver && typeof survey.otherCaregiver === "object" ? survey.otherCaregiver : {},
    indoor: text(survey.indoorMobility),
    outdoor: text(survey.outdoorMobility),
    housing,
  };
}

function stayDots(value) {
  const current = text(value);
  return dots(STAY_CHIPS.map((item) => ({ label: item.label, on: current === item.value })));
}

function written(value, wide) {
  const shown = text(value);
  return shown ? `<b>${esc(shown)}</b>` : blank(wide);
}

function careLine(label, person) {
  const who = person && typeof person === "object" ? person : {};
  return `<p><span class="fs-k">${label}</span>（${yesNo(text(who.presence))}）続柄：${written(who.relation)}／${stayDots(who.stay)}</p>`;
}

function moveLine(value) {
  const current = text(value);
  const known = MOVE_CHIPS.includes(current);
  return `${dots(MOVE_CHIPS.map((label) => ({ label, on: label === current })))}<span class="fs-dot">・</span>その他（${known || !current ? blank() : written(current)}）`;
}

function floorChips(value) {
  const current = text(value);
  const other = current && current !== "一階" && current !== "二階" ? written(current) : blank();
  return `a.${chip("一階", current === "一階")} b.${chip("二階", current === "二階")} c.その他（${other}）`;
}

function styleDots(value) {
  const current = text(value);
  return dots([
    { label: "和室", on: current === "和室" },
    { label: "洋室", on: current === "洋室" },
  ]);
}

function buildingChips(housing, tenure, labels) {
  const current = text(housing.tenure) === tenure ? text(housing.building) : "";
  return labels
    .map((label, index) => `${["①", "②", "③"][index]} ${chip(label, current === label)}`)
    .join(" ");
}

function houseDetail(housing, tenure) {
  const matched = text(housing.tenure) === tenure;
  const floor = matched ? written(housing.floor) : blank();
  const elevator = matched ? text(housing.elevator) : "";
  return `${floor}階、EV（${yesNo(elevator)}）`;
}

function doorKind(value) {
  const slide = value === "引き戸";
  const hinge = value === "開き戸";
  return `a.${chip("引き戸", slide)} b.${chip("扉", hinge)}（${chip("内開き", false)}<span class="fs-dot">・</span>${chip("外開き", false)}）`;
}

function visitDate(value) {
  const source = text(value);
  const match = source.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return `令和<span class="fs-write"></span>年<span class="fs-write"></span>月<span class="fs-write"></span>日`;
  }
  return `${match[1]}年${match[2]}月${match[3]}日`;
}

function careChips(level) {
  const current = text(level);
  const known = CARE_CHIPS.includes(current);
  const list = CARE_CHIPS.map((item) => chip(item, item === current)).join('<span class="fs-dot">・</span>');
  if (current && !known) return `${list}<span class="fs-dot">・</span>${chip(current, true)}`;
  return list;
}

function stepPair(value) {
  const shown = text(value);
  const presence = shown ? "有" : "";
  return `${noYes(presence)}／約 ${cm(shown)}`;
}

function row(mark, title, body) {
  return `<section class="fs-row"><div class="fs-main"><h2>${esc(mark)} ${esc(title)}</h2><div class="fs-lines">${body}</div></div><div class="fs-grid" aria-hidden="true"></div></section>`;
}

function bedLine(value, height) {
  const bedding = text(value);
  const futon = bedding === "布団";
  const bed = bedding === "介護用ベッド" || bedding === "一般ベッド";
  const kind = bed ? bedding : "";
  return `${chip("布団", futon)}<span class="fs-dot">・</span>${chip("ベッド", bed)}／種類：${kind ? `<b>${esc(kind)}</b>` : blank(true)}／高さ ${cm(height)}`;
}

function bathStep(dressing, entrance) {
  const dress = text(dressing);
  const entry = text(entrance);
  if (dress && entry) return `${dress}／${entry}`;
  return dress || entry;
}

export function buildFieldSheetHtml(report) {
  const source = report && typeof report === "object" ? report : {};
  const name = text(source.patientName);
  const patientId = text(source.patientId);
  const door = measure(source, "entrance", "doorType");
  const step = measure(source, "entrance", "step");
  const width = measure(source, "entrance", "width");
  const rail = measure(source, "entrance", "handrail");
  const corridor = measure(source, "corridor", "width");
  const toiletType = measure(source, "toilet", "type");
  const seat = measure(source, "toilet", "seatHeight");
  const bedding = measure(source, "bedroom", "bedding");
  const bedHeight = measure(source, "bedroom", "height");
  const tub = measure(source, "bath", "tubHeight");
  const dressStep = measure(source, "bath", "dressingStep");
  const entryStep = measure(source, "bath", "entranceStep");
  const corridorRail = measure(source, "corridor", "handrail");
  const outdoorSurface = measure(source, "outdoor", "surface");
  const stairs = measure(source, "stairs", "presence");
  const stairRail = measure(source, "stairs", "handrail");
  const livingFloor = measure(source, "living", "floor");
  const livingStyle = measure(source, "living", "style");
  const livingDoor = measure(source, "living", "doorType");
  const washHeight = measure(source, "washroom", "height");
  const washWidth = measure(source, "washroom", "width");
  const counterH = measure(source, "kitchen", "counterHeight");
  const counterD = measure(source, "kitchen", "counterDepth");
  const counterW = measure(source, "kitchen", "counterWidth");
  const sinkH = measure(source, "kitchen", "sinkHeight");
  const sinkD = measure(source, "kitchen", "sinkDepth");
  const sinkW = measure(source, "kitchen", "sinkWidth");
  const life = surveyOf(source);
  const house = life.housing;
  const surfaces = ["坂道", "コンクリート", "砂利", "土"].map((label) => ({ label, on: outdoorSurface === label }));

  const places = [
    row(
      "1）",
      "道路〜玄関",
      `<p>① 階段の有無（${yesNo(stairs)}）／階段手すり（${handrail(stairRail)}）</p><p>② 通路状況：${dots(surfaces)}</p>`,
    ),
    row(
      "2）",
      "玄関",
      `<p>① ドアの種類：${doorKind(door)}</p><p>② 上り口の段差（${stepPair(step)}）／手すり（${handrail(rail)}）／有効幅 ${cm(width)}</p><p>③ その他（${blank(true)}）</p>`,
    ),
    row(
      "3）",
      "居室",
      `<p>① ${floorChips(livingFloor)}／② ${styleDots(livingStyle)}</p><p>③ ドアの種類：${doorKind(livingDoor)}／④ その他（${blank()}）</p>`,
    ),
    row(
      "4）",
      "寝室",
      `<p>① a.${chip("一階", false)} b.${chip("二階", false)} c.その他（${blank()}）</p><p>② ${dots(["和室", "洋室"])}（${bedLine(bedding, bedHeight)}）</p><p>③ その他（${blank(true)}）</p>`,
    ),
    row(
      "5）",
      "廊下",
      `<p>① 幅（${dots(["広い", "普通", "狭い"])}／約 ${cm(corridor)}）／② 手すり（${handrail(corridorRail)}）／③ その他（${blank()}）</p>`,
    ),
    row(
      "6）",
      "トイレ",
      `<p>① ドアの種類：${doorKind("")}／④ その他（${blank()}）</p><p>② ${chip("和式", toiletType === "和式")}<span class="fs-dot">・</span>${chip("洋式", toiletType === "洋式")}<span class="fs-dot">・</span>${chip("簡易洋式", toiletType === "簡易洋式")}（便座高 ${cm(seat)}）</p><p>③ 入口の段差（${stepPair("")}）</p>`,
    ),
    row("7）", "洗面台", `<p>① 洗面までの高さ ${cm(washHeight)}／幅 ${cm(washWidth)}／② その他（${blank(true)}）</p>`),
    row(
      "8）",
      "浴室",
      `<p>① ドアの種類：${doorKind("")}／④ その他（${blank()}）</p><p>② 洗い場から浴槽までの高さ（またぎ高）：約 ${cm(tub)}（脱衣所/入口段差 ${cm(bathStep(dressStep, entryStep))}）</p><p>③ 浴槽の種類：${dots(["据え置き", "埋め込み式", "その他"])}（${blank()}）</p>`,
    ),
    row(
      "9）",
      "台所",
      `<p>① 調理台：高さ ${cm(counterH)}／奥行き ${cm(counterD)}／幅 ${cm(counterW)}</p><p>② 流し台：高さ ${cm(sinkH)}／深さ ${cm(sinkD)}／幅 ${cm(sinkW)}</p><p>③ その他（${blank(true)}）</p>`,
    ),
  ].join("");

  return `<article class="field-sheet">
    <header class="fs-head">
      <h1>訪問調査表</h1>
    </header>
    <section class="fs-identity">
      <p><span class="fs-k">氏名</span>${name ? `<b class="fs-name">${esc(name)} 様</b>` : blank(true)}${patientId ? `<span class="fs-id">ID ${esc(patientId)}</span>` : ""}</p>
      <p><span class="fs-k">訪問日</span>${visitDate(source.surveyDate)}</p>
      <p class="fs-careline"><span class="fs-k">要介護度</span>${careChips(source.careLevel)}</p>
      <p><span class="fs-k">疾患名</span>${text(source.diseaseName) ? `<b>${esc(text(source.diseaseName))}</b>` : blank(true)}</p>
    </section>
    <section class="fs-life">
      <div class="fs-split">
        ${careLine("主介護者", life.primary)}
        ${careLine("他介護者", life.other)}
      </div>
      <div class="fs-move">
        <span class="fs-k">移動方法</span>
        <div>
          <p><span class="fs-sub">屋内</span>${moveLine(life.indoor)}</p>
          <p><span class="fs-sub">屋外</span>${moveLine(life.outdoor)}</p>
        </div>
      </div>
    </section>
    <section class="fs-house">
      <p><b>1.居住について</b> a.持ち家【${buildingChips(house, "持ち家", ["一戸建て", "マンション"])}／${houseDetail(house, "持ち家")}】</p>
      <p>b.借家【${buildingChips(house, "借家", ["一戸建て", "マンション", "アパート・県営・市営"])}／${houseDetail(house, "借家")}】</p>
      <p><b>2.住宅改修の有無</b>：${yesNo(text(house.renovation))}（場所：${written(house.renovationPlace, true)}）</p>
      <p><b>3.生活するうえで特に問題となるような場所</b>：（${written(house.problemPlace, true)}）</p>
    </section>
    <div class="fs-places">${places}</div>
    <footer class="fs-foot">
      <section class="fs-hope">
        <h2>＜ 本人・家族の希望 ＞</h2>
        <div class="fs-ruled"></div>
      </section>
      <div class="fs-signline">
        <p>訪問者サイン${blank(true)}</p>
        <p class="fs-clinic">${esc(CLINIC.name)} ${esc(CLINIC.department)}</p>
      </div>
    </footer>
  </article>`;
}
