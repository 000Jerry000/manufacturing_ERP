import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { Quantity } from "@/components/common/quantity";
import { Button } from "@/components/ui/button";
import { actionProgress } from "@/features/defect-reports/columns";
import { DefectReportStatusBadge } from "@/features/defect-reports/defect-status";
import { listDefectReportsOf } from "@/features/defect-reports/queries";
import { formatDate } from "@/lib/format";

type DefectReportsCardProps = {
  where: Parameters<typeof listDefectReportsOf>[0];
  /** 不適合を報告できるときの、登録画面の URL */
  create?: string | null;
  className?: string;
};

/** 検査・作業実績・製造指示の画面に示す、関連する不適合。報告も登録もないときは表示しない */
export async function DefectReportsCard({ where, create, className }: DefectReportsCardProps) {
  const rows = await listDefectReportsOf(where);
  if (rows.length === 0 && !create) return null;
  return (
    <TableCard
      className={className}
      title="不適合と対策"
      aside={
        create && (
          <Button size="sm" variant={rows.length === 0 ? "default" : "outline"} asChild>
            <Link href={create}>
              <TriangleAlert />
              不適合を報告
            </Link>
          </Button>
        )
      }
      rows={rows}
      rowKey={(row) => row.id}
      empty="まだ報告していません。原因を調べて対策するときは、不適合を報告してください。"
      columns={[
        { label: "不適合番号", value: (row) => <PrimaryLink href={`/defect-reports/${row.id}`}>{row.number}</PrimaryLink> },
        { label: "発生日", value: (row) => formatDate(row.occurredOn) },
        { label: "不良の分類", value: (row) => row.defectCategory.name },
        { label: "数量", align: "right", value: (row) => <Quantity value={row.quantity} unit={row.item.unit} /> },
        { label: "内容", className: "max-w-96 truncate", value: (row) => row.description },
        { label: "確認済の対策", value: (row) => actionProgress(row) || "–" },
        { label: "状態", value: (row) => <DefectReportStatusBadge status={row.status} /> },
      ]}
    />
  );
}
