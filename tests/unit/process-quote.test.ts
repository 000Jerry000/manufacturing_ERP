import { describe, expect, it } from "vitest";
import {
  type QuoteStep,
  breakdownOf,
  calculateLine,
  expectedCostOf,
  processingLabel,
  stepAmount,
} from "@/features/process-steps/calculation";

/** 社内の旋盤、マシニング、検査と、外注する表面処理。鏡筒の部品 20 個の見積 */
const internal = (setupMinutes: string, runMinutes: string, hourlyRate: string): QuoteStep => ({
  isOutsourced: false,
  setupMinutes,
  runMinutes,
  hourlyRate,
  outsourceUnitPrice: "0",
});
const outsourced = (outsourceUnitPrice: string): QuoteStep => ({
  isOutsourced: true,
  setupMinutes: "0",
  runMinutes: "0",
  hourlyRate: "0",
  outsourceUnitPrice,
});
const STEPS = [
  { ...internal("45", "14", "7500"), process: { name: "旋盤加工" } },
  { ...internal("60", "7", "9500"), process: { name: "マシニング加工" } },
  { ...outsourced("260"), process: { name: "表面処理" } },
  { ...internal("10", "3", "4200"), process: { name: "検査" } },
];
const line = {
  quantity: "20",
  unitPrice: "7164",
  materialUnitCost: "1850",
  profitRate: "20",
  processes: STEPS,
};

const textOf = (rows: ReturnType<typeof breakdownOf>) => rows.map((row) => `${row.label}:${row.amount}`);

describe("工程ごとの見積計算", () => {
  it("段取りは数量によらず 1 回、加工は数量分を数え、円未満を四捨五入する", () => {
    expect(stepAmount(internal("45", "14", "7500"), "20").toString()).toBe("40625");
    expect(stepAmount(internal("60", "7", "9500"), "20").toString()).toBe("31667");
    expect(stepAmount(outsourced("260"), "20").toString()).toBe("5200");
  });

  it("社内加工費、外注費、材料費に、管理費と利益を加えて単価を求める", () => {
    const result = calculateLine({ ...line, steps: STEPS });
    expect(
      [result.internal, result.outsourced, result.material, result.cost, result.unitPrice, result.total, result.profit].map(String),
    ).toEqual(["77192", "5200", "37000", "119392", "7164", "143280", "23888"]);
  });

  it("数量を入力する前は、0 で割らずに単価を 0 とする", () => {
    expect(calculateLine({ ...line, quantity: "0", steps: STEPS }).unitPrice.toString()).toBe("0");
  });
});

describe("見積書に載せる内訳", () => {
  it("材料費、工程ごとの金額、諸経費の合計が、明細の金額と一致する", () => {
    const rows = breakdownOf(line);
    expect(textOf(rows)).toEqual([
      "材料費:37000",
      "旋盤加工:40625",
      "マシニング加工:31667",
      "表面処理:5200",
      "検査:4900",
      "諸経費:23888",
    ]);
    expect(rows.reduce((total, row) => total + row.amount.toNumber(), 0)).toBe(7164 * 20);
  });

  it("計算した原価より安い単価にした明細では、差を値引・調整とする", () => {
    expect(textOf(breakdownOf({ ...line, unitPrice: "5000" })).at(-1)).toBe("値引・調整:-19392");
  });

  it("単価だけを入力した明細には、内訳を付けない", () => {
    expect(breakdownOf({ ...line, materialUnitCost: "0", processes: [] })).toEqual([]);
  });
});

describe("原価の見込み", () => {
  it("工程ごとに計算した明細では計算した原価を、ほかの明細では標準原価を使う", () => {
    const priced = { ...line, materialUnitCost: "0", processes: [] };
    expect(String(expectedCostOf({ ...line, standardCost: "100" }))).toBe("119392");
    expect(String(expectedCostOf({ ...priced, standardCost: "100" }))).toBe("2000");
    expect(expectedCostOf({ ...priced, standardCost: null })).toBeNull();
  });
});

it("加工区分は、社内と外注のどちらの工程があるかで決まる", () => {
  expect(processingLabel([])).toBeNull();
  expect(processingLabel([{ isOutsourced: false }])).toBe("社内加工");
  expect(processingLabel([{ isOutsourced: true }])).toBe("外注加工");
  expect(processingLabel(STEPS)).toBe("社内+外注");
});
