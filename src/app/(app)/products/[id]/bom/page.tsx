import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { BomForm } from "@/features/products/bom-form";
import { getProduct, listBomLines } from "@/features/products/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "部品構成の編集" };

export default async function EditBomPage({ params }: PageProps<"/products/[id]/bom">) {
  await requirePermission("products.edit");
  const { item } = await findByRouteId(params, getProduct);
  const lines = await listBomLines(item.id);
  return (
    <>
      <PageHeader
        title="部品構成の編集"
        description={`${item.code} ${item.name} を1${item.unit}作るのに必要な材料と半製品を登録します。`}
        trail={[
          { label: "マスタ管理" },
          { label: "製品", href: "/products" },
          { label: item.name, href: `/products/${item.id}` },
        ]}
      />
      <BomForm
        product={{ id: item.id, version: item.version, unit: item.unit }}
        components={lines.map(({ component }) => ({
          id: component.id,
          code: component.code,
          name: component.name,
          unit: component.unit,
        }))}
        defaultValues={{
          lines: lines.map((line) => ({
            componentItemId: line.componentItemId,
            quantity: line.quantity.toString(),
            lossRate: line.lossRate.toString(),
            notes: line.notes,
          })),
        }}
      />
    </>
  );
}
