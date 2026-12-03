/** IndexedDB。データベース名 RehaHomeVisitDB / ストア reports。 */

const DB_NAME = "RehaHomeVisitDB";
const DB_VERSION = 1;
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
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("patientId", "patientId", { unique: false });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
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

export function putReport(report) {
  return withStore("readwrite", (store) => {
    store.put(report);
  });
}

export function putReports(reports) {
  return withStore("readwrite", (store) => {
    for (const report of reports) store.put(report);
  });
}

export function getReport(id) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const request = tx.objectStore(STORE).get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error("読み込みに失敗しました"));
      }),
  );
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
  );
}

/** patientId インデックスで同一患者の報告書を取る。 */
export function getReportsByPatientId(patientId) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const request = tx.objectStore(STORE).index("patientId").getAll(patientId);
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error("検索に失敗しました"));
      }),
  );
}

export function deleteReport(id) {
  return withStore("readwrite", (store) => {
    store.delete(id);
  });
}
