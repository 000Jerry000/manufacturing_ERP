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
import { listSuppliers } from "@/features/suppliers/queries";
import { SUPPLIER_CATEGORY_LABELS, supplierListSchema } from "@/features/suppliers/schema";
import { optionsOf } from "@/lib/fields";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "仕入先" };

const PATH = "/suppliers";

export default async function SuppliersPage({ searchParams }: PageProps<"/suppliers">) {
  const user = await requirePermission("suppliers.view");
  const params = supplierListSchema.parse(await searchParams);
  const { total, rows } = await listSuppliers(params);

  return (
    <>
      <MasterListHeader
        title="仕入先"
        description="材料・部品の仕入先と外注加工先、その取引条件を管理します。"
        group="マスタ管理"
        exportHref={listHref("/suppliers/export", params)}
        create={
          user.permissions.has("suppliers.edit")
            ? { href: "/suppliers/new", label: "仕入先を登録" }
            : undefined
        }
      />

      <FilterBar pathname={PATH} state={params} keep={["sort", "dir", "size"]}>
        <FilterField id="q" label="コード・名称・フリガナ・担当者・電話番号">
          <Input id="q" name="q" defaultValue={params.q} maxLength={100} className="w-72" />
        </FilterField>
        <FilterField id="category" label="区分">
          <FilterSelect
            id="category"
            name="category"
            defaultValue={params.category}
            options={[{ value: "ALL", label: "すべて" }, ...optionsOf(SUPPLIER_CATEGORY_LABELS)]}
          />
        </FilterField>
        <FilterField id="status" label="状態">
          <FilterSelect
            id="status"
            name="status"
            defaultValue={params.status}
            options={[
              { value: "active", label: "取引中" },
              { value: "inactive", label: "取引停止" },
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
              <SortableHead pathname={PATH} state={params} sortKey="nameKana">
                仕入先名
              </SortableHead>
              <TableHead>区分</TableHead>
              <TableHead>電話番号</TableHead>
              <TableHead>先方担当者</TableHead>
              <TableHead>支払条件</TableHead>
              <TableHead>状態</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <EmptyRow colSpan={7}>条件に一致する仕入先はありません。検索条件を変えてお試しください。</EmptyRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="tabular-nums">{row.code}</TableCell>
                <TableCell>
                  <Link href={`/suppliers/${row.id}`} className="font-medium text-primary hover:underline">
                    {row.name}
                  </Link>
                </TableCell>
                <TableCell>{SUPPLIER_CATEGORY_LABELS[row.category]}</TableCell>
                <TableCell className="tabular-nums">{row.phone}</TableCell>
                <TableCell>{row.contactName || "–"}</TableCell>
                <TableCell>{formatPaymentTerms(row)}</TableCell>
                <TableCell>
                  <ActiveBadge isActive={row.isActive} activeLabel="取引中" inactiveLabel="取引停止" />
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
