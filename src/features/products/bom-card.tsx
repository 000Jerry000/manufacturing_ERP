import { ListTree, Pencil } from "lucide-react";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { requiredQuantity, standardMaterialCost } from "@/features/products/bom";
import type { BomLineRow } from "@/features/products/queries";
import { formatYen } from "@/lib/format";

type BomCardProps = {
  productId: string;
  productUnit: string;
  lines: BomLineRow[];
  canEdit: boolean;
  canViewMaterials: boolean;
  showCost: boolean;
};

/** 製品の部品構成。原価を見られる人には標準部材費も表示する */
export function BomCard({ productId, productUnit, lines, canEdit, canViewMaterials, showCost }: BomCardProps) {
  return (
    <TableCard
      title={`部品構成(製品1${productUnit}あたり)`}
      aside={
        <>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/boms/${productId}`}>
              <ListTree />
              版と構成の木
            </Link>
          </Button>
          {canEdit && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/products/${productId}/bom`}>
                <Pencil />
                構成を編集
              </Link>
            </Button>
          )}
        </>
      }
      rows={lines}
      rowKey={(line) => line.id}
      empty="部品構成が登録されていません。"
      columns={[
        { label: "コード", value: ({ component }) => component.code },
        {
          label: "部材",
          value: ({ component, notes }) => {
            const isMaterial = component.type === "MATERIAL";
            return (
              <>
                <RelatedLink
                  href={`/${isMaterial ? "materials" : "products"}/${component.id}`}
                  allowed={!isMaterial || canViewMaterials}
                >
                  {component.name}
                </RelatedLink>
                <span className="ml-2 inline-flex gap-1">
                  {!isMaterial && <StatusBadge tone="info">製品・半製品</StatusBadge>}
                  {!component.isActive && <StatusBadge tone="warning">使用停止</StatusBadge>}
                </span>
                {notes && <span className="block text-xs text-muted-foreground">{notes}</span>}
              </>
            );
          },
        },
        {
          label: "数量",
          align: "right",
          value: (line) => <Quantity value={line.quantity} unit={line.component.unit} />,
        },
        { label: "ロス率", align: "right", value: (line) => `${line.lossRate.toString()}%` },
        {
          label: "必要数",
          align: "right",
          value: (line) => (
            <Quantity value={requiredQuantity(line).toDecimalPlaces(4)} unit={line.component.unit} />
          ),
        },
        showCost && { label: "標準単価", align: "right", value: (line) => formatYen(line.component.standardCost) },
        showCost && { label: "部材費", align: "right", value: (line) => formatYen(standardMaterialCost([line])) },
      ]}
      totals={showCost && [{ label: "標準部材費の合計", value: formatYen(standardMaterialCost(lines)), isStrong: true }]}
    />
  );
}
