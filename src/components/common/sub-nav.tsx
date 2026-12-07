import Link from "next/link";
import { cn } from "@/lib/utils";

/** 同じ業務の画面を切り替えるタブ */
export function SubNav({ label, current, items }: {
  label: string;
  current: string;
  items: ({ href: string; label: string } | false)[];
}) {
  return (
    <nav aria-label={label} className="mb-5 flex gap-1 overflow-x-auto border-b">
      {items
        .filter((item) => !!item)
        .map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={item.href === current ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-4 py-2 text-sm whitespace-nowrap",
              item.href === current
                ? "border-primary font-bold text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </Link>
        ))}
    </nav>
  );
}
