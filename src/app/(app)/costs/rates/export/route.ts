import { POLICY_COLUMNS } from "@/features/cost-rates/columns";
import { listCostPolicies } from "@/features/cost-rates/queries";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

/** 原価計算の基準の履歴。時間単価は「単価の履歴」から出力する */
export const GET = authorizedRoute("costs.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "costRate",
    title: "原価計算の基準",
    columns: POLICY_COLUMNS,
    rows: (await listCostPolicies()).rows,
  }),
);
