import { z } from "zod";
import { LEDGER_COLUMNS } from "@/features/invoices/columns";
import { getReceivableLedger } from "@/features/invoices/queries";
import { ledgerSchema } from "@/features/invoices/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { db } from "@/server/db";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("invoices.view", async (context, request, params) => {
  const id = z.uuid().safeParse(params.id);
  const customer = id.success ? await db.customer.findUnique({ where: { id: id.data } }) : null;
  if (!customer) return new Response("得意先が見つかりません", { status: 404 });
  const { rows } = await getReceivableLedger(customer.id, ledgerSchema.parse(searchParamsOf(request)));
  return exportTable(context, request, {
    entityType: "invoice",
    title: `売掛金元帳_${customer.name}`,
    columns: LEDGER_COLUMNS,
    rows,
  });
});
