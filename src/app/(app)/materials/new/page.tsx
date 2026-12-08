import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { categoryOptions, listMaterialCategories } from "@/features/categories/queries";
import { MaterialForm } from "@/features/materials/material-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "材料の登録" };

export default async function NewMaterialPage() {
  await requirePermission("materials.edit");
  const categories = categoryOptions(await listMaterialCategories());
  return (
    <>
      <PageHeader
        title="材料の登録"
        trail={[{ label: "マスタ管理" }, { label: "材料", href: "/materials" }]}
      />
      <MaterialForm
        categories={categories}
        defaultValues={{
          code: "",
          name: "",
          categoryId: categories[0]?.value ?? "",
          grade: "",
          dimensions: "",
          unit: "kg",
          standardCost: "0",
          orderLot: "1",
          defaultSupplierId: "",
          leadTimeDays: "7",
          safetyStock: "0",
          reorderPoint: "0",
          notes: "",
        }}
      />
    </>
  );
}
