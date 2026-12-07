/** IndexedDB。データベース名 RehaHomeVisitDB / ストア reports。 */

const DB_NAME = "RehaHomeVisitDB";
const DB_VERSION = 2;
const STORE = "reports";

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error("IndexedDBを利用できません"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const store = db.objectStoreNames.contains(STORE)
        ? request.transaction.objectStore(STORE)
        : db.createObjectStore(STORE, { keyPath: "id" });
      if (!store.indexNames.contains("patientId")) store.createIndex("patientId", "patientId", { unique: false });
      if (!store.indexNames.contains("updatedAt")) store.createIndex("updatedAt", "updatedAt", { unique: false });
      if (!store.indexNames.contains("patientIdHash")) store.createIndex("patientIdHash", "patientIdHash", { unique: false });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("データベースを開けません"));
    request.onblocked = () => reject(new Error("データベースが他のタブで使用中です"));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function withStore(mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const store = tx.objectStore(STORE);
        let result;
        try {
          result = fn(store, tx);
        } catch (error) {
          reject(error);
          return;
        }
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error || new Error("保存処理に失敗しました"));
        tx.onabort = () => reject(tx.error || new Error("保存処理が中断されました"));
      }),
  );
}

function activeApi() {
  if (typeof window === "undefined" || !window.electronAPI) return null;
  return window.electronAPI;
}

async function encryptWithApi(plain) {
  const api = activeApi();
  if (!api || typeof api.encryptSensitiveData !== "function") return { available: false };
  return api.encryptSensitiveData(plain);
}

async function decryptWithApi(envelope) {
  const api = activeApi();
  if (!api || typeof api.decryptSensitiveData !== "function") {
    return { ok: false, message: "この端末では暗号化された報告書を読めません。" };
  }
  return api.decryptSensitiveData(envelope);
}

export async function patientIdHash(patientId) {
  const bytes = new TextEncoder().encode(String(patientId ?? ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

/** ハッシュ済みレコードは patientIdHash、旧レコードは平文の patientId で一致させる。 */
export async function reportsMatchingPatientId(rows, patientId) {
  const hash = await patientIdHash(patientId);
  const seen = new Set();
  const matched = [];
  for (const row of rows || []) {
    if (!row || seen.has(row.id)) continue;
    const byHash = typeof row.patientIdHash === "string" && row.patientIdHash.length > 0 && row.patientIdHash === hash;
    const byPlain = !byHash && row.patientId === patientId;
    if (!byHash && !byPlain) continue;
    seen.add(row.id);
    matched.push(row);
  }
  return matched;
}

/** 暗号化できるときだけ本体を封筒にする。検索用の患者IDはハッシュだけを残す。 */
export async function protectReport(report, encrypt = encryptWithApi) {
  if (!report || typeof report !== "object" || Array.isArray(report)) return report;
  if (report.encrypted === true && report.payload && !("patientName" in report)) return report;
  if (typeof encrypt !== "function") return report;
  const result = await encrypt(JSON.stringify(report));
  if (!result || result.available === false) return report;
  if (result.ok === false || !result.envelope || !result.envelope.payload) {
    throw new Error((result && result.message) || "報告書を暗号化できませんでした。");
  }
  return {
    id: report.id,
    patientIdHash: await patientIdHash(report.patientId == null ? "" : String(report.patientId)),
    updatedAt: report.updatedAt,
    encrypted: true,
    format: result.envelope.format || "electron-safeStorage-v1",
    payload: result.envelope.payload,
  };
}

/** 封筒なら復号し、以前の平文レコードはそのまま返す。 */
export async function revealReport(row, decrypt = decryptWithApi) {
  if (!row || typeof row !== "object" || row.encrypted !== true) return row;
  if (typeof decrypt !== "function") throw new Error("この端末では暗号化された報告書を読めません。");
  const result = await decrypt({ encrypted: true, format: row.format, payload: row.payload });
  if (!result || result.ok === false || typeof result.text !== "string") {
    throw new Error((result && result.message) || "報告書を復号できませんでした。");
  }
  const data = JSON.parse(result.text);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("報告書を復号できませんでした。");
  return data;
}

export async function putReport(report) {
  const stored = await protectReport(report);
  return withStore("readwrite", (store) => {
    store.put(stored);
  });
}

export async function putReports(reports) {
  const stored = [];
  for (const report of reports) stored.push(await protectReport(report));
  return withStore("readwrite", (store) => {
    for (const report of stored) store.put(report);
  });
}

export function getReport(id) {
  return openDB()
    .then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, "readonly");
          const request = tx.objectStore(STORE).get(id);
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => reject(request.error || new Error("読み込みに失敗しました"));
        }),
    )
    .then((row) => revealReport(row));
}

/** updatedAt インデックスを新しい順にたどる。 */
export function getAllReports() {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const request = tx.objectStore(STORE).index("updatedAt").openCursor(null, "prev");
        const rows = [];
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor) {
            rows.push(cursor.value);
            cursor.continue();
          } else {
            resolve(rows);
          }
        };
        request.onerror = () => reject(request.error || new Error("一覧の取得に失敗しました"));
      }),
  ).then(async (rows) => {
    const opened = [];
    for (const row of rows) opened.push(await revealReport(row));
    return opened;
  });
}

function readIndex(indexName, key) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const index = tx.objectStore(STORE).indexNames.contains(indexName) ? tx.objectStore(STORE).index(indexName) : null;
        if (!index) {
          resolve([]);
          return;
        }
        const request = index.getAll(key);
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error("検索に失敗しました"));
      }),
  );
}

/** 新しいハッシュ索引と、以前の平文 patientId 索引の両方から取る。 */
export function getReportsByPatientId(patientId) {
  const key = String(patientId ?? "");
  return Promise.all([readIndex("patientId", key), patientIdHash(key).then((hash) => readIndex("patientIdHash", hash))]).then(
    async ([legacy, hashed]) => {
      const rows = await reportsMatchingPatientId([...(legacy || []), ...(hashed || [])], key);
      const opened = [];
      for (const row of rows) opened.push(await revealReport(row));
      return opened;
    },
  );
}

export function deleteReport(id) {
  return withStore("readwrite", (store) => {
    store.delete(id);
  });
}
