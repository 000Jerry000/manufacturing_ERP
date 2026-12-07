"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { type ComponentProps, type ReactNode, useState } from "react";
import { type Control, type FieldPath, type FieldValues, useController } from "react-hook-form";
import { FormField, fieldAria } from "@/components/common/form-field";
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
import { Textarea } from "@/components/ui/textarea";
import type { LookupOption } from "@/features/lookup/types";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";

/** React Hook Form とつないだ入力項目。項目名・エラー表示・読み上げの関連づけをまとめて行う */
type FieldProps<T extends FieldValues, C, O> = {
  control: Control<T, C, O>;
  name: FieldPath<T>;
  label: string;
  required?: boolean;
  hint?: string;
  className?: string;
};

type TextFieldProps<T extends FieldValues, C, O> = FieldProps<T, C, O> &
  Pick<ComponentProps<"input">, "type" | "placeholder" | "inputMode" | "disabled" | "autoComplete"> & {
    /** 入力欄の右に添える単位 */
    suffix?: string;
  };

export function TextField<T extends FieldValues, C, O>({
  control,
  name,
  label,
  required,
  hint,
  className,
  suffix,
  ...inputProps
}: TextFieldProps<T, C, O>) {
  const { field, fieldState } = useController({ control, name });
  const error = fieldState.error?.message;
  const input = <Input {...inputProps} {...fieldAria(name, error, hint)} {...field} />;
  return (
    <FormField id={name} label={label} required={required} hint={hint} error={error} className={className}>
      {suffix ? (
        <div className="flex items-center gap-2">
          {input}
          <span className="shrink-0 text-sm text-muted-foreground">{suffix}</span>
        </div>
      ) : (
        input
      )}
    </FormField>
  );
}

export function TextareaField<T extends FieldValues, C, O>({
  control,
  name,
  label,
  required,
  hint,
  className,
}: FieldProps<T, C, O>) {
  const { field, fieldState } = useController({ control, name });
  const error = fieldState.error?.message;
  return (
    <FormField id={name} label={label} required={required} hint={hint} error={error} className={className}>
      <Textarea {...fieldAria(name, error, hint)} {...field} />
    </FormField>
  );
}

export function SelectField<T extends FieldValues, C, O>({
  control,
  name,
  label,
  required,
  hint,
  className,
  options,
}: FieldProps<T, C, O> & { options: { value: string; label: string }[] }) {
  const {
    field: { ref, value, onChange },
    fieldState,
  } = useController({ control, name });
  const error = fieldState.error?.message;
  return (
    <FormField id={name} label={label} required={required} hint={hint} error={error} className={className}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger ref={ref} className="w-full" {...fieldAria(name, error, hint)}>
          <SelectValue placeholder="選択してください" />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}

type LookupFieldProps<T extends FieldValues, C, O, L extends LookupOption> = FieldProps<T, C, O> & {
  /** 編集時に、登録済みの選択内容を表示するために渡す */
  initialOption?: L | null;
  load: (query: string) => Promise<ActionResult<L[]>>;
  onSelect?: (option: L | null) => void;
  /** 元の伝票から引き継ぐなど、変更できない場合 */
  readOnly?: boolean;
};

/** 値として ID を持ち、画面にはコードと名称を表示する */
export function LookupField<T extends FieldValues, C, O, L extends LookupOption = LookupOption>({
  control,
  name,
  label,
  required,
  hint,
  className,
  initialOption = null,
  load,
  onSelect,
  readOnly = false,
}: LookupFieldProps<T, C, O, L>) {
  const { field, fieldState } = useController({ control, name });
  const [selected, setSelected] = useState(initialOption);
  const error = fieldState.error?.message;
  if (readOnly) {
    return (
      <FormField id={name} label={label} hint={hint} error={error} className={className}>
        <Input {...fieldAria(name, error, hint)} value={selected ? `${selected.code} ${selected.name}` : ""} readOnly />
      </FormField>
    );
  }
  return (
    <FormField id={name} label={label} required={required} hint={hint} error={error} className={className}>
      <LookupSelect
        {...fieldAria(name, error, hint)}
        value={selected}
        load={load}
        clearable={!required}
        placeholder={required ? undefined : "未設定"}
        onChange={(option) => {
          setSelected(option);
          field.onChange(option?.id ?? "");
          onSelect?.(option);
        }}
      />
    </FormField>
  );
}

export function FormSection({
  title,
  description,
  columns = 2,
  children,
}: {
  title: string;
  description?: string;
  columns?: 2 | 3;
  children: ReactNode;
}) {
  return (
    <section className="border-b p-6">
      <h2 className="font-bold">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className={cn("mt-4 grid gap-5 sm:grid-cols-2", columns === 3 && "lg:grid-cols-3")}>
        {children}
      </div>
    </section>
  );
}

type EntityFormProps = {
  onSubmit: ComponentProps<"form">["onSubmit"];
  isSubmitting: boolean;
  submitLabel: string;
  cancelHref: string;
  className?: string;
  children: ReactNode;
};

/** 登録・編集画面の枠。保存とキャンセルの位置をそろえる */
export function EntityForm({
  onSubmit,
  isSubmitting,
  submitLabel,
  cancelHref,
  className = "max-w-4xl",
  children,
}: EntityFormProps) {
  return (
    <form onSubmit={onSubmit} noValidate className={`rounded-lg border bg-card ${className}`}>
      {children}
      <div className="flex justify-end gap-2 bg-muted/40 px-6 py-3">
        <Button variant="outline" asChild>
          <Link href={cancelHref}>キャンセル</Link>
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" />}
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
