"use client";

import { type Control, type FieldPath, type FieldValues, useController } from "react-hook-form";
import { CellError } from "@/components/common/lines-editor";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type CellInputProps<T extends FieldValues, C, O> = {
  control: Control<T, C, O>;
  name: FieldPath<T>;
  /** 表の中では項目名を表示しないため、読み上げ用に渡す */
  label: string;
  numeric?: boolean;
};

/** 表のセルに置く入力欄 */
export function CellInput<T extends FieldValues, C, O>({
  control,
  name,
  label,
  numeric = false,
}: CellInputProps<T, C, O>) {
  const { field, fieldState } = useController({ control, name });
  return (
    <>
      <Input
        aria-label={label}
        aria-invalid={fieldState.invalid || undefined}
        inputMode={numeric ? "decimal" : undefined}
        className={numeric ? "text-right tabular-nums" : undefined}
        {...field}
      />
      <CellError message={fieldState.error?.message} />
    </>
  );
}

type CellSelectProps<T extends FieldValues, C, O> = Omit<CellInputProps<T, C, O>, "numeric"> & {
  options: readonly { value: string; label: string }[];
};

/** 表のセルに置く選択欄。値が選択肢にないときは、先頭を選んだものとして表示する */
export function CellSelect<T extends FieldValues, C, O>({
  control,
  name,
  label,
  options,
}: CellSelectProps<T, C, O>) {
  const {
    field: { ref, value, onChange },
    fieldState,
  } = useController({ control, name });
  return (
    <>
      <Select
        value={options.some((option) => option.value === value) ? value : options[0]?.value}
        onValueChange={onChange}
      >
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
