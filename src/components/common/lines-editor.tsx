"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { useController, useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { LookupSelect } from "@/components/common/lookup-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UNIT_OPTIONS } from "@/features/items/schema";
import type { LineItemOption, LookupOption } from "@/features/lookup/types";
import type { TaxRounding } from "@/generated/prisma/enums";
import type { ActionResult } from "@/lib/action-result";
import { EMPTY_LINE, type LineValues, salesLineFields } from "@/lib/document-lines";
import { formatYen } from "@/lib/format";
import { TAX_RATE_OPTIONS, discountTotal, salesAmount, sum, summarizeTax, taxRateLabel } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * 明細の表の形。枠の幅が足りないとき(タブレットやスマートフォン)は、横に動かさずに済むように、
 * 1 行を項目名の付いた入力欄のまとまりにする。
 */
const EDITOR = {
  table: "@max-[58rem]:block",
  header: "@max-[58rem]:hidden",
  body: "@max-[58rem]:block",
  row: "hover:bg-transparent @max-[58rem]:grid @max-[58rem]:grid-cols-8 @max-[58rem]:gap-x-3 @max-[58rem]:gap-y-2.5 @max-[58rem]:px-4 @max-[58rem]:py-3 @max-[36rem]:grid-cols-2",
  cell: "px-1 align-top first:pl-3 last:pr-3 [&_input]:px-2 [&_input]:text-[13px] [&_[role=combobox]]:px-2 [&_[role=combobox]]:text-[13px] @max-[58rem]:min-w-0 @max-[58rem]:p-0! @max-[58rem]:before:mb-0.5 @max-[58rem]:before:block @max-[58rem]:before:truncate @max-[58rem]:before:text-[11px] @max-[58rem]:before:leading-4 @max-[58rem]:before:text-muted-foreground @max-[58rem]:before:content-[attr(data-label)]",
  number:
    "pt-3.5 text-right tabular-nums @max-[58rem]:-order-2 @max-[58rem]:col-span-4 @max-[58rem]:self-center @max-[58rem]:text-left @max-[58rem]:font-bold @max-[58rem]:before:hidden @max-[36rem]:col-span-1",
  controls: "@max-[58rem]:-order-1 @max-[58rem]:col-span-4 @max-[58rem]:before:hidden @max-[36rem]:col-span-1",
  /** 長い品名は省略し、列の幅は見出しで決める */
  item: "max-w-0 @max-[58rem]:max-w-none @max-[58rem]:col-span-5 @max-[36rem]:col-span-2",
  specification: "@max-[58rem]:col-span-3 @max-[36rem]:col-span-2",
  wide: "@max-[58rem]:col-span-2 @max-[36rem]:col-span-1",
  amount: "pt-3.5 text-right tabular-nums @max-[58rem]:leading-7 @max-[36rem]:col-span-2",
} as const;

/** いつも表示する列(行番号、品目、仕様、数量、単位、操作)の数 */
const COLUMNS = 6;

type LinesFormValues = { lines: LineValues[] };

type LinesEditorProps = {
  /** 登録済みの行の品目。ID から表示名を引くために渡す */
  items: LineItemOption[];
  load: (query: string) => Promise<ActionResult<LineItemOption[]>>;
  /** 品目マスタにない行(品名を直接入力する行)を認める */
  allowFreeText?: boolean;
  /** 指定すると納期の列を表示する */
  defaultDueDate?: string;
  dueDateLabel?: string;
  /** 値引率の列を表示する(見積と受注) */
  withDiscount?: boolean;
  /** 省略すると、消費税を計算しない(社内の依頼など) */
  taxRounding?: TaxRounding;
  /** false では、単価と金額を表示しない */
  showPrice?: boolean;
  /** 指定すると、行ごとに希望の仕入先を選べる */
  suppliers?: {
    options: LookupOption[];
    load: (query: string) => Promise<ActionResult<LookupOption[]>>;
  };
  itemLabel?: string;
  /** 元の伝票から作った明細など、品目と行数を変えられない場合 */
  fixedItems?: boolean;
  /** 見積書の新規品のように、あとから品目を作る行。品目を選ばなくてもよい */
  isNewItem?: (line: LineValues) => boolean;
  /** 追加する行の初期値 */
  emptyLine?: LineValues;
  /** 行の下に、幅いっぱいで表示する内容(工程ごとの見積計算など) */
  detail?: (index: number) => ReactNode;
};

