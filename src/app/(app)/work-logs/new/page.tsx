import type { Metadata } from "next";
import { z } from "zod";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { listDefectOptions } from "@/features/categories/queries";
import { getOperationOption, getOwnEmployee, nextStartTime } from "@/features/work-logs/queries";
import { WorkLogForm } from "@/features/work-logs/work-log-form";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "作業実績の入力" };

export default async function NewWorkLogPage({ searchParams }: PageProps<"/work-logs/new">) {
  const user = await requirePermission("workLogs.edit");
  const query = await searchParams;
  const operationId = z.uuid().safeParse(query.operation);
  const operation = operationId.success ? await getOperationOption(operationId.data) : null;
  const canChooseEmployee = user.permissions.has("processes.edit");
  // ほかの社員の分も入力できる人には、工程の担当者を初めから選んでおく
  const employee = (canChooseEmployee && operation?.assignee) || (await getOwnEmployee(user.id));
  const orderId = z.uuid().safeParse(query.from);
  const returnTo =
    query.from === "processes" ? "/processes" : orderId.success ? `/production-orders/${orderId.data}` : "/work-logs";

  return (
    <>
      <PageHeader
        title="作業実績の入力"
        description="終わった作業を、あとから入力します。作業の開始と終了を画面で記録する場合は、工程管理の「開始」を使います。"
        trail={[{ label: "作業実績", href: "/work-logs" }]}
      />
      {!employee && !canChooseEmployee ? (
        <Notice tone="warning">
          ログイン中の利用者に社員がひも付いていないため、作業を記録できません。システム管理者に設定を依頼してください。
        </Notice>
      ) : (
        <WorkLogForm
          operation={operation}
          employee={employee}
          canChooseEmployee={canChooseEmployee}
          defects={await listDefectOptions()}
          returnTo={returnTo}
          defaultValues={{
            operationId: operation?.id ?? "",
            employeeId: employee?.id ?? "",
            workDate: businessToday(),
            workType: "RUN",
            startTime: await nextStartTime(employee?.id),
            endTime: "",
            breakMinutes: "0",
            goodQuantity: "",
            defectQuantity: "",
            defectCategoryId: NOT_SELECTED,
            complete: "NO",
            notes: "",
          }}
        />
      )}
    </>
  );
}
