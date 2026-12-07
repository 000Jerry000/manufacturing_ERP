import { Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { canViewProcessRate } from "@/features/items/access";
import { workOrderNumber } from "@/features/production/schema";
import { canChangeWork, canCorrectWork } from "@/features/work-logs/access";
import { workLogStatus } from "@/features/work-logs/columns";
import { getOwnEmployee, getWorkLog } from "@/features/work-logs/queries";
import { DEFECT_TYPE_LABELS, WORK_TYPE_LABELS } from "@/features/work-logs/schema";
import { CancelWorkButton } from "@/features/work-logs/work-actions";
import { formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "作業実績の詳細" };

export default async function WorkLogDetailPage({ params }: PageProps<"/work-logs/[id]">) {
  const user = await requirePermission("workLogs.view");
  const log = await findByRouteId(params, getWorkLog);
  const { operation, employee } = log;
  const { productionOrder } = operation;
  const { unit } = productionOrder.item;
  const own = await getOwnEmployee(user.id);
  const number = workOrderNumber(productionOrder.number, operation.sequence);

  return (
    <>
      <PageHeader
        title={`${number} ${operation.process.name}`}
        description={`${employee.name}の作業(${formatDate(log.workDate)})`}
        badge={
          <StatusBadge tone={log.cancelledAt ? "danger" : log.minutes === null ? "warning" : "success"}>
            {workLogStatus(log)}
          </StatusBadge>
        }
        trail={[{ label: "生産管理" }, { label: "作業実績", href: "/work-logs" }]}
        actions={
          <>
            {canChangeWork(log, user.permissions, own?.id) && <CancelWorkButton log={log} />}
            {canCorrectWork(log, user.permissions, own?.id) && (
              <Button variant="outline" asChild>
                <Link href={`/work-logs/${log.id}/edit`}>
                  <Pencil />
                  訂正
                </Link>
              </Button>
            )}
          </>
        }
      />
      {log.cancelledAt && (
        <Notice>
          {`${log.cancelledBy?.name ?? "システム"}が取り消しました(${formatDateTime(log.cancelledAt)})。理由: ${log.cancelReason}`}
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="作業の内容"
          items={[
            [
              "製造指示",
              <RelatedLink
                key="order"
                href={`/production-orders/${productionOrder.id}`}
                allowed={user.permissions.has("productionOrders.view")}
              >
                {productionOrder.number}
              </RelatedLink>,
            ],
            ["作業指示番号", number],
            ["製品", `${productionOrder.item.code} ${productionOrder.item.name}`],
            ["工程", operation.process.name],
            ["作業の種類", WORK_TYPE_LABELS[log.workType]],
            ["作業した人", `${employee.code} ${employee.name}`],
            ["登録した人", log.createdBy?.name],
            ["備考", log.notes],
          ]}
        />
        <DetailCard
          title="時間と出来高"
          items={[
            ["開始", log.startedAt && formatDateTime(log.startedAt)],
            ["終了", log.endedAt && formatDateTime(log.endedAt)],
            ["休憩", `${log.breakMinutes}分`],
            ["実際の作業時間", log.minutes !== null && `${log.minutes}分`],
            ["良品数", `${formatDecimal(log.goodQuantity)}${unit}`],
            [
              "不良数",
              `${formatDecimal(log.defectQuantity)}${unit}${log.defectType ? `(${DEFECT_TYPE_LABELS[log.defectType]})` : ""}`,
            ],
            ...(canViewProcessRate(user.permissions)
              ? ([
                  ["労務費", formatYen(log.laborCost)],
                  ["経費", formatYen(log.overheadCost)],
                ] as const)
              : []),
          ]}
        />
      </div>
      <DocumentHistory targets={[{ entityType: "workLog", ids: [log.id] }]} showChanges />
    </>
  );
}
