import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { SupplierForm } from "@/features/suppliers/supplier-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "仕入先の登録" };

export default async function NewSupplierPage() {
  await requirePermission("suppliers.edit");
  return (
    <>
      <PageHeader
        title="仕入先の登録"
        trail={[{ label: "マスタ管理" }, { label: "仕入先", href: "/suppliers" }]}
      />
      <SupplierForm
        defaultValues={{
          code: "",
          name: "",
          nameKana: "",
          category: "MATERIAL",
          postalCode: "",
          address: "",
          phone: "",
          fax: "",
          email: "",
          contactDepartment: "",
          contactName: "",
          invoiceRegistrationNumber: "",
          closingDay: "31",
          paymentMonthOffset: "1",
          paymentDay: "31",
          notes: "",
        }}
      />
    </>
  );
}
