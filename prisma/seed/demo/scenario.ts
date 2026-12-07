/**
 * デモの受注と見積。日付は、今日から数えた稼働日で表す。
 * いつ登録しても、最後の数日に「承認待ち」や「計画待ち」の伝票が残るようにしている。
 */

/** [製品, 数量, 受注から納期までの稼働日] */
type LineSeed = [product: string, quantity: number, leadDays: number];

export type OrderSeed = {
  /** 受注した日(何稼働日前か) */
  day: number;
  customer: string;
  lines: LineSeed[];
  /** 見積から始まった受注で、受注の何稼働日前に見積を作ったか */
  quoted?: number;
  subject?: string;
  /** 省略すると確定する */
  outcome?: "DRAFT" | "CANCELLED";
};

export const ORDERS: OrderSeed[] = [
  { day: 124, customer: "C0013", lines: [["P00006", 600, 12]] },
  { day: 123, customer: "C0006", lines: [["P00011", 300, 13]] },
  { day: 122, customer: "C0009", lines: [["P00016", 600, 13]] },
  { day: 121, customer: "C0010", lines: [["P00014", 250, 18]] },
  { day: 120, customer: "C0005", lines: [["P00008", 70, 19]] },
  { day: 119, customer: "C0015", lines: [["P00001", 120, 14]] },
  { day: 118, customer: "C0012", lines: [["P00009", 110, 18]] },
  { day: 117, customer: "C0004", lines: [["P00012", 700, 16]] },
  { day: 116, customer: "C0011", lines: [["P00018", 80, 20]] },
  { day: 114, customer: "C0006", lines: [["P00010", 200, 19], ["P00011", 300, 19]] },
  { day: 112, customer: "C0002", lines: [["P00002", 60, 27]] },
  { day: 111, customer: "C0004", lines: [["P00012", 800, 23]] },
  { day: 109, customer: "C0013", lines: [["P00006", 500, 18]] },
  { day: 107, customer: "C0003", lines: [["P00003", 150, 31], ["P00004", 150, 27]], quoted: 6, subject: "新型バルブ 量産初回分" },
  { day: 105, customer: "C0009", lines: [["P00016", 400, 19]] },
  { day: 103, customer: "C0005", lines: [["P00007", 80, 25]], quoted: 8 },
  { day: 101, customer: "C0008", lines: [["P00027", 16, 29]], quoted: 10, subject: "圧入工程の治具更新" },
  { day: 99, customer: "C0012", lines: [["P00009", 120, 25]] },
  { day: 97, customer: "C0001", lines: [["P00028", 40, 33]], quoted: 9, subject: "搬送ユニット増設分" },
  { day: 95, customer: "C0007", lines: [["P00005", 180, 23]] },
  { day: 93, customer: "C0006", lines: [["P00030", 100, 27]], quoted: 7 },
  { day: 91, customer: "C0011", lines: [["P00018", 90, 27]], quoted: 8 },
  { day: 89, customer: "C0013", lines: [["P00017", 75, 25]] },
  { day: 88, customer: "C0010", lines: [["P00014", 300, 31]], quoted: 12, subject: "機体部品 スペーサー第1ロット" },
  { day: 86, customer: "C0004", lines: [["P00013", 100, 29]], quoted: 10 },
  { day: 84, customer: "C0014", lines: [["P00029", 40, 31]], quoted: 6 },
  { day: 82, customer: "C0002", lines: [["P00002", 50, 27]] },
  { day: 80, customer: "C0004", lines: [["P00012", 500, 21], ["P00012", 500, 35]], subject: "コネクタピン 2回分納" },
  { day: 78, customer: "C0015", lines: [["P00001", 60, 17]] },
  { day: 76, customer: "C0009", lines: [["P00015", 150, 32], ["P00016", 300, 19]], quoted: 7 },
  { day: 74, customer: "C0005", lines: [["P00008", 110, 31]], quoted: 9, subject: "アーム先端フランジ 量産分" },
  { day: 72, customer: "C0006", lines: [["P00010", 250, 19]] },
  { day: 70, customer: "C0008", lines: [["P00025", 12, 29]], quoted: 12, subject: "加工ライン向け固定治具" },
  { day: 68, customer: "C0003", lines: [["P00004", 200, 27]] },
  { day: 66, customer: "C0013", lines: [["P00006", 300, 18], ["P00006", 300, 30]], subject: "ノズルボディ 2回分納" },
  { day: 64, customer: "C0012", lines: [["P00009", 160, 25]] },
  { day: 63, customer: "C0011", lines: [["P00018", 40, 29]], outcome: "CANCELLED" },
  { day: 62, customer: "C0007", lines: [["P00005", 200, 23]], quoted: 5 },
  { day: 60, customer: "C0001", lines: [["P00026", 16, 29], ["P00001", 100, 19]], quoted: 10, subject: "検査治具と交換用シャフト" },
  { day: 58, customer: "C0010", lines: [["P00014", 270, 31]] },
  { day: 56, customer: "C0011", lines: [["P00018", 100, 27]] },
  { day: 54, customer: "C0002", lines: [["P00002", 40, 27], ["P00002", 40, 39]], subject: "スピンドルシャフト 2回分納" },
  { day: 52, customer: "C0014", lines: [["P00028", 30, 32]], quoted: 8 },
  { day: 50, customer: "C0004", lines: [["P00013", 120, 29], ["P00012", 600, 23]] },
  { day: 48, customer: "C0005", lines: [["P00007", 100, 25]] },
  { day: 46, customer: "C0006", lines: [["P00030", 120, 27], ["P00011", 375, 19]] },
  { day: 44, customer: "C0009", lines: [["P00016", 500, 19]] },
  { day: 42, customer: "C0003", lines: [["P00003", 180, 31]], quoted: 6 },
  { day: 40, customer: "C0013", lines: [["P00017", 90, 25]] },
  { day: 38, customer: "C0008", lines: [["P00027", 20, 29]], quoted: 9 },
  { day: 37, customer: "C0012", lines: [["P00009", 140, 25]] },
  { day: 35, customer: "C0015", lines: [["P00001", 80, 17]] },
  { day: 33, customer: "C0007", lines: [["P00005", 220, 23]] },
  { day: 31, customer: "C0001", lines: [["P00029", 50, 31]], quoted: 8 },
  { day: 29, customer: "C0004", lines: [["P00012", 900, 21]] },
  { day: 27, customer: "C0006", lines: [["P00010", 220, 19], ["P00011", 270, 19]] },
  { day: 25, customer: "C0010", lines: [["P00014", 330, 31]], quoted: 10 },
  { day: 23, customer: "C0002", lines: [["P00002", 70, 27]] },
  { day: 21, customer: "C0011", lines: [["P00018", 110, 27]], quoted: 7 },
  { day: 19, customer: "C0013", lines: [["P00006", 700, 19]] },
  { day: 17, customer: "C0005", lines: [["P00008", 130, 31]], quoted: 6 },
  { day: 15, customer: "C0009", lines: [["P00015", 160, 32], ["P00016", 350, 19]] },
  { day: 13, customer: "C0003", lines: [["P00004", 220, 27]] },
  { day: 11, customer: "C0014", lines: [["P00028", 35, 32]], quoted: 7 },
  { day: 10, customer: "C0012", lines: [["P00009", 150, 25]] },
  { day: 8, customer: "C0008", lines: [["P00025", 14, 29]], quoted: 9 },
  { day: 7, customer: "C0006", lines: [["P00030", 110, 27]] },
  { day: 5, customer: "C0007", lines: [["P00005", 200, 23]] },
  { day: 4, customer: "C0013", lines: [["P00017", 100, 25]], quoted: 6 },
  { day: 3, customer: "C0001", lines: [["P00026", 20, 30]], quoted: 8 },
  { day: 2, customer: "C0004", lines: [["P00013", 110, 29]] },
  // 最後の日の受注は、生産計画をまだ立てていない
  { day: 1, customer: "C0005", lines: [["P00007", 90, 25]] },
  // 与信限度額を超えるため、承認待ちになる
  { day: 1, customer: "C0015", lines: [["P00028", 60, 35]], subject: "展示機の量産化" },
  { day: 1, customer: "C0002", lines: [["P00002", 60, 29]], outcome: "DRAFT" },
];

