"use client";

import { ChevronDown } from "lucide-react";
import { Children, type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 検索条件の欄。スマートフォンでは最初の条件だけを見せ、残りは必要なときに広げる */
export function FilterFields({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  const [open, setOpen] = useState(false);
  const fields = Children.toArray(children);
  return (
    <>
      {fields.map((field, index) => (
        <div key={index} className={cn("max-sm:w-full", index > 0 && !open && "max-sm:hidden")}>
          {field}
        </div>
      ))}
      <div className="flex flex-wrap gap-2 max-sm:w-full">
        {actions}
        {fields.length > 1 && (
          <Button
            type="button"
            variant="ghost"
            aria-expanded={open}
            className="ml-auto sm:hidden"
            onClick={() => setOpen(!open)}
          >
            {open ? "条件を閉じる" : "条件を追加"}
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </Button>
        )}
      </div>
    </>
  );
}
