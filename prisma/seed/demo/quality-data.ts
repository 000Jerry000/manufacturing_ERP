import type { CorrectiveActionType, DefectDisposition } from "@/generated/prisma/client";

/** 検査基準の項目。規格がない項目は、合格の基準を文章で書く */
type ItemSeed =
  | { name: string; method: string; lower?: string; upper: string; unit: string }
  | { name: string; method: string; criteria: string };

const size = (name: string, lower: string, upper: string, method = "マイクロメーター"): ItemSeed => ({ name, method, lower, upper, unit: "mm" });
const within = (name: string, upper: string, unit: string, method: string): ItemSeed => ({ name, method, upper, unit });
const check = (name: string, criteria: string, method = "目視"): ItemSeed => ({ name, method, criteria });

const length = (lower: string, upper: string) => size("全長", lower, upper, "ノギス");
const roughness = (upper: string) => within("表面粗さ Ra", upper, "μm", "表面粗さ計");
const hardness = (lower: string, upper: string): ItemSeed => ({ name: "硬度", method: "ロックウェル硬度計", lower, upper, unit: "HRC" });
const appearance = check("外観", "きず、打痕、バリがない");

/** 最終検査の基準。書いていない製品(ユニットや治具など)は、動作を確かめる基準にする */
export const FINAL_STANDARDS: Record<string, ItemSeed[]> = {
  P00001: [size("外径 φ12", "11.982", "11.994"), length("179.9", "180.1"), roughness("0.4"), appearance],
  P00002: [size("軸受部 外径 φ40", "39.984", "40"), length("309.9", "310.1"), within("振れ", "0.01", "mm", "ダイヤルゲージ"), hardness("45", "50"), appearance],
  P00003: [size("外径 φ16", "15.994", "16"), within("円筒度", "0.003", "mm", "真円度測定機"), hardness("56", "60"), appearance],
  P00004: [size("内径 φ16", "16.005", "16.012", "エアマイクロメーター"), size("外径 φ32", "31.975", "32"), length("84.95", "85.05"), appearance],
  P00005: [size("内径 φ14", "14", "14.018", "シリンダーゲージ"), length("39.9", "40.1"), check("ねじ M18×1", "通り側が通り、止まり側が2山以内で止まる", "ねじゲージ"), appearance],
  P00006: [size("噴口径 φ0.8", "0.79", "0.81", "ピンゲージ"), length("37.9", "38.1"), appearance],
  P00007: [size("外径 φ22", "21.979", "22"), length("134.9", "135.1"), roughness("0.2"), appearance],
  P00008: [within("取付穴の位置度", "0.05", "mm", "三次元測定機"), size("インロー径 φ50", "49.975", "50"), within("平面度", "0.02", "mm", "ダイヤルゲージ"), appearance],
  P00009: [size("内径 φ34", "34", "34.025", "シリンダーゲージ"), within("同軸度", "0.015", "mm", "真円度測定機"), appearance],
  P00010: [size("軸端 外径 φ20", "19.979", "20"), length("349.8", "350.2"), appearance],
  P00011: [size("穴間距離", "59.95", "60.05", "三次元測定機"), size("穴径 φ12", "12", "12.018", "ピンゲージ"), appearance],
  P00012: [size("外径 φ6", "5.988", "6"), length("31.95", "32.05"), appearance],
  P00013: [size("把持部の幅", "7.98", "8.02"), roughness("0.4"), appearance],
  P00014: [size("厚さ", "2.98", "3.02"), within("平行度", "0.01", "mm", "ダイヤルゲージ"), appearance],
  P00015: [size("外径 φ18", "17.95", "18"), size("厚さ", "19.95", "20.05", "ノギス"), appearance],
  P00016: [size("外径 φ16", "15.95", "16"), check("ねじ M6", "通り側が通り、止まり側が2山以内で止まる", "ねじゲージ"), appearance],
  P00017: [size("外径 φ38", "37.984", "38"), length("214.9", "215.1"), within("振れ", "0.015", "mm", "ダイヤルゲージ"), appearance],
  P00018: [size("カム溝の幅", "10", "10.015", "ブロックゲージ"), hardness("50", "55"), appearance],
};

export const DEFAULT_STANDARD: ItemSeed[] = [
  check("主要寸法", "図面の公差に入っている", "ノギス"),
  check("動作", "引っかかりや異音がない", "手で動かして確認"),
  appearance,
];

