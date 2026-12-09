import { cn } from "@/lib/utils";

/** 円弧(アーク)と加工中心線を組み合わせた、デモ会社用の独自マーク */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <path d="M4.5 25a11.5 11.5 0 0 1 23 0" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="M10.8 25a5.2 5.2 0 0 1 10.4 0" fill="none" stroke="var(--sidebar-marker)" strokeWidth="3" />
      <path d="M16 3v7" stroke="currentColor" strokeWidth="3" />
    </svg>
  );
}
