import { CopyPlus, Trash2 } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import type { BomVersionRow } from "@/features/boms/queries";
import { BOM_VERSION_STATUS } from "@/features/boms/schema";
import { removeBomVersionAction } from "@/features/products/actions";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

type VersionTableProps = {
  productId: string;
  versions: BomVersionRow[];
  /** 下に表示している版 */
  shownId: string | null;
  canEdit: boolean;
};

const slash = (isoDate: string) => isoDate.replaceAll("-", "/");

export function VersionTable({ productId, versions, shownId, canEdit }: VersionTableProps) {
  return (
    <TableCard
      title="版と適用する期間"
      rows={versions}
      rowKey={(row) => row.id}
      empty="部品構成が登録されていません。「構成を登録」から登録してください。"
      rowClassName={(row) => (row.id === shownId ? "bg-accent hover:bg-accent" : undefined)}
      columns={[
        {
          label: "版",
          value: (row) => (
            <Link
              href={`/boms/${productId}?version=${row.revision}`}
              aria-current={row.id === shownId || undefined}
              className={cn("text-link hover:underline", row.id === shownId && "font-bold")}
            >
              第{row.revision}版
            </Link>
          ),
        },
        {
          label: "適用する期間",
          value: (row) =>
            row.status === "UNUSED" ? "–" : `${slash(row.from)} 〜 ${row.to ? slash(row.to) : ""}`,
        },
        {
          label: "状態",
          value: (row) => (
            <StatusBadge tone={BOM_VERSION_STATUS[row.status].tone}>{BOM_VERSION_STATUS[row.status].label}</StatusBadge>
          ),
        },
        { label: "部材", align: "right", value: (row) => `${row._count.lines}点` },
        { label: "使った製造", align: "right", value: (row) => `${row._count.productionOrders}件` },
        { label: "変更の理由", className: "max-w-64 truncate", value: (row) => row.notes || "–" },
        {
          label: "登録",
          value: (row) => (
            <>
              {row.createdBy?.name ?? "システム"}
              <span className="block text-xs text-muted-foreground">{formatDateTime(row.createdAt)}</span>
            </>
          ),
        },
        canEdit && {
          label: "操作",
          align: "action",
          value: (row) => (
            <span className="inline-flex gap-1.5">
              <Button variant="outline" size="sm" asChild>
                <Link href={`/products/${productId}/bom?version=${row.revision}`}>
                  <CopyPlus />
                  この版をもとに変更
                </Link>
              </Button>
              {row.status === "FUTURE" && row._count.productionOrders === 0 && (
                <ActionButton
                  action={removeBomVersionAction}
                  input={{ id: row.id }}
                  size="sm"
                  variant="ghost"
                  success={`第${row.revision}版を取り消しました`}
                  redirectTo={`/boms/${productId}`}
                  dialog={{
                    title: `第${row.revision}版を取り消しますか?`,
                    description: `${slash(row.from)}からの変更を取り消し、いまの構成を使い続けます。元に戻すことはできません。`,
                    confirmLabel: "取り消す",
                    destructive: true,
                  }}
                >
                  <Trash2 />
                  取消
                </ActionButton>
              )}
            </span>
          ),
        },
      ]}
    />
  );
}
