import { z } from "zod";
import type { AuditAction } from "@/generated/prisma/enums";
import { AUDIT_ACTION_LABELS, AUDIT_ENTITIES, type AuditEntityType } from "@/lib/audit";
import { listParams } from "@/lib/list-params";

const actions = Object.keys(AUDIT_ACTION_LABELS) as AuditAction[];
const entities = Object.keys(AUDIT_ENTITIES) as AuditEntityType[];

export const auditLogListSchema = z.object({
  q: listParams.text,
  action: listParams.choice(["ALL", ...actions] as ["ALL", ...AuditAction[]], "ALL"),
  entity: listParams.choice(["ALL", ...entities] as ["ALL", ...AuditEntityType[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["occurredAt"], "occurredAt"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type AuditLogListParams = z.output<typeof auditLogListSchema>;
