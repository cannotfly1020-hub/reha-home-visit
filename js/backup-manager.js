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
