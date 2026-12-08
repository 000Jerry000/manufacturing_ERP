import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { listDefectOptions } from "@/features/categories/queries";
import { inspectionTarget } from "@/features/inspections/columns";
import { inspectionFormValues, standardNotice } from "@/features/inspections/form-values";
import { InspectionForm } from "@/features/inspections/inspection-form";
import { getInspection } from "@/features/inspections/queries";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査の編集" };

export default async function EditInspectionPage({ params }: PageProps<"/inspections/[id]/edit">) {
  await requirePermission("inspections.edit");
  const inspection = await findByRouteId(params, getInspection);
  const path = `/inspections/${inspection.id}`;
  if (inspection.status !== "DRAFT") redirect(path);
  const [warehouses, defects] = await Promise.all([
    listActiveWarehouses(),
    listDefectOptions(inspection.defects.map((line) => line.defectCategoryId)),
  ]);
  const available =
    inspection.goodsReceiptLine?.acceptedQuantity ?? inspection.operation?.goodQuantity ?? inspection.quantity;

  return (
    <>
      <PageHeader
        title={`${INSPECTION_TYPE_LABELS[inspection.type]}の編集`}
        description={`${inspectionTarget(inspection)} / ${inspection.item.code} ${inspection.item.name}`}
        trail={[
          { label: "品質管理" },
          { label: "品質検査", href: "/inspections" },
          { label: inspection.number, href: path },
        ]}
      />
      <InspectionForm
        editing={{ id: inspection.id, version: inspection.version }}
        defaultValues={inspectionFormValues(inspection)}
        inspector={inspection.inspector}
        unit={inspection.item.unit}
        available={available.toString()}
        defects={defects}
        standard={inspection.standard && standardNotice(inspection.standard)}
        warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
        cancelHref={path}
      />
    </>
  );
}
