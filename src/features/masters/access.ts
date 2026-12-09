import type { Permission } from "@/lib/permissions";

/** どれか 1 つがあれば、見られるマスタが 1 つ以上ある権限。マスタごとの権限は MASTER_GROUPS で決める */
export const MASTER_PERMISSIONS = [
  "customers.view",
  "suppliers.view",
  "products.view",
  "materials.view",
  "processes.view",
  "productionPlans.view",
  "inventory.view",
  "inspections.view",
  "employees.view",
  "attendance.view",
  "costs.view",
] as const satisfies readonly Permission[];
