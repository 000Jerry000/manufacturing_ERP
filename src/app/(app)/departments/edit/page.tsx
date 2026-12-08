import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { DepartmentsForm } from "@/features/departments/departments-form";
import { listDepartments } from "@/features/departments/service";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "部署の設定" };

export default async function DepartmentsPage() {
  await requirePermission("employees.edit");
  return (
    <>
      <PageHeader
        title="部署の設定"
        description="ここでの並び順が、選択肢の表示順になります。社員がいる部署は削除できません。"
        trail={[{ label: "人事・勤怠" }, { label: "部署", href: "/departments" }]}
      />
      <DepartmentsForm departments={await listDepartments()} />
    </>
  );
}
