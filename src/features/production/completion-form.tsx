"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { type Control, useForm } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm } from "@/components/common/form-controls";
import { Quantity } from "@/components/common/quantity";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { completeProductionAction } from "@/features/inspections/actions";
import { MaterialCells, type MaterialLines, type MovableMaterial } from "@/features/production/material-form";
import { type CompletionFormValues, completionSchema } from "@/features/production/material-schema";
import { applyActionErrors } from "@/lib/form-errors";

type CompletionFormProps = {
  orderId: string;
  defaultValues: CompletionFormValues;
  materials: MovableMaterial[];
};

/** 完成までに使った部材を確かめて、製造指示を完成にする */
export function CompletionForm({ orderId, defaultValues, materials }: CompletionFormProps) {
  const router = useRouter();
  const form = useForm({ resolver: zodResolver(completionSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const back = `/production-orders/${orderId}`;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await completeProductionAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("製造指示を完成にしました");
    router.push(back);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={formState.isSubmitting}
      submitLabel="完成を登録"
      cancelHref={back}
      className="mt-5 max-w-none"
    >
      <section className="border-b">
        <h2 className="px-6 pt-6 font-bold">完成で消費する部材</h2>
        <p className="mt-1 mb-4 px-6 text-sm text-muted-foreground">
          まだ出庫していない部材を、完成と同時に在庫から引きます。実際に使った数が必要数と違うときは、数を直してください。出庫が済んだ部材は空欄のままにします。
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-36 sm:min-w-56">部材</TableHead>
              <TableHead className="text-right">必要数</TableHead>
              <TableHead className="text-right">出庫済</TableHead>
              <TableHead className="min-w-52">出庫元の倉庫</TableHead>
              <TableHead className="w-44 min-w-44">完成で消費する数</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {materials.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  使う部材はありません。
                </TableCell>
              </TableRow>
            )}
            {materials.map((material, index) => (
              <TableRow key={material.id} className="hover:bg-transparent">
                <TableCell className="pt-3.5 align-top whitespace-normal">
                  <span className="mr-2 tabular-nums">{material.code}</span>
                  {material.name}
                </TableCell>
                <TableCell className="pt-3.5 text-right align-top">
                  <Quantity value={material.required} unit={material.unit} />
                </TableCell>
                <TableCell className="pt-3.5 text-right align-top">
                  <Quantity value={material.issued} unit={material.unit} />
                </TableCell>
                <MaterialCells
                  control={control as unknown as Control<MaterialLines>}
                  index={index}
                  material={material}
                  quantityLabel="消費数"
                />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </EntityForm>
  );
}
