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

  assert.equal(ledgerPdfFilename("P/1:2", '山田*太郎'), "P12_山田太郎_家屋調査報告書.pdf");
  assert.equal(ledgerPdfFilename("", "佐藤"), "佐藤_家屋調査報告書.pdf");
  assert.equal(ledgerPdfFilename("", ""), "氏名未入力_家屋調査報告書.pdf");

  const html = read("index.html");
  const main = read("main.js");
  assert.match(html, /この患者情報で別データとして新規作成/);
  assert.match(html, /📄 PDF保存/);
  assert.match(html, /🖨️ 印刷/);
  assert.match(read("js/app.js"), /保存し、PDFを出力しました（リハ管理アプリの患者台帳からも開けます）/);
  assert.match(read("js/app.js"), /matchPatientReports/);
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
  const buildPdfFilename = functionFromMain("buildPdfFilename");
  assert.equal(buildPdfFilename("山田/太郎", "20261207"), "山田太郎様_家屋調査報告書_20261207.pdf");
  assert.equal(buildPdfFilename('山田*"太郎', "20261207"), "山田太郎様_家屋調査報告書_20261207.pdf");
  assert.equal(buildPdfFilename(`山\x01田.`, "20261207"), "山田様_家屋調査報告書_20261207.pdf");
  assert.equal(buildPdfFilename("山田太郎. ", "20261207"), "山田太郎様_家屋調査報告書_20261207.pdf");
  assert.equal(buildPdfFilename("...", "20261207"), "家屋調査報告書_20261207.pdf");
  assert.equal(buildPdfFilename("   ", "20261207"), "家屋調査報告書_20261207.pdf");
  assert.equal(buildPdfFilename("", "20261207"), "家屋調査報告書_20261207.pdf");

  const buildSyncPdfFilename = functionFromMain("buildSyncPdfFilename");
  assert.equal(buildSyncPdfFilename(" P001 ", "田中 太郎", "20261207"), "P001_田中太郎様_家屋調査報告書.pdf");
  assert.equal(buildSyncPdfFilename("P/001", "田中　太郎", "20261207"), "P001_田中太郎様_家屋調査報告書.pdf");
  assert.equal(buildSyncPdfFilename("", "田中 太郎", "20261207"), "田中太郎様_家屋調査報告書_20261207.pdf");
  assert.equal(buildSyncPdfFilename("", "   ", "20261207"), "家屋調査報告書_20261207.pdf");
  assert.equal(buildSyncPdfFilename(`P\x01001`, "田中.", "20261207"), "P001_田中様_家屋調査報告書.pdf");

  const css = read("css/print.css");
  const printMedia = css.slice(css.indexOf("@media print"));
  assert.match(css, /@page\s*\{[^}]*size:\s*A4 portrait;/s);
  assert.match(css, /@page\s*\{[^}]*margin:\s*10mm 12mm;/s);
  assert.match(printMedia, /\.print-host[\s\S]*display:\s*block !important/);
  assert.match(printMedia, /\.print-host[\s\S]*visibility:\s*visible !important/);
  assert.doesNotMatch(printMedia, /\.print-host[^{]*\{[^}]*display:\s*none/);
  assert.match(css, /body\.is-pdf-capture \.print-host/);

  const app = read("js/app.js");
  const main = read("main.js");
  const preload = read("preload.js");
  const html = read("index.html");
  assert.match(app, /img\.complete/);
  assert.match(app, /\.decode\(/);
  assert.match(app, /savePdf\(\{/);
  assert.match(app, /syncFolderPath/);
  assert.match(app, /PDFを保存しました/);
  assert.match(app, /印刷ダイアログで『PDFに保存』を選択してください/);
  assert.match(html, /data-app="save-pdf"/);
  assert.match(html, /data-app="print"/);
  assert.match(preload, /savePdf\(payload\)/);
  assert.match(preload, /selectSyncPdfFolder/);
  assert.match(preload, /openSyncPdfFolder/);
  assert.match(html, /連携PDFフォルダを変更/);
  assert.match(html, /初期フォルダに戻す/);
  assert.match(html, /フォルダを開く/);
  assert.match(main, /家屋調査報告書PDF/);
  assert.match(main, /mkdirSync\(folder,\s*\{\s*recursive:\s*true\s*\}\)/);
  assert.match(preload, /invoke\("save-pdf"/);
  assert.match(main, /ipcMain\.handle\("save-pdf"/);
  assert.match(main, /showSaveDialog/);
  assert.match(main, /title:\s*"PDFとして保存"/);
  const savePdf = main.slice(main.indexOf('ipcMain.handle("save-pdf"'), main.indexOf('ipcMain.handle("save-ledger-pdf"'));
  assert.doesNotMatch(main, /import\(\s*["']\.\/js\/report-link\.js["']\s*\)/);
  assert.match(savePdf, /preferCSSPageSize:\s*false/);
  assert.match(savePdf, /printBackground:\s*true/);
  assert.match(savePdf, /pageSize:\s*"A4"/);
  assert.match(savePdf, /landscape:\s*false/);
  assert.match(savePdf, /top:\s*0\.39/);
  assert.match(savePdf, /left:\s*0\.47/);
  assert.match(read("js/app.js"), /PDFを保存できませんでした（\$\{detail\}）/);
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
  const main = read("main.js");
  const htmlFile = read("index.html");
  const css = read("css/print.css");
  assert.match(htmlFile, /id="btn-print-field-sheet"/);
  assert.match(htmlFile, /現場持ち出し用の手書き調査票（A4縦1枚）を印刷/);
  assert.match(app, /autoPrint === "fieldSheet"/);
  assert.match(app, /duplicate && !printSheet/);
  assert.match(app, /preparePrintSurface\(\)/);
  assert.match(main, /autoPrint/);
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
    const box = { payload: { ...payload } };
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
  assert.match(app, /skipDuplicateInitialLaunch\(query, queued\)/);
});
