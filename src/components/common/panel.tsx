import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** 表やフォームを入れる白い枠 */
export function Panel({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="panel" className={cn("overflow-clip rounded-lg border bg-card shadow-panel", className)} {...props} />
  );
}

/** 枠の下に置く、保存などのボタン。長いフォームでも押せるように、画面の下に固定する */
export function PanelFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-print="hidden"
      className={cn(
        "sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t bg-surface px-4 py-3 sm:px-6",
        className,
      )}
      {...props}
    />
  );
}
