"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LogoMark } from "@/components/common/logo";
import { GROUP_ICONS } from "@/components/shell/nav-icons";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { type MenuGroupKey, type NavGroup, type NavItem, locateScreen } from "@/lib/navigation";
import { cn } from "@/lib/utils";

type SidebarNavProps = {
  companyName: string;
  groups: NavGroup[];
  /** 画面幅が狭いとき、移動後にメニューを閉じるために使う */
  onNavigate?: () => void;
};

const rowClass =
  "relative flex w-full items-center rounded-md outline-none transition-colors hover:bg-sidebar-accent/55 hover:text-white focus-visible:ring-2 focus-visible:ring-sidebar-ring";

/** 業務のグループごとに開閉できるメニュー。はじめは、開いている画面のグループだけを広げる */
export function SidebarNav({ companyName, groups, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const current = locateScreen(pathname, groups);
  const currentKey = current?.group.key;
  const [opened, setOpened] = useState<Partial<Record<MenuGroupKey, boolean>>>({});

  // 項目が多いロールでも、現在の画面がメニューの表示範囲に入るようにする
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  return (
    <div data-slot="sidebar" className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <Link
        href="/"
        onClick={onNavigate}
        className="flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4 text-white outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset"
      >
        <LogoMark className="size-7" />
        <span className="min-w-0 leading-tight">
          <span className="line-clamp-2 text-[13px] leading-4 font-bold text-balance [word-break:auto-phrase]">
            {companyName}
          </span>
          <span className="block text-[11px] text-sidebar-muted">Manufacturing ERP Pro</span>
        </span>
      </Link>

      <nav ref={navRef} aria-label="メインメニュー" className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
        {groups.map((group) => {
          const Icon = GROUP_ICONS[group.key];
          const isCurrent = group.key === currentKey;
          const daily = group.items.filter((item) => !item.isMaster);
          const masters = group.items.filter((item) => item.isMaster);
          return (
            <Collapsible
              key={group.key}
              open={opened[group.key] ?? isCurrent}
              onOpenChange={(open) => setOpened((state) => ({ ...state, [group.key]: open }))}
            >
              <CollapsibleTrigger
                className={cn(
                  rowClass,
                  "group gap-2.5 px-2.5 py-1.5 text-[13px] font-medium pointer-coarse:py-2.5",
                  isCurrent && "text-white",
                )}
              >
                <Icon
                  className={cn("size-4 shrink-0", isCurrent ? "text-sidebar-marker" : "text-sidebar-muted")}
                  aria-hidden="true"
                />
                <span className="flex-1 text-left">{group.label}</span>
                <ChevronDown
                  className="size-3.5 text-sidebar-muted transition-transform group-data-[state=closed]:-rotate-90"
                  aria-hidden="true"
                />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="pt-0.5 pb-2">
                  <ItemList items={daily} currentHref={current?.item.href} onNavigate={onNavigate} />
                  {masters.length > 0 && daily.length > 0 && (
                    <p aria-hidden="true" className="mt-1.5 mb-0.5 ml-9 text-[11px] text-sidebar-muted">
                      マスタ
                    </p>
                  )}
                  <ItemList items={masters} currentHref={current?.item.href} onNavigate={onNavigate} />
                </div>
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </nav>
    </div>
  );
}

type ItemListProps = { items: NavItem[]; currentHref?: string; onNavigate?: () => void };

function ItemList({ items, currentHref, onNavigate }: ItemListProps) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-px">
      {items.map((item) => {
        const isCurrent = item.href === currentHref;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={isCurrent ? "page" : undefined}
              className={cn(
                rowClass,
                "py-1 pr-2.5 pl-9 text-[13px] leading-5 pointer-coarse:py-2.5",
                isCurrent &&
                  "bg-sidebar-accent font-medium text-white before:absolute before:inset-y-1 before:left-0 before:w-[3px] before:rounded-full before:bg-sidebar-marker hover:bg-sidebar-accent",
              )}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
