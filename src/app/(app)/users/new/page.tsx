import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { getEmployee } from "@/features/employees/queries";
import { listRoleOptions } from "@/features/users/queries";
import { UserForm } from "@/features/users/user-form";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "利用者の登録" };

export default async function NewUserPage({ searchParams }: PageProps<"/users/new">) {
  await requirePermission("users.edit");
  // 社員の詳細画面から来た場合は、その社員の情報を初期値にする
  const employeeId = z.uuid().safeParse((await searchParams).employee);
  const [roles, employee] = await Promise.all([
    listRoleOptions(),
    employeeId.success ? getEmployee(employeeId.data) : null,
  ]);
  return (
    <>
      <PageHeader
        title="利用者の登録"
        description="登録すると仮パスワードが発行されます。"
        trail={[{ label: "システム管理" }, { label: "利用者", href: "/users" }]}
      />
      <UserForm
        roles={roles}
        employee={employee && { id: employee.id, code: employee.code, name: employee.name }}
        defaultValues={{
          name: employee?.name ?? "",
          nameKana: employee?.nameKana ?? "",
          email: employee?.email ?? "",
          employeeId: employee?.id ?? "",
          roleCodes: [],
        }}
      />
    </>
  );
}
