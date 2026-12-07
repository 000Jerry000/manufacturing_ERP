import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { CustomerForm } from "@/features/customers/customer-form";
import { getCustomer } from "@/features/customers/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "得意先の編集" };

export default async function EditCustomerPage({ params }: PageProps<"/customers/[id]/edit">) {
  await requirePermission("customers.edit");
  const customer = await findByRouteId(params, getCustomer);
  return (
    <>
      <PageHeader
        title="得意先の編集"
        trail={[
          { label: "マスタ管理" },
          { label: "得意先", href: "/customers" },
          { label: customer.name, href: `/customers/${customer.id}` },
        ]}
      />
      <CustomerForm
        editing={{ id: customer.id, version: customer.version, salesRep: customer.salesRep }}
        defaultValues={{
          code: customer.code,
          name: customer.name,
          nameKana: customer.nameKana,
          postalCode: customer.postalCode,
          address: customer.address,
          phone: customer.phone,
          fax: customer.fax,
          email: customer.email,
          contactDepartment: customer.contactDepartment,
          contactName: customer.contactName,
          salesRepId: customer.salesRepId ?? "",
          closingDay: String(customer.closingDay),
          paymentMonthOffset: String(customer.paymentMonthOffset),
          paymentDay: String(customer.paymentDay),
          taxRounding: customer.taxRounding,
          salesRecognition: customer.salesRecognition,
          creditLimit: customer.creditLimit?.toString() ?? "",
          notes: customer.notes,
        }}
      />
    </>
  );
}
