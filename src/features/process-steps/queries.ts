import "server-only";
import type { ProcessOption, StepValues } from "@/features/process-steps/schema";
import { standardMaterialCost } from "@/features/products/bom";
import { getBomOn, getCurrentRouting } from "@/features/products/queries";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday } from "@/lib/format";
import { type DbClient, db } from "@/server/db";

/** 工程の選択肢。呼び出し側で、見積か生産計画の登録権限を確認してから使うこと。原価の単価は渡さない */
export async function listProcessOptions(): Promise<ProcessOption[]> {
  const rows = await db.process.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: {
      id: true,
      name: true,
      isOutsourced: true,
      quoteRate: true,
      supplier: {
        select: { id: true, code: true, name: true, isActive: true },
      },
    },
  });
  return rows.map(({ supplier, quoteRate, ...row }) => ({
    ...row,
    supplier: supplier?.isActive ? { id: supplier.id, code: supplier.code, name: supplier.name } : null,
    quoteRate: quoteRate.toString(),
  }));
}

/** 製品に登録してある工程順序を、工程の入力の初期値にする。登録していない製品では空になる */
export async function productSteps(tx: DbClient, itemId: string): Promise<StepValues[]> {
  const routing = await getCurrentRouting(tx, itemId);
  return (routing?.steps ?? []).map(({ process, ...step }) => ({
    processId: step.processId,
    type: process.isOutsourced ? "OUTSOURCED" : "INTERNAL",
    supplierId: process.supplierId ?? "",
    setupMinutes: step.setupMinutes.toString(),
    runMinutes: step.runMinutes.toString(),
    hourlyRate: process.quoteRate.toString(),
    outsourceUnitPrice: step.outsourceUnitPrice.toString(),
    outsourceDays: String(step.outsourceDays),
    assigneeId: "",
    notes: step.notes,
  }));
}

/** 部品構成と標準単価から求めた、製品 1 単位あたりの材料費。部品構成がなければ null */
export async function productMaterialCost(tx: DbClient, itemId: string): Promise<string | null> {
  const bom = await getBomOn(tx, itemId, businessToday());
  return bom && standardMaterialCost(bom.lines).toString();
}

export const quotationProcessInclude = {
  process: { select: { id: true, name: true, isActive: true } },
  supplier: { select: { id: true, code: true, name: true } },
} satisfies Prisma.QuotationProcessInclude;

type SavedStep = Prisma.QuotationProcessGetPayload<{
  include: typeof quotationProcessInclude;
}>;

/** 登録済みの見積の工程を、入力欄の値に戻す */
export const toStepValues = (step: SavedStep): StepValues => ({
  processId: step.processId,
  type: step.isOutsourced ? "OUTSOURCED" : "INTERNAL",
  supplierId: step.supplierId ?? "",
  setupMinutes: step.setupMinutes.toString(),
  runMinutes: step.runMinutes.toString(),
  hourlyRate: step.hourlyRate.toString(),
  outsourceUnitPrice: step.outsourceUnitPrice.toString(),
  outsourceDays: String(step.outsourceDays),
  assigneeId: "",
  notes: step.notes,
});
