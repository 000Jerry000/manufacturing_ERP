import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { RolePermissionEditor } from "@/features/roles/role-permission-editor";
import { listRoles } from "@/features/roles/service";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "ロール・権限" };

export default async function RolesPage() {
  const user = await requirePermission("roles.view");
  const roles = await listRoles();
  return (
    <>
      <PageHeader
        title="ロール・権限"
        description="ロールごとに、利用できる機能と操作を設定します。変更は該当する利用者の次の操作から反映されます。"
        trail={[{ label: "システム管理" }]}
      />
      <RolePermissionEditor roles={roles} canEdit={user.permissions.has("roles.edit")} />
    </>
  );
}
