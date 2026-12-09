import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type EmptyStateProps = { children: ReactNode; /** 次にできる操作 */ action?: ReactNode; className?: string };

/** 表や一覧に、表示するものがないとき */
export function EmptyState({ children, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center gap-2 px-4 py-8 text-center text-[13px] text-muted-foreground", className)}>
      <Inbox className="size-7 text-control-hover" strokeWidth={1.5} aria-hidden="true" />
      <p className="max-w-md whitespace-normal">{children}</p>
      {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
