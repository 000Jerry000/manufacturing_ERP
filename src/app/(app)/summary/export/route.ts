import { canViewLaborCost } from "@/features/items/access";
import { SUMMARY_PERMISSIONS } from "@/features/order-summary/access";
import {
  EMPLOYEE_LABELS,
  ORDER_SUMMARY_COLUMNS,
  PRODUCT_LABELS,
  workTimeColumns,
} from "@/features/order-summary/columns";
import { summarizeOrders, summaryPeriod, summarySchema, workTimesBy } from "@/features/order-summary/queries";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

/** table で、受注別、製品別、担当者別のどれを出力するかを選ぶ */
export const GET = authorizedRoute(SUMMARY_PERMISSIONS, async (context, request) => {
  const raw = searchParamsOf(request);
  const params = summarySchema.parse(raw);
  const filter = { q: params.q, ...summaryPeriod(params) };
  const showCost = canViewLaborCost(context.actor.permissions);
  const conditions = [
    `期間: ${filter.from.replaceAll("-", "/")}〜${filter.to.replaceAll("-", "/")}`,
    ...(filter.q ? [`検索語: ${filter.q}`] : []),
  ];
  if (raw.table === "products" || raw.table === "employees") {
    const isProduct = raw.table === "products";
    return exportTable(context, request, {
      entityType: "workLog",
      title: isProduct ? "製品別の作業時間" : "担当者別の作業時間",
      columns: workTimeColumns(isProduct ? PRODUCT_LABELS : EMPLOYEE_LABELS, showCost),
      rows: await workTimesBy(isProduct ? "PRODUCT" : "EMPLOYEE", filter),
      conditions,
      rowKey: null,
    });
  }
  if (!showCost) return new Response("この操作を行う権限がありません", { status: 403 });
  return exportTable(context, request, {
    entityType: "salesOrder",
    title: "受注別の原価と利益",
    columns: ORDER_SUMMARY_COLUMNS,
    rows: await summarizeOrders(filter),
    conditions,
    rowKey: null,
  });
});
