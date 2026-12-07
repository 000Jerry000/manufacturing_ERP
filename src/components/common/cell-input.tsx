"use client";

import { type Control, type FieldPath, type FieldValues, useController } from "react-hook-form";
import { CellError } from "@/components/common/lines-editor";
import { Input } from "@/components/ui/input";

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
