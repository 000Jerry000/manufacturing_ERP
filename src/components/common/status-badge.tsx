import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  neutral: "border-[#cfd6df] bg-[#f1f3f6] text-[#4a5666]",
  info: "border-[#bcd2ec] bg-[#eaf2fb] text-[#1d4f87]",
  success: "border-[#b5d9c3] bg-[#eaf6ef] text-[#1d6a3e]",
  warning: "border-[#ecd29b] bg-[#fdf5e2] text-[#805600]",
  danger: "border-[#ecbcb8] bg-[#fcedec] text-[#9c221b]",
} as const;

export type StatusTone = keyof typeof TONES;

export function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-1.5 py-0.5 text-xs leading-none font-medium whitespace-nowrap",
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}
