"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { lookupSuppliersAction } from "@/features/lookup/actions";
import type { LookupOption } from "@/features/lookup/types";
import { createProcessAction, updateProcessAction } from "@/features/processes/actions";
import { PROCESS_TYPE_LABELS, type ProcessFormValues, createProcessSchema } from "@/features/processes/schema";
import { CODE_HINT, optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type ProcessFormProps = {
  editing?: { id: string; version: number };
  defaultValues: ProcessFormValues;
  supplier: LookupOption | null;
};

export function ProcessForm({ editing, defaultValues, supplier }: ProcessFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(createProcessSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;
  const isOutsourced = useWatch({ control, name: "type" }) === "OUTSOURCED";

  const onSubmit = form.handleSubmit(async (values) => {
    const result = editing
      ? await send(updateProcessAction, { ...editing, values })
      : await send(createProcessAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(editing ? "工程の登録内容を変更しました" : "工程を登録しました");
    router.push("/process-master");
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
      submitLabel={editing ? "変更を保存" : "登録する"}
      cancelHref="/process-master"
    >
      <FormSection title="基本情報">
        <TextField
          control={control}
          name="code"
          label="工程コード"
          hint={editing ? "登録後は変更できません" : CODE_HINT}
          disabled={Boolean(editing)}
        />
        <TextField control={control} name="name" label="工程名" required />
        <SelectField control={control} name="type" label="区分" required options={optionsOf(PROCESS_TYPE_LABELS)} />
        {isOutsourced && (
          <LookupField
            control={control}
            name="supplierId"
            label="標準の外注先"
            initialOption={supplier}
            load={(query) => lookupSuppliersAction({ query })}
          />
        )}
        <TextField
          control={control}
          name="sortOrder"
          label="表示順"
          required
          inputMode="numeric"
          hint="小さい番号から並べます"
        />
      </FormSection>
      <FormSection
        title="原価と能力"
        description={
          isOutsourced
            ? "外注する工程の原価は、製品ごとの工程に登録する外注単価で計算します。"
            : editing
              ? "時間単価は、「製造原価」の「基準と単価」で、適用を始める日を決めて変更します。"
              : "作業時間に単価をかけて、製造原価を計算します。"
        }
      >
        {!editing && (
          <>
            <TextField control={control} name="laborRate" label="労務費の単価" required inputMode="decimal" suffix="円/時" />
            <TextField control={control} name="overheadRate" label="経費の単価" required inputMode="decimal" suffix="円/時" />
          </>
        )}
        {!isOutsourced && (
          <TextField
            control={control}
            name="quoteRate"
            label="見積の時間単価"
            inputMode="decimal"
            suffix="円/時"
            hint="見積の計算で、この工程を選んだときの初期値"
          />
        )}
        <TextField
          control={control}
          name="dailyCapacityMinutes"
          label="1日の能力"
          required
          inputMode="numeric"
          suffix="分"
          hint="機械や人が複数ある場合は、合計の時間"
        />
        <TextareaField control={control} name="notes" label="備考" className="sm:col-span-2" />
      </FormSection>
    </EntityForm>
  );
}
