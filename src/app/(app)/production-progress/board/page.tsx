import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { loadCalendar } from "@/features/calendar/service";
import { DepartmentFilter } from "@/features/production-progress/department-filter";
import { Kanban } from "@/features/production-progress/kanban";
import { ProgressNav } from "@/features/production-progress/progress-nav";
import { getKanban } from "@/features/production-progress/queries";
import { boardParamsSchema } from "@/features/production-progress/schema";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "生産のカンバン" };

export default async function ProductionBoardPage({ searchParams }: PageProps<"/production-progress/board">) {
  const user = await requirePermission("productionOrders.view");
  const params = boardParamsSchema.parse(await searchParams);
  const { open, completed } = await getKanban(businessToday(), await loadCalendar(db), params.department);

  return (
    <>
      <PageHeader
        title="生産のカンバン"
        description="製造指示を状態ごとに並べます。カードのボタンで次の操作を行うと、右の列へ進みます。"
      trail={[{ label: "生産進捗", href: "/production-progress" }]}
        />
      <ProgressNav current="/production-progress/board" department={params.department} />
      <DepartmentFilter path="/production-progress/board" params={params} />
      <Kanban open={open} completed={completed} user={user} department={params.department} />
    </>
  );
}
