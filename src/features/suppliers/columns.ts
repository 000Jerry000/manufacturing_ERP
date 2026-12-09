import { SUPPLIER_CATEGORY_LABELS } from "@/features/suppliers/schema";
import type { Supplier } from "@/generated/prisma/client";
import type { Column } from "@/lib/audit";
import { formatPaymentTerms } from "@/lib/payment-terms";

export const SUPPLIER_COLUMNS: readonly Column<Supplier>[] = [
  ["仕入先コード", (row) => row.code],
  ["仕入先名", (row) => row.name],
  ["フリガナ", (row) => row.nameKana],
  ["区分", (row) => SUPPLIER_CATEGORY_LABELS[row.category]],
  ["郵便番号", (row) => row.postalCode],
  ["住所", (row) => row.address],
  ["電話番号", (row) => row.phone],
  ["FAX番号", (row) => row.fax],
  ["メールアドレス", (row) => row.email],
  ["先方部署", (row) => row.contactDepartment],
  ["先方担当者", (row) => row.contactName],
  ["インボイス登録番号", (row) => row.invoiceRegistrationNumber ?? ""],
  ["支払条件", formatPaymentTerms],
  ["備考", (row) => row.notes],
  ["状態", (row) => (row.isActive ? "取引中" : "取引停止")],
];
