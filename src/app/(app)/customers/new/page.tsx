import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { CustomerForm } from "@/features/customers/customer-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "得意先の登録" };

export default async function NewCustomerPage() {
  await requirePermission("customers.edit");
  return (
    <>
      <PageHeader
        title="得意先の登録"
        trail={[{ label: "マスタ管理" }, { label: "得意先", href: "/customers" }]}
      />
      <CustomerForm
        defaultValues={{
          code: "",
          name: "",
          nameKana: "",
          postalCode: "",
          address: "",
          phone: "",
          fax: "",
          email: "",
          contactDepartment: "",
          contactName: "",
          salesRepId: "",
          closingDay: "31",
          paymentMonthOffset: "1",
          paymentDay: "31",
          taxRounding: "FLOOR",
          salesRecognition: "SHIPMENT",
          creditLimit: "",
          notes: "",
        }}
      />
    </>
  );
}
