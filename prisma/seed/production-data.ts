import type { WarehouseFormValues } from "@/features/inventory/schema";
import type { ProcessFormValues } from "@/features/processes/schema";

export const WAREHOUSES: WarehouseFormValues[] = [
  { code: "W01", name: "材料倉庫", defaultItemType: "MATERIAL" },
  { code: "W02", name: "製品倉庫", defaultItemType: "PRODUCT" },
  { code: "W03", name: "第二倉庫", defaultItemType: "NONE" },
];

/** 倉庫の棚番と、そこに置く品目 */
export const LOCATIONS: { warehouse: string; code: string; name: string; items: string[] }[] = [
  { warehouse: "W01", code: "A-01", name: "棒材ラック 鋼材(細径)", items: ["M00001", "M00002", "M00004", "M00006"] },
  { warehouse: "W01", code: "A-02", name: "棒材ラック 鋼材(太径・平鋼)", items: ["M00003", "M00005", "M00007"] },
  { warehouse: "W01", code: "A-03", name: "棒材ラック ステンレス", items: ["M00011", "M00012", "M00013", "M00014"] },
  { warehouse: "W01", code: "A-04", name: "棒材ラック ステンレス(特殊鋼種)", items: ["M00015", "M00016"] },
  { warehouse: "W01", code: "A-05", name: "棒材ラック アルミ・真鍮", items: ["M00018", "M00019", "M00020", "M00024", "M00025"] },
  { warehouse: "W01", code: "A-06", name: "棒材ラック 樹脂", items: ["M00027", "M00029"] },
  { warehouse: "W01", code: "B-01", name: "板材棚 鋼材", items: ["M00008", "M00009", "M00010"] },
  { warehouse: "W01", code: "B-02", name: "板材棚 ステンレス・アルミ", items: ["M00017", "M00021", "M00022", "M00023"] },
  { warehouse: "W01", code: "B-03", name: "板材棚 銅・樹脂", items: ["M00026", "M00028", "M00030"] },
  { warehouse: "W01", code: "C-01", name: "部品棚 ねじ・ピン", items: ["M00031", "M00032", "M00033"] },
  { warehouse: "W01", code: "C-02", name: "部品棚 軸受・Oリング・ばね", items: ["M00034", "M00035", "M00036", "M00037"] },
  { warehouse: "W01", code: "D-01", name: "油脂保管庫", items: ["M00038", "M00039"] },
  { warehouse: "W01", code: "D-02", name: "梱包資材", items: ["M00040"] },
  { warehouse: "W02", code: "F-01", name: "部品棚 軸もの", items: ["P00001", "P00002", "P00003", "P00007", "P00010", "P00017"] },
  { warehouse: "W02", code: "F-02", name: "部品棚 丸もの", items: ["P00004", "P00005", "P00006", "P00008", "P00009", "P00013"] },
  { warehouse: "W02", code: "F-03", name: "部品棚 小物・板もの", items: ["P00011", "P00012", "P00014", "P00015", "P00016", "P00018"] },
  { warehouse: "W02", code: "H-01", name: "半製品棚", items: ["P00019", "P00020", "P00021", "P00022", "P00023", "P00024"] },
  { warehouse: "W02", code: "U-01", name: "治具・ユニット棚", items: ["P00025", "P00026", "P00027", "P00028", "P00029", "P00030"] },
  { warehouse: "W03", code: "S-01", name: "梱包資材の予備", items: ["M00040"] },
  { warehouse: "W03", code: "S-02", name: "出荷前の一時置き場", items: [] },
];

type ProcessSeed = Pick<ProcessFormValues, "code" | "name" | "laborRate" | "overheadRate" | "dailyCapacityMinutes"> & {
  /** 見積に使う時間単価。外注では省く */
  quoteRate?: string;
  supplier?: string;
  notes?: string;
};

