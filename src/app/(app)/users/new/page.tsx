import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { listRoleOptions } from "@/features/users/queries";
import { UserForm } from "@/features/users/user-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "利用者の登録" };

export default async function NewUserPage() {
  await requirePermission("users.edit");
  const roles = await listRoleOptions();
  return (
    <>
      <PageHeader
        title="利用者の登録"
        description="登録すると仮パスワードが発行されます。"
        trail={[{ label: "システム管理" }, { label: "利用者", href: "/users" }]}
      />
      <UserForm roles={roles} defaultValues={{ name: "", nameKana: "", email: "", roleCodes: [] }} />
    </>
  );
}
