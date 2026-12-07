import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { getUserDetail, listRoleOptions } from "@/features/users/queries";
import { UserForm } from "@/features/users/user-form";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "利用者の編集" };

export default async function EditUserPage({ params }: PageProps<"/users/[id]/edit">) {
  await requirePermission("users.edit");
  const user = await findByRouteId(params, getUserDetail);
  const roles = await listRoleOptions();

  return (
    <>
      <PageHeader
        title="利用者の編集"
        trail={[
          { label: "システム管理" },
          { label: "利用者", href: "/users" },
          { label: user.name, href: `/users/${user.id}` },
        ]}
      />
      <UserForm
        userId={user.id}
        roles={roles}
        employee={user.employee}
        defaultValues={{
          name: user.name,
          nameKana: user.nameKana,
          email: user.email,
          employeeId: user.employee?.id ?? "",
          roleCodes: user.roles.map(({ role }) => role.code),
        }}
      />
    </>
  );
}
