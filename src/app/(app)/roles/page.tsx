import type { Metadata } from "next";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import { RolePermissionEditor } from "@/features/roles/role-permission-editor";
import { listRoles } from "@/features/roles/service";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "ロール・権限" };

export default async function RolesPage({ searchParams }: PageProps<"/roles">) {
  const user = await requirePermission("roles.view");
  const [roles, { role }] = await Promise.all([listRoles(), searchParams]);
  const initialCode = roles.find((row) => row.code === role)?.code ?? roles[0]!.code;
  return (
    <>
      <PageHeader
        title="ロール・権限"
        description="ロールごとに、利用できる機能と操作を設定します。変更は該当する利用者の次の操作から反映されます。"
        trail={[{ label: "システム管理" }]}
        actions={<ExportButtons path="/roles/export" />}
      />
      <RolePermissionEditor
        key={initialCode}
        roles={roles}
        canEdit={user.permissions.has("roles.edit")}
        initialCode={initialCode}
      />
    </>
  );
}
