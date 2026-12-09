import type { AuditEntityType } from "@/lib/audit";
import type { Permission } from "@/lib/permissions";

type TargetPage = { permission: Permission; path: string };

/** 監査ログの対象を開く画面。path の後ろに、記録の ID を付ける */
const TARGET_PAGES: Partial<Record<AuditEntityType, TargetPage>> = {
  quotation: { permission: "quotations.view", path: "/quotations" },
  salesOrder: { permission: "salesOrders.view", path: "/sales-orders" },
  shipment: { permission: "shipments.view", path: "/shipments" },
  sale: { permission: "sales.view", path: "/sales" },
  productionOrder: { permission: "productionOrders.view", path: "/production-orders" },
  workLog: { permission: "workLogs.view", path: "/work-logs" },
  inspection: { permission: "inspections.view", path: "/inspections" },
  inspectionStandard: { permission: "inspections.view", path: "/inspection-standards" },
  defectReport: { permission: "inspections.view", path: "/defect-reports" },
  purchaseRequest: { permission: "purchaseRequests.view", path: "/purchase-requests" },
  purchaseOrder: { permission: "purchaseOrders.view", path: "/purchase-orders" },
  goodsReceipt: { permission: "goodsReceipts.view", path: "/goods-receipts" },
  purchaseReturn: { permission: "goodsReceipts.view", path: "/goods-receipts/returns" },
  stock: { permission: "inventory.view", path: "/inventory" },
  stocktake: { permission: "stocktakes.view", path: "/stocktakes" },
  warehouse: { permission: "inventory.view", path: "/inventory/warehouses" },
  invoice: { permission: "invoices.view", path: "/invoices" },
  payment: { permission: "payments.view", path: "/payments" },
  attendance: { permission: "attendance.view", path: "/attendance" },
  leaveGrant: { permission: "attendance.view", path: "/leaves/balances" },
  employee: { permission: "employees.view", path: "/employees" },
  customer: { permission: "customers.view", path: "/customers" },
  supplier: { permission: "suppliers.view", path: "/suppliers" },
  product: { permission: "products.view", path: "/products" },
  material: { permission: "materials.view", path: "/materials" },
  user: { permission: "users.view", path: "/users" },
};

/** 付与の取り消しは、社員の残日数の画面を対象にしているため、取り消したあとも開ける */
export const PAGE_REMAINS_AFTER_DELETE: readonly AuditEntityType[] = ["leaveGrant"];

export function auditTargetHref(
  { entityType, entityId }: { entityType: string; entityId: string | null },
  permissions: ReadonlySet<Permission>,
): string | null {
  const page = TARGET_PAGES[entityType as AuditEntityType];
  return page && entityId && permissions.has(page.permission) ? `${page.path}/${entityId}` : null;
}
