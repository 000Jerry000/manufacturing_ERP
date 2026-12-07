import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/** 期日。過ぎているときは、列の幅を広げないように「遅れ」を下に添える */
export function DueDate({ date, isLate }: { date: Date; isLate: boolean }) {
  return (
    <span className={cn(isLate && "font-bold text-destructive")}>
      {formatDate(date)}
      {isLate && <span className="block text-xs">遅れ</span>}
    </span>
  );
}
