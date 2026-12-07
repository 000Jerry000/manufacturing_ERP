"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Control, useController, useForm } from "react-hook-form";
import { toast } from "sonner";
import { CellInput } from "@/components/common/cell-input";
import { EntityForm, FormSection, LookupField, SelectField, TextareaField } from "@/components/common/form-controls";
import { CellError } from "@/components/common/lines-editor";
import { LookupSelect } from "@/components/common/lookup-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { lookupEmployeesAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { assignProductionOrderAction } from "@/features/production/actions";
import { type AssignmentFormValues, PRIORITY_LABELS, assignmentSchema } from "@/features/production/schema";
import { optionsOf, selectableOptions } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";

export type AssignableOperation = {
  id: string;
  number: string;
  process: string;
  period: string;
  isOutsourced: boolean;
  supplier: string;
  assignee: LookupOption | null;
};

type AssignmentFormProps = {
  order: { id: string; version: number };
  departments: { id: string; name: string }[];
  manager: LookupOption | null;
  operations: AssignableOperation[];
  defaultValues: AssignmentFormValues;
};

const loadEmployees = (query: string) => lookupEmployeesAction({ query });

/** 製造を担当する部署・責任者と、工程ごとの作業者を決める */
export function AssignmentForm({ order, departments, manager, operations, defaultValues }: AssignmentFormProps) {
  const router = useRouter();
  const form = useForm({ resolver: zodResolver(assignmentSchema, undefined, { raw: true }), defaultValues });
  const { control } = form;
  const back = `/production-orders/${order.id}`;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await assignProductionOrderAction({ ...order, values });
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("担当を保存しました");
    router.push(back);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={form.formState.isSubmitting}
      submitLabel="担当を保存"
      cancelHref={back}
      className="max-w-6xl"
    >
      <FormSection title="製造指示全体" columns={3}>
        <SelectField
          control={control}
          name="departmentId"
          label="担当部署"
          options={selectableOptions(departments)}
        />
        <LookupField control={control} name="managerId" label="責任者" initialOption={manager} load={loadEmployees} />
        <SelectField
          control={control}
          name="priority"
          label="優先度"
          required
          options={optionsOf(PRIORITY_LABELS)}
        />
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2 lg:col-span-3" />
      </FormSection>
      <section className="border-b">
        <h2 className="px-6 pt-6 font-bold">工程ごとの作業者</h2>
        <p className="mt-1 mb-4 px-6 text-sm text-muted-foreground">
          発行した製造指示では、新しく担当になった人に知らせます。ほかの人も、作業を記録できます。
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>作業指示番号</TableHead>
              <TableHead>工程</TableHead>
              <TableHead>予定</TableHead>
              <TableHead className="w-64 min-w-56">担当者</TableHead>
              <TableHead className="min-w-64">作業の注意点</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {operations.map((operation, index) => (
              <TableRow key={operation.id} className="hover:bg-transparent">
                <TableCell className="pt-3.5 align-top tabular-nums">{operation.number}</TableCell>
                <TableCell className="pt-3.5 align-top">{operation.process}</TableCell>
                <TableCell className="pt-3.5 align-top tabular-nums">{operation.period}</TableCell>
                <TableCell className="align-top">
                  {operation.isOutsourced ? (
                    <p className="pt-1.5 text-sm text-muted-foreground">外注({operation.supplier || "外注先未定"})</p>
                  ) : (
                    <AssigneeCell control={control} index={index} operation={operation} />
                  )}
                </TableCell>
                <TableCell className="align-top">
                  <CellInput control={control} name={`operations.${index}.notes`} label={`${operation.process}の注意点`} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </EntityForm>
  );
}

function AssigneeCell({
  control,
  index,
  operation,
}: {
  control: Control<AssignmentFormValues>;
  index: number;
  operation: AssignableOperation;
}) {
  const { field, fieldState } = useController({ control, name: `operations.${index}.assigneeId` });
  const [selected, setSelected] = useState(operation.assignee);
  return (
    <>
      <LookupSelect
        id={field.name}
        aria-label={`${operation.process}の担当者`}
        aria-invalid={fieldState.invalid || undefined}
        value={selected}
        load={loadEmployees}
        clearable
        placeholder="未設定"
        onChange={(option) => {
          setSelected(option);
          field.onChange(option?.id ?? "");
        }}
      />
      <CellError message={fieldState.error?.message} />
    </>
  );
}
