"use client";

import { useRouter } from "next/navigation";
import { useId } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type ListState, listHref } from "@/lib/list-href";
import { PAGE_SIZES } from "@/lib/list-params";

/** 1 ページに表示する件数。変えると、最初のページに戻る */
export function PageSizeSelect({ pathname, state }: { pathname: string; state: ListState & { size: number } }) {
  const router = useRouter();
  const id = useId();
  return (
    <span className="flex items-center gap-1.5 max-sm:hidden">
      <label htmlFor={id}>表示件数</label>
      <Select
        value={String(state.size)}
        onValueChange={(size) => router.push(listHref(pathname, state, { size, page: 1 }))}
      >
        <SelectTrigger id={id} size="sm" className="text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PAGE_SIZES.map((size) => (
            <SelectItem key={size} value={String(size)}>
              {size}件
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  );
}
