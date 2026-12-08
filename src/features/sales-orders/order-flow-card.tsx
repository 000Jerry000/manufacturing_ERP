import { Check, Circle, CircleDot, Minus } from "lucide-react";
import type { FlowState, FlowStep } from "@/features/sales-orders/flow";
import { cn } from "@/lib/utils";

const STATES: Record<FlowState, { label: string; Icon: typeof Check; className: string }> = {
  done: { label: "完了", Icon: Check, className: "border-success-border bg-success-surface text-success" },
  active: { label: "進行中", Icon: CircleDot, className: "border-info-border bg-info-surface text-info" },
  waiting: { label: "これから", Icon: Circle, className: "border-border bg-card text-muted-foreground" },
  skipped: { label: "対象外", Icon: Minus, className: "border-border bg-muted text-muted-foreground" },
};

/** 見積から入金までの、仕事の流れと進み具合 */
export function OrderFlowCard({ steps }: { steps: FlowStep[] }) {
  return (
    <section aria-label="見積から入金までの流れ" className="mb-4 rounded-lg border bg-card px-3 py-2.5 shadow-panel">
      <ol className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-2">
        {steps.map((step) => {
          const { label, Icon, className } = STATES[step.state];
          return (
            <li key={step.label} className="flex min-w-0 items-center gap-2">
              <span className={cn("grid size-7 shrink-0 place-items-center rounded-full border", className)}>
                <Icon className="size-4" aria-label={label} />
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block text-[13px] font-medium">{step.label}</span>
                <span className="block truncate text-xs text-muted-foreground tabular-nums" title={step.note}>
                  {step.note}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
