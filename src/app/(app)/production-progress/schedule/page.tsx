import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { listHref } from "@/lib/list-href";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { loadCalendar } from "@/features/calendar/service";
import { DepartmentFilter } from "@/features/production-progress/department-filter";
import { ProgressGantt } from "@/features/production-progress/gantt";
import { ProgressNav } from "@/features/production-progress/progress-nav";
import { listGantt } from "@/features/production-progress/queries";
import { scheduleSchema } from "@/features/production-progress/schema";
import { businessToday } from "@/lib/format";
import { addCalendarDays, datesBetween, mondayOf } from "@/lib/work-calendar";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "予定と実績の日程" };

const DAYS = 35;
const PATH = "/production-progress/schedule";

export default async function ProgressSchedulePage({ searchParams }: PageProps<"/production-progress/schedule">) {
  await requirePermission("productionOrders.view");
  const params = scheduleSchema.parse(await searchParams);
  const today = businessToday();
  // 終わった工程と予定を比べられるよう、はじめは 2 週間前から表示する
  const from = mondayOf(params.from || addCalendarDays(today, -14));
  const to = addCalendarDays(from, DAYS - 1);
  const orders = await listGantt(from, to, params.department);
  const hrefOf = (date: string) => listHref(PATH, params, { from: date });

  return (
    <>
      <PageHeader
        title="予定と実績の日程"
        description="製造指示の工程ごとに、予定した日程と、実際に作業した日程を比べます。"
        trail={[{ label: "生産進捗", href: "/production-progress" }]}
        actions={
          <>
            <Button variant="outline" size="icon" asChild>
              <Link href={hrefOf(addCalendarDays(from, -14))} aria-label="2週間前へ">
                <ChevronLeft />
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={hrefOf("")}>今週</Link>
            </Button>
            <Button variant="outline" size="icon" asChild>
              <Link href={hrefOf(addCalendarDays(from, 14))} aria-label="2週間後へ">
                <ChevronRight />
              </Link>
            </Button>
          </>
        }
      />
      <ProgressNav current={PATH} department={params.department} />
      <DepartmentFilter path={PATH} params={params} keep={["from"]} />
      <ProgressGantt
        dates={datesBetween(from, to)}
        calendar={await loadCalendar(db)}
        today={today}
        orders={orders}
      />
    </>
  );
}
