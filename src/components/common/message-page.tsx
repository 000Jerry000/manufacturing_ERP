import { FileQuestion, Lock, type LucideIcon, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

const ICONS: Record<"missing" | "forbidden" | "error", LucideIcon> = {
  missing: FileQuestion,
  forbidden: Lock,
  error: TriangleAlert,
};

type MessagePageProps = {
  kind: keyof typeof ICONS;
  title: string;
  children: ReactNode;
  /** 次にできる操作 */
  action: ReactNode;
};

/** 画面を表示できないときの、理由と次の操作 */
export function MessagePage({ kind, title, children, action }: MessagePageProps) {
  const Icon = ICONS[kind];
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-lg border bg-card px-6 py-10 text-center shadow-panel">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-primary">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-lg font-bold">{title}</h1>
      <div className="mt-2 space-y-2 text-sm leading-6 text-muted-foreground">{children}</div>
      <div className="mt-6 flex flex-wrap justify-center gap-2">{action}</div>
    </div>
  );
}
