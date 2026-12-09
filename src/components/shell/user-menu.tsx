"use client";

import { BellRing, CalendarClock, ChevronDown, KeyRound, LogOut } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { logoutAction } from "@/features/account/actions";

type UserMenuProps = { name: string; email: string; roleNames: string[] };

export function UserMenu({ name, email, roleNames }: UserMenuProps) {
  const [isPending, startTransition] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-2 px-2" aria-label={`利用者メニュー(${name})`}>
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sidebar text-xs font-bold text-white"
          >
            {name.slice(0, 1)}
          </span>
          <span className="hidden text-left leading-tight md:block">
            <span className="block text-[13px]">{name}</span>
            <span className="block text-[11px] font-normal text-muted-foreground">
              {roleNames.join("・")}
            </span>
          </span>
          <ChevronDown className="hidden opacity-60 md:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-sm font-bold text-foreground">{name}</span>
          <span className="block truncate text-xs text-muted-foreground">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/my-attendance">
            <CalendarClock />
            自分の勤怠
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/notifications/settings">
            <BellRing />
            通知の設定
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/password-change">
            <KeyRound />
            パスワード変更
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={isPending}
          onSelect={() => startTransition(() => logoutAction())}
        >
          <LogOut />
          ログアウト
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
