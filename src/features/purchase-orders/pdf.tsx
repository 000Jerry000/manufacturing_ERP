import "server-only";
import type { PurchaseOrderDetail } from "@/features/purchase-orders/queries";
import { PURCHASE_ORDER_DOCUMENTS, PURCHASE_TAX_ROUNDING } from "@/features/purchase-orders/schema";
import type { CompanySettingInput } from "@/features/settings/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { summarizeTax, taxRateLabel } from "@/lib/money";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { BusinessDocument, type PdfColumn, yen } from "@/server/pdf/business-document";

type Line = PurchaseOrderDetail["lines"][number];

const quantity: PdfColumn<Line> = {
  label: "数量",
  flex: 1,
  align: "right",
  value: (line) => `${formatDecimal(line.quantity)} ${line.unit}`,
};

/** 材料や部品の注文書。何を、どの材質と寸法で、いくらで買うかを示す */
const MATERIAL_COLUMNS: PdfColumn<Line>[] = [
  { label: "No.", flex: 0.4, align: "right", value: (line) => String(line.lineNumber) },
  { label: "品名", flex: 2.6, value: (line) => line.name },
  { label: "材質・寸法", flex: 1.7, value: (line) => line.specification },
  { label: "納期", flex: 1.2, value: (line) => formatDate(line.dueDate) },
  quantity,
  { label: "単価", flex: 1.1, align: "right", value: (line) => formatDecimal(line.unitPrice) },
  { label: "税率", flex: 0.8, align: "right", value: (line) => taxRateLabel(line.taxRate) },
  { label: "金額", flex: 1.3, align: "right", value: (line) => yen(line.amount) },
];

/** 協力会社への加工依頼書。どの図面の品物に、どの加工をするかを示す */
const SUBCONTRACT_COLUMNS: PdfColumn<Line>[] = [
  { label: "指示書番号", flex: 1.5, value: ({ operation }) => operation?.productionOrder.number ?? "" },
  {
    label: "図番",
    flex: 1.4,
    value: ({ operation, specification }) => operation?.productionOrder.item.product?.drawingNumber || specification,
  },
  { label: "品名", flex: 2.2, value: ({ operation, name }) => operation?.productionOrder.item.name ?? name },
  { label: "加工内容", flex: 1.3, value: ({ operation, name }) => operation?.process.name ?? name },
  quantity,
  { label: "加工単価", flex: 1.1, align: "right", value: (line) => formatDecimal(line.unitPrice) },
  { label: "金額", flex: 1.2, align: "right", value: (line) => yen(line.amount) },
  { label: "納期", flex: 1.3, value: (line) => formatDate(line.dueDate) },
];

type PurchaseOrderPdfProps = {
  order: PurchaseOrderDetail;
  company: CompanySettingInput;
  requiresApproval?: boolean;
};

export function PurchaseOrderPdf({ order, company, requiresApproval = true }: PurchaseOrderPdfProps) {
  const { supplier } = order;
  const isSubcontract = order.type === "SUBCONTRACT";
  const isOrdered = order.status === "ORDERED" || order.status === "COMPLETED";
  return (
    <BusinessDocument
      title={PURCHASE_ORDER_DOCUMENTS[order.type]}
      number={order.number}
      date={order.orderDate}
      to={{
        name: supplier.name,
        postalCode: supplier.postalCode,
        address: supplier.address,
        contactName: supplier.contactName,
      }}
      company={company}
      staffName={order.createdBy?.name}
      greeting={isSubcontract ? "下記のとおり、加工を依頼いたします。" : "下記のとおり、注文いたします。"}
      total={{ label: isSubcontract ? "加工金額" : "注文金額", value: order.totalAmount }}
      details={[
        ...(order.productionOrder ? ([["指示書番号", order.productionOrder.number]] as const) : []),
        ...(order.deliveryPlace ? ([["納入場所", order.deliveryPlace]] as const) : []),
        ["支払条件", formatPaymentTerms(supplier)],
      ]}
      columns={isSubcontract ? SUBCONTRACT_COLUMNS : MATERIAL_COLUMNS}
      rows={order.lines}
      tax={summarizeTax(order.lines, PURCHASE_TAX_ROUNDING)}
      sections={
        isSubcontract
          ? [
              ["支給品", order.suppliedItems || "なし"],
              ["加工の指示", order.workInstructions || "図面のとおり"],
            ]
          : undefined
      }
      notes={order.notes}
      watermark={
        isOrdered ? undefined : order.status === "CANCELLED" ? "取消" : requiresApproval ? "未承認" : "作成中"
      }
    />
  );
}
