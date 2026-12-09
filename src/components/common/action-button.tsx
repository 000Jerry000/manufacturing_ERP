"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ComponentProps, type FormEvent, type ReactNode, useState, useTransition } from "react";
import { toast } from "sonner";
import { FormField, fieldAria } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import { useSend } from "@/lib/use-send";

export type ActionField = {
  name: string;
  label: string;
  type?: "text" | "date" | "month" | "time" | "decimal" | "textarea" | "select";
  required?: boolean;
  defaultValue?: string;
  hint?: string;
  suffix?: string;
  options?: { value: string; label: string }[];
};

type ActionButtonProps = {
  /** サーバーアクション。input に、ダイアログで入力した項目を加えて呼び出す */
  action: (input: never) => Promise<ActionResult<unknown>>;
  input: Record<string, unknown>;
  /** ボタンの内容(アイコンと文言) */
  children: ReactNode;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  /** 取り消しにくい操作や、追加の入力が必要な操作で指定する */
  dialog?: {
    title: string;
    description?: string;
    confirmLabel: string;
    destructive?: boolean;
    fields?: ActionField[];
  };
  /** 完了時のメッセージ。結果によって変わる場合は、アクションが message を返す */
  success: string;
  /** 完了後に移動する画面。アクションが href を返した場合はそちらを優先する */
  redirectTo?: string;
};

/**
 * 承認・取消・出荷確定など、伝票の状態を変えるボタン。
 * 詳細画面(サーバーコンポーネント)から、アクションと入力項目を渡すだけで使える。
 */
export function ActionButton({
  action,
  input,
  children,
  variant = "outline",
  size,
  dialog,
  success,
  redirectTo,
}: ActionButtonProps) {
  const router = useRouter();
  const send = useSend();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  const run = (values: Record<string, unknown>) =>
    startTransition(async () => {
      const result = await send(action, { ...input, ...values } as never);
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
        return;
      }
      setOpen(false);
      const data = result.data as { href?: string; message?: string } | undefined;
      toast.success(data?.message ?? success);
      const href = data?.href ?? redirectTo;
      if (href) router.push(href);
    });

  const spinner = isPending && <Loader2 className="animate-spin" />;
  if (!dialog) {
    return (
      <Button variant={variant} size={size} disabled={isPending} onClick={() => run({})}>
        {children}
        {spinner}
      </Button>
    );
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    run(Object.fromEntries(new FormData(event.currentTarget)));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setErrors({});
      }}
    >
      <DialogTrigger asChild>
        <Button variant={variant} size={size}>
          {children}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{dialog.title}</DialogTitle>
            <DialogDescription className={dialog.description ? undefined : "sr-only"}>
              {dialog.description ?? "内容を確認してください"}
            </DialogDescription>
          </DialogHeader>
          {dialog.fields?.map((field) => (
            <FormField
              key={field.name}
              id={`action-${field.name}`}
              label={field.label}
              required={field.required}
              hint={field.hint}
              error={errors[field.name]}
            >
              <div className="flex items-center gap-2">
                <ActionInput field={field} error={errors[field.name]} />
                {field.suffix && (
                  <span className="shrink-0 text-sm text-muted-foreground">{field.suffix}</span>
                )}
              </div>
            </FormField>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              キャンセル
            </Button>
            <Button
              type="submit"
              variant={dialog.destructive ? "destructive" : "default"}
              disabled={isPending}
            >
              {spinner}
              {dialog.confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ActionInput({ field, error }: { field: ActionField; error?: string }) {
  const common = {
    ...fieldAria(`action-${field.name}`, error, field.hint),
    name: field.name,
    defaultValue: field.defaultValue ?? "",
  };
  switch (field.type) {
    case "textarea":
      return <Textarea {...common} maxLength={500} />;
    case "select":
      return (
        <Select name={field.name} defaultValue={field.defaultValue}>
          <SelectTrigger className="w-full" {...fieldAria(common.id, error, field.hint)}>
            <SelectValue placeholder="選択してください" />
          </SelectTrigger>
          <SelectContent>
            {field.options?.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "decimal":
      return <Input {...common} inputMode="decimal" className="text-right tabular-nums" />;
    default:
      return <Input {...common} type={field.type ?? "text"} />;
  }
}
