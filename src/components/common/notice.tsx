import { Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 差し戻しの理由や期限切れなど、伝票の先頭で知らせる内容 */
export function Notice({ tone = "info", children }: { tone?: "info" | "warning"; children: ReactNode }) {
  const Icon = tone === "warning" ? TriangleAlert : Info;
  return (
    <div
      role="status"
      className={cn(
        "mb-5 flex items-start gap-2 rounded-md border px-4 py-3 text-sm whitespace-pre-wrap",
        tone === "warning"
          ? "border-[#ecd29b] bg-[#fdf5e2] text-[#805600]"
          : "border-[#bcd2ec] bg-[#eaf2fb] text-[#1d4f87]",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}
