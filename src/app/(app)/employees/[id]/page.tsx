import { UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActiveBadge } from "@/components/common/active-badge";
import { DetailCard, RelatedCard, RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { EmployeeActions } from "@/features/employees/employee-actions";
import { getEmployee } from "@/features/employees/queries";
import { EMPLOYMENT_TYPE_LABELS } from "@/features/employees/schema";
import { UserStatus } from "@/features/users/user-status";
import { businessToday, formatDate, formatDateTime } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "社員の詳細" };

export default async function EmployeeDetailPage({ params }: PageProps<"/employees/[id]">) {
  const { permissions } = await requirePermission("employees.view");
  const employee = await findByRouteId(params, getEmployee);
  const { user } = employee;
  const isRetired = employee.retirementDate !== null;

  return (
    <>
      <PageHeader
        title={employee.name}
        description={employee.nameKana}
        trail={[{ label: "人事・勤怠" }, { label: "社員", href: "/employees" }]}
        actions={
          permissions.has("employees.edit") && (
            <EmployeeActions
              id={employee.id}
              name={employee.name}
              isRetired={isRetired}
              hasActiveAccount={Boolean(user?.isActive)}
              today={businessToday()}
            />
          )
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="基本情報"
          aside={<ActiveBadge isActive={!isRetired} activeLabel="在籍中" inactiveLabel="退職" />}
          items={[
            ["社員番号", employee.code],
            ["部署", employee.department.name],
            ["役職", employee.position],
            ["雇用形態", EMPLOYMENT_TYPE_LABELS[employee.employmentType]],
            [
              "いつもの勤務",
              employee.workPattern?.name ??
                (employee.employmentType === "PART_TIME" ? "決まった時間なし" : "会社の所定の勤務時間"),
            ],
            ["入社日", formatDate(employee.hireDate)],
            ...(employee.retirementDate
              ? [["退職日", formatDate(employee.retirementDate)] as const]
              : []),
            ["メールアドレス", employee.email],
            ["電話番号", employee.phone],
            ["備考", employee.notes],
            ["最終更新", formatDateTime(employee.updatedAt)],
          ]}
        />
        <div className="space-y-5">
          <DetailCard
            title="ログインアカウント"
            aside={
              user ? (
                <UserStatus {...user} />
              ) : (
                !isRetired &&
                permissions.has("users.edit") && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/users/new?employee=${employee.id}`}>
                      <UserPlus />
                      アカウントを登録
                    </Link>
                  </Button>
                )
              )
            }
            items={[
              [
                "ログインID",
                user ? (
                  <RelatedLink href={`/users/${user.id}`} allowed={permissions.has("users.view")}>
                    {user.email}
                  </RelatedLink>
                ) : (
                  "なし"
                ),
              ],
            ]}
          />
          {permissions.has("customers.view") && (
            <RelatedCard
              title={`営業担当の得意先(${employee.customers.length}件)`}
              emptyText="担当している得意先はありません。"
              rows={employee.customers.map((customer) => ({
                id: customer.id,
                href: `/customers/${customer.id}`,
                code: customer.code,
                name: customer.name,
                note: customer.isActive ? undefined : "取引停止",
              }))}
            />
          )}
        </div>
      </div>
    </>
  );
}
