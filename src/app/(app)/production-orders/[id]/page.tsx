import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { getActualCosts } from "@/features/costs/queries";
import { passedQuantity } from "@/features/inspections/columns";
import { InspectionStatusBadge } from "@/features/inspections/inspection-status";
import { listInspectionsOf } from "@/features/inspections/queries";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { getPositions } from "@/features/inventory/positions";
import { canViewProductCost } from "@/features/items/access";
import { productSpecification } from "@/features/lookup/options";
import { totalCost } from "@/features/production/cost";
import { inputQuantityOf } from "@/features/production/progress";
import { ProductionOrderActions } from "@/features/production/production-actions";
import { OperationStatusBadge, PriorityBadge, ProductionStatusBadge } from "@/features/production/production-status";
import { getProductionOrder } from "@/features/production/queries";
import { PRIORITY_LABELS } from "@/features/production/schema";
import { workLogStatus } from "@/features/work-logs/columns";
import { getOwnEmployee, getRunningWork, listWorkLogsOf } from "@/features/work-logs/queries";
import { DEFECT_TYPE_LABELS, WORK_TYPE_LABELS } from "@/features/work-logs/schema";
import {
  CancelWorkButton,
  CompleteOperationButton,
  CurrentWork,
  ReopenOperationButton,
  StartWorkButton,
} from "@/features/work-logs/work-actions";
import { businessToday, formatCount, formatDate, formatDateTime, formatDecimal, formatYen, toIsoDate } from "@/lib/format";
import { sum, toDecimal } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "製造指示の詳細" };

