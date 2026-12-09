import "server-only";
import { fitsUnit } from "@/features/items/schema";
import { type StocktakeDetail, differenceOf, stocktakeInclude } from "@/features/stocktakes/queries";
import { STOCKTAKE_STATUS, type StocktakeCountInput, type StocktakeInput } from "@/features/stocktakes/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { StocktakeStatus } from "@/generated/prisma/enums";
import { businessToday, formatDate, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { assertNotSelfApproval, assertStatus, notifyApprovers, notifyRequester } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";
import { postMovements } from "@/server/stock";

type Target = { id: string; version: number };

const labelOf = (row: Pick<StocktakeDetail, "number" | "warehouse">) => `${row.number} ${row.warehouse.name}`;

/** 棚卸を始める。その倉庫に在庫がある品目を、すべて一覧に加える。製品は、ロットごとに数える */
export async function createStocktake(context: ServiceContext, input: StocktakeInput) {
  return db.$transaction(async (tx) => {
    if (input.countDate > businessToday(nowOf(context))) {
      const message = "今日までの日付を入力してください。";
      throw new BusinessError(message, { countDate: message });
    }
    await lockRow(tx, "warehouses", input.warehouseId);
    const warehouse = await tx.warehouse.findUniqueOrThrow({ where: { id: input.warehouseId } });
    const open = await tx.stocktake.findFirst({
      where: { warehouseId: warehouse.id, status: { in: ["COUNTING", "PENDING"] } },
    });
    const problem = !warehouse.isActive
      ? "使用中の倉庫を選択してください。"
      : open && `${warehouse.name}では、棚卸「${open.number}」を進めています。`;
    if (problem) throw new BusinessError(problem, { warehouseId: problem });

    const stocked = { warehouseId: warehouse.id, quantity: { gt: 0 } };
    const balances = [
      ...(await tx.stockBalance.findMany({ where: { ...stocked, item: { type: "MATERIAL" } } })).map((row) => ({
        itemId: row.itemId,
        bookQuantity: row.quantity.toString(),
      })),
      ...(await tx.lotBalance.findMany({ where: stocked, include: { lot: true } })).map((row) => ({
        itemId: row.lot.itemId,
        lotId: row.lotId,
        bookQuantity: row.quantity.toString(),
      })),
    ];
    const row = await tx.stocktake.create({
      data: {
        number: await nextDocumentNumber(tx, "ST", input.countDate),
        warehouseId: warehouse.id,
        countDate: fromIsoDate(input.countDate),
        notes: input.notes,
        createdById: context.actor?.id ?? null,
        createdAt: context.now,
        lines: { create: balances },
      },
      include: stocktakeInclude,
    });
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "stocktake",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `棚卸「${labelOf(row)}」を始めました`,
      changes: {
        棚卸日: { before: "", after: formatDate(row.countDate) },
        数える行: { before: "", after: `${row.lines.length}件` },
      },
    });
    return { id: row.id, number: row.number };
  });
}

async function loadForUpdate(tx: Prisma.TransactionClient, target: Target) {
  await lockRow(tx, "stocktakes", target.id, target.version);
  return tx.stocktake.findUniqueOrThrow({ where: { id: target.id }, include: stocktakeInclude });
}

/** 帳簿の在庫数。ロットのない製品の行は、帳簿にないロットなので 0 */
async function balanceOf(tx: Prisma.TransactionClient, warehouseId: string, line: StocktakeDetail["lines"][number]) {
  const { itemId, lotId } = line;
  const balance = lotId
    ? await tx.lotBalance.findUnique({ where: { lotId_warehouseId: { lotId, warehouseId } } })
    : line.item.type === "MATERIAL" &&
      (await tx.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId } } }));
  return balance ? balance.quantity.toString() : "0";
}

/** 品目の行の呼び名。製品は、どのロットかも示す */
const lineLabel = ({ item, lot }: StocktakeDetail["lines"][number]) =>
  [item.code, item.name, lot?.number].filter(Boolean).join(" ");

/**
 * 実棚数を保存する。
 * 一覧を作ってから数えるまでに入出庫があっても差異にならないよう、帳簿の数は入力した時点のものにする。
 */
