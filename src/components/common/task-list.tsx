import { ChevronRight, CircleCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Panel } from "@/components/common/panel";
import { cn } from "@/lib/utils";

export type Task = {
  label: string;
  value: ReactNode;
  note?: string;
  href: string;
  /** 対応が必要なもの */
  alert?: boolean;
};

type TaskListProps = { title: string; tasks: readonly Task[]; empty: string };

/** 承認待ちや遅れなど、対応するものの件数。行を押すと、対象を絞り込んだ一覧を開く */
export function TaskList({ title, tasks, empty }: TaskListProps) {
  return (
    <Panel role="region" aria-label={title}>
      <h2 className="border-b px-4 py-2.5 text-[15px] font-bold">{title}</h2>
      {tasks.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-3.5 text-[13px] text-muted-foreground">
          <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
          {empty}
        </p>
      ) : (
        <ul className="divide-y">
          {tasks.map((task) => (
            <li key={task.label}>
              <Link
                href={task.href}
                className="flex items-center gap-2 px-4 py-2 text-[13px] transition-colors outline-none hover:bg-row-hover focus-visible:bg-accent pointer-coarse:py-3"
              >
                <span className="min-w-0 flex-1">
                  {task.label}
                  {task.note && <span className="ml-2 text-xs text-muted-foreground">{task.note}</span>}
                </span>
                <strong className={cn("tabular-nums", task.alert ? "text-destructive" : "font-medium")}>{task.value}</strong>
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
