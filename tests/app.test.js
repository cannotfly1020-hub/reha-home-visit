"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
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

function fakeElement() {
  return {
    attrs: {},
    className: "",
    children: [],
    dataset: {},
    disabled: false,
    selected: false,
    value: "",
    setAttribute(key, value) {
      this.attrs[key] = value;
    },
    append(...items) {
      for (const item of items.flat()) {
        if (item != null && item !== false) this.children.push(item);
      }
    },
    replaceChildren(...items) {
      this.children = [];
      this.append(...items);
    },
    addEventListener() {},
  };
}

function h(tag, attrs = {}, children = []) {
  const node = fakeElement();
  node.tag = tag;
  node.className = attrs.class || "";
  node.attrs = { ...attrs };
  node.append(...(Array.isArray(children) ? children : [children]));
  return node;
}

function collect(node, acc = []) {
  if (node == null || node === false) return acc;
  if (typeof node !== "object") {
    acc.push(String(node));
    return acc;
  }
  acc.push(node);
  for (const child of node.children || []) collect(child, acc);
  return acc;
}

test("印刷はタイトル右下の署名と2列の表、改ページ防止を持つ", async () => {
  const { mountReport, signedTherapistLine } = await load("js/print-dom-builder.js");
  const html = read("index.html");
  const css = read("css/print.css");
  const blocks = mountReport(
    {
      patientName: "山田 太郎",
      therapistRole: "理学療法士",
      therapistName: "佐藤 花子",
      surveyDate: "2026-12-07",
      patientId: "P001",
      patientKana: "",
      diseaseName: "",
      careLevel: "",
      careLevelNote: "",
      admissionDate: "",
      participants: [],
      participantNote: "",
      photos: [],
      measurements: {},
      survey: {},
      housingProposal: "手すり",
      rehabFindings: "見守り",
    },
    h,
    (iso) => iso,
  );
  const nodes = blocks.flatMap((block) => collect(block));
  assert.ok(nodes.some((node) => node.className === "print-doc-head"));
  assert.ok(nodes.some((node) => node.className === "print-sign"));
  assert.ok(nodes.some((node) => node.className === "print-table print-info"));
  assert.equal(signedTherapistLine("理学療法士", "佐藤 花子"), "理学療法士　佐藤 花子");
  assert.match(nodes.map((node) => (typeof node === "string" ? node : "")).join(""), /伊藤内科医院 リハビリテーション部/);

  assert.match(html, /css\/print\.css/);
  assert.match(html, /id="print-root"/);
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
  assert.ok(pkg.build.files.includes("js/**/*"));
  assert.match(workflow, /npm install[\s\S]*npm test[\s\S]*electron-builder/);
  assert.match(read("preload.js"), /selectBackupFolder/);
  assert.match(read("preload.js"), /saveAutoBackup/);
  assert.match(read("main.js"), /select-backup-folder/);
  assert.match(read("main.js"), /save-auto-backup/);
  assert.match(read("main.js"), /list-auto-backups/);
  assert.match(read("preload.js"), /listAutoBackups/);
});

test("同じ患者の既存報告書を優先し、PDF名は患者ごとに1つ", async () => {
  const { fillBlankIdentity, ledgerPdfFilename, matchPatientReports } = await load("js/report-link.js");
  const older = { id: "old", patientId: "P-1", patientName: "山田 太郎", updatedAt: 10, diseaseName: "既存の疾患" };
  const newer = { id: "new", patientId: "P-1", patientName: "山田 太郎", updatedAt: 20, diseaseName: "" };
  const other = { id: "other", patientId: "P-2", patientName: "佐藤", updatedAt: 99 };
  assert.equal(matchPatientReports([older, newer, other], { patientId: "P-1", patientName: "別人" }).id, "new");
  assert.equal(matchPatientReports([older, other], { patientId: "", patientName: "佐藤" }).id, "other");
  assert.equal(matchPatientReports([older], { patientId: "P-9", patientName: "山田 太郎" }), null);
  assert.equal(matchPatientReports([{ patientId: " P-1 ", updatedAt: 1 }], { patientId: "P-1" }).patientId, " P-1 ");

  const filled = { patientId: "P-1", patientName: "山田 太郎", patientKana: "", diseaseName: "既存の疾患", careLevel: "", careLevelNote: "", admissionDate: "", therapistName: "担当", therapistRole: "理学療法士" };
  assert.equal(
    fillBlankIdentity(filled, {
      patientId: "P-1",
      patientName: "上書きしない",
      patientKana: "ヤマダ",
      diseaseName: "新しい疾患",
      careType: "要介護2",
      admissionDate: "2026-09-01",
      therapistName: "別人",
    }),
    true,
  );
  assert.equal(filled.patientName, "山田 太郎");
  assert.equal(filled.diseaseName, "既存の疾患");
  assert.equal(filled.patientKana, "ヤマダ");
  assert.equal(filled.careLevel, "要介護2");
  assert.equal(filled.admissionDate, "2026-09-01");
  assert.equal(filled.therapistName, "担当");
  assert.equal(fillBlankIdentity(filled, { patientName: "上書きしない", careType: "要介護3" }), false);

  assert.equal(ledgerPdfFilename("P/1:2", "山田*太郎"), "P12_山田太郎様_家屋調査報告書.pdf");
  assert.equal(ledgerPdfFilename("", "佐藤", "20261207"), "佐藤様_家屋調査報告書_20261207.pdf");
  assert.equal(ledgerPdfFilename("", "", "20261207"), "家屋調査報告書_20261207.pdf");

  const html = read("index.html");
  const main = read("main.js");
  assert.match(html, /この患者情報で別データとして新規作成/);
  assert.match(html, /📄 PDF保存/);
  assert.match(html, /🖨️ 印刷/);
  assert.match(read("js/print-dom-builder.js"), /保存し、PDFを出力しました（リハ管理アプリの患者台帳からも開けます）/);
  assert.match(read("js/report-actions.js"), /matchPatientReports/);
  assert.match(main, /printToPDF/);
  assert.match(main, /RehaHomeVisitReports/);
  assert.match(main, /mkdirSync\(dir,\s*\{\s*recursive:\s*true\s*\}\)/);
  assert.match(read("preload.js"), /saveLedgerPdf/);
});

