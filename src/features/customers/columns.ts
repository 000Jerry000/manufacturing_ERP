import type { CustomerRow } from "@/features/customers/queries";
import { SALES_RECOGNITION_LABELS, TAX_ROUNDING_LABELS } from "@/features/customers/schema";
import type { Column } from "@/lib/audit";
import { formatPaymentTerms } from "@/lib/payment-terms";

export const CUSTOMER_COLUMNS: readonly Column<CustomerRow>[] = [
  ["得意先コード", (row) => row.code],
  ["得意先名", (row) => row.name],
  ["フリガナ", (row) => row.nameKana],
  ["郵便番号", (row) => row.postalCode],
  ["住所", (row) => row.address],
  ["電話番号", (row) => row.phone],
  ["FAX番号", (row) => row.fax],
  ["メールアドレス", (row) => row.email],
  ["先方部署", (row) => row.contactDepartment],
  ["先方担当者", (row) => row.contactName],
  ["営業担当", (row) => row.salesRep?.name ?? ""],
  ["支払条件", formatPaymentTerms],
  ["消費税の端数処理", (row) => TAX_ROUNDING_LABELS[row.taxRounding]],
  ["売上計上基準", (row) => SALES_RECOGNITION_LABELS[row.salesRecognition]],
  ["与信限度額", (row) => row.creditLimit?.toString() ?? "", "number"],
  ["備考", (row) => row.notes],
  ["状態", (row) => (row.isActive ? "取引中" : "取引停止")],
];
