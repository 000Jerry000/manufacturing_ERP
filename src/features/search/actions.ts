"use server";

import { z } from "zod";
import { INSPECTION_STATUS, INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { invoiceStatusOf } from "@/features/invoices/queries";
import { INVOICE_STATUS, billingLabel } from "@/features/invoices/schema";
import { PRODUCTION_STATUS } from "@/features/production/schema";
import { purchaseOrderProgress } from "@/features/purchase-orders/schema";
import { PURCHASE_REQUEST_STATUS_LABELS } from "@/features/purchase-requests/schema";
import { saleTypeLabel } from "@/features/sales/columns";
import { loadFlowSetting } from "@/features/settings/service";
import { SHIPMENT_STATUS, shipmentStatusOf } from "@/features/shipments/schema";
import { STOCKTAKE_STATUS } from "@/features/stocktakes/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { ItemType } from "@/generated/prisma/enums";
import { plainText } from "@/lib/fields";
import { businessToday, formatDate, formatYen } from "@/lib/format";
import { visibleNavigation } from "@/lib/navigation";
import type { Permission } from "@/lib/permissions";
import { codeNameKanaFilter, toKatakana } from "@/lib/search-text";
import { authorizedAction } from "@/server/authorized";
import { db } from "@/server/db";

export type SearchResult = { id: string; title: string; description: string; href: string };
export type SearchGroup = { label: string; results: SearchResult[] };

type SearchSource = {
  label: string;
  permission: Permission;
  find: (query: string) => Promise<SearchResult[]>;
};

const take = 6;

type CodedRow = { id: string; code: string; name: string };

const toResults = (path: string, rows: CodedRow[]): SearchResult[] =>
  rows.map((row) => ({
    id: row.id,
    title: row.name,
    description: row.code,
    href: `${path}/${row.id}`,
  }));

async function findItems(type: ItemType, query: string, extra: Prisma.ItemWhereInput) {
  return db.item.findMany({
    where: {
      type,
      OR: [
        { code: { contains: query.normalize("NFKC"), mode: "insensitive" } },
        { name: { contains: query, mode: "insensitive" } },
        extra,
      ],
    },
    orderBy: [{ isActive: "desc" }, { code: "asc" }],
    take,
  });
}

const numberAndCustomer = (query: string) => [
  { number: { contains: query.normalize("NFKC"), mode: "insensitive" as const } },
  { customer: { name: { contains: query, mode: "insensitive" as const } } },
];

/** 見積と受注は、件名でも探せるようにする */
const documentFilter = (query: string) => [
  ...numberAndCustomer(query),
  { subject: { contains: query, mode: "insensitive" as const } },
];

const toDocumentResults = (
  path: string,
  rows: { id: string; number: string; subject: string; customer: { name: string } }[],
): SearchResult[] =>
  rows.map((row) => ({
    id: row.id,
    title: `${row.number} ${row.subject}`,
    description: row.customer.name,
    href: `${path}/${row.id}`,
  }));

/** モジュールを追加したら、ここに検索対象を追記する */
const SOURCES: SearchSource[] = [
  {
    label: "見積",
    permission: "quotations.view",
    find: async (query) =>
      toDocumentResults(
        "/quotations",
        await db.quotation.findMany({
          where: { OR: documentFilter(query) },
          orderBy: { number: "desc" },
          take,
          include: { customer: true },
        }),
      ),
  },
  {
    label: "受注",
    permission: "salesOrders.view",
    find: async (query) =>
      toDocumentResults(
        "/sales-orders",
        await db.salesOrder.findMany({
          where: {
            OR: [
              ...documentFilter(query),
              { customerOrderNumber: { contains: query.normalize("NFKC"), mode: "insensitive" } },
            ],
          },
          orderBy: { number: "desc" },
          take,
          include: { customer: true },
        }),
      ),
  },
  {
    label: "指示書",
    permission: "productionOrders.view",
    find: async (query) => {
      const rows = await db.productionOrder.findMany({
        where: {
          OR: [
            { number: { contains: query.normalize("NFKC"), mode: "insensitive" } },
            { item: { name: { contains: query, mode: "insensitive" } } },
          ],
        },
        orderBy: { number: "desc" },
        take,
        include: { item: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.item.name}`,
        description: PRODUCTION_STATUS[row.status].label,
        href: `/production-orders/${row.id}`,
      }));
    },
  },
  {
    label: "購買依頼",
    permission: "purchaseRequests.view",
    find: async (query) => {
      const rows = await db.purchaseRequest.findMany({
        where: {
          OR: [
            { number: { contains: query.normalize("NFKC"), mode: "insensitive" } },
            { purpose: { contains: query, mode: "insensitive" } },
            { lines: { some: { name: { contains: query, mode: "insensitive" } } } },
          ],
        },
        orderBy: { number: "desc" },
        take,
        include: { department: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: [row.number, row.purpose].filter(Boolean).join(" "),
        description: [row.department?.name, PURCHASE_REQUEST_STATUS_LABELS[row.status]].filter(Boolean).join(" / "),
        href: `/purchase-requests/${row.id}`,
      }));
    },
  },
  {
    label: "発注",
    permission: "purchaseOrders.view",
    find: async (query) => {
      const rows = await db.purchaseOrder.findMany({
        where: {
          OR: [
            { number: { contains: query.normalize("NFKC"), mode: "insensitive" } },
            { supplier: { name: { contains: query, mode: "insensitive" } } },
          ],
        },
        orderBy: { number: "desc" },
        take,
        include: { supplier: true, lines: { select: { receivedQuantity: true } } },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.supplier.name}`,
        description: purchaseOrderProgress(row).label,
        href: `/purchase-orders/${row.id}`,
      }));
    },
  },
  {
    label: "検査",
    permission: "inspections.view",
    find: async (query) => {
      const rows = await db.inspection.findMany({
        where: {
          OR: [
            { number: { contains: query.normalize("NFKC"), mode: "insensitive" } },
            { item: { name: { contains: query, mode: "insensitive" } } },
          ],
        },
        orderBy: { number: "desc" },
        take,
        include: { item: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.item.name}`,
        description: `${INSPECTION_TYPE_LABELS[row.type]} / ${INSPECTION_STATUS[row.status].label}`,
        href: `/inspections/${row.id}`,
      }));
    },
  },
  {
    label: "出荷",
    permission: "shipments.view",
    find: async (query) => {
      const rows = await db.shipment.findMany({
        where: {
          OR: [
            ...numberAndCustomer(query),
            { trackingNumber: { contains: query.normalize("NFKC"), mode: "insensitive" } },
          ],
        },
        orderBy: { number: "desc" },
        take,
        include: { customer: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.customer.name}`,
        description: `${formatDate(row.shippedOn)} / ${SHIPMENT_STATUS[shipmentStatusOf(row)].label}`,
        href: `/shipments/${row.id}`,
      }));
    },
  },
  {
    label: "売上",
    permission: "sales.view",
    find: async (query) => {
      const rows = await db.sale.findMany({
        where: { OR: numberAndCustomer(query) },
        orderBy: { number: "desc" },
        take,
        include: { customer: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.customer.name}`,
        description: `${formatDate(row.salesDate)} / ${saleTypeLabel(row)} ${formatYen(row.amount)}`,
        href: `/sales/${row.id}`,
      }));
    },
  },
  {
    label: "請求",
    permission: "invoices.view",
    find: async (query) => {
      const rows = await db.invoice.findMany({
        where: { OR: numberAndCustomer(query) },
        orderBy: { number: "desc" },
        take,
        include: { customer: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.customer.name}`,
        description: `${billingLabel(row)} / ${INVOICE_STATUS[invoiceStatusOf(row, businessToday())].label}`,
        href: `/invoices/${row.id}`,
      }));
    },
  },
  {
    label: "入金",
    permission: "payments.view",
    find: async (query) => {
      const rows = await db.payment.findMany({
        where: { OR: [...numberAndCustomer(query), { payerName: { contains: query, mode: "insensitive" } }] },
        orderBy: { number: "desc" },
        take,
        include: { customer: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.customer.name}`,
        description: `${formatDate(row.receivedOn)} / ${formatYen(row.amount)}`,
        href: `/payments/${row.id}`,
      }));
    },
  },
  {
    label: "製品のロット",
    permission: "inventory.view",
    find: async (query) => {
      const rows = await db.lot.findMany({
        where: { number: { contains: query.normalize("NFKC"), mode: "insensitive" } },
        orderBy: { number: "desc" },
        take,
        include: { item: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.item.name}`,
        description: `製造日 ${formatDate(row.producedOn)}`,
        href: `/inventory/lots/${row.id}`,
      }));
    },
  },
  {
    label: "棚卸",
    permission: "stocktakes.view",
    find: async (query) => {
      const rows = await db.stocktake.findMany({
        where: {
          OR: [
            { number: { contains: query.normalize("NFKC"), mode: "insensitive" } },
            { warehouse: { name: { contains: query, mode: "insensitive" } } },
          ],
        },
        orderBy: { number: "desc" },
        take,
        include: { warehouse: true },
      });
      return rows.map((row) => ({
        id: row.id,
        title: `${row.number} ${row.warehouse.name}`,
        description: `${formatDate(row.countDate)} / ${STOCKTAKE_STATUS[row.status].label}`,
        href: `/stocktakes/${row.id}`,
      }));
    },
  },
  {
    label: "得意先",
    permission: "customers.view",
    find: async (query) =>
      toResults(
        "/customers",
        await db.customer.findMany({
          where: { OR: codeNameKanaFilter(query) },
          orderBy: [{ isActive: "desc" }, { code: "asc" }],
          take,
        }),
      ),
  },
  {
    label: "仕入先",
    permission: "suppliers.view",
    find: async (query) =>
      toResults(
        "/suppliers",
        await db.supplier.findMany({
          where: { OR: codeNameKanaFilter(query) },
          orderBy: [{ isActive: "desc" }, { code: "asc" }],
          take,
        }),
      ),
  },
  {
    label: "製品",
    permission: "products.view",
    find: async (query) =>
      toResults(
        "/products",
        await findItems("PRODUCT", query, {
          product: { drawingNumber: { contains: query.normalize("NFKC"), mode: "insensitive" } },
        }),
      ),
  },
  {
    label: "材料",
    permission: "materials.view",
    find: async (query) =>
      toResults(
        "/materials",
        await findItems("MATERIAL", query, {
          material: { grade: { contains: query.normalize("NFKC"), mode: "insensitive" } },
        }),
      ),
  },
  {
    label: "社員",
    permission: "employees.view",
    find: async (query) =>
      toResults(
        "/employees",
        await db.employee.findMany({
          where: { OR: codeNameKanaFilter(query) },
          orderBy: { code: "asc" },
          take,
        }),
      ),
  },
  {
    label: "利用者",
    permission: "users.view",
    find: async (query) => {
      const users = await db.user.findMany({
        where: {
          OR: [
            { name: { contains: query, mode: "insensitive" } },
            { nameKana: { contains: toKatakana(query) } },
            { email: { contains: query, mode: "insensitive" } },
          ],
        },
        orderBy: { nameKana: "asc" },
        take,
        select: { id: true, name: true, email: true },
      });
      return users.map((user) => ({
        id: user.id,
        title: user.name,
        description: user.email,
        href: `/users/${user.id}`,
      }));
    },
  },
];

/** 画面上部の横断検索。権限のあるデータだけを検索対象にする */
export const searchAction = authorizedAction({
  permission: null,
  schema: z.object({ query: plainText.min(1).max(50) }),
  handler: async ({ actor }, { query }): Promise<SearchGroup[]> => {
    const { usesFlowMenu } = await loadFlowSetting(db);
    const screens = visibleNavigation(actor.permissions, usesFlowMenu)
      .flatMap((group) => group.items.map((item) => ({ ...item, group: group.label })))
      .filter((item) => `${item.group} ${item.label}`.includes(query))
      .slice(0, take)
      .map((item) => ({
        id: item.href,
        title: item.label,
        description: item.group,
        href: item.href,
      }));
    const found = await Promise.all(
      SOURCES.filter((source) => actor.permissions.has(source.permission)).map(async (source) => ({
        label: source.label,
        results: await source.find(query),
      })),
    );
    return [{ label: "画面", results: screens }, ...found].filter((group) => group.results.length > 0);
  },
});
