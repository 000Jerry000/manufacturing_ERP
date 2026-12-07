"use client";

import {
  BarChart3,
  Boxes,
  ChevronDown,
  ClipboardList,
  Database,
  Factory,
  Home,
  type LucideIcon,
  Receipt,
  Settings,
  ShoppingCart,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { LogoMark } from "@/components/common/logo";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { NavGroup, NavGroupKey } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const GROUP_ICONS: Record<NavGroupKey, LucideIcon> = {
  sales: ClipboardList,
  production: Factory,
  purchasing: ShoppingCart,
  stock: Boxes,
  finance: Receipt,
  hr: Users,
  masters: Database,
  analysis: BarChart3,
  system: Settings,
};

type SidebarNavProps = {
  companyName: string;
  groups: NavGroup[];
  /** 画面幅が狭いとき、移動後にメニューを閉じるために使う */
  onNavigate?: () => void;
};

const rowClass =
  "flex w-full items-center rounded-md text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring";

export function SidebarNav({ companyName, groups, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);

  // 項目が多いロールでも、現在の画面がメニューの表示範囲に入るようにする
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <Link
        href="/"
        onClick={onNavigate}
        className="flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4 text-white outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset"
      >
        <LogoMark className="size-7" />
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[13px] font-bold">{companyName}</span>
          <span className="block text-[11px] text-sidebar-foreground">Manufacturing ERP Pro</span>
        </span>
      </Link>

      <nav
        ref={navRef}
        aria-label="メインメニュー"
        className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3"
      >
        <Link
          href="/"
          onClick={onNavigate}
          aria-current={pathname === "/" ? "page" : undefined}
          className={cn(
            rowClass,
            "gap-2.5 px-2.5 py-2 font-medium hover:bg-sidebar-accent/60 hover:text-white",
            pathname === "/" && "bg-sidebar-accent text-white",
          )}
        >
          <Home className="size-4" aria-hidden="true" />
          ホーム
        </Link>

        {groups.map((group) => {
          const Icon = GROUP_ICONS[group.key];
          return (
            <Collapsible key={group.key} defaultOpen>
              <CollapsibleTrigger
                className={cn(
                  rowClass,
                  "group gap-2.5 px-2.5 py-2 font-medium hover:bg-sidebar-accent/60 hover:text-white",
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                <span className="flex-1 text-left">{group.label}</span>
                <ChevronDown
                  className="size-4 opacity-70 transition-transform group-data-[state=closed]:-rotate-90"
                  aria-hidden="true"
                />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="mb-1.5 ml-[1.1rem] space-y-px border-l border-sidebar-border pl-3">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      {item.upcoming ? (
                        <span className="flex items-center justify-between px-2.5 py-1.5 text-[13px] text-sidebar-foreground/60">
                          {item.label}
                          <span className="text-[11px]">準備中</span>
                        </span>
                      ) : (
                        <Link
                          href={item.href}
                          onClick={onNavigate}
                          aria-current={isCurrent(item.href) ? "page" : undefined}
                          className={cn(
                            rowClass,
                            "px-2.5 py-1.5 text-[13px] hover:bg-sidebar-accent/60 hover:text-white",
                            isCurrent(item.href) && "bg-sidebar-accent font-medium text-white",
                          )}
                        >
                          {item.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </nav>
    </div>
  );
}