export type QuotationSeed = {
  day: number;
  customer: string;
  subject: string;
  /** 登録済の製品か、まだ登録していない品名 */
  lines: { product?: string; name?: string; quantity: number; unitPrice?: number }[];
  inquiry?: string;
} & (
  | { outcome: "LOST"; reason: string; after: number }
  | { outcome: "REJECTED"; reason: string }
  | { outcome: "SUBMITTED" | "APPROVED" | "PENDING" | "DRAFT" }
);

/** 受注に至っていない見積 */
export const QUOTATIONS: QuotationSeed[] = [
  { day: 98, customer: "C0011", subject: "カムプレート 年間契約", lines: [{ product: "P00018", quantity: 1200, unitPrice: 5100 }], inquiry: "年間 1,200 枚での単価を知りたい。", outcome: "LOST", reason: "価格が他社より高かったため", after: 15 },
  { day: 79, customer: "C0007", subject: "防水センサーハウジング 試作", lines: [{ name: "防水センサーハウジング 試作品", quantity: 5, unitPrice: 28000 }], inquiry: "図面は検討中。概算でよい。", outcome: "LOST", reason: "先方の開発計画が中止になったため", after: 20 },
  { day: 55, customer: "C0014", subject: "エアチャックユニット 追加分", lines: [{ product: "P00029", quantity: 40 }], outcome: "LOST", reason: "希望の納期に間に合わなかったため", after: 8 },
  { day: 34, customer: "C0012", subject: "大口径レンズ鏡筒 試作", lines: [{ name: "レンズ鏡筒 φ62 試作品", quantity: 10, unitPrice: 18500 }], outcome: "LOST", reason: "ほかの会社に決まったため", after: 12 },
  // 返事がないまま、有効期限(30 日)を過ぎている
  { day: 30, customer: "C0002", subject: "スピンドルシャフト 補用品", lines: [{ product: "P00002", quantity: 12 }], inquiry: "保守部品として在庫したい。", outcome: "SUBMITTED" },
  { day: 14, customer: "C0008", subject: "振れ検査の自動化治具", lines: [{ name: "自動振れ検査治具", quantity: 2, unitPrice: 480000 }, { product: "P00027", quantity: 4 }], inquiry: "来期の設備投資として検討中。", outcome: "SUBMITTED" },
  { day: 9, customer: "C0010", subject: "スペーサー 第4ロット", lines: [{ product: "P00014", quantity: 300, unitPrice: 2550 }], outcome: "SUBMITTED" },
  { day: 6, customer: "C0001", subject: "リニアスライダーユニット 更新分", lines: [{ product: "P00028", quantity: 25 }], outcome: "SUBMITTED" },
  // docs/workflow.md のデモの手順で、受注から入金まで進める見積
  { day: 5, customer: "C0013", subject: "ノズルボディ 増産分", lines: [{ product: "P00006", quantity: 800, unitPrice: 920 }], inquiry: "新しいラインの立ち上げに合わせて増産したい。", outcome: "SUBMITTED" },
  { day: 4, customer: "C0003", subject: "バルブスプール 増産分", lines: [{ product: "P00003", quantity: 300, unitPrice: 3750 }], outcome: "APPROVED" },
  { day: 3, customer: "C0009", subject: "電極端子 めっき仕様の追加", lines: [{ name: "電極端子 真鍮(金めっき)", quantity: 200, unitPrice: 1480 }], outcome: "REJECTED", reason: "めっき費の根拠を、外注先の見積で確認してください。" },
  { day: 1, customer: "C0005", subject: "ロボットアームフランジ 次期モデル", lines: [{ product: "P00008", quantity: 150, unitPrice: 7600 }], outcome: "PENDING" },
  { day: 1, customer: "C0013", subject: "ポンプ主軸とノズルの一括手配", lines: [{ product: "P00017", quantity: 60 }, { product: "P00006", quantity: 600, unitPrice: 920 }], outcome: "PENDING" },
  { day: 1, customer: "C0006", subject: "搬送ローラー軸 来期分", lines: [{ product: "P00010", quantity: 500, unitPrice: 2300 }], outcome: "DRAFT" },
];

