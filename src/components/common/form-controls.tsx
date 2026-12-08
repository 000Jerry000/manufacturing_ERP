"use client";

import { CircleAlert, Loader2 } from "lucide-react";
import Link from "next/link";
import { type ComponentProps, type ReactNode, useState } from "react";
import { type Control, type FieldPath, type FieldValues, useController } from "react-hook-form";
import { FormField, fieldAria } from "@/components/common/form-field";
import { LookupSelect } from "@/components/common/lookup-select";
import { Panel, PanelFooter } from "@/components/common/panel";
import { UnsavedGuard } from "@/components/common/unsaved-guard";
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

type NumberFieldProps<T extends FieldValues, C, O> = FieldProps<T, C, O> & { suffix?: string };

/** 分や日数など、数値として扱う整数の欄。空欄や読み取れない文字は NaN にして、検証でエラーにする */
export function NumberField<T extends FieldValues, C, O>({
  control,
  name,
  label,
  required,
  hint,
  className,
  suffix,
}: NumberFieldProps<T, C, O>) {
  const { field, fieldState } = useController({ control, name });
  const error = fieldState.error?.message;
  return (
    <FormField id={name} label={label} required={required} hint={hint} error={error} className={className}>
      <div className="flex items-center gap-2">
        <Input
          {...fieldAria(name, error, hint)}
          {...field}
          inputMode="numeric"
          value={Number.isNaN(field.value) ? "" : String(field.value)}
          onChange={(event) => field.onChange(event.target.value === "" ? Number.NaN : Number(event.target.value))}
        />
        {suffix && <span className="shrink-0 text-sm text-muted-foreground">{suffix}</span>}
      </div>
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
    field: { ref, value, onChange, disabled },
    fieldState,
  } = useController({ control, name });
  const error = fieldState.error?.message;
  return (
    <FormField id={name} label={label} required={required} hint={hint} error={error} className={className}>
      <Select
        value={String(value ?? "")}
        disabled={disabled}
        onValueChange={(next) => onChange(typeof value === "number" ? Number(next) : next)}
      >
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
  const {
    field: { ref, onChange },
    fieldState,
  } = useController({ control, name });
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
        ref={ref}
        value={selected}
        load={load}
        clearable={!required}
        placeholder={required ? undefined : "未設定"}
        onChange={(option) => {
          setSelected(option);
          onChange(option?.id ?? "");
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
    <section className="border-b px-4 py-5 last:border-b-0 sm:px-6">
      <h2 className="text-[15px] font-bold">{title}</h2>
      {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      <div className={cn("mt-4 grid items-start gap-x-5 gap-y-4 sm:grid-cols-2", columns === 3 && "lg:grid-cols-3")}>
        {children}
      </div>
    </section>
  );
}

type EntityFormProps = {
  onSubmit: ComponentProps<"form">["onSubmit"];
  /** useForm の formState */
  state: { isSubmitting: boolean; isDirty: boolean; errors: object };
  submitLabel: string;
  cancelHref: string;
  className?: string;
  children: ReactNode;
};

/** 登録・編集画面の枠。保存とキャンセルの位置をそろえ、長いフォームでも画面の下に表示しておく */
export function EntityForm({ onSubmit, state, submitLabel, cancelHref, className = "max-w-4xl", children }: EntityFormProps) {
  return (
    <form onSubmit={onSubmit} noValidate className={className}>
      <UnsavedGuard when={state.isDirty && !state.isSubmitting} />
      <Panel>
        <div>{children}</div>
        <PanelFooter>
          <ErrorCount errors={state.errors} />
          <Button variant="outline" asChild>
            <Link href={cancelHref}>キャンセル</Link>
          </Button>
          <Button type="submit" disabled={state.isSubmitting}>
            {state.isSubmitting && <Loader2 className="animate-spin" />}
            {submitLabel}
          </Button>
        </PanelFooter>
      </Panel>
    </form>
  );
}

type SaveBarProps = {
  isDirty: boolean;
  isPending: boolean;
  onReset: () => void;
  /** 省略すると、フォームを送信する */
  onSave?: () => void;
  errors?: object;
};

/** 設定の画面の下に置く、保存と元に戻すボタン。変更したときだけ押せる */
export function SaveBar({ isDirty, isPending, onReset, onSave, errors = {} }: SaveBarProps) {
  return (
    <PanelFooter>
      <UnsavedGuard when={isDirty && !isPending} />
      <ErrorCount errors={errors} />
      <Button type="button" variant="outline" disabled={!isDirty || isPending} onClick={onReset}>
        元に戻す
      </Button>
      <Button type={onSave ? "button" : "submit"} disabled={!isDirty || isPending} onClick={onSave}>
        {isPending && <Loader2 className="animate-spin" />}
        変更を保存
      </Button>
    </PanelFooter>
  );
}

/** 画面の外にある項目のエラーにも気づけるように、保存ボタンの横に件数を示す */
function ErrorCount({ errors }: { errors: object }) {
  const count = countErrors(errors);
  if (count === 0) return null;
  return (
    <p className="mr-auto inline-flex items-center gap-1.5 text-[13px] font-medium text-danger">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      入力内容に確認が必要な項目が{count}件あります
    </p>
  );
}

function countErrors(errors: object): number {
  return Object.entries(errors).reduce((count, [key, error]) => {
    if (key === "ref" || !error || typeof error !== "object") return count;
    return count + ("message" in error && error.message ? 1 : countErrors(error));
  }, 0);
}
