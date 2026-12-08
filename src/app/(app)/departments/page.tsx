import { Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { listDepartmentUsage } from "@/features/departments/queries";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "部署" };

export default async function DepartmentsPage() {
  const { permissions } = await requirePermission("employees.view");
  const rows = await listDepartmentUsage();
  return (
    <>
      <PageHeader
        title="部署"
        description="社員の所属、製造指示の担当、購買依頼で使う部署です。選択肢には、この順に表示します。"
        trail={[{ label: "人事・勤怠" }]}
        actions={
          <>
            <ExportButtons path="/departments/export" />
            {permissions.has("employees.edit") && (
              <Button asChild>
                <Link href="/departments/edit">
                  <Pencil />
                  部署を編集
                </Link>
              </Button>
            )}
          </>
        }
      />
      <TableCard
        title={`${rows.length}件`}
        rows={rows}
        rowKey={(row) => row.id}
        empty="部署が登録されていません。"
        columns={[
          { label: "表示順", align: "right", className: "w-24", value: (row) => row.order },
          { label: "部署名", className: "font-medium", value: (row) => row.name },
          {
            label: "在籍中の社員",
            align: "right",
            value: (row) => (
              <RelatedLink href={`/employees?department=${row.id}`} allowed={row.active > 0}>
                {row.active}名
              </RelatedLink>
            ),
          },
          {
            label: "退職した社員",
            align: "right",
            value: (row) => (
              <RelatedLink href={`/employees?department=${row.id}&status=retired`} allowed={row.retired > 0}>
                {row.retired}名
              </RelatedLink>
            ),
          },
        ]}
      />
    </>
  );
}
