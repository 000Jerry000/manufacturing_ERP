import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { getUserDetail, listRoleOptions } from "@/features/users/queries";
import { UserForm } from "@/features/users/user-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "利用者の編集" };

export default async function EditUserPage({ params }: PageProps<"/users/[id]/edit">) {
  await requirePermission("users.edit");
  const { id } = await params;
  const user = z.uuid().safeParse(id).success ? await getUserDetail(id) : null;
  if (!user) notFound();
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
        defaultValues={{
          name: user.name,
          nameKana: user.nameKana,
          email: user.email,
          roleCodes: user.roles.map(({ role }) => role.code),
        }}
      />
    </>
  );
}