/**
 * 見積・受注・発注・購買依頼の明細入力。FormProvider の中で使い、lines 項目を編集する。
 * 金額と消費税は、サーバーと同じ関数で入力中に計算して表示する。
 */
export function LinesEditor({
  items,
  load,
  allowFreeText = false,
  defaultDueDate,
  dueDateLabel = "納期",
  withDiscount = false,
  taxRounding,
  showPrice = true,
  suppliers,
  itemLabel = "品目",
  fixedItems = false,
  isNewItem,
  emptyLine = EMPTY_LINE,
  detail,
}: LinesEditorProps) {
  const { control, formState, getValues } = useFormContext<LinesFormValues>();
  const { fields, append, remove, move } = useFieldArray({ control, name: "lines" });
  const withDueDate = defaultDueDate !== undefined;
  const listError = formState.errors.lines?.root?.message ?? formState.errors.lines?.message;

  return (
    <section className="@container border-b">
      <Table role="table" className={EDITOR.table}>
        <TableHeader role="rowgroup" className={EDITOR.header}>
          <TableRow role="row">
            <TableHead className="w-8 text-right">行</TableHead>
            <TableHead className="min-w-36">{itemLabel}</TableHead>
            <TableHead className="w-24 min-w-20 @min-[70rem]:w-36">図番・仕様</TableHead>
            <TableHead className="w-18 min-w-18 text-right @min-[70rem]:w-24">数量</TableHead>
            <TableHead className="w-17 min-w-17 @min-[70rem]:w-20">単位</TableHead>
            {showPrice && (
              <TableHead className="w-23 min-w-23 text-right @min-[70rem]:w-28">
                {taxRounding ? "単価(税抜)" : "見込みの単価"}
              </TableHead>
            )}
            {withDiscount && <TableHead className="w-17 min-w-17 text-right @min-[70rem]:w-18">値引(%)</TableHead>}
            {taxRounding && <TableHead className="w-19 min-w-19 @min-[70rem]:w-22">消費税</TableHead>}
            {withDueDate && <TableHead className="w-31 min-w-31 @min-[70rem]:w-34">{dueDateLabel}</TableHead>}
            {suppliers && <TableHead className="w-40 min-w-36 @min-[70rem]:w-56">希望の仕入先</TableHead>}
            {showPrice && <TableHead className="w-22 min-w-22 text-right @min-[70rem]:w-26">金額</TableHead>}
            <TableHead className="w-22 min-w-22">
              <span className="sr-only">行の操作</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody role="rowgroup" className={EDITOR.body}>
          {fields.map((field, index) => (
            <Fragment key={field.id}>
              <LineRow
                index={index}
                initialItem={items.find((item) => item.id === field.itemId) ?? null}
                load={load}
                allowFreeText={allowFreeText}
                dueDateLabel={withDueDate ? dueDateLabel : null}
                withDiscount={withDiscount}
                withTax={!!taxRounding}
                showPrice={showPrice}
                suppliers={suppliers}
                itemLabel={itemLabel}
                fixedItems={fixedItems}
                isNewItem={isNewItem}
                controls={
                  !fixedItems && (
                    <div className="flex justify-end">
                      <IconButton
                        label={`${index + 1}行目を上へ移動`}
                        disabled={index === 0}
                        onClick={() => move(index, index - 1)}
                      >
                        <ArrowUp />
                      </IconButton>
                      <IconButton
                        label={`${index + 1}行目を下へ移動`}
                        disabled={index === fields.length - 1}
                        onClick={() => move(index, index + 1)}
                      >
                        <ArrowDown />
                      </IconButton>
                      <IconButton label={`${index + 1}行目を削除`} onClick={() => remove(index)}>
                        <Trash2 />
                      </IconButton>
                    </div>
                  )
                }
              />
              {detail && (
                <TableRow role="row" className="hover:bg-transparent @max-[58rem]:block">
                  <TableCell
                    role="cell"
                    colSpan={
                      COLUMNS +
                      [showPrice, showPrice, withDiscount, taxRounding, withDueDate, suppliers].filter(Boolean).length
                    }
                    className="p-0 whitespace-normal @max-[58rem]:block"
                  >
                    {detail(index)}
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          ))}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-start justify-between gap-4 border-t px-4 py-3 sm:px-6">
        <div>
          {!fixedItems && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                // 納期は、直前の行と同じ日を初期値にする
                const dueDate = getValues("lines").at(-1)?.dueDate || (defaultDueDate ?? "");
                append(
                  {
                    ...emptyLine,
                    dueDate,
                    ...(suppliers && { supplierId: "" }),
                  },
                  { shouldFocus: false },
                );
              }}
            >
              <Plus />
              明細を追加
            </Button>
          )}
          {listError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {listError}
            </p>
          )}
        </div>
        {showPrice && <LinesTotal taxRounding={taxRounding} />}
      </div>
    </section>
  );
}

