import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { loadCalendar } from "@/features/calendar/service";
import { getCapacityOutlook } from "@/features/production/capacity";
import { listDelays } from "@/features/production/delay-queries";
import { PlanNav } from "@/features/production/plan-nav";
import { listProcessLoads, listSchedule } from "@/features/production/queries";
import { LoadChart, ScheduleChart } from "@/features/production/schedule-chart";
import { businessToday } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { addCalendarDays, datesBetween, mondayOf } from "@/lib/work-calendar";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "生産計画" };

const DAYS = 35;
const paramsSchema = z.object({ from: listParams.date });

export default async function ProductionPlansPage({ searchParams }: PageProps<"/production-plans">) {
  const { permissions } = await requirePermission("productionPlans.view");
  const today = businessToday();
  const from = mondayOf(paramsSchema.parse(await searchParams).from || today);
  const to = addCalendarDays(from, DAYS - 1);
  const calendar = await loadCalendar(db);
  const [orders, loads, delays, capacity] = await Promise.all([
    listSchedule(from, to),
    listProcessLoads(from, to, calendar),
    listDelays(today, calendar),
    getCapacityOutlook(today, calendar),
  ]);
  const bottleneck = capacity.rows.find((row) => row.isBottleneck);
  const timeline = { dates: datesBetween(from, to), calendar, today };

  return (
    <>
      <PageHeader
        title="生産計画"
        description="計画と製造指示の日程を確認し、工程の負荷が能力を超えないように調整します。"
        trail={[{ label: "生産管理" }]}
        actions={
          <>
            <Button variant="outline" size="icon" asChild>
              <Link href={`/production-plans?from=${addCalendarDays(from, -14)}`} aria-label="2週間前へ">
                <ChevronLeft />
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/production-plans">今週</Link>
            </Button>
            <Button variant="outline" size="icon" asChild>
              <Link href={`/production-plans?from=${addCalendarDays(from, 14)}`} aria-label="2週間後へ">
                <ChevronRight />
              </Link>
            </Button>
            {permissions.has("productionPlans.edit") && (
              <Button asChild>
                <Link href="/production-plans/new">
                  <Plus />
                  在庫用の計画を作成
                </Link>
              </Button>
            )}
          </>
        }
      />
      <PlanNav current="/production-plans" />
      {(delays.length > 0 || bottleneck) && (
        <Notice tone="warning">
          {delays.length > 0 && `必要日に間に合わない生産が${delays.length}件あります。`}
          {bottleneck && `「${bottleneck.name}」の負荷率が${bottleneck.percent}%で、最も混んでいます。`}
          <Link href="/production-plans/capacity" className="ml-1 underline">
            能力と遅れを確認
          </Link>
        </Notice>
      )}
      <h2 className="mb-2 text-base font-medium">日程({orders.length}件)</h2>
      <ScheduleChart {...timeline} orders={orders} />
      <h2 className="mt-8 mb-2 text-base font-medium">工程の負荷(%)</h2>
      <LoadChart {...timeline} loads={loads} />
    </>
  );
}
