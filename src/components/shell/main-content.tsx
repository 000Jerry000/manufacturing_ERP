"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { PageSkeleton } from "@/components/common/page-skeleton";
import { NAVIGATION_START } from "@/components/shell/navigation-state";
import { cn } from "@/lib/utils";

/** すぐに終わる移動では、表示をちらつかせない */
const SHOW_AFTER = 150;
/** 同じ画面に戻されたときなど、移動の終わりが分からない場合に元へ戻す */
const GIVE_UP_AFTER = 20_000;

/**
 * 画面の本文。移動や検索の間、読み込み中であることを示す。
 * loading.tsx を使わないのは、応答を始めたあとでは、権限のない画面に 403 を返せなくなるため。
 */
export function MainContent({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const current = search ? `${pathname}?${search}` : pathname;
  const [pending, setPending] = useState<{ from: string; pathname: string } | null>(null);
  // 移動が終わったら消す。残しておくと、移動する前の画面に戻ったときに、また読み込み中になってしまう
  const [shown, setShown] = useState(current);
  if (shown !== current) {
    setShown(current);
    setPending(null);
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onStart = (event: Event) => {
      const target = new URL((event as CustomEvent<string>).detail, window.location.href);
      clearTimeout(timer);
      const here = new URL(window.location.href);
      if (target.pathname === here.pathname && target.search === here.search) {
        setPending(null);
        return;
      }
      timer = setTimeout(() => {
        setPending({ from: current, pathname: target.pathname });
        timer = setTimeout(() => setPending(null), GIVE_UP_AFTER);
      }, SHOW_AFTER);
    };
    window.addEventListener(NAVIGATION_START, onStart);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(NAVIGATION_START, onStart);
    };
  }, [current]);

  // 移動が終わるのと同時に始まった表示は、from が前の画面のままなので使わない
  const isPending = pending?.from === current;
  const isLeaving = isPending && pending.pathname !== pathname;

  return (
    <>
      {isPending && (
        <div className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-info-border" aria-hidden="true">
          <div className="h-full w-1/3 animate-[progress_1.1s_ease-in-out_infinite] bg-ring" />
        </div>
      )}
      <p role="status" className="sr-only">
        {isPending && "読み込んでいます"}
      </p>
      <main id="main" aria-busy={isPending} className="px-(--gutter) pb-10">
        {isLeaving && <PageSkeleton />}
        <div className={cn(isLeaving && "hidden", isPending && "pointer-events-none opacity-60 transition-opacity")}>
          {children}
        </div>
      </main>
    </>
  );
}
