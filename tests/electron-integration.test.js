"use strict";

const { app, BrowserWindow, safeStorage } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const userData = fs.mkdtempSync(path.join(os.tmpdir(), "reha-electron-"));
app.setPath("userData", userData);

const failures = [];

app.whenReady().then(run).catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  app.exit(1);
});

setTimeout(() => {
  console.error("Electron結合テストが時間内に終わりませんでした。");
  app.exit(1);
}, 90000).unref();

async function run() {
  try {
    if (process.platform === "darwin" && app.dock) app.dock.hide();
    await checkSafeStorage();
    await checkLargeReport();
    await checkRenderedPrint();
  } catch (error) {
    failures.push(error && error.stack ? error.stack : String(error));
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
    const code = failures.length ? 1 : 0;
    if (code) console.error(failures.join("\n"));
    else console.log("electron integration ok");
    app.exit(code);
  }
}

async function checkSafeStorage() {
  if (safeStorage.isEncryptionAvailable()) {
    const secret = "患者 山田";
    const encrypted = safeStorage.encryptString(secret);
    const payload = Buffer.from(encrypted).toString("base64");
    assert.equal(payload.includes(secret), false);
    const envelope = { encrypted: true, format: "electron-safeStorage-v1", payload };
    const back = safeStorage.decryptString(Buffer.from(envelope.payload, "base64"));
    assert.equal(back, secret);
    return;
  }
  assert.equal(safeStorage.isEncryptionAvailable(), false);
}

function dummyJpeg(size) {
  const buf = Buffer.alloc(size);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[buf.length - 2] = 0xff;
  buf[buf.length - 1] = 0xd9;
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

async function checkLargeReport() {
  assert.equal(safeStorage.isEncryptionAvailable(), true, "この端末では safeStorage を実行できません");
  const photo = dummyJpeg(110 * 1024);
  const report = {
    id: "big",
    patientId: "P-BIG",
    patientName: "容量 太郎",
    housingProposal: `提案${"あ".repeat(800)}`,
    rehabFindings: `所見${"リ".repeat(800)}`,
    photos: [1, 2, 3].map((index) => ({
      id: `p${index}`,
      locationTag: "玄関",
      comment: "段差",
      main: { originalImage: photo },
      sub: null,
    })),
  };
  const plain = JSON.stringify(report);
  const photoBytes = report.photos.reduce((sum, item) => sum + item.main.originalImage.length, 0);
  assert.ok(photoBytes >= 300 * 1024, `写真データ ${photoBytes} バイト`);
  const encrypted = safeStorage.encryptString(plain);
  const payload = Buffer.from(encrypted).toString("base64");
  assert.equal(payload.includes("容量 太郎"), false);
  const back = safeStorage.decryptString(Buffer.from(payload, "base64"));
  assert.deepEqual(JSON.parse(back), report);
}

async function checkRenderedPrint() {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 1800,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  try {
    await win.loadFile(path.join(__dirname, "..", "index.html"));
    await checkPrintWidth(win);
    await checkPageSplit(win);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

async function checkPrintWidth(win) {
  const measured = await win.webContents.executeJavaScript(`(${measurePrint.toString()})()`, true);
    if (!measured || measured.ok !== true) {
      throw new Error(measured && measured.error ? measured.error : "印字幅を計測できませんでした。");
    }
    const limit = 186 * (96 / 25.4) + 2;
    assert.ok(measured.frameWidth <= limit, `枠の幅 ${measured.frameWidth}px`);
    assert.ok(measured.scrollWidth <= limit, `scrollWidth ${measured.scrollWidth}px`);
    assert.ok(measured.widest <= limit, `要素 ${measured.widestClass} が ${measured.widest}px`);
    assert.equal(measured.hasName, true);
    assert.equal(measured.hasFindings, true);
    assert.equal(measured.hasProposal, true);
    assert.equal(measured.images, 3);
    assert.equal(measured.pairs, 1);
}

async function checkPageSplit(win) {
  const prepared = await win.webContents.executeJavaScript(`(${prepareLongPrint.toString()})()`, true);
    if (!prepared || prepared.ok !== true) {
      throw new Error(prepared && prepared.error ? prepared.error : "長文の印刷DOMを作れませんでした。");
    }
    const clip = await win.webContents.executeJavaScript(`(${measureLongPrint.toString()})()`, true);
    if (!clip || clip.ok !== true) {
      throw new Error(clip && clip.error ? clip.error : "ページ分割前の見切れを計測できませんでした。");
    }
    for (const name of ["proposalHead", "proposalMid", "proposalTail", "findingsHead", "findingsMid", "findingsTail"]) {
      const box = clip.boxes[name];
      assert.ok(box, name);
      assert.ok(box.height > 0, `${name} の高さが 0 です`);
      assert.ok(box.width > 0, `${name} の幅が 0 です`);
      assert.equal(box.clipped, false, `${name} が overflow:hidden で見切れています`);
    }
    assert.ok(clip.images >= 3, `写真 ${clip.images} 枚`);
    const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: "A4", landscape: false });
    const latin = Buffer.from(pdf).toString("latin1");
    const counts = [];
    for (const match of latin.matchAll(/\/Type\s*\/Pages\b[\s\S]{0,800}?\/Count\s+(\d+)/g)) counts.push(Number(match[1]));
    for (const match of latin.matchAll(/\/Count\s+(\d+)[\s\S]{0,800}?\/Type\s*\/Pages\b/g)) counts.push(Number(match[1]));
    const count = counts.length ? Math.max(...counts) : 0;
    assert.ok(count >= 2, `PDFのページ数 ${count}`);
}

function prepareLongPrint() {
  return (async () => {
    try {
      const mod = await import("./js/print-dom-builder.js");
      function h(tag, attrs = {}, children = []) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(attrs || {})) {
          if (value == null || value === false) continue;
          if (key === "class") node.className = String(value);
          else node.setAttribute(key, value === true ? "" : String(value));
        }
        const list = Array.isArray(children) ? children : [children];
        for (const child of list) {
          if (child == null || child === false) continue;
          node.append(child instanceof Node ? child : document.createTextNode(String(child)));
        }
        return node;
      }
      const proposal = `提案先頭${"あ".repeat(4200)}提案中間${"い".repeat(4200)}提案末尾`;
      const findings = `所見先頭${"リ".repeat(4200)}所見中間${"ハ".repeat(4200)}所見末尾`;
      const pixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
      const report = {
        patientName: "ページ 分割",
        therapistRole: "理学療法士",
        therapistName: "佐藤",
        surveyDate: "2026-12-07",
        patientId: "P-PAGE",
        patientKana: "",
        diseaseName: "骨折",
        careLevel: "",
        careLevelNote: "",
        admissionDate: "",
        participants: [],
        participantNote: "",
        measurements: {},
        survey: {},
        housingProposal: proposal,
        rehabFindings: findings,
        photos: [1, 2, 3].map((index) => ({
          id: `p${index}`,
          locationTag: "玄関",
          comment: "段差",
          main: { originalImage: pixel },
          sub: null,
        })),
      };
      const extra = document.getElementById("a4-measure");
      if (extra) extra.remove();
      const root = document.getElementById("print-root");
      root.replaceChildren(...mod.mountReport(report, h, (iso) => iso).filter(Boolean));
      document.body.classList.add("is-pdf-capture");
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error && error.stack ? String(error.stack) : String(error) };
    }
  })();
}

