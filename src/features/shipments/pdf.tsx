import "server-only";
import { Document } from "@react-pdf/renderer";
import type { CompanySettingInput } from "@/features/settings/schema";
import type { ShipmentDetail } from "@/features/shipments/queries";
import { formatDecimal } from "@/lib/format";
import { discountTotal, salesAmount, summarizeTax, taxRateLabel } from "@/lib/money";
import { BusinessPage, type PdfColumn, salesPriceColumns, yen } from "@/server/pdf/business-document";

type ShipmentPdfProps = {
  shipment: ShipmentDetail;
  company: CompanySettingInput;
  /** 単価と金額を載せる */
  withAmount: boolean;
};

/** 納品書と、押印して返送してもらう受領書 */
export function ShipmentPdf({ shipment, company, withAmount }: ShipmentPdfProps) {
  const { customer, salesOrder } = shipment;
  const rows = shipment.lines.map((line) => ({
    ...line.salesOrderLine,
    lineNumber: line.lineNumber,
    quantity: line.quantity,
    amount: salesAmount(line.quantity, line.salesOrderLine),
  }));
  type Row = (typeof rows)[number];
  const priceColumns: PdfColumn<Row>[] = [
    ...salesPriceColumns(rows),
    { label: "税率", flex: 0.8, align: "right", value: (line) => taxRateLabel(line.taxRate) },
    { label: "金額", flex: 1.3, align: "right", value: (line) => yen(line.amount) },
  ];
  const common = {
    number: shipment.number,
    date: shipment.shippedOn,
    to: {
      name: customer.name,
      postalCode: customer.postalCode,
      address: customer.address,
      department: customer.contactDepartment,
      contactName: customer.contactName,
    },
    company,
    staffName: salesOrder.salesRep?.name,
    details: [
      ["件名", salesOrder.subject],
      ["貴注文番号", salesOrder.customerOrderNumber],
      ["納入先", shipment.deliveryPlace],
      ["運送会社", [shipment.carrier, shipment.trackingNumber].filter(Boolean).join(" ")],
    ] as const,
    rows,
    notes: shipment.notes,
    watermark: shipment.cancelledAt ? "取消" : undefined,
  };
  const columns: PdfColumn<Row>[] = [
    { label: "No.", flex: 0.4, align: "right", value: (line) => String(line.lineNumber) },
    { label: "品名", flex: 2.8, value: (line) => line.name },
    { label: "図番・仕様", flex: 1.8, value: (line) => line.specification },
    { label: "数量", flex: 1, align: "right", value: (line) => `${formatDecimal(line.quantity)} ${line.unit}` },
  ];
  return (
    <Document title={`納品書 ${shipment.number}`} author={company.name} language="ja">
      <BusinessPage
        {...common}
        title="納品書"
        greeting="下記のとおり、納品いたします。"
        columns={withAmount ? [...columns, ...priceColumns] : columns}
        // 消費税は請求書でまとめて計算するため、参考の金額として載せる
        tax={withAmount ? summarizeTax(rows, customer.taxRounding) : undefined}
        discount={discountTotal(rows)}
        signatures={shipment.recognition === "ACCEPTANCE" ? ["検収日", "検収番号", "検収印"] : undefined}
      />
      <BusinessPage
        {...common}
        title="受領書"
        greeting="下記の品を受領しました。お手数ですが、押印のうえご返送ください。"
        columns={columns}
        signatures={["受領日", "受領印"]}
      />
    </Document>
  );
}