/** 工程内検査の基準。1 ロットから 3 個を抜き取る */
export const IN_PROCESS_STANDARDS: [product: string, process: string, items: ItemSeed[]][] = [
  ["P00001", "OP020", [size("旋削後の外径", "12.15", "12.25"), appearance]],
  ["P00002", "OP020", [size("旋削後の外径", "40.25", "40.35"), length("309.95", "310.15"), appearance]],
  ["P00003", "OP020", [size("旋削後の外径", "16.2", "16.3"), appearance]],
  ["P00006", "OP020", [size("外径", "13.95", "14.05"), appearance]],
  ["P00007", "OP020", [size("旋削後の外径", "22.2", "22.3"), appearance]],
  ["P00010", "OP020", [size("軸端の外径", "19.979", "20"), appearance]],
  ["P00012", "OP020", [size("外径", "5.988", "6"), appearance]],
  ["P00017", "OP020", [size("旋削後の外径", "38.2", "38.3"), appearance]],
  ["P00008", "OP030", [size("取付穴の径", "5.5", "5.6", "ピンゲージ"), appearance]],
  ["P00018", "OP030", [size("カム溝の幅", "9.85", "9.95", "ブロックゲージ"), appearance]],
];

const certificate = check("材料証明書", "材質と溶解番号が、注文と現品に一致している", "書類の確認");
const surface = check("外観", "さび、曲がり、深いきずがない");

/** 受入検査の基準。1 回の入荷から、決めた数を抜き取る */
export const RECEIVING_STANDARDS: [material: string, sampleSize: string, items: ItemSeed[]][] = [
  ["M00002", "4", [size("外径 φ30", "29.5", "30.5", "ノギス"), surface, certificate]],
  ["M00005", "4", [size("外径 φ40", "39.5", "40.5", "ノギス"), surface, certificate]],
  ["M00006", "3", [size("外径 φ12", "11.989", "12"), surface, certificate]],
  ["M00012", "4", [size("外径 φ16", "15.957", "16"), surface, certificate]],
  ["M00015", "4", [size("外径 φ20", "19.948", "20"), surface, certificate]],
  ["M00021", "10", [size("厚さ t10", "9.8", "10.2"), surface, certificate]],
  ["M00022", "10", [size("厚さ t20", "19.7", "20.3"), surface, certificate]],
  ["M00034", "5", [size("内径 φ12", "11.992", "12", "シリンダーゲージ"), check("回転", "引っかかりや異音がない", "手で動かして確認")]],
];

/** 検査基準の改訂。項目を 1 つ加える */
export const REVISED_STANDARD = {
  day: 52,
  product: "P00006",
  item: check("噴口の縁", "バリやかえりがない", "10倍のルーペ"),
  notes: "得意先からの連絡を受けて、噴口の縁の確認を加える",
};

type ActionSeed = { type: CorrectiveActionType; description: string; result: string; verification: string; assignee: string };

export type CaseSeed = {
  description: string;
  cause: string;
  disposition: DefectDisposition;
  dispositionNotes: string;
  actions: ActionSeed[];
  /** 最後の対策が、期限を過ぎても終わっていない */
  isNeglected?: boolean;
};

/** 不良の分類ごとの、不適合の内容と対策 */
export const CASES: Record<string, CaseSeed[]> = {
  DIMENSION: [
    {
      description: "外径が上限を超えていた。同じロットの後半に集中している。",
      cause: "刃先の摩耗で外径が大きくなった。刃先を交換する個数を決めておらず、作業者の判断に任せていた。",
      disposition: "REWORK",
      dispositionNotes: "追加で切削し、規格に入ることを確認した。",
      actions: [
        { type: "IMMEDIATE", description: "同じロットの残りを全数測定する", result: "残りを全数測定し、規格を外れたものを分けた。", verification: "測定の記録を確認した。", assignee: "E0019" },
        { type: "CORRECTIVE", description: "刃先を交換する個数を決め、作業の手順書に加える", result: "100個ごとに交換すると決め、手順書を改訂した。", verification: "次のロットで、外径の変化が半分に収まった。", assignee: "E0005" },
      ],
    },
    {
      description: "初品の確認では規格内だったが、途中から寸法がずれていた。",
      cause: "機械を暖める前に加工を始めたため、熱で主軸の位置が変わった。",
      disposition: "SCRAP",
      dispositionNotes: "規格より小さく、手直しできないため廃棄した。",
      actions: [
        { type: "CORRECTIVE", description: "始業のときに15分の暖機運転を行い、チェック表に記録する", result: "チェック表を機械に掲示し、運用を始めた。", verification: "2週間分の記録がそろっていることを確認した。", assignee: "E0014" },
      ],
    },
  ],
  APPEARANCE: [
    {
      description: "加工した面に打痕が見つかった。",
      cause: "仕上げの前の部品を重ねて箱に入れていたため、運ぶときにぶつかった。",
      disposition: "SCRAP",
      dispositionNotes: "打痕が深く、手直しできないため廃棄した。",
      actions: [
        { type: "IMMEDIATE", description: "同じ箱に入れていた部品を、もう一度確認する", result: "再確認し、ほかに打痕がないことを確かめた。", verification: "確認の記録を見て、問題がないと判断した。", assignee: "E0019" },
        { type: "CORRECTIVE", description: "仕切りのある通い箱に替える", result: "仕切り付きの箱を20個用意し、仕上げの前の工程で使い始めた。", verification: "その後の3ロットで、打痕が出ていない。", assignee: "E0016" },
      ],
    },
    {
      description: "面取りした部分にバリが残っていた。",
      cause: "仕上げのブラシが摩耗していた。交換の時期を決めていなかった。",
      disposition: "REWORK",
      dispositionNotes: "手作業でバリを取り、再検査で合格した。",
      actions: [
        { type: "CORRECTIVE", description: "ブラシを毎月交換し、予備を在庫する", result: "交換日をカレンダーに登録し、予備を2本購入した。", verification: "交換の記録と、次のロットの検査結果を確認した。", assignee: "E0017" },
      ],
    },
  ],
  MATERIAL: [
    {
      description: "材料の表面に、深さ0.5mmほどのきずがあった。",
      cause: "仕入先での積み込みのときに、つり具が当たっていた。",
      disposition: "RETURN",
      dispositionNotes: "受入検査の承認で、きずのある材料を仕入先へ返品し、代替品を受け取った。",
      actions: [
        { type: "IMMEDIATE", description: "同じ入荷の残りを全数確認する", result: "残りにきずがないことを確かめた。", verification: "確認の記録を見て、使ってよいと判断した。", assignee: "E0019" },
        { type: "PREVENTIVE", description: "仕入先に、当て布を使うよう依頼する", result: "仕入先から、当て布を使う手順に変えたと回答を受けた。", verification: "次の入荷で、きずがないことを確認した。", assignee: "E0006" },
      ],
    },
  ],
  PROCESSING: [
    {
      description: "ねじ穴の加工が1か所抜けていた。",
      cause: "加工を中断したあとに、途中からプログラムを再開する位置を間違えた。",
      disposition: "REWORK",
      dispositionNotes: "追加でねじ穴を加工した。",
      actions: [
        { type: "CORRECTIVE", description: "中断したときは、その部品を最初から加工し直す決まりにする", result: "手順書を改訂し、製造部の朝礼で説明した。", verification: "作業者に聞き取り、全員が理解していることを確認した。", assignee: "E0014" },
      ],
    },
  ],
};