function measureLongPrint() {
  return (async () => {
    try {
      function boxFor(selector, marker) {
        const el = document.querySelector(selector);
        const node = el && el.firstChild;
        const text = node ? node.textContent : "";
        const at = text.indexOf(marker);
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + marker.length);
        const rect = range.getBoundingClientRect();
        const style = getComputedStyle(el);
        const hidden = style.overflow === "hidden" || style.overflowY === "hidden";
        return {
          height: rect.height,
          width: rect.width,
          clipped: hidden && el.scrollHeight > el.clientHeight + 1,
        };
      }
      return {
        ok: true,
        images: document.querySelectorAll("#print-root img").length,
        boxes: {
          proposalHead: boxFor(".print-proposal", "提案先頭"),
          proposalMid: boxFor(".print-proposal", "提案中間"),
          proposalTail: boxFor(".print-proposal", "提案末尾"),
          findingsHead: boxFor(".print-findings", "所見先頭"),
          findingsMid: boxFor(".print-findings", "所見中間"),
          findingsTail: boxFor(".print-findings", "所見末尾"),
        },
      };
    } catch (error) {
      return { ok: false, error: error && error.stack ? String(error.stack) : String(error) };
    }
  })();
}

function measurePrint() {
  return (async () => {
    try {
      const mod = await import("./js/print-dom-builder.js");
      function h(tag, attrs = {}, children = []) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(attrs || {})) {
          if (value == null || value === false) continue;
          if (key === "class") node.className = String(value);
          else node.setAttribute(key, value === true ? "" : String(value));
        }
        const list = Array.isArray(children) ? children : [children];
        for (const child of list) {
          if (child == null || child === false) continue;
          node.append(child instanceof Node ? child : document.createTextNode(String(child)));
        }
        return node;
      }
      const name = `長い氏名${"あ".repeat(80)}`;
      const findings = `所見${"リ".repeat(520)}`;
      const proposal = `提案${"A".repeat(500)}`;
      const pixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
      const report = {
        patientName: name,
        therapistRole: "理学療法士",
        therapistName: "佐藤",
        surveyDate: "2026-12-07",
        patientId: "P100",
        patientKana: "",
        diseaseName: `疾患${"大腿".repeat(40)}`,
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
          { id: "p1", locationTag: "玄関", comment: `段差${"手すり".repeat(40)}`, main: { originalImage: pixel }, sub: { originalImage: pixel } },
          { id: "p2", locationTag: "トイレ", comment: "短い", main: { originalImage: pixel }, sub: null },
        ],
      };
      const frame = document.createElement("div");
      frame.id = "a4-measure";
      frame.className = "print-root";
      frame.style.width = "186mm";
      frame.style.maxWidth = "186mm";
      frame.style.boxSizing = "border-box";
      frame.style.padding = "0";
      frame.style.margin = "0";
      document.body.append(frame);
      frame.append(...mod.mountReport(report, h, (iso) => iso).filter(Boolean));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      let widest = 0;
      let widestClass = "";
      for (const node of [frame, ...frame.querySelectorAll("*")]) {
        const width = Math.max(node.getBoundingClientRect().width, node.scrollWidth);
        if (width > widest) {
          widest = width;
          widestClass = node.className || node.tagName;
        }
      }
      const text = frame.textContent || "";
      return {
        ok: true,
        frameWidth: frame.getBoundingClientRect().width,
        scrollWidth: frame.scrollWidth,
        widest,
        widestClass,
        hasName: text.includes(name),
        hasFindings: text.includes(findings),
        hasProposal: text.includes(proposal),
        images: frame.querySelectorAll("img").length,
        pairs: frame.querySelectorAll(".print-photo-pair").length,
      };
    } catch (error) {
      return { ok: false, error: error && error.stack ? String(error.stack) : String(error) };
    }
  })();
}
