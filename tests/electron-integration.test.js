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
}, 45000).unref();

async function run() {
  try {
    if (process.platform === "darwin" && app.dock) app.dock.hide();
    await checkSafeStorage();
    await checkPrintWidth();
  } catch (error) {
    failures.push(error && error.stack ? error.stack : String(error));
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
    if (failures.length) {
      console.error(failures.join("\n"));
      app.exit(1);
      return;
    }
    console.log("electron integration ok");
    app.exit(0);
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

async function checkPrintWidth() {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  try {
    await win.loadFile(path.join(__dirname, "..", "index.html"));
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
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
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