function IconButton({
  label,
  children,
  ...props
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props}>
      {children}
    </Button>
  );
}

/** 入力途中の値は計算できないことがあるため、正しく読み取れた場合だけ金額を計算する */
function pricedLine(line: Pick<LineValues, "quantity" | "unitPrice" | "discountRate" | "taxRate">) {
  const quantity = salesLineFields.quantity.safeParse(line.quantity);
  const unitPrice = salesLineFields.unitPrice.safeParse(line.unitPrice);
  const discountRate = salesLineFields.discountRate.safeParse(line.discountRate);
  if (!quantity.success || !unitPrice.success || !discountRate.success) return null;
  const price = { unitPrice: unitPrice.data, discountRate: discountRate.data };
  return {
    ...price,
    quantity: quantity.data,
    taxRate: Number(line.taxRate),
    amount: salesAmount(quantity.data, price),
  };
}

function LinesTotal({ taxRounding }: { taxRounding?: TaxRounding }) {
  const lines = useWatch<LinesFormValues, "lines">({ name: "lines" });
  const priced = lines.flatMap((line) => pricedLine(line) ?? []);
  if (!taxRounding) {
    return (
      <p className="text-sm">
        見込みの合計(税抜)
        <strong className="ml-4 tabular-nums">{formatYen(sum(priced.map((line) => line.amount)))}</strong>
      </p>
    );
  }
  const summary = summarizeTax(priced, taxRounding);
  const discount = discountTotal(priced);
  return (
    <dl className="ml-auto grid min-w-64 grid-cols-2 gap-y-1 text-right text-sm tabular-nums">
      {discount.gt(0) && (
        <>
          <dt className="text-muted-foreground">値引前の金額</dt>
          <dd>{formatYen(summary.subtotal.add(discount))}</dd>
          <dt className="text-muted-foreground">値引</dt>
          <dd>{formatYen(discount.neg())}</dd>
        </>
      )}
      <dt className="text-muted-foreground">小計(税抜)</dt>
      <dd>{formatYen(summary.subtotal)}</dd>
      {summary.taxes
        .filter((tax) => tax.taxRate > 0)
        .map((tax) => (
          <div key={tax.taxRate} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-muted-foreground">消費税 {taxRateLabel(tax.taxRate)}</dt>
            <dd>{formatYen(tax.taxAmount)}</dd>
          </div>
        ))}
      <dt className="border-t pt-1.5 font-bold">合計</dt>
      <dd className="border-t pt-1.5 text-base font-bold" data-testid="document-total">
        {formatYen(summary.totalAmount)}
      </dd>
    </dl>
  );
}

