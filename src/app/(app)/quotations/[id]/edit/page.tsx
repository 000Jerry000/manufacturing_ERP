import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { quotationFormProps } from "@/features/quotations/form-values";
import { getQuotation } from "@/features/quotations/queries";
import { QuotationForm } from "@/features/quotations/quotation-form";
import { EDITABLE_QUOTATION_STATUSES } from "@/features/quotations/schema";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "見積の編集" };

export default async function EditQuotationPage({ params }: PageProps<"/quotations/[id]/edit">) {
  await requirePermission("quotations.edit");
  const quotation = await findByRouteId(params, getQuotation);
  if (!EDITABLE_QUOTATION_STATUSES.includes(quotation.status)) redirect(`/quotations/${quotation.id}`);
  return (
    <>
      <PageHeader
        title="見積の編集"
        trail={[
          { label: "販売管理" },
          { label: "見積", href: "/quotations" },
          { label: quotation.number, href: `/quotations/${quotation.id}` },
        ]}
      />
      <QuotationForm
        editing={{ id: quotation.id, version: quotation.version }}
        {...quotationFormProps(quotation)}
      />
    </>
  );
}
