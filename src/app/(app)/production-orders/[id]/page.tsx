import { FilePlus2, ShoppingCart } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { loadCalendar } from "@/features/calendar/service";
import { getActualCosts } from "@/features/costs/queries";
import { DefectReportsCard } from "@/features/defect-reports/defect-reports-card";
import { passedQuantity } from "@/features/inspections/columns";
import { InspectionResultBadge, InspectionStatusBadge } from "@/features/inspections/inspection-status";
import { listInspectionsOf } from "@/features/inspections/queries";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { canViewMaterialCost, canViewProductCost } from "@/features/items/access";
import { productSpecification } from "@/features/lookup/options";
import { checkMaterials, remainingMaterials } from "@/features/production/availability";
import { skipsInspection } from "@/features/production/completion";
import { totalCost } from "@/features/production/cost";
import { assessDelay } from "@/features/production/delay";
import { inputQuantityOf } from "@/features/production/progress";
import { ProductionOrderActions } from "@/features/production/production-actions";
import { OperationStatusBadge, PriorityBadge, ProductionStatusBadge } from "@/features/production/production-status";
import { getProductionOrder } from "@/features/production/queries";
import { AVAILABILITY, PRIORITY_LABELS, workOrderNumber } from "@/features/production/schema";
import { getBomOn } from "@/features/products/queries";
import { orderOperationAction } from "@/features/purchase-orders/actions";
import { PurchaseOrderStatusBadge } from "@/features/purchase-orders/purchase-order-status";
import { requestShortagesAction } from "@/features/purchase-requests/actions";
import { listRequestsOf, requestProgress } from "@/features/purchase-requests/queries";
import { RequestProgressBadge } from "@/features/purchase-requests/request-progress-badge";
import { canChangeWork } from "@/features/work-logs/access";
import { workLogStatus } from "@/features/work-logs/columns";
import { getOwnEmployee, getRunningWork, listWorkLogsOf } from "@/features/work-logs/queries";
import { WORK_TYPE_LABELS } from "@/features/work-logs/schema";
import { periodText } from "@/features/work-logs/times";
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

export const metadata: Metadata = { title: "指示書の詳細" };