/** [検査項目, 下限, 上限, 単位]。下限がない項目は空文字にする */
export const MEASUREMENTS: Record<string, [name: string, lower: string, upper: string, unit: string][]> = {
  P00001: [["外径 φ12", "11.982", "11.994", "mm"], ["全長", "179.9", "180.1", "mm"], ["表面粗さ Ra", "", "0.4", "μm"]],
  P00002: [["軸受部 外径 φ40", "39.984", "40", "mm"], ["全長", "309.9", "310.1", "mm"], ["振れ", "", "0.01", "mm"], ["硬度", "45", "50", "HRC"]],
  P00003: [["外径 φ16", "15.994", "16", "mm"], ["円筒度", "", "0.003", "mm"], ["硬度", "56", "60", "HRC"]],
  P00004: [["内径 φ16", "16.005", "16.012", "mm"], ["外径 φ32", "31.975", "32", "mm"], ["全長", "84.95", "85.05", "mm"]],
  P00005: [["内径 φ14", "14", "14.018", "mm"], ["全長", "39.9", "40.1", "mm"], ["ねじ M18×1 ゲージ", "", "", ""]],
  P00006: [["噴口径 φ0.8", "0.79", "0.81", "mm"], ["全長", "37.9", "38.1", "mm"]],
  P00007: [["外径 φ22", "21.979", "22", "mm"], ["全長", "134.9", "135.1", "mm"], ["表面粗さ Ra", "", "0.2", "μm"]],
  P00008: [["取付穴の位置度", "", "0.05", "mm"], ["インロー径 φ50", "49.975", "50", "mm"], ["平面度", "", "0.02", "mm"]],
  P00009: [["内径 φ34", "34", "34.025", "mm"], ["同軸度", "", "0.015", "mm"]],
  P00010: [["軸端 外径 φ20", "19.979", "20", "mm"], ["全長", "349.8", "350.2", "mm"]],
  P00011: [["穴間距離", "59.95", "60.05", "mm"], ["穴径 φ12", "12", "12.018", "mm"]],
  P00012: [["外径 φ6", "5.988", "6", "mm"], ["全長", "31.95", "32.05", "mm"]],
  P00013: [["把持部の幅", "7.98", "8.02", "mm"], ["表面粗さ Ra", "", "0.4", "μm"]],
  P00014: [["厚さ", "2.98", "3.02", "mm"], ["平行度", "", "0.01", "mm"]],
  P00015: [["外径 φ18", "17.95", "18", "mm"], ["厚さ", "19.95", "20.05", "mm"]],
  P00016: [["外径 φ16", "15.95", "16", "mm"], ["ねじ M6 ゲージ", "", "", ""]],
  P00017: [["外径 φ38", "37.984", "38", "mm"], ["全長", "214.9", "215.1", "mm"], ["振れ", "", "0.015", "mm"]],
  P00018: [["カム溝の幅", "10", "10.015", "mm"], ["硬度", "50", "55", "HRC"]],
};

/** ユニットや治具など、寸法より動作を確かめる製品 */
export const DEFAULT_MEASUREMENTS: [name: string, lower: string, upper: string, unit: string][] = [
  ["主要寸法", "", "", ""],
  ["動作の確認", "", "", ""],
];