function functionFromMain(name) {
  const source = read("main.js");
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  let depth = 0;
  let started = false;
  for (let index = source.indexOf("{", start); index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") {
      depth += 1;
      started = true;
    } else if (char === "}") {
      depth -= 1;
      if (started && depth === 0) {
        const body = source.slice(start, index + 1);
        return new Function(`${body}\nreturn ${name};`)();
      }
    }
  }
  throw new Error(`${name} を切り出せません`);
}

test("PDF保存ダイアログと印刷用CSS", async () => {
  const syncPdfFilename = functionFromMain("syncPdfFilename");
  assert.equal(syncPdfFilename("", "山田/太郎", "20261207"), "山田太郎様_家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename("", '山田*"太郎', "20261207"), "山田太郎様_家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename("", `山\x01田.`, "20261207"), "山田様_家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename("", "山田太郎. ", "20261207"), "山田太郎様_家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename("", "...", "20261207"), "家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename("", "   ", "20261207"), "家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename("", "", "20261207"), "家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename(" P001 ", "田中 太郎", "20261207"), "P001_田中太郎様_家屋調査報告書.pdf");
  assert.equal(syncPdfFilename("P/001", "田中　太郎", "20261207"), "P001_田中太郎様_家屋調査報告書.pdf");
  assert.equal(syncPdfFilename("", "田中 太郎", "20261207"), "田中太郎様_家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename("", "   ", "20261207"), "家屋調査報告書_20261207.pdf");
  assert.equal(syncPdfFilename(`P\x01001`, "田中.", "20261207"), "P001_田中様_家屋調査報告書.pdf");
  assert.equal(syncPdfFilename("P001", "", "20261207"), "P001_家屋調査報告書.pdf");

  const css = read("css/print.css");
  const printMedia = css.slice(css.indexOf("@media print"));
  assert.match(css, /@page\s*\{[^}]*size:\s*A4 portrait;/s);
  assert.match(css, /@page\s*\{[^}]*margin:\s*10mm 12mm;/s);
  assert.match(printMedia, /\.print-host[\s\S]*display:\s*block !important/);
  assert.match(printMedia, /\.print-host[\s\S]*visibility:\s*visible !important/);
  assert.doesNotMatch(printMedia, /\.print-host[^{]*\{[^}]*display:\s*none/);
  assert.match(css, /body\.is-pdf-capture \.print-host/);

  const printer = read("js/print-dom-builder.js");
  const main = read("main.js");
  const preload = read("preload.js");
  const html = read("index.html");
  assert.match(printer, /img\.complete/);
  assert.match(printer, /\.decode\(/);
  assert.match(printer, /savePdf\(\{/);
  assert.match(printer, /syncFolderPath/);
  assert.match(printer, /PDFを保存しました/);
  assert.match(printer, /印刷ダイアログで『PDFに保存』を選択してください/);
  assert.match(html, /data-app="save-pdf"/);
  assert.match(html, /data-app="print"/);
  assert.match(preload, /savePdf\(payload\)/);
  assert.match(preload, /selectSyncPdfFolder/);
  assert.match(preload, /openSyncPdfFolder/);
  assert.match(html, /連携PDFフォルダを変更/);
  assert.match(html, /初期フォルダに戻す/);
  assert.match(html, /フォルダを開く/);
  assert.match(main, /RehaHomeVisitReports/);
  assert.doesNotMatch(main, /家屋調査報告書PDF/);
  assert.match(main, /mkdirSync\(dir,\s*\{\s*recursive:\s*true\s*\}\)/);
  assert.match(preload, /invoke\("save-pdf"/);
  assert.match(main, /ipcMain\.handle\("save-pdf"/);
  assert.match(main, /showSaveDialog/);
  assert.match(main, /title:\s*"別の場所にも名前を付けて保存（キャンセルで連携保存のみ完了）"/);
  assert.match(main, /syncOnly:\s*true/);
  assert.match(read("js/print-dom-builder.js"), /業務管理連携フォルダへPDFを保存しました/);
  const savePdf = main.slice(main.indexOf('ipcMain.handle("save-pdf"'), main.indexOf('ipcMain.handle("save-ledger-pdf"'));
  assert.doesNotMatch(main, /import\(\s*["']\.\/js\/report-link\.js["']\s*\)/);
  assert.match(savePdf, /preferCSSPageSize:\s*false/);
  assert.match(savePdf, /printBackground:\s*true/);
  assert.match(savePdf, /pageSize:\s*"A4"/);
  assert.match(savePdf, /landscape:\s*false/);
  assert.match(savePdf, /top:\s*0\.39/);
  assert.match(savePdf, /left:\s*0\.47/);
  assert.match(read("js/print-dom-builder.js"), /PDFを保存できませんでした（\$\{detail\}）/);
  assert.match(main, /canceled:\s*true/);
  assert.match(main, /success:\s*true,\s*filePath/);
});

test("現場調査票は入力済みを印字し、空欄は測定ボックスのまま残す", async () => {
  const { buildFieldSheetHtml } = await load("js/field-sheet-print.js");
  const { emptyMeasurements } = await load("js/templates.js");
  const measurements = emptyMeasurements();
  measurements.entrance.step = "18";
  measurements.entrance.doorType = "引き戸";
  measurements.entrance.width = "";
  const html = buildFieldSheetHtml({
    surveyDate: "2026-12-07",
    patientId: "P001",
    patientName: "田中 太郎",
    patientKana: "タナカ タロウ",
    diseaseName: "右大腿骨頸部骨折",
    careLevel: "要介護2",
    careLevelNote: "",
    admissionDate: "2026-09-01",
    therapistRole: "理学療法士",
    therapistName: "佐藤 花子",
    participants: ["本人"],
    participantNote: "",
    measurements,
    housingProposal: "縦手すり",
    rehabFindings: "",
  });
  assert.match(html, /訪問調査表/);
  assert.match(html, /伊藤内科医院 リハビリテーション部/);
  assert.match(html, /田中 太郎 様/);
  assert.match(html, /ID P001/);
  assert.match(html, /2026年12月07日/);
  assert.match(html, /<span class="fs-chip is-checked">要介護2<\/span>/);
  assert.match(html, /右大腿骨頸部骨折/);
  assert.match(html, /上り口の段差（[\s\S]*<span class="fs-box is-filled">18<\/span>/);
  assert.match(html, /有効幅 <span class="fs-box"><\/span><span class="fs-unit">cm<\/span>/);
  assert.match(html, /<span class="fs-chip is-checked">引き戸<\/span>/);
  assert.match(html, /<span class="fs-chip">内開き<\/span>/);
  assert.match(html, /1） 道路〜玄関/);
  assert.match(html, /9） 台所/);
  assert.match(html, /調理台：高さ <span class="fs-box"><\/span>/);
  assert.match(html, /洗面までの高さ <span class="fs-box"><\/span>/);
  assert.match(html, /class="fs-split"/);
  assert.match(html, /主介護者/);
  assert.match(html, /他介護者/);
  assert.match(html, />1\.常に在宅<\/span>/);
  assert.match(html, />2\.必要時<\/span>/);
  assert.match(html, />3\.不在<\/span>/);
  assert.doesNotMatch(html, /常に在宅している|必要に応じている/);
  assert.match(html, /EV（/);
  assert.match(html, /移動方法/);
  assert.match(html, /屋内/);
  assert.match(html, /屋外/);
  assert.match(html, /上り口の段差（<span class="fs-chip">無<\/span>/);
  assert.match(html, /持ち家/);
  assert.match(html, /住宅改修の有無/);
  assert.match(html, /生活するうえで特に問題となるような場所/);
  assert.match(html, /本人・家族の希望/);
  assert.match(html, /訪問者サイン<span class="fs-write is-wide"><\/span>/);
  assert.doesNotMatch(html, /佐藤 花子|理学療法士/);
  assert.match(html, /class="fs-clinic">伊藤内科医院 リハビリテーション部/);
  assert.match(html, /border-radius: 3px|fs-box/);

  const blank = buildFieldSheetHtml({});
  assert.match(blank, /令和<span class="fs-write"><\/span>年<span class="fs-write"><\/span>月<span class="fs-write"><\/span>日/);
  assert.match(blank, /疾患名<\/span><span class="fs-write is-wide"><\/span>/);
  assert.match(blank, /氏名<\/span><span class="fs-write is-wide"><\/span>/);
  assert.match(blank, /訪問者サイン<span class="fs-write is-wide"><\/span>/);
  assert.doesNotMatch(blank, /is-checked/);

  const app = read("js/app.js");
  const actions = read("js/report-actions.js");
  const main = read("main.js");
  const htmlFile = read("index.html");
  const css = read("css/print.css");
  assert.match(htmlFile, /id="btn-print-field-sheet"/);
  assert.match(htmlFile, /現場持ち出し用の手書き調査票（A4縦1枚）を印刷/);
  assert.match(actions, /autoPrint === "fieldSheet"/);
  assert.match(actions, /duplicate && !printSheet/);
  assert.match(read("js/print-dom-builder.js"), /preparePrintSurface\(\)/);
  assert.match(app, /history\.replaceState/);
  const { parseProtocolUrl } = await load("js/launch-params.js");
  assert.equal(parseProtocolUrl("reha-home-visit://open?patientId=P001&autoPrint=fieldSheet").autoPrint, "fieldSheet");
  assert.match(main, /現場調査票/);
  assert.match(css, /@page fieldsheet\s*\{[^}]*margin:\s*5mm;/s);
  assert.match(css, /min-width:\s*16mm/);
  assert.match(css, /height:\s*6\.4mm/);
  assert.match(css, /\.fs-chip\.is-checked/);
  assert.match(css, /print-color-adjust:\s*exact/);
  assert.match(css, /\.fs-split\s*\{[^}]*flex-direction:\s*column/s);
  assert.match(css, /\.fs-row\s*\{[^}]*grid-template-columns:\s*80% 20%/s);
  assert.match(css, /\.fs-signline\s*\{[^}]*justify-content:\s*space-between/s);
  assert.match(css, /\.print-root \.field-sheet h2/);
  assert.match(css, /height:\s*285mm/);
  assert.match(css, /font-size:\s*9\.5pt/);
  assert.match(css, /font-size:\s*14pt/);
  assert.match(css, /font-size:\s*11\.5pt/);
  assert.match(css, /color:\s*#000000/);
  const fieldCss = css.slice(css.indexOf("@page fieldsheet"), css.indexOf("body.is-pdf-capture"));
  assert.doesNotMatch(fieldCss, /font-size:\s*[0-8](\.[0-9]+)?pt/);
  assert.doesNotMatch(fieldCss, /color:\s*#(475569|64748b|1e293b)/);
  assert.match(css, /overflow:\s*hidden/);
  assert.doesNotMatch(css, /\.print-host[^{]*\{[^}]*display:\s*none/);
});

test("現場調査票の印刷中は250ms後も報告書で上書きされず、完了後に戻る", async () => {
  const { createFieldSheetController, withFieldSheetPrint, PREVIEW_REFRESH_MS } = await load("js/field-sheet-session.js");
  let printing = false;
  let timer = 0;
  let root = "";
  const state = {
    get printing() {
      return printing;
    },
    set printing(value) {
      printing = value;
    },
    get timer() {
      return timer;
    },
    set timer(value) {
      timer = value;
    },
  };
  const session = createFieldSheetController({
    isPrinting: () => printing,
    setPrinting(value) {
      printing = value;
    },
    getTimer: () => timer,
    setTimer(value) {
      timer = value;
    },
    hasReport: () => true,
    renderPrint() {
      if (printing) return;
      root = "家屋調査報告書";
    },
    runPrint: () => Promise.resolve(),
  });
  function renderPrint() {
    if (printing) return;
    root = "家屋調査報告書";
  }
  function schedulePreviewRefresh() {
    if (printing) return;
    session.schedulePreviewRefresh();
  }
  renderPrint();
  schedulePreviewRefresh();
  const job = withFieldSheetPrint(
    state,
    async () => {
      root = "現場調査票";
      schedulePreviewRefresh();
      await new Promise((resolve) => setTimeout(resolve, PREVIEW_REFRESH_MS + 40));
    },
    renderPrint,
  );
  await new Promise((resolve) => setTimeout(resolve, PREVIEW_REFRESH_MS + 20));
  assert.equal(root, "現場調査票");
  await job;
  assert.equal(root, "家屋調査報告書");
  assert.equal(printing, false);

  const app = read("js/app.js");
  assert.equal((app.match(/if \(isPrintingFieldSheet\) return;/g) || []).length, 2);
  assert.match(app, /withFieldSheetPrint\(fieldSheetState, executeFieldSheetPrint, renderPrint\)/);
});

test("コールドスタートの初期データは2経路でも現場調査票の印刷は1回", async () => {
  const claimLaunchPayload = functionFromMain("claimLaunchPayload");
  const { skipDuplicateInitialLaunch } = await load("js/launch-once.js");
  const payload = { patientId: "P001", autoPrint: "fieldSheet" };

  function opensFor(order) {
    const box = { queue: [{ ...payload }] };
    let opens = 0;
    const open = (data) => {
      if (data && data.autoPrint === "fieldSheet") opens += 1;
    };
    const pending = [];
    const take = (intoPending) => {
      const data = claimLaunchPayload(box);
      if (!data) return null;
      if (intoPending) pending.push(data);
      else open(data);
      return data;
    };
    let initial = null;
    if (order === "event-first") {
      take(true);
      initial = take(false);
    } else {
      initial = take(false);
      take(true);
    }
    for (const item of skipDuplicateInitialLaunch(initial, pending)) open(item);
    return opens;
  }

  assert.equal(opensFor("event-first"), 1);
  assert.equal(opensFor("initial-first"), 1);

  const again = { patientId: "P001", autoPrint: "fieldSheet" };
  const later = skipDuplicateInitialLaunch(null, [again, { ...again, patientId: "P002" }]);
  assert.equal(later.length, 2);

  const main = read("main.js");
  const app = read("js/app.js");
  assert.match(main, /did-finish-load[\s\S]*takeLaunchPayload\(\)/);
  assert.match(main, /get-initial-patient-data", \(\) => takeLaunchPayload\(\)/);
  assert.match(main, /if \(!pageReady\)/);
  assert.match(read("js/report-actions.js"), /skipDuplicateInitialLaunch\(query, queued\)/);
});

test("起動引数の引用符・大文字・分割と、職種の別名を患者情報として受け取る", async () => {
  const { parseArgv, normalizeTherapistRole, resolveTherapistInfo } = await load("js/launch-params.js");
  const quoted = parseArgv(['"reha-home-visit://open?patientId=P1&patientName=%E5%B1%B1%E7%94%B0"']);
  assert.equal(quoted.patientId, "P1");
  assert.equal(quoted.patientName, "山田");
  assert.equal(parseArgv(["REHA-HOME-VISIT://open?patientId=P2"]).patientId, "P2");
  assert.equal(parseArgv(["reha-home-visit:/open?patientId=P3"]).patientId, "P3");
  const split = parseArgv(["reha-home-visit://open?patientId=P4", "&patientName=%E5%B1%B1%E7%94%B0%20%E5%A4%AA%E9%83%8E"]);
  assert.equal(split.patientId, "P4");
  assert.equal(split.patientName, "山田 太郎");
  const spaced = parseArgv(["reha-home-visit://open?patientName=山田", "太郎&patientId=P5"]);
  assert.equal(spaced.patientId, "P5");
  assert.equal(spaced.patientName, "山田 太郎");

  assert.equal(normalizeTherapistRole(" PT "), "理学療法士");
  assert.equal(normalizeTherapistRole("pt"), "理学療法士");
  assert.equal(normalizeTherapistRole("理学療法"), "理学療法士");
  assert.equal(normalizeTherapistRole("理学療法士"), "理学療法士");
  assert.equal(normalizeTherapistRole(" ot "), "作業療法士");
  assert.equal(normalizeTherapistRole("作業療法"), "作業療法士");
  assert.equal(normalizeTherapistRole("作業療法士"), "作業療法士");
  assert.equal(normalizeTherapistRole("言語聴覚士"), "言語聴覚士");
  assert.equal(normalizeTherapistRole("  "), "");
  assert.deepEqual(resolveTherapistInfo({ therapistName: "URL 太郎", therapistRole: "PT" }, { therapistRole: "作業療法士" }), {
    therapistName: "URL 太郎",
    therapistRole: "理学療法士",
  });

  const main = read("main.js");
  assert.match(main, /PORTABLE_EXECUTABLE_FILE/);
  assert.match(main, /PORTABLE_EXECUTABLE_DIR/);
  assert.match(main, /SYNC_PDF_DIR_NAME = "RehaHomeVisitReports"/);
  const syncPdfFilename = functionFromMain("syncPdfFilename");
  assert.equal(syncPdfFilename("P001", "田中 太郎", "20261207"), "P001_田中太郎様_家屋調査報告書.pdf");
  assert.equal(syncPdfFilename("", "田中 太郎", "20261207"), "田中太郎様_家屋調査報告書_20261207.pdf");
  assert.match(main, /return syncPdfFilename\(patientId, patientName, stamp \|\| localCompactStamp\(\)\)/);
  const actions = read("js/report-actions.js");
  assert.match(actions, /fillBlankIdentity\(next, query\)/);
  assert.match(actions, /applyTherapistToReport\(next, query\)/);
  assert.doesNotMatch(actions, /fillBlankIdentity\(next, query\) \|\| applyTherapistToReport/);
});

test("担当者の職種はURLの指定が優先され、氏名だけのときは保存済み職種を使わない", async () => {
  const { resolveTherapistInfo, applyTherapistToReport, launchThenSolo, redactLaunchQuery } = await load("js/launch-params.js");
  const saved = { therapistName: "保存 花子", therapistRole: "作業療法士" };

  assert.deepEqual(resolveTherapistInfo({ therapistName: "URL 太郎" }, saved), {
    therapistName: "URL 太郎",
    therapistRole: "",
  });
  assert.deepEqual(resolveTherapistInfo({ therapistName: "URL 太郎", therapistRole: "理学療法士" }, saved), {
    therapistName: "URL 太郎",
    therapistRole: "理学療法士",
  });
  assert.deepEqual(resolveTherapistInfo({ therapistRole: "理学療法士" }, saved), {
    therapistName: "保存 花子",
    therapistRole: "理学療法士",
  });
  assert.deepEqual(resolveTherapistInfo(null, saved), {
    therapistName: "保存 花子",
    therapistRole: "作業療法士",
  });
  assert.deepEqual(resolveTherapistInfo(null, { therapistName: "保存 花子", therapistRole: "看護師" }), {
    therapistName: "保存 花子",
    therapistRole: "理学療法士",
  });
  const solo = launchThenSolo(saved, { therapistName: "URL 太郎" });
  assert.equal(solo.during.therapistRole, "");
  assert.equal(solo.next.therapistName, "保存 花子");
  assert.equal(solo.next.therapistRole, "作業療法士");
  assert.equal(redactLaunchQuery({ patientName: "山田 太郎", diseaseName: "骨折", therapistName: "URL 太郎" }), "launch:patientName,diseaseName,therapistName");
  assert.equal(redactLaunchQuery({ patientName: "山田 太郎" }).includes("山田"), false);

  const kept = { therapistName: "担当", therapistRole: "理学療法士" };
  assert.equal(applyTherapistToReport(kept, { therapistName: "別人", therapistRole: "作業療法士" }), false);
  assert.equal(kept.therapistName, "担当");
  assert.equal(kept.therapistRole, "理学療法士");

  const blank = { therapistName: "", therapistRole: "" };
  assert.equal(applyTherapistToReport(blank, { therapistName: "URL 太郎" }), true);
  assert.equal(blank.therapistName, "URL 太郎");
  assert.equal(blank.therapistRole, "");
});

test("調査票の介護・移動・住居と各場所の実測は、空欄を除いて報告書の文章になる", async () => {
  const { emptyMeasurements } = await load("js/templates.js");
  const { formatSurveyProfile, formatMeasurementComments, placeComment, normalizeSurveyProfile } = await load("js/survey-mapper.js");
  const profile = normalizeSurveyProfile({
    primaryCaregiver: { presence: "有", relation: "妻", stay: "常に在宅" },
    otherCaregiver: { presence: "", relation: "", stay: "" },
    indoorMobility: "杖",
    outdoorMobility: "",
    housing: { tenure: "持ち家", building: "一戸建て", floor: "1", elevator: "無", renovation: "", renovationPlace: "", problemPlace: "浴室" },
  });
  const life = formatSurveyProfile(profile);
  assert.match(life, /主介護者：有／続柄妻／常に在宅/);
  assert.match(life, /屋内移動：杖/);
  assert.match(life, /住居：持ち家／一戸建て／1階／EV無/);
  assert.match(life, /問題となる場所：浴室/);
  assert.equal(life.includes("他介護者"), false);
  assert.equal(life.includes("屋外移動"), false);
  assert.equal(life.includes("住宅改修"), false);
  assert.equal(formatSurveyProfile({}), "");

  const measurements = emptyMeasurements();
  measurements.entrance = { step: "18", doorType: "引き戸", width: "80", handrail: "なし" };
  measurements.corridor = { width: "85", threshold: "2", flooring: "畳", handrail: "" };
  measurements.bedroom = { bedding: "布団", height: "10", nightRoute: "" };
  measurements.toilet = { opening: "65", type: "洋式", seatHeight: "40", transfer: "" };
  measurements.bath = { dressingStep: "3", entranceStep: "", tubHeight: "45", welfare: "" };
  measurements.outdoor = { surface: "砂利", handrail: "", note: "" };
  measurements.stairs = { presence: "有", handrail: "片側あり", note: "" };
  measurements.living = { floor: "一階", style: "和室", doorType: "", note: "" };
  measurements.kitchen = { counterHeight: "85", counterDepth: "", counterWidth: "", sinkHeight: "", sinkDepth: "", sinkWidth: "" };
  measurements.washroom = { height: "72", width: "", note: "" };
  measurements.dressing = { step: "2", note: "" };

  const comments = formatMeasurementComments(measurements);
  for (const place of ["玄関・アプローチ", "屋外", "廊下・動線", "階段・その他", "寝室", "居室", "台所", "洗面所", "脱衣所", "浴室", "トイレ"]) {
    assert.match(comments, new RegExp(place));
  }
  assert.match(comments, /調理台の高さ：85cm/);
  assert.match(comments, /通路：砂利/);
  assert.equal(comments.includes("奥行き"), false);
  assert.equal(placeComment("台所", emptyMeasurements()), "");
  assert.equal(placeComment("屋外", measurements).includes("上がり框"), false);
  const legacy = emptyMeasurements();
  legacy.entrance = { step: "18", doorType: "", width: "", handrail: "" };
  legacy.bath = { dressingStep: "3", entranceStep: "12", tubHeight: "45", welfare: "" };
  assert.match(placeComment("屋外", legacy), /上がり框段差：18cm/);
  assert.equal(placeComment("洗面所", legacy), placeComment("浴室", legacy));
  assert.match(placeComment("洗面所", measurements), /洗面までの高さ：72cm/);
});

test("報告書と調査票の出力は同時に有効にならず、失敗しても元に戻る", async () => {
  const { createPrintController, reportPrintCssIssues } = await load("js/print-controller.js");
  const jobs = createPrintController();
  const events = [];
  await assert.rejects(
    jobs.run("report", {
      onBegin(mode) {
        events.push(`begin:${mode}`);
      },
      prepare() {
        events.push("prepare");
        return () => events.push("restore");
      },
      task() {
        events.push("task");
        throw new Error("print failed");
      },
      onEnd(mode) {
        events.push(`end:${mode}`);
      },
    }),
  );
  assert.equal(jobs.current(), "");
  assert.deepEqual(events, ["begin:report", "prepare", "task", "restore", "end:report"]);

  let release = () => {};
  const first = jobs.run("pdf", {
    onBegin() {},
    prepare() {
      return () => {};
    },
    task() {
      return new Promise((resolve) => {
        release = resolve;
      });
    },
    onEnd() {},
  });
  const second = await jobs.run("survey", {
    onBegin() {},
    prepare() {
      return () => {};
    },
    task() {},
    onEnd() {},
  });
  assert.equal(second.ok, false);
  assert.equal(second.reason, "busy");
  assert.equal(second.active, "pdf");
  assert.equal(jobs.current(), "pdf");
  release();
  const done = await first;
  assert.equal(done.ok, true);
  assert.equal(jobs.current(), "");

  assert.deepEqual(reportPrintCssIssues(read("css/print.css")), []);
});

test("標準の退避先は追加フォルダが無くても残り、7日より古い日次ファイルだけ消す", async () => {
  const { resolveBackupDirs, expiredBackupNames, installedBackupDirs, createBackupController } = await load("js/backup-manager.js");
  const standard = installedBackupDirs("/user", "");
  assert.deepEqual(standard, ["/user/auto-backups"]);
  assert.equal(standard.some((dir) => dir.includes("Documents")), false);
  assert.deepEqual(installedBackupDirs("/user", "/share"), ["/user/auto-backups", "/share"]);
  assert.deepEqual(resolveBackupDirs(standard, ""), standard);
  assert.deepEqual(resolveBackupDirs(standard, "/share"), [...standard, "/share"]);
  assert.deepEqual(resolveBackupDirs(standard, "/user/auto-backups"), standard);

  const names = [
    "reha-home-visit-backup-latest.json",
    "reha-home-visit-backup-2026-12-07.json",
    "reha-home-visit-backup-2026-12-01.json",
    "reha-home-visit-backup-2026-11-29.json",
  ];
  assert.deepEqual(expiredBackupNames(names, "2026-12-07", 7), ["reha-home-visit-backup-2026-11-29.json"]);

  const states = [];
  const jobs = createBackupController({
    debounceMs: 5,
    isAvailable: () => true,
    readExtraFolder: () => "",
    save() {
      return Promise.resolve({ ok: true, at: "2026-12-07T00:00:00.000Z" });
    },
    onStatus(state) {
      states.push(state);
    },
    onSaved() {},
  });
  const saved = await jobs.run();
  assert.equal(saved.ok, true);
  assert.deepEqual(states, ["saving", "saved"]);
});

test("氏名だけのURLのあと単独起動しても、新しい氏名と前の職種は組にならない", async () => {
  const { launchThenSolo } = await load("js/launch-params.js");
  const saved = { therapistName: "前 花子", therapistRole: "作業療法士" };
  const cycle = launchThenSolo(saved, { therapistName: "新しい 太郎" });
  assert.deepEqual(cycle.during, { therapistName: "新しい 太郎", therapistRole: "" });
  assert.deepEqual(cycle.next, { therapistName: "前 花子", therapistRole: "作業療法士" });
  assert.equal(cycle.next.therapistName === "新しい 太郎" && cycle.next.therapistRole === "作業療法士", false);

  const withRole = launchThenSolo(saved, { therapistName: "新しい 太郎", therapistRole: "理学療法士" });
  assert.equal(withRole.during.therapistRole, "理学療法士");
  assert.deepEqual(withRole.next, { therapistName: "前 花子", therapistRole: "作業療法士" });
});

test("自動退避は保存して一覧から読み戻せ、フォルダ外の名前は拒否する", async () => {
  const { writeBackupDirectory, listBackupFiles, readBackupFile } = await load("js/backup-manager.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reha-backup-"));
  const reads = [];
  const io = {
    async mkdir() {
      await fs.promises.mkdir(dir, { recursive: true });
    },
    async readdir() {
      return fs.promises.readdir(dir);
    },
    async stat(name) {
      const info = await fs.promises.stat(path.join(dir, name));
      return { mtimeMs: info.mtimeMs, size: info.size };
    },
    async readFile(name) {
      reads.push(name);
      return fs.promises.readFile(path.join(dir, name), "utf8");
    },
    async remove(name) {
      await fs.promises.rm(path.join(dir, name), { force: true });
    },
    async writeAtomic(name, payload) {
      await fs.promises.writeFile(path.join(dir, name), payload);
    },
  };
  await fs.promises.writeFile(path.join(dir, "reha-home-visit-backup-2020-01-01.json"), "{}");
  const payload = JSON.stringify({ reports: [{ id: "a" }, { id: "b" }] });
  await writeBackupDirectory(io, "2026-12-07", payload);
  const names = await fs.promises.readdir(dir);
  assert.equal(names.includes("reha-home-visit-backup-2020-01-01.json"), false);
  assert.ok(names.includes("reha-home-visit-backup-latest.json"));
  assert.ok(names.includes("reha-home-visit-backup-2026-12-07.json"));

  const listed = await listBackupFiles(io);
  assert.ok(listed.length >= 2);
  for (let index = 1; index < listed.length; index += 1) {
    assert.ok(listed[index - 1].mtimeMs >= listed[index].mtimeMs);
  }
  assert.equal(listed.find((row) => row.name === "reha-home-visit-backup-latest.json").reportCount, 2);
  const loaded = await readBackupFile(io, "reha-home-visit-backup-latest.json");
  assert.equal(loaded.ok, true);
  assert.equal(loaded.data.reports.length, 2);

  const before = reads.length;
  const escaped = await readBackupFile(io, "../secret.json");
  const nested = await readBackupFile(io, "foo/../../etc/passwd");
  assert.equal(escaped.ok, false);
  assert.equal(nested.ok, false);
  assert.equal(reads.length, before);
  await fs.promises.rm(dir, { recursive: true, force: true });
});

test("A4の有効印字領域に収まり、報告書と現場調査表の印字DOMを作る", async () => {
  const { pageSpecFromCss, mountReport, surveyPrintHtml, reportBlockPlan } = await load("js/print-dom-builder.js");
  const { createPhotoBoard } = await load("js/photo-card-renderer.js");
  const css = read("css/print.css");
  const reportPage = pageSpecFromCss(css, "report");
  const surveyPage = pageSpecFromCss(css, "fieldsheet");
  assert.equal(reportPage.page.width, 210);
  assert.equal(reportPage.page.height, 297);
  assert.ok(reportPage.width >= 180 && reportPage.width <= 194);
  assert.ok(reportPage.height > 0 && reportPage.height < 297);
  assert.ok(surveyPage.width > 0 && surveyPage.width < 210);
  assert.ok(surveyPage.height > 0 && surveyPage.height < 297);

  const report = {
    patientName: "検証 太郎",
    therapistRole: "",
    therapistName: "検証 太郎",
    surveyDate: "2026-12-07",
    patientId: "P009",
    patientKana: "",
    diseaseName: "骨折",
    careLevel: "要介護2",
    careLevelNote: "",
    admissionDate: "",
    participants: ["本人"],
    participantNote: "",
    photos: [],
    measurements: {},
    survey: {},
    housingProposal: "",
    rehabFindings: "",
  };
  assert.ok(reportBlockPlan(report).includes("title"));
  assert.ok(reportBlockPlan(report).includes("findings"));
  const blocks = mountReport(report, h, (iso) => iso);
  assert.ok(blocks.some((block) => block && block.className === "print-doc-head"));
  const sheet = surveyPrintHtml({ patientName: "検証 太郎", surveyDate: "2026-12-07" });
  assert.match(sheet, /訪問調査表/);
  assert.match(sheet, /検証 太郎 様/);
  assert.doesNotMatch(sheet, /理学療法士|作業療法士/);

  const board = createPhotoBoard({ h, slotDisplay: () => "data:image/gif;base64,AA" });
  const card = board.renderPhotoCard(
    { id: "p1", locationTag: "トイレ", comment: "段差", main: { annotations: [] }, sub: { annotations: [] } },
    0,
    2,
  );
  const chips = collect(card).filter((node) => node && node.dataset && node.dataset.phrase);
  assert.ok(chips.length >= 5);
  assert.ok(collect(card).some((node) => node.className === "photo-slot"));
});

test("app.js は保存と印刷の呼び出しを分けて 850 行以下になっている", () => {
  const count = read("js/app.js").split("\n").length;
  assert.ok(count <= 850, `js/app.js は ${count} 行`);
  assert.match(read("js/report-actions.js"), /function saveNow|async function saveNow/);
  assert.match(read("js/report-actions.js"), /savePdfFile/);
  assert.match(read("js/report-actions.js"), /executeFieldSheetPrint/);
});

test("暗号化エンベロープは復号でき、旧平文も読め、複製は別IDになる", async () => {
  const { sealBackupPayload, openBackupPayload, reportsForRestore, writeBackupDirectory, readBackupFile } = await load("js/backup-manager.js");
  const payload = JSON.stringify({ reports: [{ id: "same", patientName: "山田 太郎" }] });
  const codec = {
    available: () => true,
    encrypt(plain) {
      return Buffer.from(`ENC:${plain}`, "utf8");
    },
    decrypt(buffer) {
      const text = Buffer.from(buffer).toString("utf8");
      if (!text.startsWith("ENC:")) throw new Error("bad");
      return text.slice(4);
    },
  };
  const sealed = sealBackupPayload(payload, codec);
  const envelope = JSON.parse(sealed);
  assert.equal(envelope.encrypted, true);
  assert.equal(envelope.format, "electron-safeStorage-v1");
  assert.equal(sealed.includes("山田"), false);
  const opened = openBackupPayload(sealed, codec);
  assert.equal(opened.ok, true);
  assert.equal(opened.data.reports[0].patientName, "山田 太郎");
  const legacy = openBackupPayload(payload, codec);
  assert.equal(legacy.ok, true);
  assert.equal(legacy.data.reports[0].id, "same");
  assert.equal(sealBackupPayload(payload, { available: () => false }), payload);
  assert.equal(openBackupPayload(sealed, null).ok, false);

  const copied = reportsForRestore(opened.data.reports, ["same"], "copy", () => "copy-1");
  assert.equal(copied[0].id, "copy-1");
  assert.equal(copied[0].patientName, "山田 太郎");
  assert.notEqual(copied[0].id, "same");
  assert.equal(reportsForRestore(opened.data.reports, ["same"], "overwrite", () => "copy-1")[0].id, "same");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reha-seal-"));
  const io = {
    async mkdir() {
      await fs.promises.mkdir(dir, { recursive: true });
    },
    async readdir() {
      return fs.promises.readdir(dir);
    },
    async stat(name) {
      const info = await fs.promises.stat(path.join(dir, name));
      return { mtimeMs: info.mtimeMs, size: info.size };
    },
    async readFile(name) {
      return fs.promises.readFile(path.join(dir, name), "utf8");
    },
    async remove(name) {
      await fs.promises.rm(path.join(dir, name), { force: true });
    },
    async writeAtomic(name, body) {
      await fs.promises.writeFile(path.join(dir, name), body);
    },
  };
  await writeBackupDirectory(io, "2026-12-07", sealed);
  const stored = await readBackupFile(io, "reha-home-visit-backup-latest.json", codec);
  assert.equal(stored.ok, true);
  assert.equal(stored.data.reports[0].id, "same");
  await fs.promises.writeFile(path.join(dir, "reha-home-visit-backup-2026-12-06.json"), payload);
  const oldFile = await readBackupFile(io, "reha-home-visit-backup-2026-12-06.json", codec);
  assert.equal(oldFile.ok, true);
  assert.equal(oldFile.data.reports[0].patientName, "山田 太郎");
  await fs.promises.rm(dir, { recursive: true, force: true });
  assert.match(read("main.js"), /safeStorage\.encryptString/);
  assert.match(read("main.js"), /safeStorage\.decryptString/);
});

test("長い氏名と所見と横並び写真は印字DOMに残り、A4の枠を突き抜けない指定がある", async () => {
  const { mountReport } = await load("js/print-dom-builder.js");
  const name = `長い氏名${"あ".repeat(80)}`;
  const disease = `疾患${"大腿".repeat(40)}`;
  const findings = `所見${"リ".repeat(520)}`;
  const proposal = `提案${"A".repeat(500)}`;
  const comment = `段差${"手すり".repeat(80)}`;
  const report = {
    patientName: name,
    therapistRole: "理学療法士",
    therapistName: "佐藤",
    surveyDate: "2026-12-07",
    patientId: "P100",
    patientKana: "",
    diseaseName: disease,
    careLevel: "",
    careLevelNote: "",
    admissionDate: "",
    participants: [],
    participantNote: "",
    measurements: {},
    survey: {},
    housingProposal: proposal,
    rehabFindings: findings,
    photos: [
      { id: "p1", locationTag: "玄関", comment, main: { originalImage: "data:image/gif;base64,AA" }, sub: { originalImage: "data:image/gif;base64,BB" } },
      { id: "p2", locationTag: "トイレ", comment: "短い", main: { originalImage: "data:image/gif;base64,CC" }, sub: null },
    ],
  };
  const blocks = mountReport(report, h, (iso) => iso);
  const nodes = blocks.flatMap((block) => collect(block));
  const text = nodes.filter((item) => typeof item === "string").join("");
  assert.ok(text.includes(name));
  assert.ok(text.includes(disease));
  assert.ok(text.includes(findings));
  assert.ok(text.includes(proposal));
  assert.ok(text.includes(comment));
  const tables = nodes.filter((node) => node.className === "print-photo-table");
  const pairs = nodes.filter((node) => node.className === "print-photo-pair");
  const images = nodes.filter((node) => node.tag === "img");
  assert.equal(tables.length, 2);
  assert.equal(pairs.length, 1);
  assert.equal(images.length, 3);
  const css = read("css/print.css");
  assert.match(css, /\.print-title,[\s\S]*\.print-prose,[\s\S]*\.print-comment,[\s\S]*overflow-wrap:\s*anywhere;\s*word-break:\s*break-word;/);
  assert.match(css, /\.print-table\s*\{[^}]*table-layout:\s*fixed;/s);
  assert.match(css, /\.print-photo-table\s*\{[^}]*table-layout:\s*fixed;/s);
  assert.match(css, /\.print-photo-img img\s*\{[^}]*max-width:\s*100%;[\s\S]*object-fit:\s*contain;/);
  assert.match(css, /\.print-photo-img \.print-photo-pair img\s*\{[^}]*max-width:\s*100%;[\s\S]*object-fit:\s*contain;/s);
  const proposalNode = nodes.find((node) => node.className === "print-prose print-proposal");
  const findingsNode = nodes.find((node) => node.className === "print-prose print-findings");
  assert.ok(proposalNode);
  assert.ok(findingsNode);
  assert.match(css, /\.print-photo-table,[\s\S]*break-inside:\s*avoid;/);
  assert.match(css, /\.print-proposal,\s*\.print-findings\s*\{[^}]*break-inside:\s*auto;\s*page-break-inside:\s*auto;/);
});

test("印刷モジュールは連携フォルダの操作を持たず、分割ファイルが肥大化していない", () => {
  const printDom = read("js/print-dom-builder.js");
  const printCtl = read("js/print-controller.js");
  const storage = read("js/storage-sync-ui.js");
  assert.equal(printDom.includes("selectSyncPdfFolder"), false);
  assert.equal(printDom.includes("createSyncFolderControls"), false);
  assert.equal(printCtl.includes("selectSyncPdfFolder"), false);
  assert.equal(printCtl.includes("backup-restore"), false);
  assert.match(storage, /selectSyncPdfFolder/);
  assert.match(storage, /既存データに上書き|chooseOverwrite/);
  assert.ok(printDom.split("\n").length < 560, printDom.split("\n").length);
  assert.ok(printCtl.split("\n").length < 80);
  assert.ok(storage.split("\n").length < 420);
  assert.ok(read("js/app.js").split("\n").length <= 850);
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.build.files.includes("js/**/*"));
  assert.equal(printDom.includes("fillMeasureFields"), false);
  assert.equal(printDom.includes("fillSavedReportList"), false);
  assert.ok(read("js/form-ui-builder.js").includes("fillMeasureFields"));
  assert.ok(read("js/form-ui-builder.js").includes("fillSavedReportList"));
  assert.ok(read("js/form-ui-builder.js").split("\n").length < 180);
  assert.ok(printDom.split("\n").length < 460, printDom.split("\n").length);
});

test("手動JSONはパスワードで往復でき、空欄なら平文のまま読める", async () => {
  const { isEncryptedExport, openExportPayload, sealExportPayload } = await load("js/export-crypto.js");
  const body = { app: "reha-home-visit", version: 1, reports: [{ id: "r1", patientName: "山田 太郎" }] };
  const plain = await sealExportPayload(body, "");
  assert.equal(plain.encrypted, undefined);
  assert.equal(plain.reports[0].patientName, "山田 太郎");
  const openedPlain = await openExportPayload(plain, "");
  assert.equal(openedPlain.ok, true);
  assert.equal(openedPlain.data.reports[0].id, "r1");

  const sealed = await sealExportPayload(body, "secret-pass");
  assert.equal(isEncryptedExport(sealed), true);
  assert.equal(JSON.stringify(sealed).includes("山田"), false);
  const opened = await openExportPayload(sealed, "secret-pass");
  assert.equal(opened.ok, true);
  assert.equal(opened.data.reports[0].patientName, "山田 太郎");
  const wrong = await openExportPayload(sealed, "nope");
  assert.equal(wrong.ok, false);
  const missing = await openExportPayload(sealed, "");
  assert.equal(missing.ok, false);
});

test("作業中の報告書は暗号化封筒と平文レコードの両方を復元できる", async () => {
  const { patientIdHash, protectReport, reportsMatchingPatientId, revealReport } = await load("js/db.js");
  const report = { id: "r1", patientId: "P1", patientName: "山田 太郎", updatedAt: 10, housingProposal: "手すり" };
  const codec = {
    async encrypt(plain) {
      return { ok: true, available: true, envelope: { encrypted: true, format: "electron-safeStorage-v1", payload: Buffer.from(`ENC:${plain}`, "utf8").toString("base64") } };
    },
    async decrypt(envelope) {
      const text = Buffer.from(envelope.payload, "base64").toString("utf8");
      if (!text.startsWith("ENC:")) return { ok: false, message: "復号できません" };
      return { ok: true, text: text.slice(4) };
    },
  };
  const stored = await protectReport(report, codec.encrypt);
  assert.equal(stored.encrypted, true);
  assert.equal(stored.id, "r1");
  assert.equal(Object.hasOwn(stored, "patientId"), false);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("P1"));
  const hex = [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
  assert.equal(stored.patientIdHash, hex);
  assert.equal(await patientIdHash("P1"), hex);
  assert.notEqual(await patientIdHash("P9"), hex);
  const plainRow = { id: "old", patientId: "P1", patientName: "山田 太郎" };
  const other = { id: "no", patientId: "P9", patientName: "佐藤" };
  const matched = await reportsMatchingPatientId([stored, plainRow, other], "P1");
  assert.deepEqual(matched.map((item) => item.id).sort(), ["old", "r1"]);
  assert.equal(JSON.stringify(stored).includes("山田"), false);
  const opened = await revealReport(stored, codec.decrypt);
  assert.equal(opened.patientName, "山田 太郎");
  assert.equal(opened.housingProposal, "手すり");
  const legacy = await revealReport(report, codec.decrypt);
  assert.equal(legacy.patientName, "山田 太郎");
  const skipped = await protectReport(report, async () => ({ available: false }));
  assert.equal(skipped.patientName, "山田 太郎");
  assert.equal(skipped.encrypted, undefined);
  await assert.rejects(() => revealReport(stored, null), /暗号化された報告書を読めません/);
  assert.match(read("main.js"), /encrypt-sensitive-data/);
  assert.match(read("main.js"), /decrypt-sensitive-data/);
  assert.match(read("preload.js"), /encryptSensitiveData/);
  assert.match(read("index.html"), /この端末ではOS暗号化が利用できないため平文で保存されます/);
  assert.match(read("js/storage-sync-ui.js"), /encryptionAvailable/);
});
