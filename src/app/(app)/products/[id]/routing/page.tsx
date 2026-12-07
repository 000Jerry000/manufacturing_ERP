import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { listActiveProcesses } from "@/features/processes/queries";
import { getProduct, listRoutingSteps } from "@/features/products/queries";
import { RoutingForm } from "@/features/products/routing-form";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "工程の編集" };

export default async function EditRoutingPage({ params }: PageProps<"/products/[id]/routing">) {
  await requirePermission("products.edit");
  const { item } = await findByRouteId(params, getProduct);
  const [steps, active] = await Promise.all([listRoutingSteps(item.id), listActiveProcesses()]);
  // 使用停止になった工程も、登録済みなら表示を残す
  const processes = [
    ...active,
    ...steps.map((step) => step.process).filter((process) => !active.some((row) => row.id === process.id)),
  ];
  return (
    <>
      <PageHeader
        title="工程の編集"
        description={`${item.code} ${item.name} を作る工程を、作業する順に登録します。`}
        trail={[
          { label: "マスタ管理" },
          { label: "工程順序", href: "/routings" },
          { label: item.name, href: `/routings/${item.id}` },
        ]}
      />
      <RoutingForm
        product={{ id: item.id, version: item.version, unit: item.unit }}
        processes={processes.map(({ id, name, isOutsourced }) => ({ id, name, isOutsourced }))}
        defaultValues={{
          notes: "",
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
