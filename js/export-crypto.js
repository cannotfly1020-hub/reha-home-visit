/** 手動JSONのパスワード暗号化。空パスワードは平文のまま返す。 */

export const EXPORT_CIPHER_FORMAT = "aes-gcm-pbkdf2-v1";
const ITERATIONS = 120000;

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function bytesFromBase64(value) {
  const binary = atob(String(value || ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function isEncryptedExport(data) {
  return Boolean(data && data.encrypted === true && data.format === EXPORT_CIPHER_FORMAT && typeof data.payload === "string");
}

export async function sealExportPayload(data, password) {
  const pass = String(password ?? "");
  if (!pass) return data;
  const subtle = globalThis.crypto.subtle;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const cipher = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data))));
  return {
    encrypted: true,
    format: EXPORT_CIPHER_FORMAT,
    kdf: "PBKDF2-SHA-256",
    iterations: ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    payload: bytesToBase64(cipher),
  };
}

export async function openExportPayload(data, password) {
  if (!isEncryptedExport(data)) return { ok: true, data };
  const pass = String(password ?? "");
  if (!pass) return { ok: false, message: "パスワードを入力してください。" };
  try {
    const subtle = globalThis.crypto.subtle;
    const salt = bytesFromBase64(data.salt);
    const iv = bytesFromBase64(data.iv);
    const material = await subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
    const key = await subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: Number(data.iterations) || ITERATIONS, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );
    const plain = await subtle.decrypt({ name: "AES-GCM", iv }, key, bytesFromBase64(data.payload));
    const decoded = JSON.parse(new TextDecoder().decode(plain));
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
      return { ok: false, message: "バックアップデータの形式を確認してください。" };
    }
    return { ok: true, data: decoded };
  } catch {
    return { ok: false, message: "パスワードが違うか、ファイルを復号できませんでした。" };
  }
}
