import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { listDefectOptions } from "@/features/categories/queries";
import { workOrderNumber } from "@/features/production/schema";
import { canCorrectWork } from "@/features/work-logs/access";
import { getOwnEmployee, getWorkLog } from "@/features/work-logs/queries";
import { CorrectWorkForm } from "@/features/work-logs/work-log-form";
import { NOT_SELECTED } from "@/lib/fields";
import { formatTime, toIsoDate } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "作業実績の訂正" };

export default async function CorrectWorkLogPage({ params }: PageProps<"/work-logs/[id]/edit">) {
  const user = await requirePermission("workLogs.edit");
  const log = await findByRouteId(params, getWorkLog);
  const own = await getOwnEmployee(user.id);
  if (!canCorrectWork(log, user.permissions, own?.id)) notFound();
  const { operation } = log;
  const number = workOrderNumber(operation.productionOrder.number, operation.sequence);

  return (
    <>
      <PageHeader
        title="作業実績の訂正"
        description={`${number} ${operation.process.name} ${operation.productionOrder.item.name}`}
        trail={[
          { label: "生産管理" },
          { label: "作業実績", href: "/work-logs" },
          { label: number, href: `/work-logs/${log.id}` },
        ]}
      />
      {operation.status === "COMPLETED" && (
        <Notice>
          この工程は完了しているため、良品と不良の合計は変えられません。合計を直すときは、先に製造指示の画面で、工程の完了を取り消してください。
        </Notice>
      )}
      <CorrectWorkForm
        log={{ id: log.id, version: log.version }}
        unit={operation.productionOrder.item.unit}
        employee={log.employee}
        canChooseEmployee={user.permissions.has("processes.edit")}
        defects={await listDefectOptions(log.defectCategoryId ? [log.defectCategoryId] : [])}
        defaultValues={{
          employeeId: log.employee.id,
          workDate: toIsoDate(log.workDate),
          workType: log.workType,
          startTime: log.startedAt ? formatTime(log.startedAt) : "",
          endTime: log.endedAt ? formatTime(log.endedAt) : "",
          breakMinutes: String(log.breakMinutes),
          goodQuantity: log.goodQuantity.toString(),
          defectQuantity: log.defectQuantity.toString(),
          defectCategoryId: log.defectCategoryId ?? NOT_SELECTED,
          notes: log.notes,
          reason: "",
        }}
      />
    </>
  );
}
