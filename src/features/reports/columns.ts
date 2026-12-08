import "server-only";
import { type Permissions, yen } from "@/features/reports/definition";
import { percentOf } from "@/features/reports/queries";
import type { Column } from "@/lib/audit";
import type { Decimal } from "@/lib/money";

type Amounts = { amount: Decimal; cost: Decimal };

/** 売上原価と粗利。原価を見られる人だけに表示する */
export const marginColumns = <Row extends Amounts>(permissions: Permissions): readonly Column<Row>[] =>
  permissions.has("costs.view")
    ? [
        ["売上原価(円)", (row) => yen(row.cost), "yen"],
        ["粗利(円)", (row) => yen(row.amount.sub(row.cost)), "yen"],
        ["粗利率(%)", (row) => percentOf(row.amount.sub(row.cost), row.amount), "number"],
      ]
    : [];
