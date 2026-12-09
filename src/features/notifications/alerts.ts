import "server-only";
import { OPEN_INVOICE } from "@/features/invoices/queries";
import { type NotificationContent, notify } from "@/features/notifications/service";
import { lateProductionOrders } from "@/features/production/queries";
import { latePurchaseOrders } from "@/features/purchase-orders/queries";
import { businessToday, formatDate, formatDecimal, formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
import { usersWithPermission } from "@/server/approvals";
import { SYSTEM_CONTEXT, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";

/**
 * 期限を過ぎたものを、担当する人に知らせる。毎朝 1 回(Vercel Cron または手動)呼び出す。
 * - 支払期限を過ぎても入金が残っている請求 → 請求を登録できる人
 * - 必要日を過ぎても完成していない製造指示 → 製造指示を登録できる人
 * - 納期を過ぎても入荷が残っている発注 → 発注を登録できる人
 * 同じ書類と期限の組み合わせは 1 回だけ知らせる(期限を変えて、また過ぎたときは、もう一度知らせる)。
 * 一覧の「支払期限を過ぎた」「遅れている」の絞り込みと同じ条件を使う。
 */
export async function sendDueAlerts(context: ServiceContext = SYSTEM_CONTEXT) {
  const today = businessToday(nowOf(context));
  const [invoices, productionOrders, purchaseOrders] = await Promise.all([
    db.invoice.findMany({
      where: { ...OPEN_INVOICE, dueDate: { lt: fromIsoDate(today) } },
      select: {
        id: true,
        number: true,
        dueDate: true,
        totalAmount: true,
        paidAmount: true,
        customer: { select: { name: true } },
      },
      orderBy: { dueDate: "asc" },
    }),
    db.productionOrder.findMany({
      where: lateProductionOrders(today),
      select: {
        id: true,
        number: true,
        dueDate: true,
        quantity: true,
        item: { select: { name: true, unit: true } },
      },
      orderBy: { dueDate: "asc" },
    }),
    db.purchaseOrder.findMany({
      where: latePurchaseOrders(today),
      select: {
        id: true,
        number: true,
        supplier: { select: { name: true } },
        lines: { select: { dueDate: true, quantity: true, receivedQuantity: true } },
      },
      orderBy: { orderDate: "asc" },
    }),
  ]);

  // 書類ごとに独立した通知のため、まとめてトランザクションにはしない(途中で失敗しても、送った分は残り、次の回で残りを送る)
  const [billing, production, purchasing] = await Promise.all([
    usersWithPermission(db, "invoices.edit"),
    usersWithPermission(db, "productionOrders.edit"),
    usersWithPermission(db, "purchaseOrders.edit"),
  ]);
  const alerts: { userIds: string[]; content: NotificationContent & { dedupeKey: string } }[] = [];
  for (const invoice of invoices) {
    alerts.push({
      userIds: billing,
      content: {
        category: "ALERT",
        title: `請求 ${invoice.number} の支払期限を過ぎました`,
        body: `${invoice.customer.name}: 入金の残り ${formatYen(invoice.totalAmount.sub(invoice.paidAmount))}(支払期限 ${formatDate(invoice.dueDate)})`,
        href: `/invoices/${invoice.id}`,
        dedupeKey: `invoice-overdue:${invoice.id}:${toIsoDate(invoice.dueDate)}`,
      },
    });
  }
  for (const order of productionOrders) {
    alerts.push({
      userIds: production,
      content: {
        category: "ALERT",
        title: `製造指示 ${order.number} が必要日を過ぎました`,
        body: `${order.item.name} ${formatDecimal(order.quantity)}${order.item.unit}(必要日 ${formatDate(order.dueDate)})`,
        href: `/production-orders/${order.id}`,
        dedupeKey: `production-late:${order.id}:${toIsoDate(order.dueDate)}`,
      },
    });
  }
  for (const order of purchaseOrders) {
    // 入荷が残っている行のうち、いちばん早い納期
    const dueDate = order.lines
      .filter((line) => line.receivedQuantity.lt(line.quantity))
      .map((line) => toIsoDate(line.dueDate))
      .sort()[0];
    if (!dueDate) continue;
    alerts.push({
      userIds: purchasing,
      content: {
        category: "ALERT",
        title: `発注 ${order.number} の納期を過ぎました`,
        body: `${order.supplier.name}: 入荷が残っています(納期 ${formatDate(fromIsoDate(dueDate))})`,
        href: `/purchase-orders/${order.id}`,
        dedupeKey: `purchase-late:${order.id}:${dueDate}`,
      },
    });
  }

  // 既に受け取った人を先に除く。毎日の確認では、ほとんどが前の日までに知らせたものになる
  const delivered = await db.notification.findMany({
    where: { dedupeKey: { in: alerts.map((alert) => alert.content.dedupeKey) } },
    select: { userId: true, dedupeKey: true },
  });
  const has = new Set(delivered.map((row) => `${row.userId} ${row.dedupeKey}`));
  let sent = 0;
  for (const { userIds, content } of alerts) {
    const missing = userIds.filter((userId) => !has.has(`${userId} ${content.dedupeKey}`));
    if (missing.length > 0) sent += await notify(db, context, missing, content);
  }
  return {
    invoices: invoices.length,
    productionOrders: productionOrders.length,
    purchaseOrders: purchaseOrders.length,
    sent,
  };
}
