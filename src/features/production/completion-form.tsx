"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { type Control, useForm } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm } from "@/components/common/form-controls";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { EmptyRow } from "@/components/common/list-controls";
import { Quantity } from "@/components/common/quantity";
import { TableHead } from "@/components/ui/table";
import { completeProductionAction } from "@/features/inspections/actions";
import { MaterialCells, type MaterialLines, type MovableMaterial } from "@/features/production/material-form";
import { type CompletionFormValues, completionSchema } from "@/features/production/material-schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type CompletionFormProps = {
  orderId: string;
  defaultValues: CompletionFormValues;
  materials: MovableMaterial[];
};

/** 完成までに使った部材を確かめて、指示書を完成にする */
export function CompletionForm({ orderId, defaultValues, materials }: CompletionFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({ resolver: zodResolver(completionSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const back = `/production-orders/${orderId}`;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(completeProductionAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("指示書を完成にしました");
    router.push(back);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel="完成を登録"
      cancelHref={back}
      className="mt-4 max-w-none"
    >
      <section className="border-b">
        <h2 className="px-6 pt-6 font-bold">完成で消費する部材</h2>
        <p className="mt-1 mb-4 px-6 text-sm text-muted-foreground">
          まだ出庫していない部材を、完成と同時に在庫から引きます。実際に使った数が必要数と違うときは、数を直してください。出庫が済んだ部材は空欄のままにします。
        </p>
        <FormTable>
          <FormHead>
            <TableHead className="min-w-36 sm:min-w-56">部材</TableHead>
            <TableHead className="text-right">必要数</TableHead>
            <TableHead className="text-right">出庫済</TableHead>
            <TableHead className="min-w-52">出庫元の倉庫</TableHead>
            <TableHead className="w-44 min-w-44">完成で消費する数</TableHead>
          </FormHead>
          <FormBody>
            {materials.length === 0 && (
              <EmptyRow colSpan={5}>在庫から引く部材はありません。</EmptyRow>
            )}
            {materials.map((material, index) => (
              <FormRow key={material.id}>
                <FormCell span="main" className="pt-3.5 whitespace-normal">
                  <span className="mr-2 tabular-nums">{material.code}</span>
                  {material.name}
                </FormCell>
                <FormCell label="必要数" className="pt-3.5 text-right">
                  <Quantity value={material.required} unit={material.unit} />
                </FormCell>
                <FormCell label="出庫済" className="pt-3.5 text-right">
                  <Quantity value={material.issued} unit={material.unit} />
                </FormCell>
                <MaterialCells
                  control={control as unknown as Control<MaterialLines>}
                  index={index}
                  material={material}
                  quantityLabel="消費数"
                  warehouseHead="出庫元の倉庫"
                  quantityHead="完成で消費する数"
                />
              </FormRow>
            ))}
          </FormBody>
        </FormTable>
      </section>
    </EntityForm>
  );
}
