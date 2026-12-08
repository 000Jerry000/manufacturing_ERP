import "server-only";
import type { ActionListParams, DefectReportListParams } from "@/features/defect-reports/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で inspections.view を確認してから使うこと */

const person = { select: { id: true, code: true, name: true } } as const;
const userName = { select: { name: true } } as const;

export const defectReportInclude = {
  item: { select: { id: true, code: true, name: true, unit: true, type: true } },
  inspection: { select: { id: true, number: true } },
  workLog: { select: { id: true, workDate: true, operation: { select: { process: { select: { name: true } } } } } },
  productionOrder: { select: { id: true, number: true } },
  supplier: person,
  customer: person,
  defectCategory: { select: { id: true, name: true } },
  reporter: person,
  createdBy: userName,
  closedBy: userName,
  actions: {
    include: { assignee: person, completedBy: userName, verifiedBy: userName },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  },
} satisfies Prisma.DefectReportInclude;

export type DefectReportDetail = Prisma.DefectReportGetPayload<{ include: typeof defectReportInclude }>;

const UNFINISHED = ["OPEN", "IN_PROGRESS"] as const;

function whereOf({ q, status, source, category, from, to }: DefectReportListParams): Prisma.DefectReportWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { productionOrder: { number: { contains: halfWidth, mode: "insensitive" } } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        { supplier: { name: { contains: q, mode: "insensitive" } } },
        { description: { contains: q, mode: "insensitive" } },
      ],
    }),
    ...(status !== "ALL" && { status: status === "ACTIVE" ? { in: [...UNFINISHED] } : status }),
    ...(source !== "ALL" && { source }),
    ...(category !== "ALL" && { defectCategoryId: category }),
    occurredOn: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: DefectReportListParams): Prisma.DefectReportOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listDefectReports(params: DefectReportListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.defectReport.count({ where }),
    db.defectReport.findMany({ where, include: defectReportInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export const listDefectReportsForExport = (params: DefectReportListParams) =>
  db.defectReport.findMany({ where: whereOf(params), include: defectReportInclude, orderBy: orderOf(params) });

export const getDefectReport = (id: string) =>
  db.defectReport.findUnique({ where: { id }, include: defectReportInclude });

/** 検査や製造指示の画面に示す、関連する不適合 */
export const listDefectReportsOf = (where: Pick<Prisma.DefectReportWhereInput, "inspectionId" | "workLogId" | "productionOrderId">) =>
  db.defectReport.findMany({ where, include: defectReportInclude, orderBy: { number: "desc" } });

/** 期限を過ぎても実施していない対策 */
export const overdueActionWhere = (): Prisma.CorrectiveActionWhereInput => ({
  status: "OPEN",
  dueDate: { lt: fromIsoDate(businessToday()) },
  defectReport: { status: { in: [...UNFINISHED] } },
});

/** 未完了の不適合と、期限を過ぎた対策の件数 */
export async function countOpenDefects() {
  const [reports, waiting, overdue] = await Promise.all([
    db.defectReport.count({ where: { status: { in: [...UNFINISHED] } } }),
    db.correctiveAction.count({ where: { status: "DONE", defectReport: { status: { in: [...UNFINISHED] } } } }),
    db.correctiveAction.count({ where: overdueActionWhere() }),
  ]);
  return { reports, waiting, overdue };
}

// ---- 対策の一覧 --------------------------------------------

const actionInclude = {
  assignee: { select: { code: true, name: true, department: { select: { name: true } } } },
  completedBy: userName,
  verifiedBy: userName,
  defectReport: {
    select: {
      id: true,
      number: true,
      status: true,
      description: true,
      item: { select: { code: true, name: true } },
      defectCategory: { select: { name: true } },
    },
  },
} satisfies Prisma.CorrectiveActionInclude;

export type ActionRow = Prisma.CorrectiveActionGetPayload<{ include: typeof actionInclude }>;

function actionWhere({ q, state, type }: ActionListParams): Prisma.CorrectiveActionWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    AND: [
      { defectReport: { status: { not: "CANCELLED" } } },
      state === "OVERDUE"
        ? overdueActionWhere()
        : state === "UNFINISHED"
          ? { status: { not: "VERIFIED" } }
          : state === "ALL"
            ? {}
            : { status: state },
    ],
    ...(type !== "ALL" && { type }),
    ...(q && {
      OR: [
        { description: { contains: q, mode: "insensitive" } },
        { assignee: { name: { contains: q, mode: "insensitive" } } },
        { defectReport: { number: { contains: halfWidth, mode: "insensitive" } } },
        { defectReport: { item: { code: { contains: halfWidth, mode: "insensitive" } } } },
        { defectReport: { item: { name: { contains: q, mode: "insensitive" } } } },
      ],
    }),
  };
}

const actionOrder = ({ sort, dir }: ActionListParams): Prisma.CorrectiveActionOrderByWithRelationInput[] => [
  sort === "number"
    ? { defectReport: { number: dir } }
    : sort === "completedOn"
      ? { completedOn: { sort: dir, nulls: "last" } }
      : { dueDate: dir },
  { id: "asc" },
];

export async function listActions(params: ActionListParams) {
  const where = actionWhere(params);
  const [total, rows] = await Promise.all([
    db.correctiveAction.count({ where }),
    db.correctiveAction.findMany({ where, include: actionInclude, orderBy: actionOrder(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export const listActionsForExport = (params: ActionListParams) =>
  db.correctiveAction.findMany({ where: actionWhere(params), include: actionInclude, orderBy: actionOrder(params) });

/** 対策を担当できる、在籍中の社員 */
export async function listAssignees() {
  const rows = await db.employee.findMany({
    where: { retirementDate: null },
    select: { id: true, name: true, department: { select: { name: true } } },
    orderBy: { code: "asc" },
  });
  return rows.map((row) => ({ value: row.id, label: `${row.name}(${row.department.name})` }));
}

// ---- 登録画面の初期値 --------------------------------------

/** 検査から登録するとき、その検査の内容を引き継ぐ */
export const findInspectionSource = (id: string) =>
  db.inspection.findFirst({
    where: { id, status: { not: "CANCELLED" } },
    include: {
      item: { select: { id: true, code: true, name: true, unit: true, type: true } },
      inspector: person,
      productionOrder: { select: { number: true } },
      goodsReceiptLine: { select: { goodsReceipt: { select: { supplier: person } } } },
      measurements: { where: { isPassed: false }, orderBy: { lineNumber: "asc" } },
      defects: { orderBy: { quantity: "desc" }, include: { defectCategory: { select: { name: true } } } },
    },
  });

/** 作業実績から登録するとき、その不良の内容を引き継ぐ */
export const findWorkLogSource = (id: string) =>
  db.workLog.findFirst({
    where: { id, cancelledAt: null, defectQuantity: { gt: 0 } },
    include: {
      employee: person,
      operation: {
        select: {
          process: { select: { name: true } },
          productionOrder: {
            select: { number: true, item: { select: { id: true, code: true, name: true, unit: true, type: true } } },
          },
        },
      },
    },
  });