export default async function ProductionOrderDetailPage({ params }: PageProps<"/production-orders/[id]">) {
  const user = await requirePermission("productionOrders.view");
  const order = await findByRouteId(params, getProductionOrder);
  const { item, status, salesOrderLine } = order;
  const { permissions } = user;
  const positions = new Map(
    (await getPositions(db, { itemIds: order.materials.map((line) => line.itemId) })).map((row) => [row.itemId, row]),
  );
  const isOpen = !["COMPLETED", "CANCELLED"].includes(status);
  const isOnFloor = isOpen && status !== "PLANNED";
  const inspections = await listInspectionsOf({ productionOrderId: order.id });
  const workLogs = await listWorkLogsOf(order.id);
  const actual = (await getActualCosts(db, [order.id])).get(order.id)!;
  const canWork = isOnFloor && permissions.has("workLogs.edit");
  const current = canWork ? await getRunningWork(user.id) : null;
  const own = canWork ? await getOwnEmployee(user.id) : null;
  const spentMinutes = (operationId: string) =>
    workLogs
      .filter((log) => log.operationId === operationId && !log.cancelledAt)
      .reduce((total, log) => total + (log.minutes ?? 0), 0);
  const isShortOfIssue = order.materials.some((line) => line.issuedQuantity.lt(line.requiredQuantity));
  const plannedTotal = sum([
    order.plannedMaterialCost,
    order.plannedLaborCost,
    order.plannedOverheadCost,
    order.plannedOutsourcingCost,
  ]);

  return (
    <>
      <PageHeader
        title={order.number}
        description={`${item.code} ${item.name}`}
        badge={
          <>
            <ProductionStatusBadge status={status} />
            <PriorityBadge priority={order.priority} />
          </>
        }
        trail={[{ label: "生産管理" }, { label: "製造指示", href: "/production-orders" }]}
        actions={
          <ProductionOrderActions
            order={order}
            user={user}
            needsInspection={!inspections.some((row) => row.type === "FINAL" && row.status !== "CANCELLED")}
          />
        }
      />
      <CurrentWork log={current} />
      {status === "CANCELLED" && <Notice>取り消しました。理由: {order.cancelReason}</Notice>}
      {status === "PLANNED" && toIsoDate(order.plannedStart) < businessToday() && (
        <Notice tone="warning">開始予定日が過ぎていますが、製造指示が発行されていません。</Notice>
      )}
      {status === "INSPECTION" && isShortOfIssue && (
        <Notice tone="warning">
          必要数より出庫が少ない部材があります。使った数を出庫に登録してから、最終検査を承認してください。
        </Notice>
      )}
      {isOpen && order.plannedEnd > order.dueDate && (
        <Notice tone="warning">
          完了予定日が、完成が必要な日({formatDate(order.dueDate)})より遅くなっています。
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="製造の内容"
          items={[
            [
              "製品",
              <RelatedLink key="item" href={`/products/${item.id}`} allowed={permissions.has("products.view")}>
                {item.code} {item.name}
              </RelatedLink>,
            ],
            ["図番", item.product && productSpecification(item.product)],
            ["製造数", `${formatDecimal(order.quantity)}${item.unit}`],
            ["完成数", `${formatDecimal(order.completedQuantity)}${item.unit}`],
            [
              "受注",
              salesOrderLine ? (
                <RelatedLink
                  href={`/sales-orders/${salesOrderLine.salesOrder.id}`}
                  allowed={permissions.has("salesOrders.view")}
                >
                  {salesOrderLine.salesOrder.number} {salesOrderLine.salesOrder.customer.name}
                </RelatedLink>
              ) : (
                "在庫用"
              ),
            ],
            ["備考", order.notes],
          ]}
        />
        <DetailCard
          title="予定と実績"
          items={[
            ["予定", `${formatDate(order.plannedStart)} 〜 ${formatDate(order.plannedEnd)}`],
            ["完成が必要な日", formatDate(order.dueDate)],
            ["優先度", PRIORITY_LABELS[order.priority]],
            ["計画の作成者", order.createdBy?.name],
            [
              "製造指示の発行",
              order.releasedAt && `${order.releasedBy?.name ?? "システム"}(${formatDateTime(order.releasedAt)})`,
            ],
            ["製造開始", order.startedAt && formatDateTime(order.startedAt)],
            ["完成", order.completedAt && formatDateTime(order.completedAt)],
            ...(canViewProductCost(permissions)
              ? ([
                  [
                    "見込み原価",
                    `${formatYen(plannedTotal)}\n材料 ${formatYen(order.plannedMaterialCost)} / 労務 ${formatYen(order.plannedLaborCost)} / 経費 ${formatYen(order.plannedOverheadCost)} / 外注 ${formatYen(order.plannedOutsourcingCost)}`,
                  ],
                  [
                    "実際原価",
                    order.startedAt && (
                      <>
                        <RelatedLink key="cost" href={`/costs/${order.id}`} allowed={permissions.has("costs.view")}>
                          {formatYen(totalCost(actual))}
                        </RelatedLink>
                        {`\n材料 ${formatYen(actual.material)} / 労務 ${formatYen(actual.labor)} / 経費 ${formatYen(actual.overhead)} / 外注 ${formatYen(actual.outsourcing)}`}
                      </>
                    ),
                  ],
                ] as const)
              : []),
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title="工程"
        rows={order.operations}
        rowKey={(row) => row.id}
        empty="工程はありません。"
        columns={[
          { label: "順", align: "right", value: (row) => row.sequence },
          {
            label: "工程",
            value: (row) => (
              <>
                {row.process.name}
                {row.isOutsourced && (
                  <span className="ml-2">
                    <StatusBadge tone="info">外注</StatusBadge>
                  </span>
                )}
                {row.notes && <span className="block text-xs text-muted-foreground">{row.notes}</span>}
              </>
            ),
          },
          { label: "予定", value: (row) => `${formatDate(row.plannedStart)} 〜 ${formatDate(row.plannedEnd)}` },
          {
            label: "時間(実績/予定)",
            align: "right",
            value: (row) =>
              row.isOutsourced ? "–" : `${formatCount(spentMinutes(row.id))} / ${formatDecimal(row.plannedMinutes)}分`,
          },
          { label: "良品", align: "right", value: (row) => formatDecimal(row.goodQuantity) },
          { label: "不良", align: "right", value: (row) => formatDecimal(row.defectQuantity) },
          {
            label: "外注",
            value: (row) =>
              row.isOutsourced ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {row.supplier?.name ?? "外注先未定"}
                  {row.purchaseOrderLines.map((line) => (
                    <RelatedLink
                      key={line.id}
                      href={`/purchase-orders/${line.purchaseOrder.id}`}
                      allowed={permissions.has("purchaseOrders.view")}
                    >
                      {line.purchaseOrder.number}
                    </RelatedLink>
                  ))}
                </span>
              ) : (
                "–"
              ),
          },
          {
            label: "状態",
            value: (row) => <OperationStatusBadge status={row.status} />,
          },
          isOnFloor &&
            (canWork || permissions.has("inspections.edit")) && {
              label: "操作",
              value: (row) => {
                const label = `${order.number} ${row.process.name}`;
                const processed = toDecimal(row.goodQuantity).add(toDecimal(row.defectQuantity));
                const isProcessed = row.status === "IN_PROGRESS" && processed.gte(inputQuantityOf(order, row.id));
                return (
                  <span className="flex flex-wrap gap-1.5">
                    {canWork && !row.isOutsourced && (
                      <>
                        {row.status === "COMPLETED" && <ReopenOperationButton operationId={row.id} label={label} />}
                        {isProcessed && <CompleteOperationButton operationId={row.id} label={label} />}
                        {row.status !== "COMPLETED" && !isProcessed && !current && (
                          <StartWorkButton
                            operationId={row.id}
                            label={label}
                            hasStarted={row.status === "IN_PROGRESS"}
                          />
                        )}
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/work-logs/new?operation=${row.id}&from=${order.id}`}>実績入力</Link>
                        </Button>
                      </>
                    )}
                    {permissions.has("inspections.edit") && row.goodQuantity.gt(0) && (
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/inspections/new?operation=${row.id}`}>工程内検査</Link>
                      </Button>
                    )}
                  </span>
                );
              },
            },
        ]}
      />
      <TableCard
        className="mt-5"
        title="部材"
        rows={order.materials}
        rowKey={(line) => line.id}
        empty="部材はありません。"
        columns={[
          { label: "コード", value: (line) => line.item.code },
          {
            label: "部材",
            value: (line) => {
              const isMaterial = line.item.type === "MATERIAL";
              return (
                <RelatedLink
                  href={`/${isMaterial ? "materials" : "products"}/${line.itemId}`}
                  allowed={permissions.has(isMaterial ? "materials.view" : "products.view")}
                >
                  {line.item.name}
                </RelatedLink>
              );
            },
          },
          {
            label: "必要数",
            align: "right",
            value: (line) => <Quantity value={line.requiredQuantity} unit={line.item.unit} />,
          },
          {
            label: "出庫済",
            align: "right",
            value: (line) => <Quantity value={line.issuedQuantity} unit={line.item.unit} />,
          },
          isOpen && {
            label: "手持ちの在庫",
            align: "right",
            value: (line) => {
              const onHand = positions.get(line.itemId)!.onHand;
              const isShort = onHand.lt(line.requiredQuantity.sub(line.issuedQuantity).toString());
              return (
                <span className="inline-flex items-center gap-2">
                  {isShort && <StatusBadge tone="danger">不足</StatusBadge>}
                  <Quantity value={onHand} unit={line.item.unit} />
                </span>
              );
            },
          },
        ]}
      />
      {permissions.has("inspections.view") && inspections.length > 0 && (
        <TableCard
          className="mt-5"
          title="検査"
          rows={inspections}
          rowKey={(row) => row.id}
          empty="検査はありません。"
          columns={[
            {
              label: "検査番号",
              value: (row) => (
                <RelatedLink href={`/inspections/${row.id}`} allowed>
                  {row.number}
                </RelatedLink>
              ),
            },
            {
              label: "種類",
              value: (row) =>
                INSPECTION_TYPE_LABELS[row.type] + (row.operation ? `(${row.operation.process.name})` : ""),
            },
            { label: "検査日", value: (row) => formatDate(row.inspectionDate) },
            { label: "検査した人", value: (row) => row.inspector.name },
            { label: "検査数", align: "right", value: (row) => <Quantity value={row.quantity} unit={item.unit} /> },
            { label: "合格", align: "right", value: (row) => formatDecimal(passedQuantity(row)) },
            { label: "不合格", align: "right", value: (row) => formatDecimal(row.defectQuantity) },
            { label: "状態", value: (row) => <InspectionStatusBadge status={row.status} /> },
          ]}
        />
      )}
      {permissions.has("workLogs.view") && status !== "PLANNED" && (
        <TableCard
          className="mt-5"
          title="作業実績"
          rows={workLogs}
          rowKey={(row) => row.id}
          empty="作業実績はまだありません。"
          rowClassName={(row) => (row.cancelledAt ? "text-muted-foreground" : undefined)}
          columns={[
            { label: "作業日", value: (row) => formatDate(row.workDate) },
            { label: "社員", value: (row) => row.employee.name },
            { label: "工程", value: (row) => row.operation.process.name },
            { label: "種類", value: (row) => WORK_TYPE_LABELS[row.workType] },
            {
              label: "時間",
              align: "right",
              value: (row) => (row.minutes === null ? "–" : `${formatCount(row.minutes)}分`),
            },
            { label: "良品", align: "right", value: (row) => formatDecimal(row.goodQuantity) },
            {
              label: "不良",
              align: "right",
              value: (row) =>
                formatDecimal(row.defectQuantity) + (row.defectType ? `(${DEFECT_TYPE_LABELS[row.defectType]})` : ""),
            },
            { label: "備考", className: "max-w-64 truncate", value: (row) => row.cancelReason || row.notes || "–" },
            {
              label: "状態",
              value: (row) => (
                <StatusBadge tone={row.cancelledAt ? "danger" : row.minutes === null ? "warning" : "success"}>
                  {workLogStatus(row)}
                </StatusBadge>
              ),
            },
            canWork && {
              label: "操作",
              value: (row) =>
                !row.cancelledAt &&
                (permissions.has("processes.edit") || row.employee.id === own?.id) && <CancelWorkButton log={row} />,
            },
          ]}
        />
      )}
    </>
  );
}
