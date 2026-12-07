import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { SupplierForm } from "@/features/suppliers/supplier-form";
import { getSupplier } from "@/features/suppliers/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "仕入先の編集" };

export default async function EditSupplierPage({ params }: PageProps<"/suppliers/[id]/edit">) {
  await requirePermission("suppliers.edit");
  const supplier = await findByRouteId(params, getSupplier);
  return (
    <>
      <PageHeader
        title="仕入先の編集"
        trail={[
          { label: "マスタ管理" },
          { label: "仕入先", href: "/suppliers" },
          { label: supplier.name, href: `/suppliers/${supplier.id}` },
        ]}
      />
      <SupplierForm
        editing={{ id: supplier.id, version: supplier.version }}
        defaultValues={{
          code: supplier.code,
          name: supplier.name,
          nameKana: supplier.nameKana,
          category: supplier.category,
          postalCode: supplier.postalCode,
          address: supplier.address,
          phone: supplier.phone,
          fax: supplier.fax,
          email: supplier.email,
          contactDepartment: supplier.contactDepartment,
          contactName: supplier.contactName,
          invoiceRegistrationNumber: supplier.invoiceRegistrationNumber ?? "",
          closingDay: String(supplier.closingDay),
          paymentMonthOffset: String(supplier.paymentMonthOffset),
          paymentDay: String(supplier.paymentDay),
          notes: supplier.notes,
        }}
      />
    </>
  );
}
