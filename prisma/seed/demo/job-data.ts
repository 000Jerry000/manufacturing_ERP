/**
 * 図面をもらって 1 件ずつ作る、受託加工の仕事。見積で工程を計算し、その工程がそのまま指示書になる。
 * 日付は、scenario.ts と同じく、今日から数えた稼働日で表す。
 */

/** 社内の工程は [工程, 段取り(分), 1 個あたりの加工(分), 注意点]、外注は [工程, 仕入先, 単価, 日数, 加工の指示] */
export type JobStep =
  | [process: string, setup: number, run: number, notes?: string]
  | [process: string, supplier: string, price: number, days: number, notes: string];

type Part = {
  name: string;
  drawing: string;
  /** 見積に入れる、1 個あたりの材料費 */
  materialCost: number;
  /** 材料を買う仕入先と、注文書に書く品名と寸法 */
  material: { supplier: string; name: string; specification: string };
  steps: JobStep[];
};

export const PARTS = {
  SHAFT: {
    name: "昇降装置 駆動軸",
    drawing: "HN-1042",
    materialCost: 1350,
    material: { supplier: "S0001", name: "丸鋼 S45C φ30 切断材", specification: "L=262 ±1" },
    steps: [
      ["OP020", 45, 9, "センター穴は残す"],
      ["OP040", 30, 5, "軸受部 φ25 h6。研削後は素手で触らない"],
      ["OP060", "S0007", 280, 4, "無電解ニッケルめっき 膜厚 5〜8μm。軸受部も含む"],
      ["OP090", 5, 1.5, "全数、軸受部の外径を測定"],
    ],
  },
  BRACKET: {
    name: "センサー取付ブラケット",
    drawing: "HK-210-3",
    materialCost: 420,
    material: { supplier: "S0002", name: "アルミ板 A5052 t12", specification: "64×92 切断材" },
    steps: [
      ["OP030", 60, 6, "基準面からの穴位置 ±0.05"],
      ["OP070", 5, 2, "糸面取り"],
      ["OP060", "S0007", 120, 4, "白アルマイト 膜厚 10μm"],
      ["OP090", 5, 0.8],
    ],
  },
  LENS: {
    name: "鏡筒ベースリング",
    drawing: "ASG-0508-B",
    materialCost: 1850,
    material: { supplier: "S0002", name: "アルミ丸棒 A6061 φ90", specification: "L=34 切断材" },
    steps: [
      ["OP020", 45, 14, "内径 H7 は仕上げ代を残し、測定してから仕上げる"],
      ["OP030", 60, 7],
      ["OP060", "S0007", 260, 5, "黒アルマイト つや消し。内径はマスキング"],
      ["OP090", 10, 3, "内径と同軸度を全数測定"],
    ],
  },
  PLATE: {
    name: "位置決めプレート",
    drawing: "SR-J300",
    materialCost: 8600,
    material: { supplier: "S0001", name: "平鋼 S50C t25", specification: "255×305 六面フライス" },
    steps: [
      ["OP030", 90, 48],
      ["OP050", "S0008", 1600, 5, "高周波焼入れ HRC50〜55。摺動面のみ"],
      ["OP040", 30, 22, "平面度 0.01"],
      ["OP090", 10, 10],
    ],
  },
  HEATSINK: {
    name: "制御盤 放熱プレート",
    drawing: "YD-77-01",
    materialCost: 980,
    material: { supplier: "S0002", name: "アルミ板 A1050 t20", specification: "120×160 切断材" },
    steps: [
      ["OP030", 60, 5.5, "フィンの溝は一方向に送る"],
      ["OP035", 20, 2],
      ["OP070", 5, 1.5],
      ["OP090", 5, 0.6],
    ],
  },
  ARM: {
    name: "搬送アーム 溶接ブラケット",
    drawing: "MD-A-118",
    materialCost: 3900,
    material: { supplier: "S0001", name: "一般構造用鋼板 SS400 t9", specification: "レーザー切断 3点組" },
    steps: [
      ["OP045", 20, 18, "仮付けのあとに直角度を確認"],
      ["OP030", 60, 15],
      ["OP060", "S0007", 650, 5, "三価クロメート"],
      ["OP080", 15, 12, "ブッシュを圧入"],
      ["OP090", 5, 4],
    ],
  },
  FLANGE: {
    name: "カップリングフランジ",
    drawing: "AO-CF-62",
    materialCost: 2400,
    material: { supplier: "S0001", name: "丸鋼 SCM435 φ100", specification: "L=42 切断材" },
    steps: [
      ["OP020", 45, 12],
      ["OP050", "S0008", 420, 4, "焼入れ焼戻し HRC28〜32"],
      ["OP030", 60, 8],
      ["OP090", 5, 2],
    ],
  },
  COVER: {
    name: "ポンプカバー",
    drawing: "KH-P-0331",
    materialCost: 1250,
    material: { supplier: "S0003", name: "ステンレス丸棒 SUS304 φ75", specification: "L=28 切断材" },
    steps: [
      ["OP020", 45, 10, "ビビリに注意。送りを落として仕上げる"],
      ["OP035", 20, 3],
      ["OP070", 5, 2],
      ["OP090", 5, 1.2],
    ],
  },
  VALVE: {
    name: "切替バルブブロック",
    drawing: "TN-VB-12",
    materialCost: 2950,
    material: { supplier: "S0001", name: "角鋼 S45C □60", specification: "L=82 切断材" },
    steps: [
      ["OP030", 60, 18, "交差穴のバリを残さない"],
      ["OP070", 5, 4],
      ["OP060", "S0007", 340, 4, "四三酸化鉄皮膜(黒染め)"],
      ["OP090", 10, 3, "全数、エアーで漏れを確認"],
    ],
  },
  /** 外注だけで完成する製品 */
  GEAR: {
    name: "減速機 平歯車(支給材)",
    drawing: "FT-G-45",
    materialCost: 1700,
    material: { supplier: "S0001", name: "丸鋼 SCM415 φ95", specification: "L=22 切断材" },
    steps: [
      ["OP040", "S0009", 2300, 8, "歯切りと歯研。JIS 5級"],
      ["OP050", "S0008", 380, 4, "浸炭焼入れ HRC58〜62"],
    ],
  },
} satisfies Record<string, Part>;