/** 検査や作業とは別に見つかった不適合。期限を過ぎた対策、効果の確認待ち、調査中が、いつ登録しても残る */
export const REPORTED_CASES: (CaseSeed & { day: number; category: string; product: string; customer?: string; quantity: string })[] = [
  {
    day: 57,
    category: "APPEARANCE",
    product: "P00006",
    customer: "C0013",
    quantity: "3",
    description: "納品した製品の噴口に、小さなバリが残っていると連絡を受けた。",
    cause: "噴口の縁が検査基準に入っておらず、最終検査で見落とした。",
    disposition: "REWORK",
    dispositionNotes: "返送してもらった3個のバリを取り、再納品した。",
    actions: [
      { type: "IMMEDIATE", description: "在庫のノズルボディを、ルーペで全数確認する", result: "在庫を確認し、2個のバリを取った。", verification: "確認の記録を見て、出荷してよいと判断した。", assignee: "E0019" },
      { type: "CORRECTIVE", description: "検査基準に、噴口の縁の確認を加える", result: "10倍のルーペで確認する項目を、検査基準に加えた。", verification: "改訂した基準で検査していることを確認した。", assignee: "E0018" },
    ],
  },
  {
    day: 15,
    category: "DIMENSION",
    product: "P00016",
    customer: "C0009",
    quantity: "4",
    description: "M6のねじが、途中で固くなって入らないものが混じっていると連絡を受けた。",
    cause: "タップが摩耗していた。ねじゲージでの確認が、1ロットに3個だけだった。",
    disposition: "REWORK",
    dispositionNotes: "返送してもらった4個のねじを切り直し、再納品した。",
    isNeglected: true,
    actions: [
      { type: "IMMEDIATE", description: "在庫の電極端子を、ねじゲージで全数確認する", result: "在庫を全数確認し、2個のねじを切り直した。", verification: "確認の記録を見て、出荷してよいと判断した。", assignee: "E0019" },
      { type: "PREVENTIVE", description: "タップを交換する個数を決め、作業の手順書に加える", result: "", verification: "", assignee: "E0005" },
    ],
  },
  {
    day: 6,
    category: "OTHER",
    product: "P00012",
    customer: "C0004",
    quantity: "1",
    description: "箱の中に、品名の違うラベルが1枚入っていると連絡を受けた。",
    cause: "前の製品のラベルが、梱包台に残っていた。",
    disposition: "OTHER",
    dispositionNotes: "製品は正しいことを確認し、正しいラベルを送った。",
    actions: [
      { type: "CORRECTIVE", description: "梱包を始める前に、台の上を片付けたことを確認する欄を、チェック表に加える", result: "チェック表を改訂し、使い始めた。", verification: "5日分の記録を確認した。", assignee: "E0020" },
    ],
  },
  {
    day: 1,
    category: "PROCESSING",
    product: "P00010",
    customer: "C0006",
    quantity: "2",
    description: "軸端のキー溝の位置がずれていて、組み付けられないと連絡を受けた。",
    cause: "",
    disposition: "OTHER",
    dispositionNotes: "",
    actions: [],
  },
];