export async function saveStocktakeCounts(context: ServiceContext, { lines, ...target }: StocktakeCountInput) {
  await db.$transaction(
    async (tx) => {
      const row = await loadForUpdate(tx, target);
      assertStatus(row.status, ["COUNTING"], "実施中の棚卸だけ入力できます。");
      const changes: Record<string, { before: string; after: string }> = {};
      for (const [index, input] of lines.entries()) {
        const line = row.lines.find((item) => item.id === input.id);
        if (!line) throw new BusinessError("棚卸の品目が見つかりません。画面を再読み込みしてください。");
        const { unit } = line.item;
        const counted = input.countedQuantity;
        if (counted !== null && !fitsUnit(counted, unit)) {
          const message = `${unit}単位の整数で入力してください`;
          throw new BusinessError(`${lineLabel(line)}: ${message}。`, { [`lines.${index}.countedQuantity`]: message });
        }
        const before = line.countedQuantity;
        const isSame = before === null || counted === null ? before === counted : toDecimal(before).eq(toDecimal(counted));
        if (isSame && line.reason === input.reason) continue;
        await tx.stocktakeLine.update({
          where: { id: line.id },
          data: {
            reason: input.reason,
            ...(!isSame && {
              countedQuantity: counted,
              bookQuantity: await balanceOf(tx, row.warehouseId, line),
              countedById: counted === null ? null : (context.actor?.id ?? null),
              countedAt: counted === null ? null : nowOf(context),
            }),
          },
        });
        if (!isSame) {
          const display = (value: { toString(): string } | null) => (value === null ? "" : `${formatDecimal(value)}${unit}`);
          changes[lineLabel(line)] = { before: display(before), after: display(counted) };
        }
      }
      await tx.stocktake.update({ where: { id: row.id }, data: { version: { increment: 1 } } });
      if (Object.keys(changes).length === 0) return;
      await writeAudit(tx, context, {
        action: "UPDATE",
        entityType: "stocktake",
        entityId: row.id,
        entityLabel: labelOf(row),
        summary: `棚卸「${labelOf(row)}」の実棚数を${Object.keys(changes).length}件入力しました`,
        changes,
      });
    },
    { timeout: 60_000 },
  );
}

/**
 * 一覧にない品目を加える。
 * 製品は、この倉庫に在庫のあるロットのうち一覧にないもの(棚卸を始めたあとに入庫したもの)を加える。
 * それもなければ、帳簿にない現物が見つかったものとして、ロットのない行を加える。承認すると、新しいロットになる。
 */
export async function addStocktakeItem(context: ServiceContext, { itemId, ...target }: Target & { itemId: string }) {
  await db.$transaction(async (tx) => {
    const row = await loadForUpdate(tx, target);
    assertStatus(row.status, ["COUNTING"], "実施中の棚卸だけ、品目を追加できます。");
    const item = await tx.item.findUnique({ where: { id: itemId } });
    if (!item) throw new BusinessError("対象の品目が見つかりません。");
    const listed = row.lines.filter((line) => line.itemId === itemId);
    const lots =
      item.type === "PRODUCT"
        ? await tx.lotBalance.findMany({
            where: {
              warehouseId: row.warehouseId,
              quantity: { gt: 0 },
              lot: { itemId },
              lotId: { notIn: listed.flatMap((line) => line.lotId ?? []) },
            },
          })
        : [];
    if (lots.length === 0 && listed.some((line) => !line.lotId)) {
      throw new BusinessError(`「${item.code} ${item.name}」は、既に一覧にあります。`);
    }
    const key = { itemId_warehouseId: { itemId, warehouseId: row.warehouseId } };
    const balance = item.type === "MATERIAL" ? await tx.stockBalance.findUnique({ where: key }) : null;
    await tx.stocktakeLine.createMany({
      data:
        lots.length > 0
          ? lots.map((lot) => ({
              stocktakeId: row.id,
              itemId,
              lotId: lot.lotId,
              bookQuantity: lot.quantity.toString(),
            }))
          : [{ stocktakeId: row.id, itemId, bookQuantity: balance?.quantity.toString() ?? "0" }],
    });
    await tx.stocktake.update({ where: { id: row.id }, data: { version: { increment: 1 } } });
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "stocktake",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `棚卸「${labelOf(row)}」に「${item.code} ${item.name}」を加えました`,
      changes: { 棚卸の対象: { before: "", after: `${item.code} ${item.name}` } },
    });
  });
}

type Transition = {
  from: readonly StocktakeStatus[];
  to: StocktakeStatus;
  invalid: string;
  verb: string;
  data?: Prisma.StocktakeUncheckedUpdateInput;
  details?: Record<string, string>;
};

async function transition(tx: Prisma.TransactionClient, context: ServiceContext, row: StocktakeDetail, options: Transition) {
  assertStatus(row.status, options.from, options.invalid);
  await tx.stocktake.update({
    where: { id: row.id },
    data: { ...options.data, status: options.to, version: { increment: 1 } },
  });
  await auditStatusChange(tx, context, {
    entityType: "stocktake",
    entityId: row.id,
    label: labelOf(row),
    summary: `棚卸「${labelOf(row)}」${options.verb}`,
    before: STOCKTAKE_STATUS[row.status].label,
    after: STOCKTAKE_STATUS[options.to].label,
    details: options.details,
  });
}

const notice = (row: StocktakeDetail, title: string, body = labelOf(row)) => ({
  title,
  body: body.slice(0, 500),
  href: `/stocktakes/${row.id}`,
});

const differencesOf = (row: StocktakeDetail) =>
  row.lines.flatMap((line) => {
    const difference = differenceOf(line);
    return difference && !difference.isZero() ? [{ line, difference }] : [];
  });

