import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { listRoleOptions, listUsers } from "@/features/users/queries";
import { userListSchema } from "@/features/users/schema";
import { UserStatus } from "@/features/users/user-status";
import { formatDateTime } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "利用者" };

export default async function UsersPage({ searchParams }: PageProps<"/users">) {
  const { permissions } = await requirePermission("users.view");
  const params = userListSchema.parse(await searchParams);
  const [{ total, rows }, roles] = await Promise.all([listUsers(params), listRoleOptions()]);

  return (
    <DataList
      title="利用者"
      description="システムにログインできる社員と、割り当てたロールを管理します。"
      trail={[{ label: "システム管理" }]}
      path="/users"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      create={permissions.has("users.edit") && { href: "/users/new", label: "利用者を登録" }}
      empty="条件に一致する利用者はいません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "氏名・フリガナ・ログインID" },
        {
          type: "select",
          name: "role",
          label: "ロール",
          options: [
            { value: "ALL", label: "すべて" },
            ...roles.map((role) => ({ value: role.code, label: role.name })),
          ],
        },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: [
            { value: "all", label: "すべて" },
            { value: "active", label: "利用中" },
            { value: "inactive", label: "利用停止" },
          ],
        },
      ]}
      columns={[
        {
          label: "氏名",
          sortKey: "nameKana",
          value: (row) => (
            <>
              <PrimaryLink href={`/users/${row.id}`}>{row.name}</PrimaryLink>
              <span className="ml-2 text-xs text-muted-foreground">{row.nameKana}</span>
            </>
          ),
        },
        { label: "ログインID", sortKey: "email", value: (row) => row.email },
        { label: "ロール", value: (row) => row.roles.map(({ role }) => role.name).join("、") },
        { label: "状態", value: (row) => <UserStatus {...row} /> },
        {
          label: "最終ログイン",
          sortKey: "lastLoginAt",
          value: (row) => (row.lastLoginAt ? formatDateTime(row.lastLoginAt) : "未ログイン"),
        },
      ]}
    />
  );
}
