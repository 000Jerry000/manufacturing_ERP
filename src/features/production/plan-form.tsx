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
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { lookupEmployeesAction, lookupPlannableProductsAction } from "@/features/lookup/actions";
import type { ItemLookupOption, LookupOption } from "@/features/lookup/types";
import {
  createProductionOrderAction,
  previewProductionPlanAction,
  updateProductionOrderAction,
} from "@/features/production/actions";
import {
  AVAILABILITY,
  PRIORITY_LABELS,
  type ProductionPlanFormValues,
  SCHEDULE_LABELS,
  productionPlanSchema,
} from "@/features/production/schema";
import { optionsOf, selectableOptions } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { formatDecimal } from "@/lib/format";
import { useSend } from "@/lib/use-send";

type PlanFormProps = {
  editing?: { id: string; version: number };
  defaultValues: ProductionPlanFormValues;
  item: ItemLookupOption | null;
  departments: { id: string; name: string }[];
  manager: LookupOption | null;
  /** 受注から計画する場合や編集では、製品を変えられない */
  isItemFixed: boolean;
  today: string;
};

export type PlanPreviewData = Extract<Awaited<ReturnType<typeof previewProductionPlanAction>>, { ok: true }>["data"];

const toSlash = (isoDate: string) => isoDate.replaceAll("-", "/");
const monthDay = (isoDate: string) => toSlash(isoDate).slice(5);

export function PlanForm(props: PlanFormProps) {
  const send = useSend();
  const { editing, defaultValues, item, departments, manager, isItemFixed, today } = props;
  const router = useRouter();
  const [unit, setUnit] = useState(item?.unit ?? "");
  const [preview, setPreview] = useState<PlanPreviewData | null>(null);
  const [isPreviewing, startPreview] = useTransition();
  const form = useForm({
    resolver: zodResolver(productionPlanSchema, undefined, { raw: true }),
    defaultValues,
  });
  const { control } = form;
  const isBackward = useWatch({ control, name: "schedule" }) === "BACKWARD";

  const onSubmit = form.handleSubmit(async (values) => {
    if (editing) {
      const result = await send(updateProductionOrderAction, { ...editing, values });
      if (!result.ok) return applyActionErrors(form, result);
      toast.success("生産計画を変更しました");
      router.push(`/production-orders/${editing.id}`);
      return;
    }
    const result = await send(createProductionOrderAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`生産計画を登録しました(${result.data.number})`);
    router.push(`/production-orders/${result.data.id}`);
  });

  const onPreview = form.handleSubmit((values) =>
    startPreview(async () => {
      const result = await previewProductionPlanAction({ values, editingId: editing?.id });
      if (result.ok) setPreview(result.data);
      else applyActionErrors(form, result);
    }),
  );

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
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
            日程・負荷・部材を確認
          </Button>
        </div>
      </FormSection>
      {preview && <PlanPreview preview={preview} today={today} />}
      <FormSection
        title="担当"
        description="工程ごとの作業者は、同じ製品を前回作ったときの担当を引き継ぎます。登録したあとに変更できます。"
      >
        <SelectField
          control={control}
          name="departmentId"
          label="担当部署"
          options={selectableOptions(departments)}
        />
        <LookupField
          control={control}
          name="managerId"
          label="責任者"
          initialOption={manager}
          load={(query) => lookupEmployeesAction({ query })}
        />
      </FormSection>
      <FormSection title="備考">
        <TextareaField
          control={control}
          name="notes"
          label="備考"
          className="sm:col-span-2"
          hint="指示書に印刷されます"
        />
      </FormSection>
    </EntityForm>
  );
}

/** 登録する前の確認。日程のほかに、工程の能力と部材がそろうかどうかを知らせる */
export function PlanPreview({ preview, today }: { preview: PlanPreviewData; today: string }) {
  const { operations, materials, bomRevision } = preview;
  const start = operations[0]!.start;
  const end = operations.at(-1)!.end;
  const crowded = operations.filter((row) => row.overDates.length > 0);
  const missing = materials.filter((row) => row.status === "SHORT" || row.status === "LATE");
  return (
    <section className="space-y-4 border-b px-6 py-5" aria-label="計画の確認">
      <p className="text-sm">
        予定は <strong className="tabular-nums">{`${toSlash(start)} 〜 ${toSlash(end)}`}</strong> です。
      </p>
      {start < today && (
        <Notice tone="warning">
          開始予定日({toSlash(start)})が過ぎています。完了予定日を遅らせるか、開始日から割り付けてください。
        </Notice>
      )}
      {crowded.length > 0 && (
        <Notice tone="warning">
          能力を超える工程があります: {crowded.map((row) => `${row.process}(${row.overDates.map(monthDay).join("、")})`).join("、")}
        </Notice>
      )}
      {missing.length > 0 && (
        <Notice tone="warning">
          開始予定日までにそろわない部材があります: {missing.map((row) => row.name).join("、")}
        </Notice>
      )}
      <div className="rounded-md border">
        <DataTable
          rows={operations}
          rowKey={(row) => String(row.sequence)}
          empty=""
          columns={[
            { label: "順", align: "index", value: (row) => row.sequence },
            { label: "工程", value: (row) => `${row.process}${row.isOutsourced ? "(外注)" : ""}` },
            {
              label: "予定時間",
              align: "right",
              value: (row) => (row.isOutsourced ? "–" : `${formatDecimal(row.minutes)}分`),
            },
            { label: "開始", value: (row) => toSlash(row.start) },
            { label: "終了", value: (row) => toSlash(row.end) },
            {
              label: "最大の負荷率",
              align: "right",
              value: (row) =>
                row.peakPercent === null ? (
                  "–"
                ) : (
                  <span className="inline-flex items-center gap-2">
                    {row.overDates.length > 0 && <StatusBadge tone="danger">能力超過</StatusBadge>}
                    {row.peakPercent}%
                  </span>
                ),
            },
          ]}
        />
      </div>
      <div className="rounded-md border">
        <DataTable
          rows={materials}
          rowKey={(row) => row.itemId}
          empty="使う部材はありません。"
          columns={[
            {
              label: bomRevision ? `部材(部品構成 第${bomRevision}版)` : "部材",
              value: (row) => (
                <>
                  <span className="mr-2 tabular-nums">{row.code}</span>
                  {row.name}
                </>
              ),
            },
            { label: "必要数", align: "right", value: (row) => `${formatDecimal(row.required)} ${row.unit}` },
            { label: "手持ち", align: "right", value: (row) => `${formatDecimal(row.onHand)} ${row.unit}` },
            { label: "ほかで使う予定", align: "right", value: (row) => `${formatDecimal(row.reserved)} ${row.unit}` },
            { label: "入荷の予定", align: "right", value: (row) => `${formatDecimal(row.incoming)} ${row.unit}` },
            {
              label: "判定",
              value: (row) => (
                <span className="inline-flex items-center gap-2">
                  <StatusBadge tone={AVAILABILITY[row.status].tone}>{AVAILABILITY[row.status].label}</StatusBadge>
                  {row.status === "SHORT" && `${formatDecimal(row.shortage)}${row.unit}`}
                  {row.arrival && `${toSlash(row.arrival)}予定`}
                </span>
              ),
            },
          ]}
        />
      </div>
    </section>
  );
}
