"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { type SearchGroup, searchAction } from "@/features/search/actions";
import { useDebouncedSearch } from "@/hooks/use-debounced-search";

type SearchState = ReturnType<typeof useDebouncedSearch<SearchGroup[]>>["state"];

/** 検索結果の代わりに表示する案内。結果がある場合は null */
function statusMessage(state: SearchState, query: string): string | null {
  switch (state.status) {
    case "idle":
      return "画面名や、登録されている名称・コードで検索できます。";
    case "loading":
      return "検索しています…";
    case "error":
      return state.message;
    case "done":
      return state.data.length === 0 ? `「${query}」に一致するものはありません。` : null;
  }
}

export function GlobalSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { state, search, reset } = useDebouncedSearch<SearchGroup[]>((value) =>
    searchAction({ query: value }),
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const onQueryChange = (value: string) => {
    setQuery(value);
    const trimmed = value.trim().slice(0, 50);
    if (trimmed) search(trimmed);
    else reset();
  };

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) onQueryChange("");
  };

  const message = statusMessage(state, query.trim());

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="w-9 justify-start px-2.5 font-normal text-muted-foreground sm:w-72"
        aria-label="横断検索"
      >
        <Search />
        <span className="hidden flex-1 text-left sm:inline">画面・データを検索</span>
        <kbd className="hidden rounded border bg-muted px-1.5 text-[11px] sm:inline">Ctrl K</kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={onOpenChange}
        title="横断検索"
        description="画面名や登録データを検索します"
      >
        <Command shouldFilter={false}>
          <CommandInput
            value={query}
            onValueChange={onQueryChange}
            placeholder="検索する言葉を入力"
            maxLength={50}
          />
          <CommandList className="max-h-[60vh]">
            {message && (
              <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">
                {message}
              </p>
            )}
            {state.status === "done" &&
              state.data.map((group) => (
                <CommandGroup key={group.label} heading={group.label}>
                  {group.results.map((result) => (
                    <CommandItem
                      key={result.id}
                      value={result.id}
                      onSelect={() => {
                        onOpenChange(false);
                        router.push(result.href);
                      }}
                    >
                      <span>{result.title}</span>
                      <span className="ml-2 truncate text-xs text-muted-foreground">
                        {result.description}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
