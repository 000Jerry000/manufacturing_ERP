import type { InspectionStatus } from "@/generated/prisma/enums";
import type { Permission } from "@/lib/permissions";

type User = { id: string; isAdmin: boolean; permissions: ReadonlySet<Permission> };

/** 承認待ちの検査を承認できるか。申請した本人は承認できない(システム管理者を除く) */
export const canApproveInspection = (
  inspection: { status: InspectionStatus; requestedById: string | null },
  user: User,
) =>
  inspection.status === "PENDING" &&
  user.permissions.has("inspections.approve") &&
  (user.isAdmin || inspection.requestedById !== user.id);
