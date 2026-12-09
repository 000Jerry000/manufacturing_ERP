import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type {
  CorrectiveActionStatus,
  CorrectiveActionType,
  DefectDisposition,
  DefectReportStatus,
  DefectSource,
} from "@/generated/prisma/enums";
import {
  enumOf,
  evenIfUnreadable,
  idInput,
  optionalId,
  optionalText,
  positiveDecimal,
  requiredDate,
  requiredId,
  requiredText,
  versionedId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const DEFECT_SOURCE_LABELS: Record<DefectSource, string> = {
  INSPECTION: "検査",
  PRODUCTION: "製造中",
  CUSTOMER: "得意先からの連絡",
  OTHER: "その他",
};

export const DEFECT_REPORT_STATUS: Record<DefectReportStatus, { label: string; tone: StatusTone }> = {
  OPEN: { label: "調査中", tone: "warning" },
  IN_PROGRESS: { label: "対策中", tone: "info" },
  CLOSED: { label: "完了", tone: "success" },
  CANCELLED: { label: "取消", tone: "neutral" },
};

export const DISPOSITION_LABELS: Record<DefectDisposition, string> = {
  REWORK: "手直し",
  SCRAP: "廃棄",
  ACCEPT: "特別採用",
  RETURN: "仕入先へ返品",
  OTHER: "その他",
};

export const ACTION_TYPE_LABELS: Record<CorrectiveActionType, string> = {
  IMMEDIATE: "応急処置",
  CORRECTIVE: "是正処置",
  PREVENTIVE: "予防処置",
};

export const ACTION_STATUS: Record<CorrectiveActionStatus, { label: string; tone: StatusTone }> = {
  OPEN: { label: "未実施", tone: "warning" },
  DONE: { label: "効果の確認待ち", tone: "info" },
  VERIFIED: { label: "確認済", tone: "success" },
};

export const defectReportSchema = z
  .object({
    source: enumOf(DEFECT_SOURCE_LABELS, "見つけた場面"),
    occurredOn: requiredDate("発生日"),
    /** 検査か作業実績から登録するときの元の記録。品目と製造番号も、その記録に合わせる */
    inspectionId: optionalId,
    workLogId: optionalId,
    itemId: requiredId("品目"),
    productionNumber: z
      .string()
      .transform((value) => value.normalize("NFKC").trim().toUpperCase())
      .pipe(z.string().max(20, "20文字以内で入力してください")),
    customerId: optionalId,
    supplierId: optionalId,
    defectCategoryId: requiredId("不良の分類"),
    quantity: positiveDecimal({ label: "数量", integerDigits: 11, scale: 3 }),
    description: requiredText("不適合の内容", 1000),
    reporterId: requiredId("報告した人"),
  })
  .superRefine(({ source, customerId }, context) => {
    if (source === "CUSTOMER" && !customerId) {
      context.addIssue({ code: "custom", path: ["customerId"], message: "得意先を選択してください" });
    }
  }, evenIfUnreadable);

export const updateDefectReportSchema = versionedInput(defectReportSchema);

export type DefectReportFormValues = z.input<typeof defectReportSchema>;
export type DefectReportInput = z.output<typeof defectReportSchema>;

export const investigationSchema = versionedId.extend({
  cause: requiredText("原因", 1000),
  disposition: enumOf(DISPOSITION_LABELS, "不適合品の扱い"),
  dispositionNotes: optionalText(500),
});

export const addActionSchema = versionedId.extend({
  type: enumOf(ACTION_TYPE_LABELS, "対策の種類"),
  description: requiredText("対策の内容", 500),
  assigneeId: requiredId("担当する人"),
  dueDate: requiredDate("期限"),
});

/** id は対策の ID */
export const completeActionSchema = idInput.extend({
  completedOn: requiredDate("実施日"),
  result: requiredText("実施した内容", 500),
});

export const verifyActionSchema = idInput.extend({ verification: requiredText("確認した結果", 500) });
export const returnActionSchema = idInput.extend({ reason: requiredText("やり直す理由", 500) });
export const closeReportSchema = versionedId.extend({ closeNotes: optionalText(500) });

export type InvestigationInput = z.output<typeof investigationSchema>;
export type AddActionInput = z.output<typeof addActionSchema>;

const sources = Object.keys(DEFECT_SOURCE_LABELS) as DefectSource[];

/** 一覧の状態。ACTIVE は、まだ完了していないもの */
export const REPORT_STATE_LABELS = { ACTIVE: "未完了", OPEN: "調査中", IN_PROGRESS: "対策中", CLOSED: "完了", CANCELLED: "取消" };

export const defectReportListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", "ACTIVE", "OPEN", "IN_PROGRESS", "CLOSED", "CANCELLED"], "ALL"),
  source: listParams.choice(["ALL", ...sources] as ["ALL", ...DefectSource[]], "ALL"),
  category: listParams.id,
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "occurredOn"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type DefectReportListParams = z.output<typeof defectReportListSchema>;

export const ACTION_STATE_LABELS = {
  UNFINISHED: "未完了",
  OVERDUE: "期限を過ぎた未実施",
  OPEN: "未実施",
  DONE: "効果の確認待ち",
  VERIFIED: "確認済",
} as const;

const actionTypes = Object.keys(ACTION_TYPE_LABELS) as CorrectiveActionType[];

export const actionListSchema = z.object({
  q: listParams.text,
  state: listParams.choice(["ALL", "UNFINISHED", "OVERDUE", "OPEN", "DONE", "VERIFIED"], "UNFINISHED"),
  type: listParams.choice(["ALL", ...actionTypes] as ["ALL", ...CorrectiveActionType[]], "ALL"),
  sort: listParams.choice(["dueDate", "completedOn", "number"], "dueDate"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ActionListParams = z.output<typeof actionListSchema>;
