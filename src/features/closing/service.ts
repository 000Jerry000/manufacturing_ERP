import "server-only";
import { summarizeMonth } from "@/features/closing/queries";
import type { CloseMonthInput, ReopenMonthInput } from "@/features/closing/schema";
import { businessToday, formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
import { addMonths } from "@/lib/work-calendar";
import { writeAudit } from "@/server/audit";
import { lastDayOfMonth, lockClosing, monthLabel } from "@/server/closing";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";

/**
 * 月次締め。古い月から 1 か月ずつ締め、解除は最後に締めた月から行う。
 * 締めているあいだは、取引の登録を待たせる(src/server/closing.ts)。
 */
export async function closeMonth(context: ServiceContext, { month, notes }: CloseMonthInput) {
  return db.$transaction(async (tx) => {
    await lockClosing(tx, "exclusive");
    if (lastDayOfMonth(month) >= businessToday(nowOf(context))) {
      const message = `${monthLabel(month)}は、まだ終わっていないため締められません`;
      throw new BusinessError(`${message}。`, { month: message });
    }
    const latest = await tx.monthlyClosing.findFirst({ orderBy: { month: "desc" } });
    if (latest) {
      const expected = addMonths(toIsoDate(latest.month).slice(0, 7), 1);
      if (month !== expected) {
        const message = `次に締める月は${monthLabel(expected)}です。締めは古い月から順に行います`;
        throw new BusinessError(`${message}。`, { month: message });
      }
    }
    const row = await tx.monthlyClosing.create({
      data: {
        month: fromIsoDate(`${month}-01`),
        notes,
        closedById: context.actor?.id ?? null,
        closedAt: nowOf(context),
      },
    });
    const summary = await summarizeMonth(month, tx);
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "monthlyClosing",
      entityId: row.id,
      entityLabel: monthLabel(month),
      summary: `${monthLabel(month)}の月次締めを行いました`,
      changes: {
        締めた月: { before: "", after: monthLabel(month) },
        "売上(税抜)": { before: "", after: formatYen(summary.salesAmount) },
        "請求(税込)": { before: "", after: formatYen(summary.invoicedAmount) },
        入金: { before: "", after: formatYen(summary.receivedAmount) },
        ...(notes ? { 備考: { before: "", after: notes } } : {}),
      },
    });
    return { id: row.id };
  });
}

/** 最後に締めた月の締めを解除する。訂正が終わったら、もう一度締める */
export async function reopenMonth(context: ServiceContext, { month, reason }: ReopenMonthInput) {
  await db.$transaction(async (tx) => {
    await lockClosing(tx, "exclusive");
    const latest = await tx.monthlyClosing.findFirst({ orderBy: { month: "desc" } });
    const latestMonth = latest && toIsoDate(latest.month).slice(0, 7);
    if (!latest || latestMonth !== month) {
      throw new BusinessError(
        latestMonth
          ? `解除できるのは、最後に締めた${monthLabel(latestMonth)}だけです。新しい月から順に解除してください。`
          : "締めた月はありません。",
      );
    }
    await tx.monthlyClosing.delete({ where: { id: latest.id } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "monthlyClosing",
      entityId: latest.id,
      entityLabel: monthLabel(month),
      summary: `${monthLabel(month)}の月次締めを解除しました`,
      changes: {
        締めた月: { before: monthLabel(month), after: "" },
        解除の理由: { before: "", after: reason },
      },
    });
  });
}
