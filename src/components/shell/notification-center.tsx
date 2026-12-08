"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { markNotificationsReadAction } from "@/features/notifications/actions";
import { useSend } from "@/lib/use-send";
import { cn } from "@/lib/utils";

export type NotificationItem = {
  id: string;
  title: string;
  body: string;
  href: string | null;
  isRead: boolean;
  createdAt: string;
};

export function NotificationCenter({
  unreadCount,
  items,
}: {
  unreadCount: number;
  items: NotificationItem[];
}) {
  const router = useRouter();
  const send = useSend();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const markRead = (ids?: string[]) =>
    startTransition(async () => {
      const result = await send(markNotificationsReadAction, { ids });
      if (!result.ok) toast.error(result.error);
    });

  const onSelect = (item: NotificationItem) => {
    if (!item.isRead) markRead([item.id]);
    if (item.href) {
      setOpen(false);
      router.push(item.href);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unreadCount > 0 ? `通知(未読 ${unreadCount} 件)` : "通知"}
        >
          <Bell />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] leading-4 font-bold text-white">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-88 max-w-[92vw] gap-0 p-0">
        <div className="flex h-11 items-center justify-between border-b px-4">
          <h2 className="text-sm font-bold">通知</h2>
          {unreadCount > 0 && (
            <Button variant="link" size="sm" disabled={isPending} onClick={() => markRead()}>
              すべて既読にする
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <EmptyState>通知はありません。</EmptyState>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className={cn(
                    "block w-full px-4 py-2.5 text-left text-[13px] leading-5 outline-none hover:bg-row-hover focus-visible:bg-accent",
                    !item.isRead && "bg-accent/60 hover:bg-accent",
                  )}
                >
                  <span className={cn("block", !item.isRead && "font-bold")}>
                    {!item.isRead && <span className="sr-only">未読: </span>}
                    {item.title}
                  </span>
                  {item.body && (
                    <span className="mt-0.5 block text-xs text-muted-foreground">{item.body}</span>
                  )}
                  <span className="mt-1 block text-[11px] text-muted-foreground tabular-nums">
                    {item.createdAt}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t px-4 py-2 text-center text-sm">
          <Link href="/notifications" onClick={() => setOpen(false)} className="text-link hover:underline">
            すべての通知を見る
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
