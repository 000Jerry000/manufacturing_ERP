import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, toIsoDate } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { toDecimal } from "@/lib/money";
import { db } from "@/server/db";

/** 呼び出し側で processes.view を確認してから使うこと */

export const BOARD_STATE = {
  RUNNING: { label: "作業中", tone: "warning" },
  READY: { label: "着手できる", tone: "info" },
  DONE: { label: "完了待ち", tone: "success" },
  OUTSOURCED: { label: "外注中", tone: "neutral" },
  WAITING: { label: "前工程待ち", tone: "neutral" },
} as const;

export type BoardState = keyof typeof BOARD_STATE;

export const boardSchema = z.object({
  process: listParams.id,
  /** MINE は、ログイン中の利用者が担当する工程と、いま作業している工程 */
  assignee: listParams.choice(["ALL", "MINE", "NONE"], "ALL"),
  state: listParams.choice(["ALL", "LATE", "RUNNING", "READY", "DONE", "OUTSOURCED", "WAITING"], "ALL"),
});

export type BoardParams = z.output<typeof boardSchema>;

const boardInclude = {
  item: { select: { id: true, code: true, name: true, unit: true } },
  salesOrderLine: { select: { salesOrder: { select: { customer: { select: { name: true } } } } } },
  operations: {
    orderBy: { sequence: "asc" },
    include: {
      process: { select: { id: true, name: true, sortOrder: true, code: true } },
      supplier: { select: { name: true } },
      assignee: { select: { id: true, name: true } },
      purchaseOrderLines: {
        where: { purchaseOrder: { status: { not: "CANCELLED" } } },
        select: { purchaseOrder: { select: { id: true, number: true, status: true } } },
      },
      workLogs: {
        where: { cancelledAt: null },
        select: { id: true, minutes: true, startedAt: true, employee: { select: { id: true, name: true } } },
      },
    },
  },
} satisfies Prisma.ProductionOrderInclude;

/** 製造指示を発行した製品の、まだ終わっていない工程 */
async function loadBoard() {
  const today = businessToday();
  const orders = await db.productionOrder.findMany({
    where: { status: { in: ["RELEASED", "IN_PROGRESS"] } },
    include: boardInclude,
  });
  return orders.flatMap((order) =>
    order.operations.flatMap((operation, index) => {
      if (operation.status === "COMPLETED") return [];
      const previous = order.operations[index - 1];
      const input = toDecimal(previous ? previous.goodQuantity : order.quantity);
      const processed = toDecimal(operation.goodQuantity).add(toDecimal(operation.defectQuantity));
      /** 前の工程から届いていて、まだ処理していない数 */
      const remaining = input.sub(processed);
      const running = operation.workLogs.filter((log) => log.minutes === null);
      const spentMinutes = operation.workLogs.reduce((total, log) => total + (log.minutes ?? 0), 0);
      const isPreviousDone = !previous || previous.status === "COMPLETED";
      const state: BoardState =
        running.length > 0
          ? "RUNNING"
          : operation.isOutsourced && operation.purchaseOrderLines.length > 0
            ? "OUTSOURCED"
            : remaining.gt(0)
              ? "READY"
              : isPreviousDone
                ? "DONE"
                : "WAITING";
      return [
        {
          order,
          operation,
          previous,
          state,
          remaining,
          running,
          spentMinutes,
          /** 残りの予定時間(分)。実績が予定を超えたら 0 とする */
          remainingMinutes: operation.isOutsourced
            ? 0
            : Math.max(operation.plannedMinutes.toNumber() - spentMinutes, 0),
          isLate: toIsoDate(operation.plannedEnd) < today,
        },
      ];
    }),
  );
}

export type BoardRow = Awaited<ReturnType<typeof loadBoard>>[number];

const PRIORITY_ORDER = { URGENT: 0, HIGH: 1, NORMAL: 2 } as const;

/** 急ぐもの、予定の早いものから並べる */
const compareRows = (a: BoardRow, b: BoardRow) =>
  PRIORITY_ORDER[a.order.priority] - PRIORITY_ORDER[b.order.priority] ||
  a.operation.plannedStart.getTime() - b.operation.plannedStart.getTime() ||
  a.order.number.localeCompare(b.order.number) ||
  a.operation.sequence - b.operation.sequence;

function isAssigned({ operation, running }: BoardRow, assignee: BoardParams["assignee"], employeeId?: string) {
  if (assignee === "ALL") return true;
  if (assignee === "NONE") return !operation.isOutsourced && !operation.assignee;
  return (
    !!employeeId && (operation.assignee?.id === employeeId || running.some((log) => log.employee.id === employeeId))
  );
}

export async function getProcessBoard(params: BoardParams, employeeId?: string) {
  const all = (await loadBoard()).filter((row) => isAssigned(row, params.assignee, employeeId));
  const processes = await db.process.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] });
  const summaries = processes
    .map((process) => {
      const rows = all.filter((row) => row.operation.processId === process.id);
      return {
        process,
        count: rows.length,
        running: rows.filter((row) => row.state === "RUNNING").length,
        ready: rows.filter((row) => row.state === "READY").length,
        late: rows.filter((row) => row.isLate).length,
        remainingMinutes: rows.reduce((total, row) => total + row.remainingMinutes, 0),
      };
    })
    .filter((row) => row.process.isActive || row.count > 0);
  const rows = all
    .filter((row) => params.process === "ALL" || row.operation.processId === params.process)
    .filter((row) => params.state === "ALL" || (params.state === "LATE" ? row.isLate : row.state === params.state))
    .toSorted(compareRows);
  return { summaries, rows };
}
