/** 報告書印刷・報告書PDF・現場調査票を同時に走らせず、終了時は必ず元へ戻す。 */

export function printBodyClass(mode) {
  if (mode === "survey") return "is-printing-survey";
  if (mode === "report" || mode === "pdf") return "is-printing-report";
  return "";
}

export function createPrintController() {
  let active = "";
  return {
    current() {
      return active;
    },
    async run(mode, hooks) {
      if (active) return { ok: false, reason: "busy", active };
      active = mode;
      const steps = hooks && typeof hooks === "object" ? hooks : {};
      let restore = () => {};
      try {
        if (typeof steps.onBegin === "function") steps.onBegin(mode);
        if (typeof steps.prepare === "function") {
          const prepared = await steps.prepare(mode);
          if (typeof prepared === "function") restore = prepared;
        }
        if (typeof steps.task === "function") await steps.task();
        return { ok: true, mode };
      } finally {
        try {
          restore();
        } finally {
          if (typeof steps.onEnd === "function") steps.onEnd(mode);
          active = "";
        }
      }
    },
  };
}

/** 調査票の余白指定が、報告書のA4余白や印刷ホストを壊していないかを見る。 */
export function reportPrintCssIssues(css) {
  const text = String(css || "");
  const issues = [];
  const reportPage = text.match(/@page\s*\{[^}]*\}/);
  if (!reportPage || !/margin:\s*10mm 12mm/.test(reportPage[0])) issues.push("report-margin");
  const surveyPage = text.match(/@page fieldsheet\s*\{[^}]*\}/);
  if (!surveyPage || !/margin:\s*5mm/.test(surveyPage[0])) issues.push("survey-margin");
  if (!text.includes("body.is-printing-report")) issues.push("report-scope");
  if (!text.includes("body.is-printing-survey")) issues.push("survey-scope");
  const printMedia = text.slice(text.indexOf("@media print"));
  if (!/\.print-host[\s\S]*display:\s*block !important/.test(printMedia)) issues.push("print-host");
  if (/\.print-host[^{]*\{[^}]*display:\s*none/.test(printMedia)) issues.push("print-host-hidden");
  return issues;
}