const listItems = (lines: StocktakeDetail["lines"]) => {
  const names = lines.slice(0, 3).map(lineLabel);
  return names.join("、") + (lines.length > 3 ? ` ほか${lines.length - 3}件` : "");
};

export async function requestStocktakeApproval(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await loadForUpdate(tx, target);
    assertStatus(row.status, ["COUNTING"], "実施中の棚卸だけ申請できます。");
    const uncounted = row.lines.filter((line) => line.countedQuantity === null);
    if (row.lines.length === 0 || uncounted.length > 0) {
      throw new BusinessError(
        row.lines.length === 0 ? "棚卸の品目がありません。" : `まだ数えていない品目があります: ${listItems(uncounted)}`,
      );
    }
    const differences = differencesOf(row);
    const unexplained = differences.map(({ line }) => line).filter((line) => !line.reason);
    if (unexplained.length > 0) {
      throw new BusinessError(`差異のある品目には、理由を入力してください: ${listItems(unexplained)}`);
    }
    await transition(tx, context, row, {
      from: ["COUNTING"],
      to: "PENDING",
      invalid: "実施中の棚卸だけ申請できます。",
      verb: "の承認を申請しました",
      data: { requestedById: context.actor?.id ?? null, rejectionReason: "" },
    });
    await notifyApprovers(
      tx,
      context,
      "stocktakes.approve",
      notice(row, "棚卸の承認依頼が届いています", `${labelOf(row)}(差異 ${differences.length}件)`),
    );
  });
}

export async function withdrawStocktake(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await loadForUpdate(tx, target);
    await transition(tx, context, row, {
      from: ["PENDING"],
      to: "COUNTING",
      invalid: "承認待ちの棚卸だけ取り下げられます。",
      verb: "の申請を取り下げました",
      data: { requestedById: null },
    });
  });
}

export async function rejectStocktake(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await loadForUpdate(tx, target);
    await transition(tx, context, row, {
      from: ["PENDING"],
      to: "COUNTING",
      invalid: "承認待ちの棚卸だけ差し戻せます。",
      verb: "を差し戻しました",
      data: { rejectionReason: reason },
      details: { 差し戻しの理由: reason },
    });
    await notifyRequester(
      tx,
      context,
      row.requestedById,
      notice(row, "棚卸が差し戻されました", `${labelOf(row)}: ${reason}`),
    );
  });
}

/** 承認すると、差異を棚卸日の入出庫として記録し、在庫数を実棚数に合わせる */
export async function approveStocktake(context: ServiceContext, target: Target) {
  await db.$transaction(
    async (tx) => {
      const row = await loadForUpdate(tx, target);
      assertStatus(row.status, ["PENDING"], "承認待ちの棚卸だけ承認できます。");
      assertNotSelfApproval(context, row.requestedById);
      const differences = differencesOf(row);
      const movements = await postMovements(
        tx,
        context,
        differences.map(({ line, difference }) => ({
          type: "STOCKTAKE" as const,
          itemId: line.itemId,
          lotId: line.lotId ?? undefined,
          newLot: { notes: `${row.number} で見つかった在庫` },
          warehouseId: row.warehouseId,
          movedOn: toIsoDate(row.countDate),
          quantity: difference,
          reason: `${row.number} ${line.reason}`,
          stocktakeLineId: line.id,
        })),
      );
      for (const { line } of differences) {
        const lotId = movements.find((movement) => movement.stocktakeLineId === line.id)?.lotId;
        if (lotId && !line.lotId) await tx.stocktakeLine.update({ where: { id: line.id }, data: { lotId } });
      }
      // あとで単価が変わっても、棚卸報告書の金額が変わらないようにする
      await tx.$executeRaw`
        UPDATE stocktake_lines l SET unit_cost = COALESCE(NULLIF(s.average_cost, 0), i.standard_cost)
        FROM items i LEFT JOIN item_stocks s ON s.item_id = i.id
        WHERE i.id = l.item_id AND l.stocktake_id = ${row.id}::uuid`;
      await transition(tx, context, row, {
        from: ["PENDING"],
        to: "APPROVED",
        invalid: "承認待ちの棚卸だけ承認できます。",
        verb: "を承認し、差異を在庫に反映しました",
        data: { approvedById: context.actor?.id ?? null, approvedAt: nowOf(context) },
        details: { 差異のある品目: `${differences.length}件` },
      });
      await notifyRequester(tx, context, row.requestedById, notice(row, "棚卸が承認されました"));
    },
    { timeout: 60_000 },
  );
}

export async function cancelStocktake(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await loadForUpdate(tx, target);
    await transition(tx, context, row, {
      from: ["COUNTING", "PENDING"],
      to: "CANCELLED",
      invalid: "確定した棚卸は取り消せません。誤りは、在庫の調整か、新しい棚卸で直してください。",
      verb: "を取り消しました",
      data: { cancelReason: reason },
      details: { 取消の理由: reason },
    });
  });
}
