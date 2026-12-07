import type { Metadata } from "next";
import Link from "next/link";
import { ActiveBadge } from "@/components/common/active-badge";
import { FilterSelect } from "@/components/common/filter-select";
import {
  EmptyRow,
  FilterBar,
  FilterField,
  Pagination,
  SortableHead,
  listHref,
} from "@/components/common/list-controls";
import { MasterListHeader } from "@/components/common/master-list-header";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { canViewMaterialCost } from "@/features/items/access";
import { listMaterials } from "@/features/materials/queries";
import { MATERIAL_CATEGORY_LABELS, materialListSchema } from "@/features/materials/schema";
import { optionsOf } from "@/lib/fields";
import { formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "材料" };

const PATH = "/materials";

export default async function MaterialsPage({ searchParams }: PageProps<"/materials">) {
  const user = await requirePermission("materials.view");
  const params = materialListSchema.parse(await searchParams);
  const { total, rows } = await listMaterials(params);
  const showCost = canViewMaterialCost(user.permissions);

  return (
    <>
      <MasterListHeader
        title="材料"
        description="製造に使う素材・購入部品・副資材と、調達条件を管理します。"
        group="マスタ管理"
        exportHref={listHref("/materials/export", params)}
        create={
          user.permissions.has("materials.edit")
            ? { href: "/materials/new", label: "材料を登録" }
            : undefined
        }
      />

      <FilterBar pathname={PATH} state={params} keep={["sort", "dir", "size"]}>
        <FilterField id="q" label="コード・品名・材質・寸法・仕入先">
          <Input id="q" name="q" defaultValue={params.q} maxLength={100} className="w-72" />
        </FilterField>
        <FilterField id="category" label="区分">
          <FilterSelect
            id="category"
            name="category"
            defaultValue={params.category}
            options={[{ value: "ALL", label: "すべて" }, ...optionsOf(MATERIAL_CATEGORY_LABELS)]}
          />
        </FilterField>
        <FilterField id="status" label="状態">
          <FilterSelect
            id="status"
            name="status"
            defaultValue={params.status}
            options={[
              { value: "active", label: "使用中" },
              { value: "inactive", label: "使用停止" },
              { value: "all", label: "すべて" },
            ]}
          />
        </FilterField>
      </FilterBar>

      <div className="rounded-b-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead pathname={PATH} state={params} sortKey="code">
                コード
              </SortableHead>
              <SortableHead pathname={PATH} state={params} sortKey="name">
                品名
              </SortableHead>
              <TableHead>区分</TableHead>
              <TableHead>材質</TableHead>
              <TableHead>形状・寸法</TableHead>
              <TableHead>標準仕入先</TableHead>
              {showCost && <TableHead className="text-right">標準仕入単価</TableHead>}
              <TableHead className="text-right">安全在庫</TableHead>
              <TableHead>状態</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <EmptyRow colSpan={showCost ? 9 : 8}>
                条件に一致する材料はありません。検索条件を変えてお試しください。
              </EmptyRow>
            )}
            {rows.map(({ item, ...row }) => (
              <TableRow key={item.id}>
                <TableCell className="tabular-nums">{item.code}</TableCell>
                <TableCell>
                  <Link href={`/materials/${item.id}`} className="font-medium text-primary hover:underline">
                    {item.name}
                  </Link>
                </TableCell>
                <TableCell>{MATERIAL_CATEGORY_LABELS[row.category]}</TableCell>
                <TableCell>{row.grade || "–"}</TableCell>
                <TableCell>{row.dimensions || "–"}</TableCell>
                <TableCell>{row.defaultSupplier?.name ?? "–"}</TableCell>
                {showCost && (
                  <TableCell className="text-right tabular-nums">
                    {formatDecimal(item.standardCost)}
                    <span className="ml-1 text-xs text-muted-foreground">円/{item.unit}</span>
                  </TableCell>
                )}
                <TableCell className="text-right tabular-nums">
                  {formatDecimal(item.safetyStock)}
                  <span className="ml-1 text-xs text-muted-foreground">{item.unit}</span>
                </TableCell>
                <TableCell>
                  <ActiveBadge isActive={item.isActive} activeLabel="使用中" inactiveLabel="使用停止" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination pathname={PATH} state={params} total={total} />
      </div>
    </>
  );
}
