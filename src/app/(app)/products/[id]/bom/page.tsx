import type { Metadata } from "next";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { listBomVersions } from "@/features/boms/queries";
import { bomCalculationSchema } from "@/features/boms/schema";
import { BomForm } from "@/features/products/bom-form";
import { getBom, getProduct } from "@/features/products/queries";
import { businessToday, formatDate } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "部品構成の編集" };

export default async function EditBomPage({ params, searchParams }: PageProps<"/products/[id]/bom">) {
  await requirePermission("products.edit");
  const { item } = await findByRouteId(params, getProduct);
  const { version } = bomCalculationSchema.pick({ version: true }).parse(await searchParams);
  const versions = await listBomVersions(item.id);
  // 指定がなければ、いま使っている版(まだなければ、これから使う版)をもとにする
  const base =
    versions.find((row) => row.revision === version) ??
    versions.find((row) => row.status === "CURRENT") ??
    versions.findLast((row) => row.status === "FUTURE");
  const lines = base ? (await getBom(base.id)).lines : [];
  const today = businessToday();
  const future = versions.filter((row) => row.status === "FUTURE").toReversed();

  return (
    <>
      <PageHeader
        title="部品構成の編集"
        description={`${item.code} ${item.name} を1${item.unit}作るのに必要な材料と半製品を登録します。${
          base ? `第${base.revision}版の内容をもとに、新しい版を作ります。` : ""
        }`}
        trail={[
          { label: "マスタ管理" },
          { label: "部品構成", href: "/boms" },
          { label: item.name, href: `/boms/${item.id}` },
        ]}
      />
      {future.length > 0 && (
        <Notice tone="warning">
          これから適用する版があります:{" "}
          {future.map((row) => `第${row.revision}版(${formatDate(row.effectiveFrom)}から)`).join("、")}。
          それより前の日から適用する版は、その日の前日まで使います。
        </Notice>
      )}
      <BomForm
        product={{ id: item.id, version: item.version, unit: item.unit }}
        isFirst={versions.length === 0}
        today={today}
        components={lines.map(({ component }) => ({
          id: component.id,
          code: component.code,
          name: component.name,
          unit: component.unit,
        }))}
        defaultValues={{
          effectiveFrom: today,
          notes: "",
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
