"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { CellInput, CellSelect } from "@/components/common/cell-input";
import { EntityForm, FormSection, SelectField, TextField, TextareaField } from "@/components/common/form-controls";
import { FormBody, FormCell, FormHead, FormRow, FormTable } from "@/components/common/form-table";
import { Quantity } from "@/components/common/quantity";
import { TableHead } from "@/components/ui/table";
import { createShipmentAction } from "@/features/shipments/actions";
import { type ShipmentFormValues, shipmentSchema } from "@/features/shipments/schema";
import { NOT_SELECTED } from "@/lib/fields";
import { applyActionErrors } from "@/lib/form-errors";
import { toDecimal } from "@/lib/money";
import { useSend } from "@/lib/use-send";

export type ShippableLine = {
  id: string;
  code: string;
  name: string;
  specification: string;
  unit: string;
  dueDate: string;
  remaining: string;
  /** false では、在庫から引かない。stocks には、完成してまだ出荷していない数が入る */
  usesStock: boolean;
  /** 在庫のうち、ほかの受注のために製造して、出荷を待っている数 */
  reserved: string;
  /** 倉庫 ID ごとの在庫数 */
  stocks: Record<string, string>;
  /** 倉庫 ID ごとの、出荷できるロット */
  lots: Record<string, { value: string; label: string }[]>;
};

type ShipmentFormProps = {
  defaultValues: ShipmentFormValues;
  lines: ShippableLine[];
  warehouses: { value: string; label: string }[];
};

export function ShipmentForm({ defaultValues, lines, warehouses }: ShipmentFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({ resolver: zodResolver(shipmentSchema, undefined, { raw: true }), defaultValues });
  const { control, formState } = form;
  const warehouseId = useWatch({ control, name: "warehouseId" });
  // 画面を開いたあとに、ほかの受注の製品が完成したときは、サーバーが理由の入力を求める
  const hasReserved = lines.some((line) => line.reserved !== "0") || !!formState.errors.reservedReason;
  const usesStock = lines.some((line) => line.usesStock);
  const listError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;

  const lotOptionsOf = (line: ShippableLine, warehouse: string) => [
    { value: NOT_SELECTED, label: "自動(古い順)" },
    ...(line.lots[warehouse] ?? []),
  ];

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(createShipmentAction, {
      ...values,
      // 倉庫を変えたあとは、前の倉庫のロットを選んだままになることがある
      lines: values.lines.map((row, index) => ({
        ...row,
        lotId: lotOptionsOf(lines[index]!, values.warehouseId).some((lot) => lot.value === row.lotId)
          ? row.lotId
          : NOT_SELECTED,
      })),
    });
    if (!result.ok) return applyActionErrors(form, result);
    toast.success(`出荷を登録しました(${result.data.number})`);
    router.push(`/shipments/${result.data.id}`);
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={formState}
      submitLabel="出荷を登録"
      cancelHref={`/sales-orders/${defaultValues.salesOrderId}`}
      className="max-w-6xl"
    >
      <FormSection title="出荷の内容" columns={3}>
        <TextField control={control} name="shippedOn" label="出荷日" required type="date" />
        <SelectField control={control} name="warehouseId" label="出荷元の倉庫" required options={warehouses} />
        <TextField control={control} name="deliveryPlace" label="納入先" />
        <TextField control={control} name="carrier" label="運送会社" />
        <TextField control={control} name="trackingNumber" label="送り状番号" />
      </FormSection>
      <section className="border-b">
        <FormTable>
          <FormHead>
            <TableHead className="min-w-48">製品</TableHead>
            <TableHead>納期</TableHead>
            <TableHead className="text-right">受注残</TableHead>
            <TableHead className="text-right">{usesStock ? "倉庫の在庫" : "完成した数"}</TableHead>
            {usesStock && <TableHead className="w-64 min-w-56">ロット</TableHead>}
            <TableHead className="w-36 min-w-36">出荷数</TableHead>
          </FormHead>
          <FormBody>
            {lines.map((line, index) => {
              const stock = line.stocks[warehouseId] ?? "0";
              const isShort = toDecimal(stock).lt(toDecimal(line.remaining));
              return (
                <FormRow key={line.id}>
                  <FormCell span="main" className="pt-3.5 whitespace-normal">
                    <span className="mr-2 tabular-nums">{line.code}</span>
                    {line.name}
                    {line.specification && (
                      <span className="block text-xs text-muted-foreground">{line.specification}</span>
                    )}
                  </FormCell>
                  <FormCell label="納期" className="pt-3.5">{line.dueDate}</FormCell>
                  <FormCell label="受注残" className="pt-3.5 text-right">
                    <Quantity value={line.remaining} unit={line.unit} />
                  </FormCell>
                  <FormCell label={line.usesStock ? "倉庫の在庫" : "完成した数"} span="wide" className="pt-3.5 text-right">
                    <Quantity value={stock} unit={line.unit} className={isShort ? "text-destructive" : undefined} />
                    {line.reserved !== "0" && (
                      <span className="block text-xs text-muted-foreground">
                        ほかの受注の分 <Quantity value={line.reserved} unit={line.unit} />
                      </span>
                    )}
                  </FormCell>
                  {usesStock && (
                    <FormCell label="ロット" span="wide">
                      <CellSelect
                        control={control}
                        name={`lines.${index}.lotId`}
                        label={`${line.name}のロット`}
                        options={lotOptionsOf(line, warehouseId)}
                      />
                    </FormCell>
                  )}
                  <FormCell label="出荷数">
                    <CellInput control={control} name={`lines.${index}.quantity`} label={`${line.name}の出荷数`} numeric />
                  </FormCell>
                </FormRow>
              );
            })}
          </FormBody>
        </FormTable>
        <div className="border-t px-6 py-3 text-sm text-muted-foreground">
          今回出荷しない明細は、出荷数を空欄か0にしてください。残りは、あとから別の出荷として登録できます。
          {usesStock
            ? "ロットを「自動」にすると、この受注のために製造したもの、製造日の古いものの順に出荷します。"
            : "在庫と連動しない受注のため、在庫は減りません。"}
          {listError && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {listError}
            </p>
          )}
        </div>
      </section>
      {hasReserved && (
        <FormSection
          title="ほかの受注の分の出荷"
          description="在庫には、ほかの受注のために製造して、出荷を待っている製品が含まれています。その分を先に出荷するときだけ、理由を入力してください。受注の担当者と生産管理に知らせます。"
        >
          <TextField
            control={control}
            name="reservedReason"
            label="先に出荷する理由"
            hint="空欄のときは、ほかの受注の分を除いた数まで出荷できます"
            className="sm:col-span-2"
          />
        </FormSection>
      )}
      <FormSection title="備考">
        <TextareaField
          control={control}
          name="notes"
          label="備考"
          hint="納品書に印刷されます"
          className="sm:col-span-2"
        />
      </FormSection>
    </EntityForm>
  );
}
