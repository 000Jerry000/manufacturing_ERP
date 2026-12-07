import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { listActiveProcesses } from "@/features/processes/queries";
import { getProduct } from "@/features/products/queries";
import { RoutingForm } from "@/features/products/routing-form";
import { listRoutingSteps } from "@/features/products/routing-service";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "工程の編集" };

export default async function EditRoutingPage({ params }: PageProps<"/products/[id]/routing">) {
  await requirePermission("products.edit");
  const { item } = await findByRouteId(params, getProduct);
  const [steps, active] = await Promise.all([listRoutingSteps(db, item.id), listActiveProcesses()]);
  // 使用停止になった工程も、登録済みなら表示を残す
  const processes = [
    ...active,
    ...steps.map((step) => step.process).filter((process) => !active.some((row) => row.id === process.id)),
  ];
  return (
    <>
      <PageHeader
        title="工程の編集"
        description={`${item.code} ${item.name} を作る工程を、作業する順に登録します。変更は、次に作る生産計画から反映されます。`}
        trail={[
          { label: "マスタ管理" },
          { label: "製品", href: "/products" },
          { label: item.name, href: `/products/${item.id}` },
        ]}
      />
      <RoutingForm
        product={{ id: item.id, version: item.version, unit: item.unit }}
        processes={processes.map(({ id, name, isOutsourced }) => ({ id, name, isOutsourced }))}
        defaultValues={{
          steps: steps.map((step) => ({
            processId: step.processId,
            setupMinutes: step.setupMinutes.toString(),
            runMinutes: step.runMinutes.toString(),
            outsourceUnitPrice: step.outsourceUnitPrice.toString(),
            outsourceDays: String(step.outsourceDays),
            notes: step.notes,
          })),
        }}
      />
    </>
  );
}
