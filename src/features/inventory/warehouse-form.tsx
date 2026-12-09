"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm, FormSection, SelectField, TextField } from "@/components/common/form-controls";
import { createWarehouseAction, updateWarehouseAction } from "@/features/inventory/actions";
import { DEFAULT_ITEM_TYPE_LABELS, type WarehouseFormValues, createWarehouseSchema } from "@/features/inventory/schema";
import { CODE_HINT, optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type WarehouseFormProps = { editing?: { id: string; version: number }; defaultValues: WarehouseFormValues };

export function WarehouseForm({ editing, defaultValues }: WarehouseFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(createWarehouseSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateWarehouseAction, { ...editing, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("倉庫の登録内容を変更しました");
      router.push(`/inventory/warehouses/${editing.id}`);
      return;
    }
    const result = await send(createWarehouseAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("倉庫を登録しました。続けて、棚番を登録できます。");
    router.push(`/inventory/warehouses/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
      submitLabel={editing ? "変更を保存" : "登録する"}
      cancelHref={editing ? `/inventory/warehouses/${editing.id}` : "/inventory/warehouses"}
    >
      <FormSection title="倉庫の内容">
        <TextField
          control={control}
          name="code"
          label="倉庫コード"
          hint={editing ? "登録後は変更できません" : CODE_HINT}
          disabled={Boolean(editing)}
        />
        <TextField control={control} name="name" label="倉庫名" required />
        <SelectField
          control={control}
          name="defaultItemType"
          label="初期値にする品目"
          required
          options={optionsOf(DEFAULT_ITEM_TYPE_LABELS)}
          hint="この品目の入出庫で、最初に選ばれる倉庫になります"
        />
      </FormSection>
    </EntityForm>
  );
}
