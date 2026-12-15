import "server-only";
import { OPEN_INVOICE } from "@/features/invoices/queries";
import { SUMMARY_PERMISSIONS } from "@/features/order-summary/access";
import { PAYABLE_PERMISSIONS } from "@/features/payables/access";
import { addPayables, listPayables } from "@/features/payables/queries";
import { countOperationsToOrder } from "@/features/purchase-orders/queries";
import { openQuotations } from "@/features/quotations/queries";
import { UNBILLED_SALE } from "@/features/sales/queries";
import { waitingSalesOrders } from "@/features/sales-orders/queries";
import { WAITING_ORDER_LABELS } from "@/features/sales-orders/schema";
import { listShippableLines } from "@/features/shipments/queries";
import { hoursText } from "@/features/work-logs/summary";
import { businessToday, formatCount, formatYen, fromIsoDate } from "@/lib/format";
import type { FLOW_GROUP_LABELS } from "@/lib/navigation";
import type { Permission } from "@/lib/permissions";
import { monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";

export type FlowStep = {
  label: string;
  href: string;
  /** いまの件数や金額。入力や集計の画面を開くだけの行では省く */
  value?: string;
  /** いま対応するものがある */
  isWaiting?: boolean;
};

export type FlowStageKey = Extract<
  keyof typeof FLOW_GROUP_LABELS,
  "order" | "inhouse" | "subcontract" | "billing" | "summary"
>;

const counted = (label: string, href: string, count: number): FlowStep => ({
  label,
  href,
  value: `${formatCount(count)}件`,
  isWaiting: count > 0,
});

/**
 * 見積から集計までの、仕事の段階ごとの件数。行を押すと、対象を絞り込んだ一覧を開く。
 * 参照できる業務の数字だけを集計し、開ける画面のない段階は空にする。
 */
export async function loadFlow(
  permissions: ReadonlySet<Permission>,
  { linksInventory }: { linksInventory: boolean },
  today = businessToday(),
): Promise<Record<FlowStageKey, FlowStep[]>> {
  const when = async (allowed: boolean, load: () => Promise<FlowStep[]> | FlowStep[]) => (allowed ? load() : []);
  const can = (permission: Permission) => permissions.has(permission);
  const month = today.slice(0, 7);
  const { from, to } = monthRange(month);
  const waiting = can("salesOrders.view") ? await waitingSalesOrders() : null;

  const [quotations, productions, workEntry, operations, purchases, payables, shipping, sales, invoices, times, costs] =
    await Promise.all([
      when(can("quotations.view"), async () => [
        counted("進行中の見積", "/quotations?status=OPEN", await db.quotation.count({ where: openQuotations() })),
      ]),
      when(can("productionOrders.view"), async () => {
        const rows = await db.productionOrder.groupBy({ by: ["status"], _count: true });
        const countOf = (status: (typeof rows)[number]["status"]) => rows.find((row) => row.status === status)?._count ?? 0;
        return [
          counted("発行前の指示書", "/production-orders?status=PLANNED", countOf("PLANNED")),
          counted("着手前の指示書", "/production-orders?status=RELEASED", countOf("RELEASED")),
          counted("製造中の指示書", "/production-orders?status=IN_PROGRESS", countOf("IN_PROGRESS")),
        ];
      }),
      when(can("workLogs.edit"), () => [{ label: "工数を入力する", href: "/work-logs/new" }]),
      when(can("purchaseOrders.view"), async () => [
        counted("未依頼の外注工程", "/purchase-orders/subcontract", await countOperationsToOrder()),
      ]),
      when(can("purchaseOrders.view"), async () => [
        counted(
          "検収待ちの発注",
          "/purchase-orders?status=ORDERED",
          await db.purchaseOrder.count({ where: { status: "ORDERED" } }),
        ),
      ]),
      when(PAYABLE_PERMISSIONS.some(can), async () => [
        {
          label: "今月の支払予定",
          href: "/payables",
          value: formatYen(addPayables(await listPayables(month, today)).totalAmount),
        },
      ]),
      when(can("shipments.view"), async () => {
        // 設定を変える前に登録した受注は、在庫と連動したまま残る
        const lines = (await listShippableLines()).filter((line) => line.salesOrder.linksInventory);
        return linksInventory || lines.length > 0 ? [counted("出荷待ちの明細", "/shipments/waiting", lines.length)] : [];
      }),
      when(can("sales.view"), async () => [
        counted("未請求の売上", "/sales?status=UNBILLED", await db.sale.count({ where: UNBILLED_SALE })),
      ]),
      when(can("invoices.view"), async () => [
        counted("入金待ちの請求", "/invoices?status=OPEN", await db.invoice.count({ where: OPEN_INVOICE })),
      ]),
      when(SUMMARY_PERMISSIONS.some(can), async () => {
        const logs = await db.workLog.aggregate({
          where: { cancelledAt: null, workDate: { gte: fromIsoDate(from), lte: fromIsoDate(to) } },
          _sum: { minutes: true },
        });
        return [
          { label: "今月の社内工数", href: `/summary?from=${from}&to=${today}`, value: hoursText(logs._sum.minutes ?? 0) },
          { label: "製品別・担当者別の時間", href: "/summary" },
        ];
      }),
      when(can("costs.view"), () => [{ label: "受注別の原価と利益", href: "/summary#orders" }]),
    ]);

  return {
    order: [
      ...quotations,
      ...(waiting
        ? [counted(`${WAITING_ORDER_LABELS.UNINSTRUCTED.label}の受注`, "/sales-orders?status=UNINSTRUCTED", waiting.uninstructed.length)]
        : []),
    ],
    inhouse: [...productions, ...workEntry],
    subcontract: [...operations, ...purchases, ...payables],
    billing: [
      ...shipping,
      ...(waiting && !linksInventory
        ? [counted(`${WAITING_ORDER_LABELS.SALEABLE.label}の受注`, "/sales-orders?status=SALEABLE", waiting.saleable.length)]
        : []),
      ...sales,
      ...invoices,
    ],
    summary: [...times, ...costs],
  };
}
