import "server-only";
import { fitsUnit } from "@/features/items/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { AuditChanges, AuditEntityType } from "@/lib/audit";
import { discountLabel, salesAmount } from "@/lib/money";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext } from "@/server/context";

type LineInput = {
  itemId: string | null;
  name: string;
  specification: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountRate: string;
  taxRate: number;
  notes: string;
};

/**
 * 見積・受注の明細を保存できる形にする。
 * 製品を選んだ行の品名はマスタの名称を使い、その時点の標準原価も残す。
 */
export async function resolveSalesLines<T extends LineInput>(
  tx: Prisma.TransactionClient,
  lines: T[],
  options: { customerId: string; currentItemIds?: (string | null)[] },
) {
  const ids = lines.flatMap((line) => (line.itemId ? [line.itemId] : []));
  const products = await tx.product.findMany({
    where: { itemId: { in: ids } },
    include: { item: true },
  });
  return lines.map((line, index) => {
    const product = products.find((row) => row.itemId === line.itemId);
    const problem =
      line.itemId && !product
        ? "選択した製品が見つかりません"
        : product && !product.item.isActive && !options.currentItemIds?.includes(product.itemId)
          ? "使用停止の製品は選択できません"
          : product?.customerId && product.customerId !== options.customerId
            ? "ほかの得意先の専用品は選択できません"
            : null;
    if (problem) {
      throw new BusinessError(`${index + 1}行目: ${problem}。`, { [`lines.${index}.itemId`]: problem });
    }
    assertLineQuantity(line, index);
    return {
      line,
      data: {
        lineNumber: index + 1,
        itemId: line.itemId,
        name: product?.item.name ?? line.name,
        specification: line.specification,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        discountRate: line.discountRate,
        amount: salesAmount(line.quantity, line).toString(),
        taxRate: line.taxRate,
        notes: line.notes,
      },
      standardCost: product?.item.standardCost ?? null,
    };
  });
}

/** 個数で数える単位では、端数を認めない */
export function assertLineQuantity(line: { quantity: string; unit: string }, index: number) {
  if (fitsUnit(line.quantity, line.unit)) return;
  const message = `${line.unit}単位の整数で入力してください`;
  throw new BusinessError(`${index + 1}行目の数量は、${message}。`, { [`lines.${index}.quantity`]: message });
}

type StatusChange = {
  entityType: AuditEntityType;
  entityId: string;
  /** 伝票番号と件名など */
  label: string;
  summary: string;
  before: string;
  after: string;
  /** 理由など、状態と一緒に残す内容 */
  details?: Record<string, string>;
};

export async function auditStatusChange(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  change: StatusChange,
) {
  const changes: AuditChanges = { 状態: { before: change.before, after: change.after } };
  for (const [label, value] of Object.entries(change.details ?? {})) {
    if (value) changes[label] = { before: "", after: value };
  }
  await writeAudit(tx, context, {
    action: "STATUS_CHANGE",
    entityType: change.entityType,
    entityId: change.entityId,
    entityLabel: change.label,
    summary: change.summary,
    changes,
  });
}

/** 明細の変更も監査ログに残すため、1 行を短い文にまとめる */
export function describeLines(
  lines: {
    lineNumber: number;
    name: string;
    quantity: { toString(): string };
    unit: string;
    unitPrice: { toString(): string };
    discountRate?: { toString(): string };
    amount: { toString(): string };
    dueDate?: Date;
  }[],
): Record<string, string> {
  return Object.fromEntries(
    lines.map((line) => [
      `明細${line.lineNumber}`,
      [
        line.name,
        `${line.quantity}${line.unit} × ${line.unitPrice}円 = ${line.amount}円`,
        line.discountRate && discountLabel({ discountRate: line.discountRate }) && `値引 ${line.discountRate}%`,
        line.dueDate && `納期 ${line.dueDate.toISOString().slice(0, 10)}`,
      ]
        .filter(Boolean)
        .join(" / "),
    ]),
  );
}

/** 減った行も「変更後なし」として差分に含める */
export function withRemovedLabels(
  before: Record<string, string>,
  after: Record<string, string>,
): Record<string, string> {
  return { ...Object.fromEntries(Object.keys(before).map((label) => [label, ""])), ...after };
}
