/** 未起動時に同じ起動データが2経路で届いても、開く処理は1回にする。 */

const LAUNCH_SIGNATURE_KEYS = [
  "patientId",
  "patientName",
  "patientKana",
  "diseaseName",
  "careType",
  "admissionDate",
  "therapistName",
  "therapistRole",
];

export function launchSignature(query) {
  const body = JSON.stringify(LAUNCH_SIGNATURE_KEYS.map((key) => (query && query[key]) || ""));
  const autoPrint = query && query.autoPrint ? String(query.autoPrint) : "";
  return `${body}|${autoPrint}`;
}

export function skipDuplicateInitialLaunch(initial, queued) {
  const seen = initial ? launchSignature(initial) : "";
  const list = Array.isArray(queued) ? queued : [];
  if (!seen) return list.slice();
  return list.filter((item) => launchSignature(item) !== seen);
}
