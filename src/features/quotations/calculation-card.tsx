import { TableCard } from "@/components/common/data-table";
import { calculateLine, isCalculated } from "@/features/process-steps/calculation";
import type { QuotationDetail } from "@/features/quotations/queries";
import { formatDecimal, formatYen } from "@/lib/format";
import { toDecimal } from "@/lib/money";

type Line = QuotationDetail["lines"][number];
type Step = Line["processes"][number];

const formulaOf = (step: Step, line: Line) =>
  step.isOutsourced
    ? `${formatDecimal(step.outsourceUnitPrice)}円 × ${formatDecimal(line.quantity)}${line.unit}`
    : `(段取り ${formatDecimal(step.setupMinutes)}分 + 加工 ${formatDecimal(step.runMinutes)}分 × ${formatDecimal(line.quantity)}${line.unit}) × ${formatDecimal(step.hourlyRate)}円/時`;

/** 工程ごとに計算した明細の、単価の根拠。見積書には載せず、社内で確認する */
export function QuotationCalculationCards({ lines }: { lines: Line[] }) {
  return lines.filter(isCalculated).map((line) => {
    const result = calculateLine({ ...line, steps: line.processes });
    const isOverridden = !toDecimal(line.unitPrice).eq(result.unitPrice);
    return (
      <TableCard
        key={line.id}
        className="mt-4"
        title={`見積の計算: ${line.lineNumber}行目 ${line.name}`}
        rows={line.processes}
        rowKey={(step) => step.id}
        empty="工程はありません。"
        columns={[
          { label: "順", align: "index", value: (step) => step.sequence },
          { label: "工程", value: (step) => step.process.name },
          { label: "区分", value: (step) => (step.isOutsourced ? "外注" : "社内") },
          { label: "外注先", value: (step) => step.supplier?.name ?? "–" },
          { label: "計算", value: (step) => formulaOf(step, line) },
          { label: "金額", align: "right", value: (step) => formatYen(step.amount) },
        ]}
        totals={[
          { label: "社内加工費", value: formatYen(result.internal) },
          { label: "外注費", value: formatYen(result.outsourced) },
          { label: "材料費", value: formatYen(result.material) },
          { label: `管理費と利益(${formatDecimal(line.profitRate)}%)`, value: formatYen(result.profit) },
          { label: "計算した金額", value: formatYen(result.total), isStrong: true },
          {
            label: `計算した単価(円/${line.unit})`,
            value: `${formatDecimal(result.unitPrice)}${isOverridden ? `(見積の単価は ${formatDecimal(line.unitPrice)})` : ""}`,
          },
        ]}
      />
    );
  });
}
