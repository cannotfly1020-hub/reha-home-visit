/** 現場調査票の印刷中は、報告書プレビューの予約も描画も止める。 */

export const PREVIEW_REFRESH_MS = 250;

export async function withFieldSheetPrint(state, runPrint, renderPrint) {
  state.printing = true;
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = 0;
  }
  try {
    await runPrint();
  } finally {
    state.printing = false;
    renderPrint();
  }
}

export function createFieldSheetController(hooks) {
  function schedulePreviewRefresh() {
    if (hooks.isPrinting()) return;
    const current = hooks.getTimer();
    if (current) clearTimeout(current);
    const timer = setTimeout(() => {
      hooks.setTimer(0);
      hooks.renderPrint();
    }, PREVIEW_REFRESH_MS);
    hooks.setTimer(timer);
  }

  async function printFieldSheet() {
    if (!hooks.hasReport()) return;
    const state = {
      get printing() {
        return hooks.isPrinting();
      },
      set printing(value) {
        hooks.setPrinting(value);
      },
      get timer() {
        return hooks.getTimer();
      },
      set timer(value) {
        hooks.setTimer(value);
      },
    };
    await withFieldSheetPrint(state, () => hooks.runPrint(), () => hooks.renderPrint());
  }

  return { schedulePreviewRefresh, printFieldSheet };
}
