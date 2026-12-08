import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { TableCard } from "@/components/common/data-table";
import { PrimaryLink } from "@/components/common/data-list";
import { PageHeader } from "@/components/common/page-header";
import { loadMasterOverview } from "@/features/masters/overview";
import { formatCount, formatDateTime } from "@/lib/format";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "マスタの一覧" };

export default async function MastersPage() {
  const { permissions } = await requireUser();
  const groups = await loadMasterOverview(permissions);
  if (groups.length === 0) forbidden();

  return (
    <>
      <PageHeader
        title="マスタの一覧"
        description="業務の伝票で使う基本のデータです。登録の状況を確認し、それぞれの管理画面を開きます。"
        trail={[{ label: "マスタ管理" }]}
      />
      <div className="grid gap-5">
        {groups.map(({ label, masters }) => (
          <TableCard
            key={label}
            title={label}
            rows={masters}
            rowKey={(row) => row.href}
            empty=""
            columns={[
              { label: "マスタ", className: "w-48", value: (row) => <PrimaryLink href={row.href}>{row.label}</PrimaryLink> },
              { label: "内容", className: "min-w-60 whitespace-normal", value: (row) => row.description },
              { label: "登録数", align: "right", className: "w-28", value: (row) => `${formatCount(row.total)}件` },
              {
                label: "うち停止",
                align: "right",
                className: "w-28",
                value: (row) => (row.inactive === null ? "–" : `${formatCount(row.inactive)}件`),
              },
              {
                label: "最後の変更",
                className: "w-44 tabular-nums",
                value: (row) => (row.updatedAt ? formatDateTime(row.updatedAt) : "–"),
              },
              { label: "できること", className: "w-32", value: (row) => (row.canEdit ? "参照と編集" : "参照のみ") },
            ]}
          />
        ))}
      </div>
    </>
  );
}