export default async function ProductionOrderDetailPage({ params }: PageProps<"/production-orders/[id]">) {
  const user = await requirePermission("productionOrders.view");
  const order = await findByRouteId(params, getProductionOrder);
  const { item, status, salesOrderLine, linksInventory } = order;
  const { permissions } = user;
  const isOpen = !["COMPLETED", "CANCELLED"].includes(status);
  const plannedStart = toIsoDate(order.plannedStart);
  const today = businessToday();
  // 出庫していない分が、在庫と入荷の予定でそろうかどうか
  const remaining = remainingMaterials(order.materials);
  const checksStock = isOpen && linksInventory;
  const availability = checksStock ? await checkMaterials(db, remaining, { startDate: plannedStart, own: remaining }) : [];
  const missing = availability.filter((row) => row.status === "SHORT" || row.status === "LATE");
  const isMaterial = (itemId: string) => order.materials.find((line) => line.itemId === itemId)?.item.type === "MATERIAL";
  const canRequest =
    permissions.has("purchaseRequests.edit") && missing.some((row) => row.status === "SHORT" && isMaterial(row.itemId));
  const requests = permissions.has("purchaseRequests.view") ? await listRequestsOf(order.id) : [];
  const delay = isOpen ? assessDelay(order, today, await loadCalendar(db)) : null;
  const latestBom = status === "PLANNED" && order.bomId ? await getBomOn(db, item.id, plannedStart) : null;
  const isOnFloor = isOpen && status !== "PLANNED";
  const inspections = await listInspectionsOf({ productionOrderId: order.id });
  const workLogs = await listWorkLogsOf(order.id);
  const actual = (await getActualCosts(db, [order.id])).get(order.id)!;
  // 発注の詳細へ移るため、発注を参照できる人だけに示す
  const canOrder =
    ["RELEASED", "IN_PROGRESS"].includes(status) &&
    permissions.has("purchaseOrders.edit") &&
    permissions.has("purchaseOrders.view");
  const canWork = isOnFloor && permissions.has("workLogs.edit");
  const current = canWork ? await getRunningWork(user.id) : null;
  const own = canWork ? await getOwnEmployee(user.id) : null;
  const spentMinutes = (operationId: string) =>
    workLogs
      .filter((log) => log.operationId === operationId && !log.cancelledAt)
      .reduce((total, log) => total + (log.minutes ?? 0), 0);
  const isShortOfIssue = linksInventory && order.materials.some((line) => line.issuedQuantity.lt(line.requiredQuantity));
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
        trail={[{ label: "指示書", href: "/production-orders" }]}
        actions={
          <ProductionOrderActions
            order={order}
            user={user}
            finalInspection={inspections.find((row) => row.type === "FINAL" && row.status !== "CANCELLED")}
            skipsInspection={await skipsInspection(db, order)}
          />
        }
      />
      <CurrentWork log={current} />
      {status === "CANCELLED" && <Notice>取り消しました。理由: {order.cancelReason}</Notice>}
      {status === "PLANNED" && plannedStart < today && (
        <Notice tone="warning">開始予定日が過ぎていますが、指示書が発行されていません。</Notice>
      )}
      {delay?.level && (
        <Notice tone="warning">
          {`完成が必要な日(${formatDate(order.dueDate)})${delay.level === "LATE" ? "を過ぎています" : "に間に合わない見込みです"}。完了の見込みは ${delay.forecast.replaceAll("-", "/")} です。${delay.cause}。`}
        </Notice>
      )}
      {latestBom && latestBom.id !== order.bomId && (
        <Notice tone="warning">
          {`開始予定日に使う部品構成は、第${latestBom.revision}版です。「計画を変更」で保存し直すと、新しい構成で部材を計算します。`}
        </Notice>
      )}
      {status !== "INSPECTION" && missing.length > 0 && (
        <Notice tone="warning">
          {`開始予定日までにそろわない部材があります: ${missing.map((row) => row.name).join("、")}。`}
          {permissions.has("productionPlans.view") && (
            <Link href="/production-plans/requirements" className="ml-1 underline">
              材料と半製品の所要を確認
            </Link>
          )}
        </Notice>
      )}
      {status === "INSPECTION" && isShortOfIssue && (
        <Notice>出庫が必要数より少ない部材は、完成を登録するときに、使った数を確かめて在庫から引きます。</Notice>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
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
            linksInventory && [
              "完成品のロット",
              order.lot && (
                <RelatedLink href={`/inventory/lots/${order.lot.id}`} allowed={permissions.has("inventory.view")}>
                  {order.lot.number}
                </RelatedLink>
              ),
            ],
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
            ["担当部署", order.department?.name],
            ["責任者", order.manager?.name],
            // 見積の工程をそのまま使う指示書は、部品構成と工程順序の版を持たない
            !order.hasOwnSteps && [
              "部品構成",
              order.bom && (
                <RelatedLink
                  href={`/boms/${item.id}?version=${order.bom.revision}`}
                  allowed={permissions.has("products.view")}
                >
                  第{order.bom.revision}版
                </RelatedLink>
              ),
            ],
            !order.hasOwnSteps && [
              "工程順序",
              order.routing && (
                <RelatedLink
                  href={`/routings/${item.id}?version=${order.routing.revision}`}
                  allowed={permissions.has("products.view")}
                >
                  第{order.routing.revision}版
                </RelatedLink>
              ),
            ],
            ...(requests.length > 0
              ? ([
                  [
                    "部材の購買依頼",
                    <span key="requests" className="grid gap-1">
                      {requests.map((row) => (
                        <span key={row.id} className="inline-flex flex-wrap items-center gap-2">
                          <RelatedLink href={`/purchase-requests/${row.id}`} allowed>
                            {row.number}
                          </RelatedLink>
                          <RequestProgressBadge progress={requestProgress(row)} />
                        </span>
                      ))}
                    </span>,
                  ],
                ] as const)
              : []),
            ["備考", order.notes],
          ]}
        />
        <DetailCard
          title="予定と実績"
          items={[
            ["予定", `${formatDate(order.plannedStart)} 〜 ${formatDate(order.plannedEnd)}`],
            ["完成が必要な日", formatDate(order.dueDate)],
            ["優先度", PRIORITY_LABELS[order.priority]],
            ["作成者", order.createdBy?.name],
            [
              "指示書の発行",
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
        className="mt-4"
        title="工程"
        rows={order.operations}
        rowKey={(row) => row.id}
        empty="工程はありません。"
        columns={[
          { label: "順", align: "index", value: (row) => row.sequence },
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
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {workOrderNumber(order.number, row.sequence)}
                </span>
                {row.notes && (
                  <span className="block max-w-64 text-xs whitespace-normal text-muted-foreground">{row.notes}</span>
                )}
              </>
            ),
          },
          {
            label: "担当",
            value: (row) =>
              row.isOutsourced ? (
                <>
                  {row.supplier?.name ?? "外注先未定"}
                  {row.purchaseOrderLines.map((line) => (
                    <span key={line.id} className="block">
                      <RelatedLink
                        href={`/purchase-orders/${line.purchaseOrder.id}`}
                        allowed={permissions.has("purchaseOrders.view")}
                      >
                        {line.purchaseOrder.number}
                      </RelatedLink>
                    </span>
                  ))}
                  {canOrder && row.purchaseOrderLines.length === 0 && row.status !== "COMPLETED" && (
                    <span className="mt-1 block">
                      <ActionButton
                        action={orderOperationAction}
                        input={{ operationId: row.id }}
                        size="sm"
                        success="加工依頼の発注を作成しました"
                      >
                        <FilePlus2 />
                        加工を依頼
                      </ActionButton>
                    </span>
                  )}
                </>
              ) : (
                (row.assignee?.name ?? "未設定")
              ),
          },
          {
            label: "予定",
            value: (row) => (
              <>
                {formatDate(row.plannedStart).slice(5)}
                <span className="block">〜{formatDate(row.plannedEnd).slice(5)}</span>
              </>
            ),
          },
          {
            label: "実績(開始・終了)",
            value: (row) =>
              // 外注の工程は、届いた日時だけを記録する
              row.isOutsourced ? (
                row.completedAt ? (
                  `入荷 ${formatDateTime(row.completedAt).slice(5)}`
                ) : (
                  "–"
                )
              ) : row.startedAt ? (
                <>
                  {formatDateTime(row.startedAt).slice(5)}
                  <span className="block">〜{row.completedAt && formatDateTime(row.completedAt).slice(5)}</span>
                </>
              ) : (
                "–"
              ),
          },
          {
            // 前の工程までで出た不良は、次の工程には届かない
            label: "予定数",
            align: "right",
            value: (row) =>
              formatDecimal(
                order.operations
                  .filter((other) => other.sequence < row.sequence)
                  .reduce((rest, other) => rest.sub(other.defectQuantity), order.quantity),
              ),
          },
          {
            label: "時間(実績/予定)",
            align: "right",
            value: (row) =>
              row.isOutsourced ? "–" : `${formatCount(spentMinutes(row.id))} / ${formatDecimal(row.plannedMinutes)}分`,
          },
          { label: "良品", align: "right", value: (row) => formatDecimal(row.goodQuantity) },
          { label: "不良", align: "right", value: (row) => formatDecimal(row.defectQuantity) },
          {
            label: "状態",
            value: (row) => <OperationStatusBadge status={row.status} />,
          },
          isOnFloor &&
            (canWork || permissions.has("inspections.edit")) && {
              label: "操作",
              align: "action",
              value: (row) => {
                const label = `${order.number} ${row.process.name}`;
                const processed = toDecimal(row.goodQuantity).add(toDecimal(row.defectQuantity));
                const isProcessed = row.status === "IN_PROGRESS" && processed.gte(inputQuantityOf(order, row.id));
                return (
                  <span className="inline-flex flex-wrap gap-1.5 sm:justify-end">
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
      {(linksInventory || order.materials.length > 0) && (
        <TableCard
          className="mt-4"
          title="部材"
          aside={
            canRequest && (
              <ActionButton
                action={requestShortagesAction}
                input={{ id: order.id, version: order.version }}
                size="sm"
                success="購買依頼を作成しました"
                dialog={{
                  title: "不足分の購買依頼を作成しますか?",
                  description:
                    "在庫と、手配済みの入荷の予定では足りない材料を、発注単位に切り上げて、1件の購買依頼にします。作成したあとに、数や納期を変えられます。",
                  confirmLabel: "作成する",
                }}
              >
                <ShoppingCart />
                不足分の購買依頼を作成
              </ActionButton>
            )
          }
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
            linksInventory && {
              label: "出庫済",
              align: "right",
              value: (line) => <Quantity value={line.issuedQuantity} unit={line.item.unit} />,
            },
            checksStock && {
              label: "手持ちの在庫",
              align: "right",
              value: (line) => (
                <Quantity value={availability.find((row) => row.itemId === line.itemId)!.onHand} unit={line.item.unit} />
              ),
            },
            checksStock && {
              label: "見通し",
              value: (line) => {
                const row = availability.find((other) => other.itemId === line.itemId)!;
                if (row.required === "0") return <StatusBadge tone="neutral">出庫済</StatusBadge>;
                return (
                  <span className="inline-flex items-center gap-2">
                    <StatusBadge tone={AVAILABILITY[row.status].tone}>{AVAILABILITY[row.status].label}</StatusBadge>
                    {row.status === "SHORT" && `${formatDecimal(row.shortage)}${row.unit}`}
                    {row.arrival && `${row.arrival.replaceAll("-", "/")}予定`}
                    {row.status === "SHORT" && line.item.type === "PRODUCT" && permissions.has("productionPlans.edit") && (
                      <RelatedLink href={`/production-plans/new?item=${line.itemId}`} allowed>
                        生産を計画
                      </RelatedLink>
                    )}
                  </span>
                );
              },
            },
          ]}
        />
      )}
      {permissions.has("purchaseOrders.view") && order.purchaseOrders.length > 0 && (
        <TableCard
          className="mt-4"
          title={`この製造のための発注(${order.purchaseOrders.length}件)`}
          rows={order.purchaseOrders}
          rowKey={(row) => row.id}
          empty="発注はありません。"
          columns={[
            {
              label: "発注番号",
              value: (row) => (
                <RelatedLink href={`/purchase-orders/${row.id}`} allowed>
                  {row.number}
                </RelatedLink>
              ),
            },
            { label: "仕入先", value: (row) => row.supplier.name },
            {
              label: "材料・部品",
              className: "whitespace-normal",
              value: (row) => row.lines.map((line) => line.name).join("、"),
            },
            canViewMaterialCost(permissions) && {
              label: "金額(税抜)",
              align: "right",
              value: (row) => formatYen(row.subtotal),
            },
            { label: "状態", value: (row) => <PurchaseOrderStatusBadge order={row} /> },
          ]}
        />
      )}
      {permissions.has("inspections.view") && inspections.length > 0 && (
        <TableCard
          className="mt-4"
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
            { label: "判定", value: (row) => <InspectionResultBadge result={row.result} /> },
            { label: "状態", value: (row) => <InspectionStatusBadge status={row.status} /> },
          ]}
        />
      )}
      {permissions.has("inspections.view") && (
        <DefectReportsCard className="mt-4" where={{ productionOrderId: order.id }} />
      )}
      {permissions.has("workLogs.view") && status !== "PLANNED" && (
        <TableCard
          className="mt-4"
          title="作業実績"
          rows={workLogs}
          rowKey={(row) => row.id}
          empty="作業実績はまだありません。"
          rowClassName={(row) => (row.cancelledAt ? "text-muted-foreground" : undefined)}
          columns={[
            {
              label: "作業日",
              value: (row) => (
                <>
                  <RelatedLink href={`/work-logs/${row.id}`} allowed>
                    {formatDate(row.workDate)}
                  </RelatedLink>
                  <span className="block text-xs text-muted-foreground tabular-nums">{periodText(row)}</span>
                </>
              ),
            },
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
                formatDecimal(row.defectQuantity) + (row.defectCategory ? `(${row.defectCategory.name})` : ""),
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
              align: "action",
              value: (row) => canChangeWork(row, permissions, own?.id) && <CancelWorkButton log={row} />,
            },
          ]}
        />
      )}
      <DocumentHistory targets={[{ entityType: "productionOrder", ids: [order.id] }]} showChanges />
    </>
  );
}
