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
import { canViewSalesPrice } from "@/features/items/access";
import { listProducts } from "@/features/products/queries";
import { PRODUCT_CATEGORY_LABELS, productListSchema } from "@/features/products/schema";
import { optionsOf } from "@/lib/fields";
import { formatDecimal } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製品" };

const PATH = "/products";

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const user = await requirePermission("products.view");
  const params = productListSchema.parse(await searchParams);
  const { total, rows } = await listProducts(params);
  const showPrice = canViewSalesPrice(user.permissions);

  return (
    <>
      <MasterListHeader
        title="製品"
        description="製造・販売する製品と、その部品構成を管理します。"
        group="マスタ管理"
        exportHref={listHref("/products/export", params)}
        create={
          user.permissions.has("products.edit")
            ? { href: "/products/new", label: "製品を登録" }
            : undefined
        }
      />

      <FilterBar pathname={PATH} state={params} keep={["sort", "dir", "size"]}>
        <FilterField id="q" label="コード・品名・図番・得意先">
          <Input id="q" name="q" defaultValue={params.q} maxLength={100} className="w-72" />
        </FilterField>
        <FilterField id="category" label="区分">
          <FilterSelect
            id="category"
            name="category"
            defaultValue={params.category}
            options={[{ value: "ALL", label: "すべて" }, ...optionsOf(PRODUCT_CATEGORY_LABELS)]}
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
              <TableHead>図番</TableHead>
              <TableHead>得意先</TableHead>
              {showPrice && <TableHead className="text-right">標準販売単価</TableHead>}
              <TableHead className="text-right">製造日数</TableHead>
              <TableHead>状態</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <EmptyRow colSpan={showPrice ? 8 : 7}>
                条件に一致する製品はありません。検索条件を変えてお試しください。
              </EmptyRow>
            )}
            {rows.map(({ item, ...row }) => (
              <TableRow key={item.id}>
                <TableCell className="tabular-nums">{item.code}</TableCell>
                <TableCell>
                  <Link href={`/products/${item.id}`} className="font-medium text-primary hover:underline">
                    {item.name}
                  </Link>
                </TableCell>
                <TableCell>{PRODUCT_CATEGORY_LABELS[row.category]}</TableCell>
                <TableCell>
                  {row.drawingNumber || "–"}
                  {row.revision && (
                    <span className="ml-1.5 text-xs text-muted-foreground">改訂{row.revision}</span>
                  )}
                </TableCell>
                <TableCell>{row.customer?.name ?? "–"}</TableCell>
                {showPrice && (
                  <TableCell className="text-right tabular-nums">
                    {formatDecimal(row.standardPrice)}
                    <span className="ml-1 text-xs text-muted-foreground">円/{item.unit}</span>
                  </TableCell>
                )}
                <TableCell className="text-right tabular-nums">{item.leadTimeDays}日</TableCell>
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