type LineRowProps = {
  index: number;
  initialItem: LineItemOption | null;
  load: LinesEditorProps["load"];
  allowFreeText: boolean;
  /** 納期の列を表示しない場合は null */
  dueDateLabel: string | null;
  withDiscount: boolean;
  withTax: boolean;
  showPrice: boolean;
  suppliers: LinesEditorProps["suppliers"];
  itemLabel: string;
  fixedItems: boolean;
  isNewItem: LinesEditorProps["isNewItem"];
  controls: ReactNode;
};

function LineRow({
  index,
  initialItem,
  load,
  allowFreeText,
  dueDateLabel,
  withDiscount,
  withTax,
  showPrice,
  suppliers,
  itemLabel,
  fixedItems,
  isNewItem,
  controls,
}: LineRowProps) {
  const row = index + 1;
  const { control, setValue } = useFormContext<LinesFormValues>();
  const {
    field: { ref: itemRef, value: itemId, onChange: setItemId },
    fieldState: itemState,
  } = useController({ control, name: `lines.${index}.itemId` });
  const [selected, setSelected] = useState(initialItem);
  const line = useWatch({ control, name: `lines.${index}` });
  const [supplier, setSupplier] = useState(
    () => suppliers?.options.find((option) => option.id === line.supplierId) ?? null,
  );
  const selectSupplier = (option: LookupOption | null) => {
    setSupplier(option);
    setValue(`lines.${index}.supplierId`, option?.id ?? "", { shouldDirty: true });
  };
  const amount = pricedLine(line)?.amount;

  const onSelect = (option: LineItemOption | null) => {
    // 新規品として入力した行に製品を割り当てるときは、決めてある単価と仕様を残す
    const isNewPart = !itemId && line.unitPrice !== "";
    setSelected(option);
    setItemId(option?.id ?? "");
    if (!option) return;
    setValue(`lines.${index}.name`, option.name);
    setValue(`lines.${index}.unit`, option.unit);
    if (!isNewPart || !line.specification) {
      setValue(`lines.${index}.specification`, option.specification);
    }
    if (!isNewPart) setValue(`lines.${index}.unitPrice`, option.unitPrice, { shouldValidate: true });
    if (suppliers) selectSupplier(option.supplier ?? null);
  };

  return (
    <TableRow role="row" className={EDITOR.row}>
      <TableCell role="cell" className={cn(EDITOR.cell, EDITOR.number)}>
        {row}
        <span className="hidden @max-[58rem]:inline">行目</span>
      </TableCell>
      <TableCell role="cell" data-label={itemLabel} className={cn(EDITOR.cell, EDITOR.item)}>
        {fixedItems ? (
          <p className="pt-2 whitespace-normal">{line.name}</p>
        ) : (
          <LookupSelect
            ref={itemRef}
            aria-label={`${row}行目の${itemLabel}`}
            aria-invalid={itemState.invalid || undefined}
            value={selected}
            load={load}
            clearable={allowFreeText}
            placeholder={allowFreeText || isNewItem?.(line) ? "マスタから選択(任意)" : undefined}
            onChange={onSelect}
          />
        )}
        <CellError message={itemState.error?.message} />
        {!fixedItems && !allowFreeText && !selected && line.name && (
          <p className="mt-1 text-xs whitespace-normal text-muted-foreground">
            {isNewItem?.(line) ? `新規品「${line.name}」を製品に登録します` : `見積時の品名: ${line.name}`}
          </p>
        )}
        {!fixedItems && allowFreeText && !selected && (
          <div className="mt-1.5">
            <CellInput index={index} name="name" label={`${row}行目の品名`} placeholder="品名を直接入力" />
          </div>
        )}
      </TableCell>
      <TableCell role="cell" data-label="図番・仕様" className={cn(EDITOR.cell, EDITOR.specification)}>
        <CellInput index={index} name="specification" label={`${row}行目の図番・仕様`} />
      </TableCell>
      <TableCell role="cell" data-label="数量" className={EDITOR.cell}>
        <CellInput index={index} name="quantity" label={`${row}行目の数量`} numeric />
      </TableCell>
      <TableCell role="cell" data-label="単位" className={EDITOR.cell}>
        <CellSelect index={index} name="unit" label={`${row}行目の単位`} options={UNIT_OPTIONS} />
      </TableCell>
      {showPrice && (
        <TableCell role="cell" data-label="単価" className={EDITOR.cell}>
          <CellInput index={index} name="unitPrice" label={`${row}行目の単価`} numeric />
        </TableCell>
      )}
      {withDiscount && (
        <TableCell role="cell" data-label="値引(%)" className={EDITOR.cell}>
          <CellInput index={index} name="discountRate" label={`${row}行目の値引率`} placeholder="0" numeric />
        </TableCell>
      )}
      {withTax && (
        <TableCell role="cell" data-label="消費税" className={EDITOR.cell}>
          <CellSelect index={index} name="taxRate" label={`${row}行目の消費税`} options={TAX_RATE_OPTIONS} />
        </TableCell>
      )}
      {dueDateLabel && (
        <TableCell role="cell" data-label={dueDateLabel} className={cn(EDITOR.cell, EDITOR.wide)}>
          <CellInput index={index} name="dueDate" label={`${row}行目の${dueDateLabel}`} type="date" />
        </TableCell>
      )}
      {suppliers && (
        <TableCell role="cell" data-label="希望の仕入先" className={cn(EDITOR.cell, EDITOR.wide)}>
          <LookupSelect
            aria-label={`${row}行目の希望の仕入先`}
            value={supplier}
            load={suppliers.load}
            clearable
            placeholder="指定しない"
            onChange={selectSupplier}
          />
        </TableCell>
      )}
      {showPrice && (
        <TableCell role="cell" data-label="金額" className={cn(EDITOR.cell, EDITOR.amount)}>
          {amount ? formatYen(amount) : "–"}
        </TableCell>
      )}
      <TableCell role="cell" className={cn(EDITOR.cell, EDITOR.controls)}>
        {controls}
      </TableCell>
    </TableRow>
  );
}

