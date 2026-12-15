import { ArrowRight, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { Panel } from "@/components/common/panel";
import { GROUP_ICONS } from "@/components/shell/nav-icons";
import { type FlowStageKey, type FlowStep, loadFlow } from "@/features/dashboard/flow";
import { FLOW_GROUP_LABELS } from "@/lib/navigation";
import type { Permission } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** 左から右への仕事の流れ。受注のあとは、社内加工と外注加工に分かれる */
const COLUMNS: readonly (readonly FlowStageKey[])[] = [["order"], ["inhouse", "subcontract"], ["billing"], ["summary"]];

type FlowBoardProps = { permissions: ReadonlySet<Permission>; linksInventory: boolean };

/** 見積から集計までの流れと、段階ごとの件数。狭い画面では、上から下へ並べる */
export async function FlowBoard({ permissions, linksInventory }: FlowBoardProps) {
  const flow = await loadFlow(permissions, { linksInventory });
  const columns = COLUMNS.map((keys) => keys.filter((key) => flow[key].length > 0)).filter((keys) => keys.length > 0);
  if (columns.length === 0) return null;
  return (
    <section aria-label="仕事の流れ" className="@container mb-4">
      <div className="flex flex-col gap-1.5 @min-[56rem]:flex-row @min-[56rem]:items-stretch">
        {columns.map((keys, index) => (
          <Fragment key={keys[0]}>
            {index > 0 && (
              <ArrowRight
                aria-hidden="true"
                className="size-5 shrink-0 rotate-90 self-center text-muted-foreground @min-[56rem]:rotate-0"
              />
            )}
            <div className="grid min-w-0 flex-1 content-center gap-3">
              {keys.map((key) => (
                <FlowStage key={key} stage={key} steps={flow[key]} />
              ))}
            </div>
          </Fragment>
        ))}
      </div>
    </section>
  );
}

function FlowStage({ stage, steps }: { stage: FlowStageKey; steps: readonly FlowStep[] }) {
  const Icon = GROUP_ICONS[stage];
  const label = FLOW_GROUP_LABELS[stage];
  return (
    <Panel role="region" aria-label={label} className="flex flex-col">
      <h2 className="flex items-center gap-2 border-b bg-surface px-3.5 py-2 text-[15px] font-bold">
        <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
        {label}
      </h2>
      <ul className="divide-y">
        {steps.map((step) => (
          <li key={step.label}>
            <Link
              href={step.href}
              className="flex items-center gap-1.5 px-3.5 py-2 text-[13px] transition-colors outline-none hover:bg-row-hover focus-visible:bg-accent pointer-coarse:py-3"
            >
              <span className="min-w-0 flex-1">{step.label}</span>
              {step.value && (
                <span
                  className={cn("whitespace-nowrap tabular-nums", step.isWaiting === false ? "text-muted-foreground" : "font-bold")}
                >
                  {step.value}
                </span>
              )}
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
