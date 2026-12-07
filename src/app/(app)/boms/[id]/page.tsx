import { Calculator, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { SectionCard } from "@/components/common/section-card";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableCell, TableRow } from "@/components/ui/table";
import { BomTree } from "@/features/boms/bom-tree";
import { shortageOf } from "@/features/boms/columns";
import { materialCostOf } from "@/features/boms/explosion";
import { calculateRequirements } from "@/features/boms/queries";
import { bomCalculationSchema } from "@/features/boms/schema";
import { VersionTable } from "@/features/boms/version-table";
import { canViewProductCost } from "@/features/items/access";
import { getProduct } from "@/features/products/queries";
import { formatDecimal, formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "部品構成の詳細" };

export default async function BomDetailPage({ params, searchParams }: PageProps<"/boms/[id]">) {
  const { permissions } = await requirePermission("products.view");
  const { item, drawingNumber } = await findByRouteId(params, getProduct);
  const condition = bomCalculationSchema.parse(await searchParams);
  const { versions, baseDate, root, tree, totals } = await calculateRequirements(item.id, condition);
  const canEdit = permissions.has("products.edit");
  const showCost = canViewProductCost(permissions);
  const canViewMaterials = permissions.has("materials.view");
  const amount = `${formatDecimal(condition.quantity)}${item.unit}`;

  return (
    <>
      <PageHeader
        title={item.name}
        description={`${item.code}${drawingNumber && ` / 図番 ${drawingNumber}`} の部品構成`}
        trail={[{ label: "マスタ管理" }, { label: "部品構成", href: "/boms" }]}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href={`/products/${item.id}`}>製品の詳細</Link>
            </Button>
            {canEdit && (
              <Button asChild>
                <Link href={`/products/${item.id}/bom`}>
                  <Pencil />
                  {versions.length > 0 ? "新しい版を登録" : "構成を登録"}
                </Link>
              </Button>
            )}
          </>
        }
      />
      <div className="space-y-5">
        <VersionTable productId={item.id} versions={versions} shownId={root?.id ?? null} canEdit={canEdit} />
        {versions.length > 0 && (
          <SectionCard
            title="必要数の計算"
            description="半製品は在庫を使わず、必要な数をすべて作るものとして計算します。個数で数える部材は、端数を切り上げます。"
          >
            <Form action={`/boms/${item.id}`} className="flex flex-wrap items-end gap-3" key={JSON.stringify(condition)}>
              <FilterField id="quantity" label={`製造数(${item.unit})`}>
                <Input
                  id="quantity"
                  name="quantity"
                  inputMode="decimal"
                  defaultValue={condition.quantity}
                  className="w-32 text-right tabular-nums"
                />
              </FilterField>
              <FilterField id="date" label="製造を始める日">
                <Input id="date" name="date" type="date" defaultValue={baseDate} className="w-40" />
              </FilterField>
              <Button type="submit">
                <Calculator />
                計算する
              </Button>
              <p className="text-sm text-muted-foreground">
                {root
                  ? `第${root.revision}版で、${amount}を作る場合`
                  : "この日に使える版がありません。日付を変えてください。"}
              </p>
            </Form>
          </SectionCard>
        )}
        {root && (
          <>
            <section className="overflow-hidden rounded-lg border bg-card">
              <h2 className="px-4 py-3 text-base font-medium">構成の木({amount})</h2>
              <BomTree
                root={{ ...item, quantity: condition.quantity, revision: root.revision }}
                nodes={tree}
                canViewMaterials={canViewMaterials}
              />
              {tree.length === 0 && (
                <p className="border-t py-10 text-center text-sm text-muted-foreground">この版には部材がありません。</p>
              )}
            </section>
            <TableCard
              title={`必要な材料と半製品の合計(${amount})`}
              aside={
                <span className="flex flex-wrap gap-2">
                  <ExportButtons path={`/boms/${item.id}/export`} params={condition} />
                </span>
              }
              rows={totals}
              rowKey={(row) => row.component.id}
              empty="必要な部材はありません。"
              columns={[
                { label: "コード", value: (row) => row.component.code },
                {
                  label: "品名",
                  value: ({ component }) => (
                    <RelatedLink
                      href={component.type === "MATERIAL" ? `/materials/${component.id}` : `/boms/${component.id}`}
                      allowed={component.type === "PRODUCT" || canViewMaterials}
                    >
                      {component.name}
                    </RelatedLink>
                  ),
                },
                {
                  label: "種類",
                  value: ({ component }) => (component.type === "MATERIAL" ? "材料" : "製品・半製品"),
                },
                {
                  label: "必要数",
                  align: "right",
                  value: (row) => <Quantity value={row.required} unit={row.component.unit} className="font-bold" />,
                },
                {
                  label: "手持ちの在庫",
                  align: "right",
                  value: (row) => <Quantity value={row.position.onHand} unit={row.component.unit} />,
                },
                {
                  label: "使える在庫",
                  align: "right",
                  value: (row) => <Quantity value={row.position.available} unit={row.component.unit} />,
                },
                {
                  label: "判定",
                  value: (row) => {
                    const shortage = shortageOf(row);
                    return shortage.isZero() ? (
                      <StatusBadge tone="success">足りる</StatusBadge>
                    ) : (
                      <StatusBadge tone="danger">{`不足 ${formatDecimal(shortage)}${row.component.unit}`}</StatusBadge>
                    );
                  },
                },
                showCost && {
                  label: "材料費(標準)",
                  align: "right",
                  value: (row) => (row.component.type === "MATERIAL" ? formatYen(materialCostOf([row])) : "–"),
                },
              ]}
              footer={
                showCost && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-right">
                      材料費の合計
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatYen(materialCostOf(totals))}</TableCell>
                  </TableRow>
                )
              }
            />
          </>
        )}
      </div>
    </>
  );
}
