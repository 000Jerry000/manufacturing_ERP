import { Network } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActiveBadge } from "@/components/common/active-badge";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { Button } from "@/components/ui/button";
import { listDepartments } from "@/features/departments/service";
import { listEmployees } from "@/features/employees/queries";
import { EMPLOYMENT_TYPE_LABELS, employeeListSchema } from "@/features/employees/schema";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "社員" };

export default async function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  const { permissions } = await requirePermission("employees.view");
  const params = employeeListSchema.parse(await searchParams);
  const [{ total, rows }, departments] = await Promise.all([listEmployees(params), listDepartments()]);
  const canEdit = permissions.has("employees.edit");

  return (
    <DataList
      title="社員"
      description="社員の所属と在籍状況を管理します。作業実績と勤怠の記録にも使います。"
      trail={[{ label: "人事・勤怠" }]}
      path="/employees"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      create={canEdit && { href: "/employees/new", label: "社員を登録" }}
      actions={
        canEdit && (
          <Button variant="outline" asChild>
            <Link href="/employees/departments">
              <Network />
              部署の設定
            </Link>
          </Button>
        )
      }
      empty="条件に一致する社員はいません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "社員番号・氏名・フリガナ・役職" },
        {
          type: "select",
          name: "department",
          label: "部署",
          options: [
            { value: "ALL", label: "すべて" },
            ...departments.map(({ id, name }) => ({ value: id, label: name })),
          ],
        },
        {
          type: "select",
          name: "status",
          label: "在籍状況",
          options: [
            { value: "active", label: "在籍中" },
            { value: "retired", label: "退職" },
            { value: "all", label: "すべて" },
          ],
        },
      ]}
      columns={[
        { label: "社員番号", sortKey: "code", value: (row) => row.code },
        {
          label: "氏名",
          sortKey: "nameKana",
          value: (row) => (
            <>
              <PrimaryLink href={`/employees/${row.id}`}>{row.name}</PrimaryLink>
              <span className="ml-2 text-xs text-muted-foreground">{row.nameKana}</span>
            </>
          ),
        },
        { label: "部署", value: (row) => row.department.name },
        { label: "役職", value: (row) => row.position || "–" },
        { label: "雇用形態", value: (row) => EMPLOYMENT_TYPE_LABELS[row.employmentType] },
        { label: "入社日", sortKey: "hireDate", value: (row) => formatDate(row.hireDate) },
        {
          label: "在籍状況",
          value: (row) => (
            <ActiveBadge isActive={!row.retirementDate} activeLabel="在籍中" inactiveLabel="退職" />
          ),
        },
      ]}
    />
  );
}
