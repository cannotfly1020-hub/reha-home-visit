/** 画面の選択欄・実測フォーム・保存済み一覧。印刷DOMは扱わない。 */

export function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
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

export function fillChoiceFields(h, { careLevels, roles, participants }) {
  const care = document.getElementById("care-level");
  care.append(h("option", { value: "" }, "選択してください"));
  for (const level of careLevels) care.append(h("option", { value: level }, level));
  const role = document.getElementById("therapist-role");
  role.append(h("option", { value: "" }, "未選択"));
  for (const item of roles) role.append(h("option", { value: item }, item));
  const list = document.getElementById("participant-list");
  for (const name of participants) {
    const input = h("input", { type: "checkbox", "data-participant": name });
    list.append(h("label", { class: "check" }, [input, name]));
  }
}

function fieldLabel(field) {
  return field.unit ? `${field.label}（${field.unit}）` : field.label;
}

export function fillMeasureFields(h, groups) {
  const root = document.getElementById("measure-root");
  root.replaceChildren();
  for (const group of groups) {
    const grid = h("div", { class: "form-grid" });
    for (const field of group.fields) {
      const input = h("input", {
        type: "text",
        "data-bind": `measurements.${group.id}.${field.key}`,
        placeholder: field.placeholder || "",
        autocomplete: "off",
        inputmode: field.unit === "cm" ? "decimal" : "text",
      });
      const label = h("label", {}, [h("span", {}, fieldLabel(field)), input]);
      const nodes = [label];
      if (field.suggestions?.length) {
        const listId = `dl-${group.id}-${field.key}`;
        input.setAttribute("list", listId);
        const dataList = h("datalist", { id: listId });
        const chips = h("div", { class: "quick-chips" });
        for (const suggestion of field.suggestions) {
          dataList.append(h("option", { value: suggestion }));
          const chip = h("button", { type: "button", class: "chip quick-chip", "data-measure-chip": suggestion }, suggestion);
          chip.dataset.bindTarget = `measurements.${group.id}.${field.key}`;
          chips.append(chip);
        }
        label.append(dataList);
        nodes.push(chips);
      }
      grid.append(h("div", { class: "field" }, nodes));
    }
    root.append(h("fieldset", { class: "measure-card" }, [h("legend", {}, group.title), grid]));
  }
}

function matchesQuery(item, query, formatJaDate) {
  if (!query) return true;
  const hay = [item.patientName, item.patientKana, item.patientId, item.surveyDate, formatJaDate(item.surveyDate), (item.surveyDate || "").replaceAll("-", "/")]
    .join(" ")
    .toLowerCase();
  return hay.includes(String(query).toLowerCase());
}

export function fillSavedReportList(h, items, query, currentId, formatJaDate, formatDateTime) {
  const filtered = items.filter((item) => matchesQuery(item, query, formatJaDate));
  const body = document.getElementById("list-body");
  document.getElementById("list-count").textContent = `${filtered.length}件 / 全${items.length}件`;
  body.replaceChildren();
  if (!filtered.length) {
    body.append(h("p", { class: "empty-photos" }, items.length ? "一致する報告書がありません。" : "保存済みの報告書はまだありません。"));
    return;
  }
  for (const item of filtered) {
    const name = item.patientName && item.patientName.trim() ? item.patientName.trim() : "（氏名未入力）";
    const current = currentId && item.id === currentId;
    body.append(
      h("article", { class: current ? "list-item is-current" : "list-item" }, [
        h("div", {}, [
          h("h3", {}, name),
          item.patientKana ? h("p", { class: "list-kana" }, item.patientKana) : null,
          h(
            "p",
            { class: "list-meta" },
            [
              formatJaDate(item.surveyDate) || "調査日未入力",
              item.patientId ? `ID ${item.patientId}` : "ID未入力",
              `写真${(item.photos || []).length}枚`,
              `更新 ${formatDateTime(item.updatedAt)}`,
              current ? "編集中" : "",
            ]
              .filter(Boolean)
              .join(" · "),
          ),
          item.diseaseName ? h("p", { class: "list-disease" }, item.diseaseName) : null,
        ]),
        h("div", { class: "list-actions" }, [
          h("button", { type: "button", class: "btn btn-primary btn-small", "data-list-action": "load", "data-id": item.id }, "読み込む"),
          h("button", { type: "button", class: "btn btn-secondary btn-small", "data-list-action": "dup", "data-id": item.id }, "複製"),
          h("button", { type: "button", class: "btn btn-danger btn-small", "data-list-action": "del", "data-id": item.id }, "削除"),
        ]),
      ]),
    );
  }
}
