"use client";

import { House } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import { useNavGroups } from "@/components/common/menu-style";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { locateScreen } from "@/lib/navigation";

export type Trail = readonly { label: string; href?: string }[];

/** 業務のグループは URL から決めるので、メニューと食い違わない。画面からは、一覧や詳細などの途中の階層だけを渡す */
export function Breadcrumbs({ trail, title }: { trail: Trail; title: string }) {
  const pathname = usePathname();
  const screen = locateScreen(pathname, useNavGroups());
  // メニューから直接開ける画面は、ほかの画面の下に置かない
  const parents = screen?.item.href === pathname ? [] : trail;
  const steps: Trail = screen ? [{ label: screen.group.label }, ...parents] : parents;
  return (
    <Breadcrumb data-print="hidden">
      <BreadcrumbList className="gap-1 text-xs sm:gap-1.5">
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link href="/" aria-label="ホーム">
              <House className="size-3.5" aria-hidden="true" />
            </Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
        {steps.map((step) => (
          <Fragment key={step.label}>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              {step.href ? (
                <BreadcrumbLink asChild>
                  <Link href={step.href}>{step.label}</Link>
                </BreadcrumbLink>
              ) : (
                step.label
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>{title}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
