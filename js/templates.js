/** 定型文・初期値。現場でそのまま貼れる短い所見だけを置く。 */

export const CLINIC = {
  name: "伊藤内科医院",
  department: "リハビリテーション部",
};

export const THERAPIST_ROLES = ["理学療法士", "作業療法士"];

export const CARE_LEVELS = [
  "申請中",
  "要支援1",
  "要支援2",
  "要介護1",
  "要介護2",
  "要介護3",
  "要介護4",
  "要介護5",
  "自立",
  "不明",
  "その他",
];

export const PARTICIPANTS = [
  "本人",
  "家族",
  "理学療法士",
  "作業療法士",
  "ケアマネジャー",
  "福祉用具専門相談員",
  "住宅改修業者",
  "MSW",
];

export const LOCATION_TAGS = [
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

/** 保存済み報告書で使われていた旧タグ。選択肢の先頭には出さず、読み込み時だけ残す。 */
export const LEGACY_LOCATION_TAGS = ["寝室・居室", "浴室・脱衣所"];

export const PHRASE_CHIPS = {
  "玄関・アプローチ": [
    "上がり框に縦手すり設置を提案",
    "式台・踏み台の設置を検討",
    "段差解消スロープの導入を検討",
    "上がり框の段差が大きく、昇降時に支持が必要",
    "ドアの開閉と有効幅に留意が必要（引き戸を検討）",
    "靴の着脱は腰掛けて行えるよう、いすの設置を提案",
  ],
  "廊下・動線": [
    "廊下幅が狭く、歩行器・車いすの通過に制限あり",
    "敷居の段差解消（撤去またはスロープ）を検討",
    "動線に沿った連続手すりの設置を提案",
    "床が滑りやすく、滑り止めの検討が必要",
    "夜間動線に足元灯・センサーライトの設置を提案",
    "家具配置を見直し、直線的な移動経路を確保",
  ],
  屋外: [
    "玄関ポーチ・アプローチの段差に屋外用連続手すりの設置を提案",
    "傾斜・段差部へのスロープ設置や踏み台の導入を検討",
    "夜間・雨天時の足元照明および滑り止め対策を提案",
    "路面の不整・砂利により歩行器・車いすの移動が困難",
    "門から玄関までの動線が長く、途中に休憩用の腰掛けを検討",
    "雨天時に滑りやすいため、滑り止めと靴の選定を提案",
  ],
  トイレ: [
    "便座の立ち座りにL字手すり（または縦手すり）の設置を提案",
    "開口幅が狭く、介助や福祉用具の出入りに制限あり",
    "便座高の調整（補高便座）を検討",
    "開き戸から引き戸への変更を検討",
    "トイレ内の方向転換スペースが不足している",
    "夜間はポータブルトイレの使用を検討",
  ],
  寝室: [
    "ベッドからの起き上がり・立ち上がり動作に手すり設置を検討",
    "夜間トイレまでの動線上に足元灯を設置",
    "布団からベッドへの変更を提案",
    "ベッドの高さ調整で立ち座りを容易にすることを提案",
    "ベッド周囲が狭く、介助・車いすの接近に制限あり",
    "ベッドサイドへのポータブルトイレ設置を検討",
  ],
  居室: [
    "椅子からの立ち上がり補助に肘掛け付き椅子・手すりを検討",
    "敷居の段差解消やコード類の整理を提案",
    "日中の生活動線確保のため家具配置を調整",
    "座面が低く立ち上がりに介助が必要なため、座面高の調整を提案",
    "伝い歩きができるよう、家具の配置と手すりの連続性を検討",
    "床の滑りや敷物のめくれがあり、固定または撤去を提案",
  ],
  台所: [
    "立位保持が困難なため調理用チェアの導入を提案",
    "シンク・コンロ周囲の動線確保と物品配置の工夫",
    "足元マットの撤去による転倒予防を提案",
    "よく使う食器・調味料を手の届く高さへ再配置することを提案",
    "調理中のふらつきに備え、シンク前への手すり設置を検討",
    "車いすで作業できるよう、シンク下に膝が入る空間を確保",
  ],
  洗面所: [
    "洗面台での立位保持のため縦手すりの設置を提案",
    "車椅子・椅子座位で洗面できるよう下部スペース・高さに配慮",
    "床の濡れによる滑り防止対策を検討",
    "洗顔・整容時のふらつきに備え、洗面台横へ椅子の設置を提案",
    "鏡の高さ・位置を座位でも確認できるよう調整を検討",
    "蛇口が回しづらく、レバー式への変更を検討",
  ],
  脱衣所: [
    "着脱衣時のふらつき防止のため椅子と縦手すりの設置を提案",
    "脱衣所入口の段差解消を検討",
    "着脱衣スペースが狭く、車いすや介助者の出入りに制限あり",
    "床が滑りやすく、滑り止めマットの設置を検討",
    "衣類の置き場を椅子の近くにまとめ、立位での動作を減らす",
    "脱衣所から浴室への段差にすのこまたは踏み台を検討",
  ],
  浴室: [
    "浴槽の出入り・立ち座り動作に浴室用縦手すり・L字手すりの設置を提案",
    "シャワーチェアおよび浴槽内すのこ（バスボード）の導入を提案",
    "洗い場の滑り止めマット設置を検討",
    "浴槽のまたぎ高さが高く、またぎ動作に介助が必要",
    "浴室入口の段差に踏み台またはすのこの設置を検討",
    "入浴時の見守りと、湯温・床の滑りへの注意を家族へ説明",
  ],
  "浴室・脱衣所": [
    "脱衣所の段差解消を提案",
    "浴室入口の段差に踏み台またはすのこを検討",
    "浴槽のまたぎ高さが高く、バスボードの使用を検討",
    "シャワーチェアと浴槽内いすの適合を確認",
    "浴室手すり（入り側・壁側）の設置を提案",
    "床が滑りやすいため、滑り止めと入浴時の見守りを推奨",
  ],
  "寝室・居室": [
    "ベッドの高さ調整で立ち座りを容易にすることを提案",
    "布団では立ち上がりが難しく、ベッドの導入を検討",
    "夜間動線（寝室からトイレ）に手すりと照明を提案",
    "ベッド周囲が狭く、介助・車いすの接近に制限あり",
    "ベッドサイドへのポータブルトイレ設置を検討",
    "起き上がりやすいよう、ベッドの向きと手すりの位置を調整",
  ],
  "階段・その他": [
    "階段昇降のため、手すりを進行方向に設置することを提案",
    "段差・階段は当面避け、1階中心の生活を提案",
    "踏み面・蹴上が大きく、昇降時の転倒リスクが高い",
    "屋外アプローチの段差にスロープ設置を検討",
    "家族へ介助方法を指導し、環境調整と併用する",
    "動作を確認のうえ、個別に手すり位置を検討",
  ],
};

export const MEASUREMENT_GROUPS = [
  {
    id: "entrance",
    title: "玄関",
    fields: [
      { key: "step", label: "上がり框段差", unit: "cm", placeholder: "18" },
      {
        key: "doorType",
        label: "ドア種別",
        memoLabel: "ドア",
        placeholder: "引き戸",
        suggestions: ["開き戸", "引き戸", "折れ戸", "自動ドア"],
      },
      { key: "width", label: "有効幅", unit: "cm", placeholder: "80" },
      {
        key: "handrail",
        label: "手すり",
        placeholder: "なし",
        suggestions: ["なし", "片側あり", "両側あり"],
      },
    ],
  },
  {
    id: "corridor",
    title: "廊下・居室",
    fields: [
      { key: "width", label: "廊下幅", unit: "cm", placeholder: "85" },
      { key: "handrail", label: "手すり", placeholder: "なし", suggestions: ["なし", "片側あり", "両側あり"] },
      { key: "threshold", label: "敷居段差", unit: "cm", placeholder: "2" },
      {
        key: "flooring",
        label: "床材",
        placeholder: "フローリング",
        suggestions: ["フローリング", "畳", "クッションフロア"],
      },
    ],
  },
  {
    id: "toilet",
    title: "トイレ",
    fields: [
      { key: "opening", label: "開口幅", unit: "cm", placeholder: "70" },
      {
        key: "type",
        label: "便器種別",
        memoLabel: "便器",
        placeholder: "洋式",
        suggestions: ["洋式", "和式", "簡易洋式"],
      },
      { key: "seatHeight", label: "便座高さ", unit: "cm", placeholder: "42" },
      {
        key: "transfer",
        label: "立ち座り・手すり",
        memoLabel: "手すり",
        placeholder: "L字手すりあり",
        suggestions: ["なし", "縦手すりあり", "L字手すりあり", "立ち座り自立", "立ち座りに介助が必要"],
      },
    ],
  },
  {
    id: "bath",
    title: "浴室・脱衣所",
    fields: [
      { key: "dressingStep", label: "脱衣所段差", unit: "cm", placeholder: "0" },
      { key: "entranceStep", label: "浴室入口段差", unit: "cm", placeholder: "8" },
      { key: "tubHeight", label: "浴槽またぎ高さ", unit: "cm", placeholder: "45" },
      {
        key: "welfare",
        label: "福祉用具適合",
        placeholder: "シャワーチェア適合",
        suggestions: ["適合", "要調整", "使用困難", "シャワーチェア適合", "バスボードを検討"],
      },
    ],
  },
  {
    id: "bedroom",
    title: "寝室",
    fields: [
      {
        key: "bedding",
        label: "寝具",
        placeholder: "ベッド",
        suggestions: ["介護用ベッド", "一般ベッド", "布団"],
      },
      { key: "height", label: "高さ", unit: "cm", placeholder: "40" },
      { key: "nightRoute", label: "夜間動線", placeholder: "寝室からトイレまで伝い歩き" },
    ],
  },
  {
    id: "outdoor",
    title: "屋外",
    fields: [
      { key: "surface", label: "通路", placeholder: "コンクリート", suggestions: ["坂道", "コンクリート", "砂利", "土"] },
      { key: "handrail", label: "手すり", placeholder: "なし", suggestions: ["なし", "片側あり", "両側あり"] },
      { key: "note", label: "その他", placeholder: "" },
    ],
  },
  {
    id: "stairs",
    title: "階段",
    fields: [
      { key: "presence", label: "階段", placeholder: "有", suggestions: ["有", "無"] },
      { key: "handrail", label: "手すり", placeholder: "なし", suggestions: ["なし", "片側あり", "両側あり"] },
      { key: "note", label: "その他", placeholder: "" },
    ],
  },
  {
    id: "living",
    title: "居室",
    fields: [
      { key: "floor", label: "階", placeholder: "一階", suggestions: ["一階", "二階"] },
      { key: "style", label: "和洋", placeholder: "洋室", suggestions: ["和室", "洋室"] },
      { key: "doorType", label: "ドア種別", memoLabel: "ドア", placeholder: "引き戸", suggestions: ["開き戸", "引き戸"] },
      { key: "note", label: "その他", placeholder: "" },
    ],
  },
  {
    id: "kitchen",
    title: "台所",
    fields: [
      { key: "counterHeight", label: "調理台の高さ", unit: "cm", placeholder: "85" },
      { key: "counterDepth", label: "調理台の奥行き", unit: "cm", placeholder: "60" },
      { key: "counterWidth", label: "調理台の幅", unit: "cm", placeholder: "120" },
      { key: "sinkHeight", label: "流し台の高さ", unit: "cm", placeholder: "80" },
      { key: "sinkDepth", label: "流し台の深さ", unit: "cm", placeholder: "20" },
      { key: "sinkWidth", label: "流し台の幅", unit: "cm", placeholder: "60" },
    ],
  },
  {
    id: "washroom",
    title: "洗面所",
    fields: [
      { key: "height", label: "洗面までの高さ", unit: "cm", placeholder: "80" },
      { key: "width", label: "幅", unit: "cm", placeholder: "60" },
      { key: "note", label: "その他", placeholder: "" },
    ],
  },
  {
    id: "dressing",
    title: "脱衣所",
    fields: [
      { key: "step", label: "段差", unit: "cm", placeholder: "0" },
      { key: "note", label: "その他", placeholder: "" },
    ],
  },
];

export function emptyMeasurements() {
  const measurements = {};
  for (const group of MEASUREMENT_GROUPS) {
    measurements[group.id] = {};
    for (const field of group.fields) measurements[group.id][field.key] = "";
  }
  return measurements;
}

export function phrasesFor(tag) {
  return PHRASE_CHIPS[tag] || [];
}

/** 場所タグから、コメントへ入れる実測メモの参照先。keys を省くとその欄の全項目。 */
const MEASUREMENT_MEMO_SOURCES = {
  "玄関・アプローチ": [{ group: "entrance" }],
  屋外: [{ group: "entrance" }],
  "廊下・動線": [{ group: "corridor" }],
  "階段・その他": [{ group: "corridor" }],
  居室: [{ group: "corridor", keys: ["threshold", "flooring"] }],
  寝室: [{ group: "bedroom" }],
  トイレ: [{ group: "toilet" }],
  浴室: [{ group: "bath" }],
  脱衣所: [{ group: "bath" }],
  洗面所: [{ group: "bath" }],
  "寝室・居室": [{ group: "bedroom" }, { group: "corridor", keys: ["threshold", "flooring"] }],
  "浴室・脱衣所": [{ group: "bath" }],
};

function memoText(value) {
  return String(value || "").trim();
}

function memoWithUnit(field, value) {
  if (!field.unit) return value;
  if (/cm|㎝|ｃｍ/i.test(value)) return value.replace(/\s+/g, "");
  return `${value}${field.unit}`;
}

function memoParts(group, values, keys) {
  const allowed = keys ? new Set(keys) : null;
  const fields = group.fields.filter((field) => !allowed || allowed.has(field.key));
  const used = new Set();
  const parts = [];
  for (const field of fields) {
    if (used.has(field.key)) continue;
    const value = memoText(values[field.key]);
    if (group.id === "bedroom" && field.key === "bedding") {
      const height = memoText(values.height);
      const heightField = group.fields.find((item) => item.key === "height");
      if (value && height && (!allowed || allowed.has("height"))) {
        parts.push(`寝具：${value}（高さ${memoWithUnit(heightField, height)}）`);
        used.add("height");
        continue;
      }
    }
    if (group.id === "toilet" && field.key === "type") {
      const seat = memoText(values.seatHeight);
      const seatField = group.fields.find((item) => item.key === "seatHeight");
      if (value && seat && (!allowed || allowed.has("seatHeight"))) {
        parts.push(`便器：${value}（便座高${memoWithUnit(seatField, seat)}）`);
        used.add("seatHeight");
        continue;
      }
    }
    if (!value) continue;
    parts.push(`${field.memoLabel || field.label}：${memoWithUnit(field, value)}`);
  }
  return parts;
}

/** 入力済みの項目だけを繋いだ実測メモ。対応がない、またはすべて空なら空文字。 */
export function measurementMemo(tag, measurements) {
  const sources = MEASUREMENT_MEMO_SOURCES[tag];
  if (!sources) return "";
  const sourceMeasurements = measurements && typeof measurements === "object" ? measurements : {};
  const parts = [];
  for (const source of sources) {
    const group = MEASUREMENT_GROUPS.find((item) => item.id === source.group);
    if (!group) continue;
    const values = sourceMeasurements[source.group] && typeof sourceMeasurements[source.group] === "object"
      ? sourceMeasurements[source.group]
      : {};
    parts.push(...memoParts(group, values, source.keys));
  }
  return parts.length ? `【実測・現状】${parts.join("／")}` : "";
}
