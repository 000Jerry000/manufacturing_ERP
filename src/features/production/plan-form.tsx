"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClock, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { DataTable } from "@/components/common/data-table";
import {
  EntityForm,
  FormSection,
  LookupField,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/common/form-controls";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";
import { lookupPlannableProductsAction } from "@/features/lookup/actions";
import type { ItemLookupOption } from "@/features/lookup/types";
import {
  createProductionOrderAction,
  previewProductionPlanAction,
  updateProductionOrderAction,
} from "@/features/production/actions";
import {
  PRIORITY_LABELS,
  type ProductionPlanFormValues,
  SCHEDULE_LABELS,
  productionPlanSchema,
} from "@/features/production/schema";
import { optionsOf } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { formatDecimal } from "@/lib/format";

type PlanFormProps = {
  editing?: { id: string; version: number };
  defaultValues: ProductionPlanFormValues;
  item: ItemLookupOption | null;
  /** 受注から計画する場合や編集では、製品を変えられない */
  isItemFixed: boolean;
  today: string;
};

type Preview = Extract<Awaited<ReturnType<typeof previewProductionPlanAction>>, { ok: true }>["data"];

const toSlash = (isoDate: string) => isoDate.replaceAll("-", "/");

export function PlanForm({ editing, defaultValues, item, isItemFixed, today }: PlanFormProps) {
  const router = useRouter();
  const [unit, setUnit] = useState(item?.unit ?? "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [isPreviewing, startPreview] = useTransition();
  const form = useForm({
    resolver: zodResolver(productionPlanSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;
  const isBackward = useWatch({ control, name: "schedule" }) === "BACKWARD";

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await updateProductionOrderAction({ ...editing, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("生産計画を変更しました");
      router.push(`/production-orders/${editing.id}`);
      return;
    }
    const result = await createProductionOrderAction(values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`生産計画を登録しました(${result.data.number})`);
    router.push(`/production-orders/${result.data.id}`);
  });

  const onPreview = form.handleSubmit((values) =>
    startPreview(async () => {
      const result = await previewProductionPlanAction(values);
      if (result.ok) setPreview(result.data);
      else applyActionErrors(form, result);
    }),
  );

  const start = preview?.[0]?.start;
  const end = preview?.at(-1)?.end;

  return (
    <EntityForm
      onSubmit={onSubmit}
      isSubmitting={form.formState.isSubmitting}
      submitLabel={editing ? "変更を保存" : "計画を登録する"}
      cancelHref={editing ? `/production-orders/${editing.id}` : "/production-plans"}
    >
      <FormSection title="作るもの">
        <LookupField
          control={control}
          name="itemId"
          label="製品"
          required
          initialOption={item}
          load={(query) => lookupPlannableProductsAction({ query })}
          onSelect={(option) => {
            setUnit(option?.unit ?? "");
            setPreview(null);
          }}
          readOnly={isItemFixed}
        />
        <TextField control={control} name="quantity" label="数量" required inputMode="decimal" suffix={unit} />
      </FormSection>
      <FormSection
        title="日程"
        description="製品に登録した工程から、工程ごとの予定日を計算します。土日と休業日は除きます。"
      >
        <TextField
          control={control}
          name="dueDate"
          label="完成が必要な日"
          required
          type="date"
          hint="出荷や次の製造に間に合わせる日"
        />
        <SelectField control={control} name="priority" label="優先度" required options={optionsOf(PRIORITY_LABELS)} />
        <SelectField
          control={control}
          name="schedule"
          label="日程の決め方"
          required
          options={optionsOf(SCHEDULE_LABELS)}
        />
        <TextField
          control={control}
          name="baseDate"
          label={isBackward ? "完了予定日" : "開始予定日"}
          required
          type="date"
        />
        <div className="sm:col-span-2">
          <Button type="button" variant="outline" onClick={onPreview} disabled={isPreviewing}>
            {isPreviewing ? <Loader2 className="animate-spin" /> : <CalendarClock />}
            日程を試算
          </Button>
        </div>
      </FormSection>
      {preview && start && end && (
        <div className="border-b px-6 py-5">
          {start < today && (
            <Notice tone="warning">
              開始予定日({toSlash(start)})が過ぎています。完了予定日を遅らせるか、開始日から割り付けてください。
            </Notice>
          )}
          <DataTable
            rows={preview}
            rowKey={(row) => String(row.sequence)}
            empty=""
            columns={[
              { label: "順", align: "right", value: (row) => row.sequence },
              { label: "工程", value: (row) => `${row.process}${row.isOutsourced ? "(外注)" : ""}` },
              {
                label: "予定時間",
                align: "right",
                value: (row) => (row.isOutsourced ? "–" : `${formatDecimal(row.minutes)}分`),
              },
              { label: "開始", value: (row) => toSlash(row.start) },
              { label: "終了", value: (row) => toSlash(row.end) },
            ]}
          />
        </div>
      )}
      <FormSection title="備考">
        <TextareaField
          control={control}
          name="notes"
          label="備考"
          className="sm:col-span-2"
          hint="製造指示書に印刷されます"
        />
      </FormSection>
    </EntityForm>
  );
}
