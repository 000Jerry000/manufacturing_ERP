import type { ProductionOrderRow } from "@/features/production/queries";
import { stepRatio } from "@/features/production/schedule";
import { OPERATION_STATUS } from "@/features/production/schema";
import { formatDecimal } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { cn } from "@/lib/utils";

/** 工程ごとの進み具合を、作業する順に並べる。色のほかに、処理した数と状態の文字でも分かるようにする */
export function ProcessSteps({ order }: { order: Pick<ProductionOrderRow, "number" | "quantity" | "operations"> }) {
  return (
    <ol className="flex flex-wrap gap-x-1.5 gap-y-2">
      {order.operations.map((step) => {
        const percent = Math.floor(stepRatio(step, order.quantity) * 100);
        const processed = toDecimal(step.goodQuantity).add(toDecimal(step.defectQuantity));
        const status = OPERATION_STATUS[step.status].label;
        return (
          <li
            key={step.id}
            className="w-24"
            title={`${step.process.name}: ${status}、良品 ${formatDecimal(step.goodQuantity)}、不良 ${formatDecimal(step.defectQuantity)}`}
          >
            <span className="block truncate text-xs">{step.process.name}</span>
            <span
              role="progressbar"
              aria-label={`${order.number} ${step.process.name}`}
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="my-1 block h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <span
                className={cn("block h-full rounded-full", step.status === "COMPLETED" ? "bg-primary/45" : "bg-primary")}
                style={{ width: `${percent}%` }}
              />
            </span>
            <span className="block text-[11px] text-muted-foreground tabular-nums">
              {step.status === "COMPLETED" ? `完了 ${formatDecimal(step.goodQuantity)}` : `${formatDecimal(processed)} / ${formatDecimal(order.quantity)}`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
