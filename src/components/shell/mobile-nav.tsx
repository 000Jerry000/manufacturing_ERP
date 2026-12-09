"use client";

import { Menu } from "lucide-react";
import { useState } from "react";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { NavGroup } from "@/lib/navigation";

export function MobileNav({ companyName, groups }: { companyName: string; groups: NavGroup[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="-ml-2 md:hidden" aria-label="メニューを開く">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" showCloseButton={false} className="w-72 gap-0 p-0">
        <SheetHeader className="sr-only">
          <SheetTitle>メインメニュー</SheetTitle>
          <SheetDescription>移動先の画面を選択します</SheetDescription>
        </SheetHeader>
        <SidebarNav companyName={companyName} groups={groups} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
