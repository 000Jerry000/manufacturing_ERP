import type { Permission } from "@/lib/permissions";

/** どれか 1 つがあれば、使える帳票が 1 つ以上ある権限。メニューと出力の入り口で使い、帳票ごとの権限は REPORTS で決める */
export const REPORT_PERMISSIONS = [
  "reports.view",
  "quotations.view",
  "sales.view",
  "productionOrders.view",
  "inventory.view",
  "purchaseOrders.view",
  "workLogs.view",
  "costs.view",
  "inspections.view",
  "attendance.view",
  "invoices.view",
  "payments.view",
] as const satisfies readonly Permission[];

/** どれか 1 つがあれば、使える分析が 1 つ以上ある権限。分析ごとの権限は ANALYSES で決める */
export const ANALYSIS_PERMISSIONS = [
  "reports.view",
  "sales.view",
  "costs.view",
  "attendance.view",
  "inspections.view",
] as const satisfies readonly Permission[];