/** 原価の時間単価は、労務費と、機械の償却や電力などの経費に分ける。見積には、その合計に余裕を見た単価を使う */
export const PROCESSES: ProcessSeed[] = [
  { code: "OP010", name: "切断", laborRate: "3000", overheadRate: "1800", quoteRate: "5500", dailyCapacityMinutes: "480", notes: "バンドソー1台" },
  { code: "OP020", name: "旋盤加工", laborRate: "3400", overheadRate: "3200", quoteRate: "7500", dailyCapacityMinutes: "1440", notes: "NC旋盤3台" },
  { code: "OP030", name: "マシニング加工", laborRate: "3600", overheadRate: "4800", quoteRate: "9500", dailyCapacityMinutes: "1440", notes: "縦型マシニングセンタ3台" },
  { code: "OP035", name: "穴あけ", laborRate: "3000", overheadRate: "1500", quoteRate: "5200", dailyCapacityMinutes: "960", notes: "ボール盤2台、タッピング盤1台" },
  { code: "OP040", name: "研削", laborRate: "3600", overheadRate: "3600", quoteRate: "8000", dailyCapacityMinutes: "960", notes: "円筒研削盤1台、平面研削盤1台" },
  { code: "OP045", name: "溶接", laborRate: "3200", overheadRate: "1600", quoteRate: "5500", dailyCapacityMinutes: "480", notes: "TIG溶接機1台" },
  { code: "OP050", name: "熱処理", laborRate: "0", overheadRate: "0", dailyCapacityMinutes: "480", supplier: "S0008" },
  { code: "OP060", name: "表面処理", laborRate: "0", overheadRate: "0", dailyCapacityMinutes: "480", supplier: "S0007" },
  { code: "OP070", name: "仕上げ・洗浄", laborRate: "2600", overheadRate: "1200", quoteRate: "4300", dailyCapacityMinutes: "960" },
  { code: "OP080", name: "組立", laborRate: "3000", overheadRate: "1200", quoteRate: "4800", dailyCapacityMinutes: "960" },
  { code: "OP090", name: "検査", laborRate: "2800", overheadRate: "800", quoteRate: "4200", dailyCapacityMinutes: "480", notes: "動作と精度の確認。最終検査の前に行う" },
  { code: "OP100", name: "梱包", laborRate: "2400", overheadRate: "600", quoteRate: "3500", dailyCapacityMinutes: "480" },
];

/** 指示書に載せる、工程ごとの標準の注意点 */
export const PROCESS_INSTRUCTIONS: Record<string, string> = {
  OP020: "初品の寸法を測定してから、続けて加工する",
  OP030: "初品の寸法を測定してから、続けて加工する",
  OP035: "バリを取り、ねじ穴は通り・止まりゲージで確認する",
  OP040: "研削後は素手で触らない",
  OP045: "仮付けのあとに直角度を確認し、ひずみを取る",
  OP080: "ボルトは規定のトルクで締め、合いマークを付ける",
  OP090: "全数の動作を確認し、チェックシートに記録する",
  OP100: "1台ずつトレーに入れ、現品票を貼る",
};

/** 社内の工程は [工程, 段取り(分), 1 個あたりの加工(分)]、外注は [工程, 単価, 日数] */
type StepSeed = [process: string, setup: string, run: string] | [process: string, price: string, days: number];

