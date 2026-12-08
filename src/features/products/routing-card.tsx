import { Pencil, Timer } from "lucide-react";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import { getCurrentRates } from "@/features/cost-rates/queries";
import { operationCost } from "@/features/production/cost";
import type { RoutingStepRow } from "@/features/products/queries";
import { formatDecimal, formatYen } from "@/lib/format";
import { sum } from "@/lib/money";

type RoutingCardProps = {
  productId: string;
  productUnit: string;
  steps: RoutingStepRow[];
  canEdit: boolean;
  showCost: boolean;
};

export async function RoutingCard({ productId, productUnit, steps, canEdit, showCost }: RoutingCardProps) {
  const rates = showCost ? await getCurrentRates(steps.map((step) => step.processId)) : null;
  /** 段取りは数量で薄まるため、1 単位あたりの加工費には含めない */
  const unitCost = (step: RoutingStepRow) => {
    const { isOutsourced } = step.process;
    const { outsourceUnitPrice, runMinutes } = step;
    const cost = operationCost({ isOutsourced, outsourceUnitPrice, ...rates!.get(step.processId)! }, runMinutes, 1);
    return sum([cost.labor, cost.overhead, cost.outsourcing]);
  };
  return (
    <TableCard
      title="工程"
      aside={
        <span className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/routings/${productId}`}>
              <Timer />
              版と所要日数
            </Link>
          </Button>
          {canEdit && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/products/${productId}/routing`}>
                <Pencil />
                工程を編集
              </Link>
            </Button>
          )}
        </span>
      }
      rows={steps}
      rowKey={(step) => step.id}
      empty="工程が登録されていません。生産計画を作るには、工程の登録が必要です。"
      columns={[
        { label: "順", align: "right", value: (step) => step.sequence },
        {
          label: "工程",
          value: (step) => (
            <>
              {step.process.name}
              {step.process.isOutsourced && (
                <span className="ml-2">
                  <StatusBadge tone="info">外注</StatusBadge>
                </span>
              )}
              {step.notes && <span className="block text-xs text-muted-foreground">{step.notes}</span>}
            </>
          ),
        },
        {
          label: "段取り",
          align: "right",
          value: (step) => (step.process.isOutsourced ? "–" : `${formatDecimal(step.setupMinutes)}分`),
        },
        {
          label: `加工(1${productUnit}あたり)`,
          align: "right",
          value: (step) => (step.process.isOutsourced ? "–" : `${formatDecimal(step.runMinutes)}分`),
        },
        {
          label: "外注日数",
          align: "right",
          value: (step) => (step.process.isOutsourced ? `${step.outsourceDays}日` : "–"),
        },
        showCost && {
          label: `加工費(1${productUnit}あたり、段取りを除く)`,
          align: "right",
          value: (step) => formatYen(unitCost(step).toDecimalPlaces(2)),
        },
      ]}
      footer={
        showCost && (
          <TableRow>
            <TableCell colSpan={5} className="text-right">
              加工費の合計
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatYen(sum(steps.map(unitCost)).toDecimalPlaces(2))}</TableCell>
          </TableRow>
        )
      }
    />
  );
}
