"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { type ReactNode, useState } from "react";
import { FlowMenuProvider } from "@/components/common/menu-style";
import { MobileNav } from "@/components/shell/mobile-nav";
import { SIDEBAR_COOKIE, rememberDisplay } from "@/components/shell/navigation-state";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import { SidebarRail } from "@/components/shell/sidebar-rail";
import { Button } from "@/components/ui/button";
import type { NavGroup } from "@/lib/navigation";

type AppFrameProps = {
  companyName: string;
  groups: NavGroup[];
  usesFlowMenu: boolean;
  defaultRail: boolean;
  /** 画面の上部に並べる検索、通知、利用者のメニュー */
  toolbar: ReactNode;
  children: ReactNode;
};

/**
 * 業務画面の外枠。メニューは、パソコンでは常に表示し、細くすることもできる。
 * タブレットでは細いメニューを、スマートフォンでは引き出して使うメニューを表示する。
 */
export function AppFrame({ companyName, groups, usesFlowMenu, defaultRail, toolbar, children }: AppFrameProps) {
  const [isRail, setIsRail] = useState(defaultRail);
  const toggle = () => {
    setIsRail(!isRail);
    rememberDisplay(SIDEBAR_COOKIE, isRail ? "full" : "rail");
  };
  return (
    <div data-rail={isRail} className="group/frame min-h-screen md:pl-14 lg:data-[rail=false]:pl-(--sidebar-width) print:pl-0!">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-4 py-2 text-sm focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        本文へ移動
      </a>
      <aside
        data-print="hidden"
        className="fixed inset-y-0 left-0 z-30 hidden w-(--sidebar-width) lg:group-data-[rail=false]/frame:block"
      >
        <SidebarNav companyName={companyName} groups={groups} />
      </aside>
      <aside
        data-print="hidden"
        className="fixed inset-y-0 left-0 z-30 hidden w-14 md:block lg:group-data-[rail=false]/frame:hidden"
      >
        <SidebarRail companyName={companyName} groups={groups} />
      </aside>

      <header
        data-print="hidden"
        className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-card px-(--gutter)"
      >
        <MobileNav companyName={companyName} groups={groups} />
        <Button
          variant="ghost"
          size="icon"
          className="-ml-2 hidden text-muted-foreground lg:inline-flex aria-expanded:bg-transparent aria-expanded:hover:bg-muted"
          aria-label={isRail ? "メニューを広げる" : "メニューを細くする"}
          aria-expanded={!isRail}
          onClick={toggle}
        >
          {isRail ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
        {toolbar}
      </header>
      <FlowMenuProvider usesFlowMenu={usesFlowMenu}>{children}</FlowMenuProvider>
    </div>
  );
}
