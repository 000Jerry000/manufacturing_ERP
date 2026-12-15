import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { productSteps, quotationProcessInclude, toStepValues } from "@/features/process-steps/queries";
import type { StepValues } from "@/features/process-steps/schema";
import {
  type ProductionOrderDetail,
  getLastAssignment,
  orderLineInclude,
  unplannedQuantity,
} from "@/features/production/queries";
import type { InstructionFormValues } from "@/features/production/schema";
import type { Prisma } from "@/generated/prisma/client";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday, toIsoDate } from "@/lib/format";
import type { DbClient } from "@/server/db";

/** 見積から指示書への引き継ぎ。登録の画面の初期値と、まとめて作る処理で、同じものを使う */

const instructionLineInclude = {
  ...orderLineInclude,
  quotationLine: {
    include: {
      quotation: { select: { id: true, number: true } },
      processes: { orderBy: { sequence: "asc" }, include: quotationProcessInclude },
    },
  },
} satisfies Prisma.SalesOrderLineInclude;

const withUnplanned = (line: Prisma.SalesOrderLineGetPayload<{ include: typeof instructionLineInclude }>) => ({
  ...line,
  unplanned: unplannedQuantity(line),
});

export type InstructionLine = ReturnType<typeof withUnplanned>;

/** 受注の明細と、元の見積の工程。在庫から出荷する明細は、手配の済んだものとして扱う */
export async function listInstructionLines(client: DbClient, salesOrderId: string): Promise<InstructionLine[]> {
  const lines = await client.salesOrderLine.findMany({
    where: { salesOrderId, salesOrder: { status: "CONFIRMED" } },
    include: instructionLineInclude,
    orderBy: { lineNumber: "asc" },
  });
  return lines.map(withUnplanned);
}

export async function getInstructionLine(client: DbClient, id: string): Promise<InstructionLine | null> {
  const line = await client.salesOrderLine.findFirst({
    where: { id, salesOrder: { status: "CONFIRMED" } },
    include: instructionLineInclude,
  });
  return line && withUnplanned(line);
}

/** 指示書の初期値。工程は、見積の計算、製品に登録した工程の順に探し、どちらもなければ空にする */
export async function instructionDefaults(
  client: DbClient,
  line: InstructionLine,
  today = businessToday(),
): Promise<InstructionFormValues> {
  const last = await getLastAssignment(client, line.itemId);
  const assigneeOf = (processId: string) => {
    const assignee = last?.operations.find((row) => row.processId === processId)?.assignee;
    return assignee && !assignee.retirementDate ? assignee.id : "";
  };
  const quoted = line.quotationLine?.processes.map(toStepValues) ?? [];
  const steps = quoted.length > 0 ? quoted : await productSteps(client, line.itemId);
  const calendar = await loadCalendar(client);
  // 納期の前の稼働日までに完成させる。過ぎているときは、納期をそのまま使う
  const before = calendar.shift(toIsoDate(line.dueDate), -1);
  return {
    itemId: line.itemId,
    salesOrderLineId: line.id,
    quantity: line.unplanned.toString(),
    dueDate: before >= today ? before : toIsoDate(line.dueDate),
    schedule: "FORWARD",
    baseDate: calendar.shift(today, 0),
    priority: "NORMAL",
    departmentId: last?.departmentId ?? NOT_SELECTED,
    managerId: last?.manager && !last.manager.retirementDate ? last.manager.id : "",
    notes: line.notes,
    steps: steps.map(
      (step): StepValues => ({ ...step, assigneeId: step.type === "OUTSOURCED" ? "" : assigneeOf(step.processId) }),
    ),
  };
}

/** 登録済みの指示書の工程を、入力欄の値に戻す */
export const instructionSteps = (operations: ProductionOrderDetail["operations"]): StepValues[] =>
  operations.map((row) => ({
    processId: row.processId,
    type: row.isOutsourced ? "OUTSOURCED" : "INTERNAL",
    supplierId: row.supplierId ?? "",
    setupMinutes: row.setupMinutes.toString(),
    runMinutes: row.runMinutes.toString(),
    hourlyRate: "",
    outsourceUnitPrice: row.outsourceUnitPrice.toString(),
    outsourceDays: row.isOutsourced ? String(row.plannedDays) : "",
    assigneeId: row.assigneeId ?? "",
    notes: row.notes,
  }));

/** 初期値の ID に対応する、外注先と社員の名前 */
export async function instructionReferences(client: DbClient, values: Pick<InstructionFormValues, "steps" | "managerId">) {
  const select = { id: true, code: true, name: true } as const;
  const ids = (key: "supplierId" | "assigneeId") => values.steps.flatMap((step) => step[key] || []);
  const [suppliers, employees] = await Promise.all([
    client.supplier.findMany({ where: { id: { in: ids("supplierId") } }, select }),
    client.employee.findMany({
      where: { id: { in: [...ids("assigneeId"), ...(values.managerId ? [values.managerId] : [])] } },
      select,
    }),
  ]);
  return { suppliers, employees, manager: employees.find((row) => row.id === values.managerId) ?? null };
}
