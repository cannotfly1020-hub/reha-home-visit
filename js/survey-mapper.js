/** 現場調査票の生活環境・実測を、報告書の文章と写真コメントへ対応させる。 */

import { MEASUREMENT_GROUPS, measurementMemo } from "./templates.js";

const STAYS = ["常に在宅", "必要時", "不在"];
const YES_NO = ["有", "無"];

const EXTRA_GROUPS = {
  屋外: "outdoor",
  "階段・その他": "stairs",
  居室: "living",
  台所: "kitchen",
  洗面所: "washroom",
  脱衣所: "dressing",
};

export const SURVEY_PLACES = [
  "玄関・アプローチ",
  "屋外",
  "廊下・動線",
  "階段・その他",
  "寝室",
  "居室",
  "台所",
  "洗面所",
  "脱衣所",
  "浴室",
  "トイレ",
];

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
}

function yesNo(value) {
  return YES_NO.includes(value) ? value : "";
}

function caregiver(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    presence: yesNo(source.presence),
    relation: clean(source.relation),
    stay: STAYS.includes(source.stay) ? source.stay : "",
  };
}

export function emptySurveyProfile() {
  return {
    primaryCaregiver: { presence: "", relation: "", stay: "" },
    otherCaregiver: { presence: "", relation: "", stay: "" },
    indoorMobility: "",
    outdoorMobility: "",
    housing: {
      tenure: "",
      building: "",
      floor: "",
      elevator: "",
      renovation: "",
      renovationPlace: "",
      problemPlace: "",
    },
  };
}

export function normalizeSurveyProfile(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const housing = source.housing && typeof source.housing === "object" ? source.housing : {};
  const tenure = housing.tenure === "持ち家" || housing.tenure === "借家" ? housing.tenure : "";
  return {
    primaryCaregiver: caregiver(source.primaryCaregiver),
    otherCaregiver: caregiver(source.otherCaregiver),
    indoorMobility: clean(source.indoorMobility),
    outdoorMobility: clean(source.outdoorMobility),
    housing: {
      tenure,
      building: clean(housing.building),
      floor: clean(housing.floor),
      elevator: yesNo(housing.elevator),
      renovation: yesNo(housing.renovation),
      renovationPlace: clean(housing.renovationPlace),
      problemPlace: clean(housing.problemPlace),
    },
  };
}

function careBits(person) {
  const bits = [];
  if (person.presence) bits.push(person.presence);
  if (person.relation) bits.push(`続柄${person.relation}`);
  if (person.stay) bits.push(person.stay);
  return bits;
}

/** 入力のある生活環境だけを返す。空欄は行に出さない。 */
export function formatSurveyProfile(profile) {
  const data = normalizeSurveyProfile(profile);
  const lines = [];
  const primary = careBits(data.primaryCaregiver);
  const other = careBits(data.otherCaregiver);
  if (primary.length) lines.push(`主介護者：${primary.join("／")}`);
  if (other.length) lines.push(`他介護者：${other.join("／")}`);
  if (data.indoorMobility) lines.push(`屋内移動：${data.indoorMobility}`);
  if (data.outdoorMobility) lines.push(`屋外移動：${data.outdoorMobility}`);
  const house = data.housing;
  const home = [house.tenure, house.building, house.floor ? `${house.floor}階` : "", house.elevator ? `EV${house.elevator}` : ""].filter(Boolean);
  if (home.length) lines.push(`住居：${home.join("／")}`);
  const reno = [house.renovation ? `改修${house.renovation}` : "", house.renovationPlace].filter(Boolean);
  if (reno.length) lines.push(`住宅改修：${reno.join("／")}`);
  if (house.problemPlace) lines.push(`問題となる場所：${house.problemPlace}`);
  return lines.join("\n");
}

function groupValues(measurements, groupId) {
  const source = measurements && typeof measurements === "object" ? measurements[groupId] : null;
  return source && typeof source === "object" ? source : {};
}

function groupHasValue(groupId, measurements) {
  const group = MEASUREMENT_GROUPS.find((item) => item.id === groupId);
  if (!group) return false;
  const values = groupValues(measurements, groupId);
  return group.fields.some((field) => clean(values[field.key]));
}

function formatGroup(groupId, measurements) {
  const group = MEASUREMENT_GROUPS.find((item) => item.id === groupId);
  if (!group) return "";
  const values = groupValues(measurements, groupId);
  const parts = [];
  for (const field of group.fields) {
    const value = clean(values[field.key]);
    if (!value) continue;
    const withUnit = field.unit && !/cm|㎝|ｃｍ/i.test(value) ? `${value}${field.unit}` : value;
    parts.push(`${field.memoLabel || field.label}：${withUnit}`);
  }
  return parts.length ? `【実測・現状】${parts.join("／")}` : "";
}

/**
 * その場所専用の実測があればそれを使い、無ければ従来の実測メモへ戻す。
 * 追加項目が空の古いデータは、これまでと同じ文章になる。
 */
export function placeComment(tag, measurements) {
  const groupId = EXTRA_GROUPS[tag];
  if (groupId && groupHasValue(groupId, measurements)) return formatGroup(groupId, measurements);
  return measurementMemo(tag, measurements);
}

/** 空の場所は除き、入力のある場所だけを報告書用の実測コメントにする。 */
export function formatMeasurementComments(measurements) {
  const lines = [];
  for (const tag of SURVEY_PLACES) {
    const comment = placeComment(tag, measurements);
    if (comment) lines.push(`${tag} ${comment}`);
  }
  return lines.join("\n");
}