/** 標準的な製造数で、材料費と合わせた原価が、製品の標準原価とほぼ同じになる */
export const ROUTINGS: Record<string, StepSeed[]> = {
  P00001: [["OP010", "10", "0.5"], ["OP020", "45", "3"], ["OP040", "30", "2"], ["OP070", "5", "1.1"]],
  P00002: [["OP010", "10", "4"], ["OP020", "45", "21"], ["OP050", "450", 5], ["OP040", "30", "15"], ["OP070", "5", "8"]],
  P00003: [["OP010", "10", "1.6"], ["OP020", "45", "8.5"], ["OP050", "180", 4], ["OP040", "30", "6"], ["OP070", "5", "3.5"]],
  P00004: [["OP010", "10", "1.8"], ["OP020", "45", "9.5"], ["OP050", "200", 4], ["OP040", "30", "7"], ["OP070", "5", "4"]],
  P00005: [["OP010", "10", "1"], ["OP020", "45", "5.5"], ["OP030", "60", "5"], ["OP070", "5", "2"]],
  P00006: [["OP020", "45", "4"], ["OP070", "5", "1.6"]],
  P00007: [["OP010", "10", "1.6"], ["OP020", "45", "8.5"], ["OP030", "60", "8.5"], ["OP040", "30", "6"], ["OP070", "5", "3.5"]],
  P00008: [["OP030", "60", "16"], ["OP060", "420", 4], ["OP070", "5", "6.5"]],
  P00009: [["OP010", "10", "2"], ["OP020", "45", "12"], ["OP060", "180", 4], ["OP070", "5", "4.5"]],
  P00010: [["OP010", "10", "1.4"], ["OP020", "45", "8"], ["OP070", "5", "3"]],
  P00011: [["OP030", "60", "4"], ["OP035", "20", "2.8"], ["OP070", "5", "2.5"]],
  P00012: [["OP020", "45", "3.5"], ["OP070", "5", "1.3"]],
  P00013: [["OP010", "10", "2.5"], ["OP030", "60", "13"], ["OP070", "5", "5"]],
  P00014: [["OP030", "60", "7"], ["OP060", "150", 4], ["OP070", "5", "2.5"]],
  P00015: [["OP010", "10", "0.8"], ["OP020", "45", "4"], ["OP070", "5", "1.6"]],
  P00016: [["OP020", "45", "3"], ["OP070", "5", "1.2"]],
  P00017: [["OP010", "10", "1.6"], ["OP020", "45", "9"], ["OP030", "60", "8.5"], ["OP040", "30", "6.5"], ["OP070", "5", "3.5"]],
  P00018: [["OP030", "60", "10"], ["OP050", "350", 4], ["OP040", "30", "7.5"], ["OP070", "5", "4"]],
  P00019: [["OP030", "60", "10"], ["OP060", "320", 4], ["OP070", "5", "4"]],
  P00020: [["OP030", "60", "6.5"], ["OP060", "250", 4], ["OP070", "5", "2.5"]],
  P00021: [["OP030", "60", "7"], ["OP060", "200", 4], ["OP070", "5", "3"]],
  P00022: [["OP030", "60", "3"], ["OP050", "60", 4], ["OP070", "5", "1.2"]],
  P00023: [["OP010", "10", "0.7"], ["OP020", "45", "4"], ["OP030", "60", "4"], ["OP070", "5", "1.6"]],
  P00024: [["OP010", "10", "0.3"], ["OP020", "45", "1.6"], ["OP040", "30", "1.2"]],
  P00025: [
    ["OP010", "10", "5"],
    ["OP045", "20", "10"],
    ["OP030", "60", "20"],
    ["OP035", "20", "12"],
    ["OP070", "5", "9"],
    ["OP080", "15", "45"],
    ["OP090", "5", "6.5"],
  ],
  P00026: [["OP030", "60", "12"], ["OP070", "5", "5"], ["OP080", "15", "27"]],
  P00027: [
    ["OP010", "10", "3.5"],
    ["OP030", "60", "16"],
    ["OP035", "20", "4"],
    ["OP050", "600", 4],
    ["OP070", "5", "7.5"],
    ["OP080", "15", "35"],
    ["OP090", "5", "4.5"],
  ],
  P00028: [["OP070", "5", "6"], ["OP080", "15", "45"], ["OP090", "5", "5"], ["OP100", "5", "2"]],
  P00029: [["OP070", "5", "4"], ["OP080", "15", "33"], ["OP090", "5", "5"], ["OP100", "5", "1"]],
  P00030: [["OP070", "5", "3"], ["OP080", "15", "18"], ["OP090", "5", "2.5"], ["OP100", "5", "0.8"]],
};

/** 毎年同じ日になる休業日 [開始, 終了, 名称]。振替休日などは、カレンダーの画面で追加する */
export const HOLIDAYS: [from: string, to: string, name: string][] = [
  ["01-01", "01-04", "年始休業"],
  ["02-11", "02-11", "建国記念の日"],
  ["02-23", "02-23", "天皇誕生日"],
  ["04-29", "04-29", "昭和の日"],
  ["05-03", "05-05", "ゴールデンウィーク"],
  ["08-11", "08-16", "夏季休業"],
  ["11-03", "11-03", "文化の日"],
  ["11-23", "11-23", "勤労感謝の日"],
  ["12-29", "12-31", "年末休業"],
];
