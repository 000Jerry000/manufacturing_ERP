import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { categoryOptions, listMaterialCategories } from "@/features/categories/queries";
import type { UNITS } from "@/features/items/schema";
import { MaterialForm } from "@/features/materials/material-form";
import { getMaterial } from "@/features/materials/queries";
import { getRecommendedReorderPoint } from "@/features/replenishment/queries";
import { formatDecimal } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "材料の編集" };

export default async function EditMaterialPage({ params }: PageProps<"/materials/[id]/edit">) {
  await requirePermission("materials.edit");
  const { item, ...material } = await findByRouteId(params, getMaterial);
  const recommended = await getRecommendedReorderPoint(item);
  return (
    <>
      <PageHeader
        title="材料の編集"
        trail={[
          { label: "マスタ管理" },
          { label: "材料", href: "/materials" },
          { label: item.name, href: `/materials/${item.id}` },
        ]}
      />
      <MaterialForm
        categories={categoryOptions(await listMaterialCategories(), material.categoryId)}
        editing={{ id: item.id, version: item.version, supplier: material.defaultSupplier }}
        reorderHint={`直近${recommended.days}日に使った数から計算した目安は、${formatDecimal(recommended.value)}${item.unit}です`}
        defaultValues={{
          code: item.code,
          name: item.name,
          categoryId: material.categoryId,
          grade: material.grade,
          dimensions: material.dimensions,
          unit: item.unit as (typeof UNITS)[number],
          standardCost: item.standardCost.toString(),
          orderLot: material.orderLot.toString(),
          defaultSupplierId: material.defaultSupplierId ?? "",
          leadTimeDays: String(item.leadTimeDays),
          safetyStock: item.safetyStock.toString(),
          reorderPoint: material.reorderPoint.toString(),
          notes: item.notes,
        }}
      />
    </>
  );
}
