import Link from "next/link";
import { cn } from "@/lib/utils";

/** 同じ業務の画面を切り替えるタブ。PageHeader のすぐ下に置く */
export function SubNav({ label, current, items }: {
  label: string;
  current: string;
  items: ({ href: string; label: string } | false)[];
}) {
  return (
    <nav
      aria-label={label}
      data-slot="sub-nav"
      data-print="hidden"
      className="-mx-(--gutter) mb-4 flex gap-1 overflow-x-auto border-b bg-card px-(--gutter)"
    >
      {items
        .filter((item) => !!item)
        .map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={item.href === current ? "page" : undefined}
            className={cn(
              "border-b-2 px-3 pt-1.5 pb-2 text-[13px] whitespace-nowrap outline-none focus-visible:bg-accent pointer-coarse:py-3",
              item.href === current
                ? "border-primary font-bold text-primary"
                : "border-transparent text-muted-foreground hover:border-control hover:text-foreground",
            )}
          >
            {item.label}
          </Link>
        ))}
    </nav>
  );
}
