"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/common/logo";
import { GROUP_ICONS } from "@/components/shell/nav-icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type NavGroup, locateScreen } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** アイコンだけの細いメニュー。タブレットと、広い作業領域を使いたいときに表示する */
export function SidebarRail({ companyName, groups }: { companyName: string; groups: NavGroup[] }) {
  const current = locateScreen(usePathname(), groups);
  return (
    <div data-slot="sidebar" className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <Link
        href="/"
        aria-label={`${companyName} ホーム`}
        className="flex h-14 shrink-0 items-center justify-center border-b border-sidebar-border text-white outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset"
      >
        <LogoMark className="size-7" />
      </Link>
      <nav aria-label="メインメニュー" className="flex flex-1 flex-col items-center gap-0.5 overflow-y-auto py-2">
        {groups.map((group) => {
          const Icon = GROUP_ICONS[group.key];
          const isCurrent = group.key === current?.group.key;
          const firstMaster = group.items.find((item) => item.isMaster);
          return (
            <DropdownMenu key={group.key}>
              <DropdownMenuTrigger
                aria-label={group.label}
                title={group.label}
                className={cn(
                  "relative flex w-12 shrink-0 flex-col items-center gap-0.5 rounded-md px-0.5 py-1.5 text-[10px] leading-3 outline-none hover:bg-sidebar-accent/55 hover:text-white focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent/55",
                  isCurrent &&
                    "bg-sidebar-accent text-white before:absolute before:inset-y-1.5 before:-left-0 before:w-[3px] before:rounded-full before:bg-sidebar-marker",
                )}
              >
                <Icon className={cn("size-[18px]", isCurrent && "text-sidebar-marker")} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start" sideOffset={6} className="w-52">
                <DropdownMenuLabel className="text-xs font-bold">{group.label}</DropdownMenuLabel>
                {group.items.map((item) => (
                  <div key={item.href}>
                    {item === firstMaster && <DropdownMenuSeparator />}
                    <DropdownMenuItem asChild>
                      <Link
                        href={item.href}
                        aria-current={item.href === current?.item.href ? "page" : undefined}
                        className="aria-[current=page]:font-bold aria-[current=page]:text-link"
                      >
                        {item.label}
                      </Link>
                    </DropdownMenuItem>
                  </div>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })}
      </nav>
    </div>
  );
}
