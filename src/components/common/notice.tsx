import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  info: { Icon: Info, className: "border-info-border bg-info-surface text-info" },
  warning: { Icon: TriangleAlert, className: "border-warning-border bg-warning-surface text-warning" },
  danger: { Icon: CircleAlert, className: "border-danger-border bg-danger-surface text-danger" },
} as const;

/** 差し戻しの理由や期限切れなど、伝票の先頭で知らせる内容 */
export function Notice({ tone = "info", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  const { Icon, className } = TONES[tone];
  return (
    <div
      role="status"
      className={cn(
        "mb-4 flex items-start gap-2 rounded-md border px-3.5 py-2.5 text-[13px] leading-5 whitespace-pre-wrap",
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