type CellProps = {
  index: number;
  name: Exclude<keyof LineValues, "processes">;
  label: string;
};

function CellInput({
  index,
  name,
  label,
  numeric = false,
  type = "text",
  placeholder,
}: CellProps & { numeric?: boolean; type?: string; placeholder?: string }) {
  const { control } = useFormContext<LinesFormValues>();
  const { field, fieldState } = useController({ control, name: `lines.${index}.${name}` });
  return (
    <>
      <Input
        aria-label={label}
        aria-invalid={fieldState.invalid || undefined}
        type={type}
        placeholder={placeholder}
        inputMode={numeric ? "decimal" : undefined}
        className={numeric ? "text-right tabular-nums" : undefined}
        {...field}
      />
      <CellError message={fieldState.error?.message} />
    </>
  );
}

function CellSelect({
  index,
  name,
  label,
  options,
}: CellProps & { options: { value: string; label: string }[] }) {
  const { control } = useFormContext<LinesFormValues>();
  const {
    field: { ref, value, onChange },
    fieldState,
  } = useController({ control, name: `lines.${index}.${name}` });
  return (
    <>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger ref={ref} aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CellError message={fieldState.error?.message} />
    </>
  );
}

export function CellError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-1 text-xs whitespace-normal text-destructive">
      {message}
    </p>
  );
}
