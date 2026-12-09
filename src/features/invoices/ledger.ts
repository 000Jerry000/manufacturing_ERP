import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { nowOf, type ServiceContext } from "@/server/context";

/** 売掛金の台帳に追記する。得意先の行をロックしてから呼ぶこと */
export async function postReceivables(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  entries: Omit<Prisma.ReceivableEntryUncheckedCreateInput, "createdById" | "createdAt">[],
) {
  const createdAt = nowOf(context);
  for (const entry of entries) {
    // 0 円の請求や手数料は、残高を変えないので記録しない
    if (Number(entry.amount) === 0) continue;
    await tx.receivableEntry.create({ data: { ...entry, createdById: context.actor?.id ?? null, createdAt } });
  }
}

/** 記録した行を、同じ日付の反対の行で取り消す */
export async function reverseReceivables(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  where: { invoiceId: string } | { paymentId: string },
) {
  const rows = await tx.receivableEntry.findMany({
    where: { ...where, reversesId: null, reversedBy: null },
    orderBy: { id: "asc" },
  });
  await postReceivables(
    tx,
    context,
    rows.map((row) => ({
      customerId: row.customerId,
      type: row.type,
      entryDate: row.entryDate,
      amount: row.amount.neg().toString(),
      invoiceId: row.invoiceId,
      paymentId: row.paymentId,
      reversesId: row.id,
    })),
  );
}
