"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.join(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function load(relativePath) {
  return import(pathToFileURL(path.join(root, relativePath)).href);
}

const CURRENT_TAGS = [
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

const LEGACY_TAGS = ["寝室・居室", "浴室・脱衣所"];

const RAW = "data:image/jpeg;base64,raw";
const CROPPED = "data:image/jpeg;base64,cropped";
const MARKED = "data:image/jpeg;base64,marked";
const SUB = "data:image/jpeg;base64,sub";

test("現行11種と旧場所タグの定型文を返す", async () => {
  const { LOCATION_TAGS, LEGACY_LOCATION_TAGS, phrasesFor } = await load("js/templates.js");
  assert.deepEqual(LOCATION_TAGS, CURRENT_TAGS);
  assert.deepEqual(LEGACY_LOCATION_TAGS, LEGACY_TAGS);
  for (const tag of [...CURRENT_TAGS, ...LEGACY_TAGS]) {
    const phrases = phrasesFor(tag);
    assert.ok(Array.isArray(phrases), tag);
    assert.ok(phrases.length >= 5, tag);
    for (const phrase of phrases) assert.equal(typeof phrase, "string");
  }
  assert.deepEqual(phrasesFor("不明な場所"), []);
  assert.deepEqual(phrasesFor(""), []);
});

test("実測メモは入力済みの項目だけを繋ぐ", async () => {
  const { emptyMeasurements, measurementMemo } = await load("js/templates.js");
  const filled = emptyMeasurements();
  filled.entrance = { step: "18", doorType: "引き戸", width: "80", handrail: "なし" };
  filled.corridor = { width: "85", threshold: "2", flooring: "畳" };
  filled.bedroom = { bedding: "ベッド", height: "42", nightRoute: "廊下経由でトイレへ移動" };
  filled.toilet = { opening: "65", type: "洋式", seatHeight: "40", transfer: "なし" };
  filled.bath = { dressingStep: "3", entranceStep: "12", tubHeight: "45", welfare: "" };

  const entrance = "【実測・現状】上がり框段差：18cm／ドア：引き戸／有効幅：80cm／手すり：なし";
  assert.equal(measurementMemo("玄関・アプローチ", filled), entrance);
  assert.equal(measurementMemo("屋外", filled), entrance);
  assert.equal(measurementMemo("廊下・動線", filled), "【実測・現状】廊下幅：85cm／敷居段差：2cm／床材：畳");
  assert.equal(measurementMemo("階段・その他", filled), "【実測・現状】廊下幅：85cm／敷居段差：2cm／床材：畳");
  assert.equal(measurementMemo("居室", filled), "【実測・現状】敷居段差：2cm／床材：畳");
  assert.equal(
    measurementMemo("寝室", filled),
    "【実測・現状】寝具：ベッド（高さ42cm）／夜間動線：廊下経由でトイレへ移動",
  );
  assert.equal(measurementMemo("トイレ", filled), "【実測・現状】開口幅：65cm／便器：洋式（便座高40cm）／手すり：なし");
  assert.equal(measurementMemo("浴室", filled), "【実測・現状】脱衣所段差：3cm／浴室入口段差：12cm／浴槽またぎ高さ：45cm");
  assert.equal(measurementMemo("脱衣所", filled), measurementMemo("浴室", filled));
  assert.equal(measurementMemo("洗面所", filled), measurementMemo("浴室", filled));
  assert.equal(measurementMemo("浴室・脱衣所", filled), measurementMemo("浴室", filled));
  assert.equal(
    measurementMemo("寝室・居室", filled),
    "【実測・現状】寝具：ベッド（高さ42cm）／夜間動線：廊下経由でトイレへ移動／敷居段差：2cm／床材：畳",
  );
  assert.equal(measurementMemo("台所", filled), "");
  assert.equal(measurementMemo("不明", filled), "");

  const partial = emptyMeasurements();
  partial.entrance.step = "18";
  partial.entrance.width = "80";
  assert.equal(measurementMemo("玄関・アプローチ", partial), "【実測・現状】上がり框段差：18cm／有効幅：80cm");
  assert.equal(measurementMemo("玄関・アプローチ", emptyMeasurements()), "");
  assert.equal(measurementMemo("トイレ", null), "");
});

test("旧い1枚の写真と、トリミング済みの2枚写真をどちらも残す", async () => {
  const { normalizePhoto } = await load("js/photo-model.js");
  const legacy = normalizePhoto({
    id: "old-1",
    locationTag: "寝室・居室",
    comment: "旧カード",
    originalImage: RAW,
    annotatedImage: MARKED,
    annotations: [{ tool: "arrow", color: "#2563eb", width: 8, x1: 1, y1: 2, x2: 30, y2: 40 }],
  });
  assert.equal(legacy.id, "old-1");
  assert.equal(legacy.locationTag, "寝室・居室");
  assert.equal(legacy.comment, "旧カード");
  assert.equal(legacy.sub, null);
  assert.equal(legacy.main.rawImage, RAW);
  assert.equal(legacy.main.originalImage, RAW);
  assert.equal(legacy.main.annotatedImage, MARKED);
  assert.equal(legacy.main.annotations.length, 1);
  assert.equal(legacy.main.crop, null);

  const paired = normalizePhoto({
    id: "new-1",
    locationTag: " トイレ ",
    comment: "並び",
    main: {
      rawImage: RAW,
      originalImage: CROPPED,
      annotatedImage: MARKED,
      annotations: [{ tool: "circle", color: "#e11d48", width: 16, x: 10, y: 12, rx: 20, ry: 18 }],
      crop: { ratio: "1:1", zoom: 2, sx: 10, sy: 20, sw: 100, sh: 100 },
    },
    sub: {
      rawImage: SUB,
      originalImage: SUB,
      annotations: [],
      crop: null,
    },
  });
  assert.equal(paired.locationTag, "トイレ");
  assert.equal(paired.main.rawImage, RAW);
  assert.equal(paired.main.originalImage, CROPPED);
  assert.equal(paired.main.annotatedImage, MARKED);
  assert.deepEqual(paired.main.crop, { ratio: "1:1", zoom: 2, sx: 10, sy: 20, sw: 100, sh: 100 });
  assert.equal(paired.main.annotations[0].tool, "circle");
  assert.equal(paired.sub.rawImage, SUB);
  assert.equal(paired.sub.originalImage, SUB);
  assert.deepEqual(paired.sub.annotations, []);

  assert.equal(normalizePhoto({ locationTag: "玄関・アプローチ", originalImage: "https://example.invalid/a.jpg" }), null);
  assert.equal(normalizePhoto({ main: { originalImage: RAW }, locationTag: "存在しない場所" }).locationTag, "");
  assert.equal(normalizePhoto({ originalImage: RAW, locationTag: "浴室・脱衣所" }).locationTag, "浴室・脱衣所");
});

test("印刷はタイトル右下の署名と2列の表、改ページ防止を持つ", () => {
  const html = read("index.html");
  const css = read("css/print.css");
  const app = read("js/app.js");
  const templates = read("js/templates.js");

  assert.match(html, /伊藤内科医院 リハビリテーション部/);
  assert.match(html, /css\/print\.css/);
  assert.match(html, /id="print-root"/);
  assert.match(templates, /name:\s*"伊藤内科医院"/);
  assert.match(templates, /department:\s*"リハビリテーション部"/);
  assert.match(app, /class:\s*"print-doc-head"/);
  assert.match(app, /class:\s*"print-sign"/);
  assert.match(app, /\$\{CLINIC\.name\} \$\{CLINIC\.department\}/);
  assert.match(app, /class:\s*"print-table print-info"/);
  assert.match(app, /function infoPair\(th1, td1, th2, td2\)/);

  assert.match(css, /\.print-doc-head\s*\{[^}]*align-items:\s*flex-end/s);
  assert.match(css, /\.print-sign\s*\{[^}]*text-align:\s*right/s);
  assert.match(css, /\.print-table\s*\{/);
  assert.match(css, /break-inside:\s*avoid/);
});

test("Electronの識別子と利用者ごとのインストール設定を維持する", () => {
  const pkg = JSON.parse(read("package.json"));
  const workflow = read(".github/workflows/build.yml");
  assert.equal(pkg.build.appId, "jp.itonaika.reha-home-visit");
  assert.equal(pkg.build.productName, "reha-home-visit");
  assert.ok(pkg.build.protocols.some((item) => item.schemes.includes("reha-home-visit")));
  assert.equal(pkg.build.nsis.perMachine, false);
  assert.equal(pkg.scripts.test, "node --test tests/app.test.js");
  assert.match(workflow, /npm install[\s\S]*npm test[\s\S]*electron-builder/);
  assert.match(read("preload.js"), /selectBackupFolder/);
  assert.match(read("preload.js"), /saveAutoBackup/);
  assert.match(read("main.js"), /select-backup-folder/);
  assert.match(read("main.js"), /save-auto-backup/);
  assert.match(read("main.js"), /reha-home-visit-backup-latest\.json/);
  assert.match(read("main.js"), /reha-home-visit-backup-/);
});
