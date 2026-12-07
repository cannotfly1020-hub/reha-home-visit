/** 起動URL・引数の解析と、担当者氏名・職種の決定。患者情報はログに出さない。 */

import { THERAPIST_ROLES } from "./templates.js";

export const PROTOCOL = "reha-home-visit";

export const PATIENT_KEYS = [
  "patientId",
  "patientName",
  "patientKana",
  "diseaseName",
  "careType",
  "admissionDate",
  "therapistName",
  "therapistRole",
];

const FIELD_LIMIT = 400;
const DEFAULT_ROLE = THERAPIST_ROLES[0];

export function cleanField(value) {
  if (value == null) return "";
  return String(value).replace(/\s+/g, " ").trim().slice(0, FIELD_LIMIT);
}

function validRole(value) {
  return THERAPIST_ROLES.includes(value) ? value : "";
}

export function normalizePatient(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = {};
  for (const key of PATIENT_KEYS) {
    const text = cleanField(raw[key]);
    if (text) data[key] = text;
  }
  const autoPrint = cleanField(raw.autoPrint);
  if (autoPrint) data.autoPrint = autoPrint;
  return Object.keys(data).length ? data : null;
}

export function mergePatient(primary, extra) {
  return normalizePatient({ ...(extra || {}), ...(primary || {}) });
}

function parseJsonPatient(text) {
  const source = String(text || "").trim();
  if (!source.startsWith("{")) return null;
  try {
    return normalizePatient(JSON.parse(source));
  } catch {
    return null;
  }
}

function decodeBase64(text) {
  if (typeof Buffer !== "undefined") return Buffer.from(text, "base64").toString("utf8");
  const bytes = Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function parseBase64Patient(text) {
  const source = String(text || "").trim();
  if (source.length < 8 || source.length > 20000 || !/^[A-Za-z0-9+/_=-]+$/.test(source)) return null;
  try {
    const normalized = source.replace(/-/g, "+").replace(/_/g, "/");
    return parseJsonPatient(decodeBase64(normalized).trim());
  } catch {
    return null;
  }
}

export function parsePatientDataValue(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const candidates = [raw];
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded !== raw) candidates.push(decoded);
  } catch {
    /* すでに復号済みの文字列でも続ける */
  }
  for (const candidate of candidates) {
    const parsed = parseJsonPatient(candidate) || parseBase64Patient(candidate);
    if (parsed) return parsed;
  }
  return null;
}

export function parseProtocolUrl(raw) {
  if (typeof raw !== "string" || !raw.startsWith(`${PROTOCOL}://`)) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  return patientQueryFromSearch(url.search);
}

export function patientQueryFromSearch(search) {
  const params = new URLSearchParams(typeof search === "string" ? search : "");
  const data = {};
  for (const key of PATIENT_KEYS) {
    const text = cleanField(params.get(key));
    if (text) data[key] = text;
  }
  const autoPrint = cleanField(params.get("autoPrint"));
  if (autoPrint) data.autoPrint = autoPrint;
  return Object.keys(data).length ? data : null;
}

export function parseArgv(argv) {
  const data = {};
  const args = Array.isArray(argv) ? argv : [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (typeof arg !== "string") continue;
    if (arg.startsWith(`${PROTOCOL}://`)) {
      Object.assign(data, parseProtocolUrl(arg) || {});
      continue;
    }
    if (!arg.startsWith("--")) continue;
    const body = arg.slice(2);
    const eq = body.indexOf("=");
    const key = eq === -1 ? body : body.slice(0, eq);
    let value = eq === -1 ? "" : body.slice(eq + 1);
    if (eq === -1) {
      const next = args[index + 1];
      if (typeof next === "string" && !next.startsWith("-")) {
        value = next;
        index += 1;
      }
    }
    if (key === "patientData") {
      Object.assign(data, parsePatientDataValue(value) || {});
      continue;
    }
    if (!PATIENT_KEYS.includes(key) && key !== "autoPrint") continue;
    const text = cleanField(value);
    if (text) data[key] = text;
  }
  return Object.keys(data).length ? data : null;
}

/**
 * 担当者の決定。
 * - URLに氏名と有効な職種がある: 両方ともURL
 * - URLに氏名だけで職種がない: 氏名はURL、職種は空欄（保存済みの別人の職種は使わない）
 * - URLに職種だけがある: 職種はURL、氏名は保存値
 * - URLに担当者情報がない: 保存した氏名と有効な職種。職種が無ければ理学療法士
 */
export function resolveTherapistInfo(urlParams, savedPrefs) {
  const url = urlParams && typeof urlParams === "object" ? urlParams : {};
  const saved = savedPrefs && typeof savedPrefs === "object" ? savedPrefs : {};
  const urlName = cleanField(url.therapistName);
  const urlRole = validRole(url.therapistRole);
  const savedName = cleanField(saved.therapistName);
  const savedRole = validRole(saved.therapistRole) || DEFAULT_ROLE;
  if (urlName && urlRole) return { therapistName: urlName, therapistRole: urlRole };
  if (urlName) return { therapistName: urlName, therapistRole: "" };
  if (urlRole) return { therapistName: savedName, therapistRole: urlRole };
  return { therapistName: savedName, therapistRole: savedRole };
}

/**
 * URLの担当者は、その報告書の中だけに置く。端末の既定値は変えない。
 * 氏名だけを受け取ったあと、次の単独起動が「新しい氏名 × 前の職種」にならない。
 */
export function prefsAfterUrlLaunch(savedPrefs) {
  const saved = savedPrefs && typeof savedPrefs === "object" ? savedPrefs : {};
  return {
    therapistName: cleanField(saved.therapistName),
    therapistRole: validRole(saved.therapistRole),
  };
}

export function launchThenSolo(savedPrefs, urlParams) {
  return {
    during: resolveTherapistInfo(urlParams, savedPrefs),
    next: resolveTherapistInfo(null, prefsAfterUrlLaunch(savedPrefs)),
  };
}

/** 互換のため残す。URL由来では氏名も職種も端末へ書かない。 */
export function therapistPersistFlags() {
  return { name: false, role: false };
}

/**
 * 既存報告書の空欄だけを URL の担当者で埋める。入っている氏名は残す。
 * 職種が空で、URLが氏名だけで職種を持たないときは空欄のままにする。
 * 保存済みの職種では埋めない。
 */
export function applyTherapistToReport(report, urlParams) {
  if (!report || typeof report !== "object") return false;
  const url = urlParams && typeof urlParams === "object" ? urlParams : {};
  const urlName = cleanField(url.therapistName);
  const urlRole = validRole(url.therapistRole);
  let changed = false;
  if (urlName && !cleanField(report.therapistName)) {
    report.therapistName = urlName;
    changed = true;
  }
  if (!validRole(report.therapistRole)) {
    if (urlRole) {
      report.therapistRole = urlRole;
      changed = true;
    } else if (urlName && report.therapistRole !== "") {
      report.therapistRole = "";
      changed = true;
    }
  }
  return changed;
}

/** ログに出してよい範囲。氏名・疾患名などの値は含めない。 */
export function redactLaunchQuery(query) {
  if (!query || typeof query !== "object") return "";
  const keys = PATIENT_KEYS.filter((key) => cleanField(query[key]));
  if (cleanField(query.autoPrint)) keys.push("autoPrint");
  return keys.length ? `launch:${keys.join(",")}` : "";
}
