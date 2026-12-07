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
import { listCustomers } from "@/features/customers/queries";
import { customerListSchema } from "@/features/customers/schema";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "得意先" };

const PATH = "/customers";

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const user = await requirePermission("customers.view");
  const params = customerListSchema.parse(await searchParams);
  const { total, rows } = await listCustomers(params);

  return (
    <>
      <MasterListHeader
        title="得意先"
        description="見積・受注・請求で使う得意先と、その取引条件を管理します。"
        group="マスタ管理"
        exportHref={listHref("/customers/export", params)}
        create={
          user.permissions.has("customers.edit")
            ? { href: "/customers/new", label: "得意先を登録" }
            : undefined
        }
      />

      <FilterBar pathname={PATH} state={params} keep={["sort", "dir", "size"]}>
        <FilterField id="q" label="コード・名称・フリガナ・担当者・電話番号">
          <Input id="q" name="q" defaultValue={params.q} maxLength={100} className="w-72" />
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
                得意先名
              </SortableHead>
              <TableHead>電話番号</TableHead>
              <TableHead>先方担当者</TableHead>
              <TableHead>営業担当</TableHead>
              <TableHead>支払条件</TableHead>
              <TableHead>状態</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <EmptyRow colSpan={7}>条件に一致する得意先はありません。検索条件を変えてお試しください。</EmptyRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="tabular-nums">{row.code}</TableCell>
                <TableCell>
                  <Link href={`/customers/${row.id}`} className="font-medium text-primary hover:underline">
                    {row.name}
                  </Link>
                </TableCell>
                <TableCell className="tabular-nums">{row.phone}</TableCell>
                <TableCell>{row.contactName || "–"}</TableCell>
                <TableCell>{row.salesRep?.name ?? "–"}</TableCell>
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
