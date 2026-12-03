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
  "廊下・動線",
  "トイレ",
  "浴室・脱衣所",
  "寝室・居室",
  "階段・その他",
];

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
  トイレ: [
    "便座の立ち座りにL字手すり（または縦手すり）の設置を提案",
    "開口幅が狭く、介助や福祉用具の出入りに制限あり",
    "便座高の調整（補高便座）を検討",
    "開き戸から引き戸への変更を検討",
    "トイレ内の方向転換スペースが不足している",
    "夜間はポータブルトイレの使用を検討",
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
        placeholder: "引き戸",
        suggestions: ["開き戸", "引き戸", "折れ戸", "自動ドア"],
      },
      { key: "width", label: "有効幅", unit: "cm", placeholder: "80" },
      {
        key: "handrail",
        label: "手すり",
        placeholder: "なし",
        suggestions: ["なし", "あり", "あり（縦）", "あり（横）", "あり（両側）"],
      },
    ],
  },
  {
    id: "corridor",
    title: "廊下・居室",
    fields: [
      { key: "width", label: "廊下幅", unit: "cm", placeholder: "85" },
      { key: "threshold", label: "敷居段差", unit: "cm", placeholder: "2" },
      {
        key: "flooring",
        label: "床材",
        placeholder: "フローリング",
        suggestions: ["フローリング", "畳", "クッションフロア", "カーペット", "タイル", "Pタイル"],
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
        placeholder: "洋式",
        suggestions: ["洋式", "和式", "洋式（補高便座）"],
      },
      { key: "seatHeight", label: "便座高さ", unit: "cm", placeholder: "42" },
      {
        key: "transfer",
        label: "立ち座り・手すり",
        placeholder: "L字手すりあり",
        suggestions: ["手すりなし", "縦手すりあり", "L字手すりあり", "立ち座り自立", "立ち座りに介助が必要"],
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
        suggestions: ["ベッド", "布団", "介護ベッド", "ベッドと布団"],
      },
      { key: "height", label: "高さ", unit: "cm", placeholder: "40" },
      { key: "nightRoute", label: "夜間動線", placeholder: "寝室からトイレまで伝い歩き" },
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
