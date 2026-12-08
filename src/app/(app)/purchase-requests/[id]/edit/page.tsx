import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { listDepartments } from "@/features/departments/service";
import { canViewMaterialCost } from "@/features/items/access";
import { purchaseRequestFormProps } from "@/features/purchase-requests/form-values";
import { PurchaseRequestForm } from "@/features/purchase-requests/purchase-request-form";
import { getPurchaseRequest } from "@/features/purchase-requests/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "購買依頼の編集" };

export default async function EditPurchaseRequestPage({ params }: PageProps<"/purchase-requests/[id]/edit">) {
  const { permissions } = await requirePermission("purchaseRequests.edit");
  const request = await findByRouteId(params, getPurchaseRequest);
  if (request.status !== "DRAFT") redirect(`/purchase-requests/${request.id}`);
  return (
    <>
      <PageHeader
        title="購買依頼の編集"
        trail={[
          { label: "購買管理" },
          { label: "購買依頼", href: "/purchase-requests" },
          { label: request.number, href: `/purchase-requests/${request.id}` },
        ]}
      />
      <PurchaseRequestForm
        editing={{ id: request.id, version: request.version }}
        departments={await listDepartments()}
        {...purchaseRequestFormProps(request, canViewMaterialCost(permissions))}
      />
    </>
  );
}
