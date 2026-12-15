import { type StepValues, stepFields } from "@/features/process-steps/schema";
import { Decimal, type DecimalInput, lineAmount, sum, toDecimal } from "@/lib/money";

/**
 * 工程ごとの見積計算。入力中の画面と、サーバーの確定値と、見積書の内訳で、同じ関数を使う。
 *
 * - 社内の工程 =(段取り時間 + 加工時間 × 数量)× 時間単価
 * - 外注する工程 = 外注単価 × 数量
 * - 材料費 = 1 単位あたりの材料費 × 数量
 * - 見積の単価 =(加工費 + 外注費 + 材料費)×(1 + 管理費と利益の割合)÷ 数量。円未満は切り上げる
 */

export type QuoteStep = {
  isOutsourced: boolean;
  setupMinutes: DecimalInput;
  runMinutes: DecimalInput;
  hourlyRate: DecimalInput;
  outsourceUnitPrice: DecimalInput;
};

const yen = (value: Decimal) => value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);

export function stepAmount(step: QuoteStep, quantity: DecimalInput): Decimal {
  if (step.isOutsourced) return yen(toDecimal(step.outsourceUnitPrice).mul(toDecimal(quantity)));
  const minutes = toDecimal(step.setupMinutes).add(toDecimal(step.runMinutes).mul(toDecimal(quantity)));
  return yen(minutes.mul(toDecimal(step.hourlyRate)).div(60));
}

export type LineCalculation = {
  steps: Decimal[];
  /** 社内の加工費、外注費、材料費と、その合計 */
  internal: Decimal;
  outsourced: Decimal;
  material: Decimal;
  cost: Decimal;
  /** 管理費と利益 */
  profit: Decimal;
  /** 計算した単価と金額。値引をする前の額 */
  unitPrice: Decimal;
  total: Decimal;
};

export function calculateLine(line: {
  quantity: DecimalInput;
  materialUnitCost: DecimalInput;
  profitRate: DecimalInput;
  steps: QuoteStep[];
}): LineCalculation {
  const quantity = toDecimal(line.quantity);
  const steps = line.steps.map((step) => stepAmount(step, quantity));
  const totalOf = (isOutsourced: boolean) =>
    sum(steps.filter((_, index) => line.steps[index]!.isOutsourced === isOutsourced));
  const internal = totalOf(false);
  const outsourced = totalOf(true);
  const material = yen(toDecimal(line.materialUnitCost).mul(quantity));
  const cost = sum([internal, outsourced, material]);
  const unitPrice = quantity.isZero()
    ? new Decimal(0)
    : cost.mul(toDecimal(line.profitRate).add(100)).div(100).div(quantity).toDecimalPlaces(0, Decimal.ROUND_UP);
  const total = unitPrice.mul(quantity).toDecimalPlaces(0, Decimal.ROUND_DOWN);
  return {
    steps,
    internal,
    outsourced,
    material,
    cost,
    profit: total.sub(cost),
    unitPrice,
    total,
  };
}

/** 入力途中の工程を、計算できる形にする。読み取れない欄は 0 とする */
export function toQuoteStep(values: StepValues): QuoteStep {
  const read = (key: "setupMinutes" | "runMinutes" | "hourlyRate" | "outsourceUnitPrice") => {
    const parsed = stepFields[key].safeParse(values[key]);
    return parsed.success ? parsed.data : "0";
  };
  return {
    isOutsourced: values.type === "OUTSOURCED",
    setupMinutes: read("setupMinutes"),
    runMinutes: read("runMinutes"),
    hourlyRate: read("hourlyRate"),
    outsourceUnitPrice: read("outsourceUnitPrice"),
  };
}

type CalculatedLine = {
  quantity: DecimalInput;
  unitPrice: DecimalInput;
  materialUnitCost: DecimalInput;
  profitRate: DecimalInput;
  processes: (QuoteStep & { process: { name: string } })[];
};

/** 工程ごとに計算した明細かどうか。単価だけを入力した明細と区別する */
export const isCalculated = (line: Pick<CalculatedLine, "processes" | "materialUnitCost">): boolean =>
  line.processes.length > 0 || toDecimal(line.materialUnitCost).gt(0);

/**
 * 見積書に載せる、明細の金額の内訳。合計は、値引前の金額(単価 × 数量)と必ず一致する。
 * 単価を計算した額より安く決めた明細では、差を「値引・調整」とする。
 */
export function breakdownOf(line: CalculatedLine): { label: string; amount: Decimal }[] {
  if (!isCalculated(line)) return [];
  const { steps, material, cost } = calculateLine({ ...line, steps: line.processes });
  const total = toDecimal(line.unitPrice).mul(toDecimal(line.quantity)).toDecimalPlaces(0, Decimal.ROUND_DOWN);
  const rest = total.sub(cost);
  return [
    { label: "材料費", amount: material },
    ...line.processes.map((step, index) => ({ label: step.process.name, amount: steps[index]! })),
    { label: rest.isNegative() ? "値引・調整" : "諸経費", amount: rest },
  ].filter((row) => !row.amount.isZero());
}

/** 明細の原価の見込み。工程ごとに計算した明細では計算した原価、ほかは標準原価。どちらもなければ null */
export function expectedCostOf(line: CalculatedLine & { standardCost: DecimalInput | null }): Decimal | null {
  if (isCalculated(line)) return calculateLine({ ...line, steps: line.processes }).cost;
  return line.standardCost === null ? null : lineAmount(line.quantity, line.standardCost);
}

/** 加工区分。社内と外注のどちらの工程があるか */
export const processingLabel = (steps: { isOutsourced: boolean }[]): string | null => {
  if (steps.length === 0) return null;
  const hasInternal = steps.some((step) => !step.isOutsourced);
  const hasOutsourced = steps.some((step) => step.isOutsourced);
  return hasInternal && hasOutsourced ? "社内+外注" : hasOutsourced ? "外注加工" : "社内加工";
};
