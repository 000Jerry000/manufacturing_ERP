import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { type ItemPosition, STOCKED_PURCHASE, getPositions } from "@/features/inventory/positions";
import { materialSpecification } from "@/features/lookup/options";
import { type ReorderPlan, type StockEvent, planReorder, recommendReorderPoint } from "@/features/replenishment/calc";
import type { SuggestionListParams } from "@/features/replenishment/schema";
import { getSystemSetting } from "@/features/settings/service";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { Decimal, type DecimalInput, lineAmount, toDecimal } from "@/lib/money";
import { matchesText } from "@/lib/search-text";
import { addCalendarDays, datesBetween } from "@/lib/work-calendar";
import { db } from "@/server/db";

/** 呼び出し側で purchaseRequests.view などを確認してから使うこと。単価と金額は canViewMaterialCost で出し分ける */

/** 取り消していない発注がない、購買依頼の明細。まだ発注していないもの */
export const NOT_ORDERED = {
  orderLines: { none: { purchaseOrder: { status: { not: "CANCELLED" } } } },
} satisfies Prisma.PurchaseRequestLineWhereInput;

/** 材料ごとの、これから増える予定(発注残、購買依頼)と、減る予定(製造で使う数) */
async function loadEvents(tx: Prisma.TransactionClient, itemIds: string[]) {
  const itemId = { in: itemIds };
  const [orders, requests, materials] = await Promise.all([
    tx.purchaseOrderLine.findMany({
      where: { itemId, purchaseOrder: { status: { in: ["DRAFT", "PENDING", "ORDERED"] }, ...STOCKED_PURCHASE } },
      select: { itemId: true, dueDate: true, quantity: true, receivedQuantity: true },
    }),
    tx.purchaseRequestLine.findMany({
      where: { itemId, purchaseRequest: { status: { in: ["DRAFT", "PENDING", "APPROVED"] } }, ...NOT_ORDERED },
      select: { itemId: true, desiredDate: true, quantity: true },
    }),
    tx.productionOrderMaterial.findMany({
      where: {
        itemId,
        productionOrder: {
          linksInventory: true,
          status: { in: ["PLANNED", "RELEASED", "IN_PROGRESS", "INSPECTION"] },
        },
      },
      select: {
        itemId: true,
        requiredQuantity: true,
        issuedQuantity: true,
        productionOrder: { select: { plannedStart: true } },
      },
    }),
  ]);
  const events = [
    ...orders.map((row) => ({ itemId: row.itemId, date: row.dueDate, quantity: row.quantity.sub(row.receivedQuantity) })),
    ...requests.map((row) => ({ itemId: row.itemId, date: row.desiredDate, quantity: row.quantity })),
    ...materials.map((row) => ({
      itemId: row.itemId,
      date: row.productionOrder.plannedStart,
      quantity: Decimal.min(toDecimal(row.issuedQuantity).sub(toDecimal(row.requiredQuantity)), 0),
    })),
  ];
  const grouped = Map.groupBy(events, (event) => event.itemId!);
  return (id: string): StockEvent[] =>
    (grouped.get(id) ?? []).map((event) => ({ date: toIsoDate(event.date), quantity: toDecimal(event.quantity) }));
}

const materialInclude = {
  category: { select: { code: true, name: true } },
  defaultSupplier: { select: { id: true, code: true, name: true, isActive: true } },
} satisfies Prisma.MaterialInclude;

export type Suggestion = ReorderPlan & {
  position: ItemPosition;
  specification: string;
  category: { code: string; name: string };
  /** 取引中の標準仕入先 */
  supplier: { id: string; code: string; name: string } | null;
  unitPrice: Decimal;
  amount: Decimal;
};

/** 見込みが発注点を下回る材料と、手配の内容。発注の期限が早い順 */
export async function getSuggestions(
  tx: Prisma.TransactionClient,
  options: { today: string; itemIds?: string[] },
): Promise<Suggestion[]> {
  const positions = (await getPositions(tx, { type: "MATERIAL", itemIds: options.itemIds })).filter(
    (row) => row.needsReorder,
  );
  const itemIds = positions.map((row) => row.itemId);
  const materials = await tx.material.findMany({
    where: { itemId: { in: itemIds }, item: { isActive: true } },
    include: { ...materialInclude, item: { select: { standardCost: true } } },
  });
  const eventsOf = await loadEvents(tx, itemIds);
  const calendar = await loadCalendar(tx);
  return positions
    .flatMap((position) => {
      const material = materials.find((row) => row.itemId === position.itemId);
      const plan =
        material &&
        planReorder(
          {
            onHand: position.onHand,
            safetyStock: position.safetyStock,
            reorderPoint: position.reorderPoint,
            orderLot: material.orderLot,
            leadTimeDays: position.leadTimeDays,
            events: eventsOf(position.itemId),
          },
          calendar,
          options.today,
        );
      if (!plan) return [];
      const unitPrice = toDecimal(material.item.standardCost);
      return [
        {
          ...plan,
          position,
          specification: materialSpecification(material),
          category: material.category,
          supplier: material.defaultSupplier?.isActive ? material.defaultSupplier : null,
          unitPrice,
          amount: lineAmount(plan.quantity, unitPrice),
        },
      ];
    })
    .toSorted((a, b) => (a.orderBy === b.orderBy ? (a.position.code < b.position.code ? -1 : 1) : a.orderBy < b.orderBy ? -1 : 1));
}

/** 計算して求める値なので、絞り込みと並べ替えは取得後に行う */
export async function listSuggestions(params: SuggestionListParams): Promise<Suggestion[]> {
  const { q, category, supplier, urgency, sort, dir } = params;
  const rows = (await getSuggestions(db, { today: businessToday() }))
    .filter((row) => matchesText(q, row.position.code, row.position.name, row.specification, row.supplier?.name))
    .filter((row) => category === "ALL" || row.category.code === category)
    .filter((row) => supplier === "ALL" || row.supplier?.id === supplier)
    .filter((row) => urgency === "ALL" || row.urgency === urgency);
  const sign = dir === "asc" ? 1 : -1;
  const compare = {
    orderBy: () => 0,
    code: (a: Suggestion, b: Suggestion) => (a.position.code < b.position.code ? -1 : 1),
    amount: (a: Suggestion, b: Suggestion) => a.amount.comparedTo(b.amount),
  }[sort];
  return sort === "orderBy" && dir === "desc" ? rows.toReversed() : rows.toSorted((a, b) => sign * compare(a, b));
}

/** 直近に使った数から計算した、発注点の目安 */
export async function getRecommendedReorderPoint(item: {
  id: string;
  safetyStock: DecimalInput;
  leadTimeDays: number;
}) {
  const today = businessToday();
  const { reorderUsageDays: days } = await getSystemSetting();
  const from = addCalendarDays(today, -days);
  const { _sum } = await db.stockMovement.aggregate({
    where: {
      itemId: item.id,
      type: { in: ["ISSUE", "RETURN", "ADJUSTMENT"] },
      movedOn: { gte: fromIsoDate(from), lt: fromIsoDate(today) },
    },
    _sum: { quantity: true },
  });
  const calendar = await loadCalendar(db);
  const workingDays = datesBetween(from, addCalendarDays(today, -1)).filter((date) => calendar.isWorking(date)).length;
  const used = Decimal.max(toDecimal(_sum.quantity ?? 0).neg(), 0);
  return {
    days,
    used,
    value: recommendReorderPoint({ used, workingDays, leadTimeDays: item.leadTimeDays, safetyStock: item.safetyStock }),
  };
}
