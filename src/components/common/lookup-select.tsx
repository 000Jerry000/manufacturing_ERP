"use client";

import { ChevronsUpDown, X } from "lucide-react";
import { type Ref, useState } from "react";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { LookupOption } from "@/features/lookup/types";
import { useDebouncedSearch } from "@/hooks/use-debounced-search";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";

type LookupSelectProps<T extends LookupOption> = {
  id?: string;
  /** 入力エラーのときに、この欄へ移動できるようにする */
  ref?: Ref<HTMLButtonElement>;
  /** 読み上げ用の項目名。表の中など、見出しと関連づけられない場合に指定する */
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  value: T | null;
  onChange: (option: T | null) => void;
  load: (query: string) => Promise<ActionResult<T[]>>;
  placeholder?: string;
  clearable?: boolean;
  className?: string;
};

/** 件数の多いマスタから、コードや名称で検索して 1 件を選ぶ入力欄 */
export function LookupSelect<T extends LookupOption>({
  value,
  onChange,
  load,
  placeholder = "選択してください",
  clearable = false,
  className,
  ...triggerProps
}: LookupSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { state, search, reset } = useDebouncedSearch(load);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    setQuery("");
    if (next) search("", { immediate: true });
    else reset();
  };

  const select = (option: T | null) => {
    onChange(option);
    onOpenChange(false);
  };

  const message =
    state.status === "error"
      ? state.message
      : state.status === "done"
        ? state.data.length === 0 && "一致するものはありません。"
        : "検索しています…";

  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="min-w-0 flex-1 justify-between border-input px-2.5 font-normal shadow-none hover:border-input hover:bg-card"
            {...triggerProps}
          >
            {value ? (
              <span className="min-w-0 truncate">
                <span className="mr-2 text-muted-foreground">{value.code}</span>
                {value.name}
              </span>
            ) : (
              <span className="text-muted-foreground">{placeholder}</span>
            )}
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-96 max-w-[90vw] p-0">
          <Command shouldFilter={false}>
            <CommandInput
              value={query}
              onValueChange={(next) => {
                setQuery(next);
                search(next.trim().slice(0, 50));
              }}
              placeholder="コードや名称で検索"
              maxLength={50}
            />
            <CommandList>
              {message && (
                <p role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {message}
                </p>
              )}
              {state.status === "done" &&
                state.data.map((option) => (
                  <CommandItem key={option.id} value={option.id} onSelect={() => select(option)}>
                    <span className="shrink-0 text-muted-foreground">{option.code}</span>
                    <span className="min-w-0 truncate">{option.name}</span>
                    {option.description && (
                      <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">
                        {option.description}
                      </span>
                    )}
                  </CommandItem>
                ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {clearable && value && (
        <Button type="button" variant="ghost" size="icon" aria-label="選択を解除" onClick={() => onChange(null)}>
          <X />
        </Button>
      )}
    </div>
  );
}
