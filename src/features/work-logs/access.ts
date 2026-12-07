import type { ProductionOrderStatus } from "@/generated/prisma/enums";
import type { Permission } from "@/lib/permissions";

type Log = {
  cancelledAt: Date | null;
  minutes: number | null;
  employee: { id: string };
  operation: { productionOrder: { status: ProductionOrderStatus } };
};

/** 製造指示が完成する前に限り、本人か工程を管理する人が、作業実績を取り消せる */
export const canChangeWork = (log: Log, permissions: ReadonlySet<Permission>, ownEmployeeId?: string) =>
  permissions.has("workLogs.edit") &&
  !log.cancelledAt &&
  ["RELEASED", "IN_PROGRESS", "INSPECTION"].includes(log.operation.productionOrder.status) &&
  (permissions.has("processes.edit") || log.employee.id === ownEmployeeId);

/** 訂正できるのは、終わった作業だけ */
export const canCorrectWork = (...args: Parameters<typeof canChangeWork>) =>
  args[0].minutes !== null && canChangeWork(...args);