type PartKey = keyof typeof PARTS;

export type JobSeed = {
  /** 受注した日(何稼働日前か)。受注していない見積では、見積を作った日 */
  day: number;
  customer: string;
  part: PartKey;
  quantity: number;
  /** 受注から納期までの稼働日 */
  lead: number;
  subject?: string;
  /** 管理費と利益の割合(%) */
  rate?: number;
  /** 見込みと比べた加工の時間。1 を超えると、見積より多く時間がかかる */
  pace?: number;
  /** 材料の手持ちがあり、注文書を出さない */
  hasMaterial?: boolean;
  inquiry?: string;
  /** PLANNED は指示書をまだ発行していない。SUBMITTED、APPROVED、DRAFT は、受注していない見積の状態 */
  outcome?: "PLANNED" | "SUBMITTED" | "APPROVED" | "DRAFT";
};

/** 見積を作ってから受注するまでの稼働日 */
export const QUOTED_BEFORE = 4;

export const JOBS: JobSeed[] = [
  { day: 60, customer: "C0001", part: "SHAFT", quantity: 30, lead: 19 },
  { day: 57, customer: "C0007", part: "BRACKET", quantity: 60, lead: 18 },
  { day: 54, customer: "C0012", part: "LENS", quantity: 25, lead: 21 },
  { day: 51, customer: "C0004", part: "PLATE", quantity: 6, lead: 20 },
  { day: 48, customer: "C0009", part: "HEATSINK", quantity: 80, lead: 16 },
  // 溶接のひずみを直すのに手間がかかり、赤字になった
  { day: 45, customer: "C0005", part: "ARM", quantity: 16, lead: 22, rate: 8, pace: 1.75 },
  { day: 42, customer: "C0011", part: "GEAR", quantity: 40, lead: 22 },
  { day: 39, customer: "C0002", part: "FLANGE", quantity: 30, lead: 20 },
  { day: 36, customer: "C0001", part: "SHAFT", quantity: 40, lead: 20, subject: "昇降装置 駆動軸 2回目" },
  { day: 33, customer: "C0013", part: "COVER", quantity: 45, lead: 17 },
  { day: 30, customer: "C0003", part: "VALVE", quantity: 24, lead: 20 },
  { day: 27, customer: "C0007", part: "BRACKET", quantity: 80, lead: 19, subject: "センサー取付ブラケット 追加分" },
  { day: 24, customer: "C0012", part: "LENS", quantity: 20, lead: 21, subject: "鏡筒ベースリング 量産試作", pace: 0.9 },
  { day: 21, customer: "C0009", part: "HEATSINK", quantity: 60, lead: 17, hasMaterial: true },
  { day: 18, customer: "C0004", part: "PLATE", quantity: 5, lead: 22 },
  { day: 15, customer: "C0005", part: "ARM", quantity: 12, lead: 22, rate: 25, subject: "搬送アーム 溶接ブラケット 改良品" },
  { day: 12, customer: "C0002", part: "FLANGE", quantity: 24, lead: 21 },
  { day: 9, customer: "C0013", part: "COVER", quantity: 50, lead: 18 },
  { day: 7, customer: "C0011", part: "GEAR", quantity: 30, lead: 22 },
  { day: 5, customer: "C0001", part: "SHAFT", quantity: 35, lead: 22, subject: "昇降装置 駆動軸 3回目" },
  // 指示書はできていて、発行を待っている
  { day: 3, customer: "C0003", part: "VALVE", quantity: 30, lead: 23, outcome: "PLANNED" },
  // 最後の日の受注は、指示書をまだ作っていない
  { day: 1, customer: "C0007", part: "BRACKET", quantity: 100, lead: 20, subject: "センサー取付ブラケット 来月分" },
  // docs/demo.md の 15 分の手順で、受注から入金まで進める見積
  { day: 3, customer: "C0012", part: "LENS", quantity: 20, lead: 20, subject: "鏡筒ベースリング 追加分", inquiry: "前回と同じ仕様で、年内に追加したい。", outcome: "SUBMITTED" },
  { day: 2, customer: "C0002", part: "FLANGE", quantity: 60, lead: 20, subject: "カップリングフランジ 年度末分", outcome: "APPROVED" },
  { day: 1, customer: "C0004", part: "PLATE", quantity: 10, lead: 20, subject: "位置決めプレート 増設ライン分", outcome: "DRAFT" },
];
