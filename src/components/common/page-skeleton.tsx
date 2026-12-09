import { Skeleton } from "@/components/ui/skeleton";

const ROWS = Array.from({ length: 10 }, (_, index) => index);
const CELLS = ["w-24", "w-40", "w-28", "w-20", "w-16"];

/** 画面を移動している間に出す、見出しと表のおおまかな形 */
export function PageSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="-mx-(--gutter) mb-4 border-b bg-card px-(--gutter) pt-3 pb-4">
        <Skeleton className="h-4 w-48" />
        <div className="mt-3 flex items-center justify-between">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-8 w-28" />
        </div>
      </div>
      <div className="mb-3 flex gap-3 rounded-lg border bg-card shadow-panel p-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-8 w-32 max-sm:hidden" />
        <Skeleton className="h-8 w-20" />
      </div>
      <div className="overflow-hidden rounded-lg border bg-card shadow-panel">
        <div className="h-8 border-b bg-surface" />
        {ROWS.map((row) => (
          <div key={row} className="flex items-center justify-between gap-6 border-b px-3 py-2.5 last:border-b-0">
            {CELLS.map((width) => (
              <Skeleton key={width} className={`h-3.5 ${width}`} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
