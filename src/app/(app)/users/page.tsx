import { Download, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/common/filter-select";
import {
  EmptyRow,
  FilterBar,
  FilterField,
  Pagination,
  SortableHead,
  listHref,
} from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listRoleOptions, listUsers } from "@/features/users/queries";
import { userListSchema } from "@/features/users/schema";
import { UserStatus } from "@/features/users/user-status";
import { formatDateTime } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "利用者" };

const PATH = "/users";

export default async function UsersPage({ searchParams }: PageProps<"/users">) {
  const user = await requirePermission("users.view");
  const params = userListSchema.parse(await searchParams);
  const [{ total, rows }, roles] = await Promise.all([listUsers(params), listRoleOptions()]);

  return (
    <>
      <PageHeader
        title="利用者"
        description="システムにログインできる社員と、割り当てたロールを管理します。"
        trail={[{ label: "システム管理" }]}
        actions={
          <>
            <Button variant="outline" asChild>
              <a href={listHref("/users/export", params)} download>
                <Download />
                CSV出力
              </a>
            </Button>
            {user.permissions.has("users.edit") && (
              <Button asChild>
                <Link href="/users/new">
                  <Plus />
                  利用者を登録
                </Link>
              </Button>
            )}
          </>
        }
      />

      <FilterBar pathname={PATH} state={params} keep={["sort", "dir", "size"]}>
        <FilterField id="q" label="氏名・フリガナ・ログインID">
          <Input id="q" name="q" defaultValue={params.q} maxLength={100} className="w-64" />
        </FilterField>
        <FilterField id="role" label="ロール">
          <FilterSelect
            id="role"
            name="role"
            defaultValue={params.role}
            options={[
              { value: "ALL", label: "すべて" },
              ...roles.map((role) => ({ value: role.code, label: role.name })),
            ]}
          />
        </FilterField>
        <FilterField id="status" label="状態">
          <FilterSelect
            id="status"
            name="status"
            defaultValue={params.status}
            options={[
              { value: "all", label: "すべて" },
              { value: "active", label: "利用中" },
              { value: "inactive", label: "利用停止" },
            ]}
          />
        </FilterField>
      </FilterBar>

      <div className="rounded-b-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead pathname={PATH} state={params} sortKey="nameKana">
                氏名
              </SortableHead>
              <SortableHead pathname={PATH} state={params} sortKey="email">
                ログインID
              </SortableHead>
              <TableHead>ロール</TableHead>
              <TableHead>状態</TableHead>
              <SortableHead pathname={PATH} state={params} sortKey="lastLoginAt">
                最終ログイン
              </SortableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <EmptyRow colSpan={5}>条件に一致する利用者はいません。検索条件を変えてお試しください。</EmptyRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <Link href={`/users/${row.id}`} className="font-medium text-primary hover:underline">
                    {row.name}
                  </Link>
                  <span className="ml-2 text-xs text-muted-foreground">{row.nameKana}</span>
                </TableCell>
                <TableCell>{row.email}</TableCell>
                <TableCell>{row.roles.map(({ role }) => role.name).join("、")}</TableCell>
                <TableCell>
                  <UserStatus {...row} />
                </TableCell>
                <TableCell className="tabular-nums">
                  {row.lastLoginAt ? formatDateTime(row.lastLoginAt) : "未ログイン"}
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
