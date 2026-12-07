/** 自動バックアップの待ち時間、保存先の決定、世代の整理。 */

export function createBackupController({ debounceMs, isAvailable, readExtraFolder, save, onStatus, onSaved }) {
  let timer = 0;
  let running = false;
  let again = false;
  const wait = Number(debounceMs) > 0 ? Number(debounceMs) : 3000;

  async function run() {
    if (typeof isAvailable === "function" && !isAvailable()) return { ok: false, reason: "unavailable" };
    if (running) {
      again = true;
      return { ok: false, reason: "running" };
    }
    running = true;
    if (typeof onStatus === "function") onStatus("saving", "バックアップ中…");
    try {
      const extra = typeof readExtraFolder === "function" ? readExtraFolder() : "";
      const result = await save(extra);
      if (!result || result.ok !== true) {
        const message = (result && result.message) || "バックアップ先に書き込めませんでした。";
        if (typeof onStatus === "function") onStatus("error", message);
        return { ok: false, message };
      }
      const at = result.at || new Date().toISOString();
      if (typeof onSaved === "function") onSaved(at, result);
      if (typeof onStatus === "function") onStatus("saved", "バックアップしました");
      return { ok: true, at };
    } catch {
      if (typeof onStatus === "function") onStatus("error", "バックアップ先に書き込めませんでした。");
      return { ok: false, message: "バックアップ先に書き込めませんでした。" };
    } finally {
      running = false;
      if (again) {
        again = false;
        schedule();
      }
    }
  }

  function schedule() {
    if (typeof isAvailable === "function" && !isAvailable()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      run();
    }, wait);
  }

  function cancel() {
    if (timer) clearTimeout(timer);
    timer = 0;
  }

  return { schedule, run, cancel };
}

/** 標準の退避先に、利用者の追加フォルダを重ねる。同じ場所は1回だけ。 */
export function resolveBackupDirs(standardDirs, extra) {
  const dirs = [];
  const push = (value) => {
    const text = String(value || "").trim();
    if (!text || dirs.includes(text)) return;
    dirs.push(text);
  };
  const source = Array.isArray(standardDirs) ? standardDirs : [];
  for (const dir of source) push(dir);
  push(extra);
  return dirs;
}

function parseDay(stamp) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(stamp || ""));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

const BACKUP_FILE_NAME = /^reha-home-visit-backup-(?:latest|\d{4}-\d{2}-\d{2})\.json$/;

/** ファイル名だけを許可する。フォルダ区切りや親参照は捨てる。 */
export function safeBackupFileName(fileName) {
  const name = String(fileName ?? "");
  if (!name || name !== name.trim()) return "";
  if (/[/\\]|\.\.|\0/.test(name)) return "";
  return BACKUP_FILE_NAME.test(name) ? name : "";
}

/** 初期状態の退避先は userData の中だけ。書類フォルダへは出さない。 */
export function installedBackupDirs(userDataDir, extraFolder) {
  const root = String(userDataDir || "").trim().replace(/[\\/]+$/, "");
  const standard = root ? [`${root}/auto-backups`] : [];
  return resolveBackupDirs(standard, extraFolder);
}

const BACKUP_ENVELOPE_FORMAT = "electron-safeStorage-v1";

/** 暗号化できるときだけ包む。できない環境では平文のまま返す。 */
export function sealBackupPayload(plainText, codec) {
  const plain = String(plainText ?? "");
  let available = false;
  try {
    available = Boolean(codec && typeof codec.available === "function" && codec.available());
  } catch {
    available = false;
  }
  if (!available || typeof codec.encrypt !== "function") return plain;
  try {
    const raw = codec.encrypt(plain);
    const payload = Buffer.from(raw).toString("base64");
    return JSON.stringify({ encrypted: true, format: BACKUP_ENVELOPE_FORMAT, payload });
  } catch {
    return plain;
  }
}

/** 暗号化エンベロープも、以前の平文JSONも、報告書の配列に戻す。 */
export function openBackupPayload(text, codec) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, message: "バックアップデータの形式を確認してください。" };
  }
  if (data && data.encrypted === true) {
    if (!codec || typeof codec.decrypt !== "function") {
      return { ok: false, message: "この端末では暗号化された控えを読めません。" };
    }
    try {
      const plain = codec.decrypt(Buffer.from(String(data.payload || ""), "base64"));
      const decoded = JSON.parse(typeof plain === "string" ? plain : Buffer.from(plain).toString("utf8"));
      if (!decoded || typeof decoded !== "object" || Array.isArray(decoded) || !Array.isArray(decoded.reports)) {
        return { ok: false, message: "バックアップデータの形式を確認してください。" };
      }
      return { ok: true, data: decoded };
    } catch {
      return { ok: false, message: "控えを復号できませんでした。" };
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.reports)) {
    return { ok: false, message: "バックアップデータの形式を確認してください。" };
  }
  return { ok: true, data };
}

/** 上書きはそのまま、複製は既存と重ならないIDを採る。 */
export function reportsForRestore(reports, existingIds, mode, createId) {
  const source = Array.isArray(reports) ? reports : [];
  if (mode !== "copy") return source.map((item) => ({ ...item }));
  const taken = new Set((existingIds || []).map((id) => String(id)));
  return source.map((item) => {
    let id = "";
    do {
      id = String(typeof createId === "function" ? createId() : "");
    } while (!id || taken.has(id));
    taken.add(id);
    return { ...item, id };
  });
}

export async function writeBackupDirectory(io, todayStamp, payload) {
  await io.mkdir();
  await io.writeAtomic("reha-home-visit-backup-latest.json", payload);
  await io.writeAtomic(`reha-home-visit-backup-${todayStamp}.json`, payload);
  const names = await io.readdir();
  for (const name of expiredBackupNames(names, todayStamp, 7)) {
    if (safeBackupFileName(name)) await io.remove(name);
  }
}

export async function listBackupFiles(io, codec) {
  let names = [];
  try {
    names = await io.readdir();
  } catch {
    return [];
  }
  const rows = [];
  for (const name of names) {
    if (!safeBackupFileName(name)) continue;
    const stat = await io.stat(name);
    let reportCount = null;
    try {
      const opened = openBackupPayload(await io.readFile(name), codec || io.codec);
      if (opened.ok) reportCount = opened.data.reports.length;
    } catch {
      reportCount = null;
    }
    rows.push({
      name,
      mtimeMs: Number(stat.mtimeMs) || 0,
      bytes: Number(stat.size) || 0,
      reportCount,
    });
  }
  rows.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
  return rows;
}

export async function readBackupFile(io, fileName, codec) {
  const name = safeBackupFileName(fileName);
  if (!name) return { ok: false, message: "バックアップファイルを特定できません。" };
  let text = "";
  try {
    text = await io.readFile(name);
  } catch {
    return { ok: false, message: "バックアップを読み込めませんでした。" };
  }
  return openBackupPayload(text, codec || io.codec);
}

/** 直近 keepDays 日より古い日次ファイル名。latest は対象にしない。 */
export function expiredBackupNames(names, todayStamp, keepDays = 7) {
  const today = parseDay(todayStamp);
  if (!today) return [];
  const keep = Number.isFinite(Number(keepDays)) ? Number(keepDays) : 7;
  const expired = [];
  for (const name of names || []) {
    const match = /^reha-home-visit-backup-(\d{4})-(\d{2})-(\d{2})\.json$/.exec(String(name));
    if (!match) continue;
    const file = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    const age = Math.round((today.getTime() - file.getTime()) / 86400000);
    if (age >= keep) expired.push(String(name));
  }
  return expired;
}
