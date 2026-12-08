import { z } from "zod";
import type { AuditAction } from "@/generated/prisma/enums";
import { AUDIT_ACTION_LABELS, AUDIT_ENTITIES, AUDIT_MODULES, type AuditEntityType, type AuditModuleKey } from "@/lib/audit";
import { listParams } from "@/lib/list-params";

const actions = Object.keys(AUDIT_ACTION_LABELS) as AuditAction[];
const modules = Object.keys(AUDIT_MODULES) as AuditModuleKey[];
const entities = Object.keys(AUDIT_ENTITIES) as AuditEntityType[];

/** 利用者を特定できない記録(ログイン失敗、初期データの登録など)だけに絞り込むときの値 */
export const NO_ACTOR = "NONE";

/** 業務を選んでいるときは、その業務の対象だけを選べる */
export const entitiesOf = (module: AuditModuleKey | "ALL"): readonly AuditEntityType[] =>
  module === "ALL" ? entities : AUDIT_MODULES[module].entities;

const auditLogParams = z.object({
  q: listParams.text,
  action: listParams.choice(["ALL", ...actions] as ["ALL", ...AuditAction[]], "ALL"),
  user: z.union([z.literal(NO_ACTOR), listParams.id]),
  module: listParams.choice(["ALL", ...modules] as ["ALL", ...AuditModuleKey[]], "ALL"),
  entity: listParams.choice(["ALL", ...entities] as ["ALL", ...AuditEntityType[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["occurredAt"], "occurredAt"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export const auditLogListSchema = auditLogParams.transform((params) => ({
  ...params,
  entity: params.entity !== "ALL" && entitiesOf(params.module).includes(params.entity) ? params.entity : "ALL",
}));

export type AuditLogListParams = z.output<typeof auditLogListSchema>;
