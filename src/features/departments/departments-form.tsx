"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import { EntityForm } from "@/components/common/form-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveDepartmentsAction } from "@/features/departments/actions";
import { departmentsSchema } from "@/features/departments/schema";
import { applyActionErrors } from "@/lib/form-errors";
import { useSend } from "@/lib/use-send";

type DepartmentsFormProps = { departments: { id: string; name: string; employeeCount: number }[] };

export function DepartmentsForm({ departments }: DepartmentsFormProps) {
  const router = useRouter();
  const send = useSend();
  const form = useForm({
    resolver: zodResolver(departmentsSchema),
    defaultValues: { departments: departments.map(({ id, name }) => ({ departmentId: id, name })) },
  });
  const { fields, append, remove, move } = useFieldArray({
    control: form.control,
    name: "departments",
  });
  const errors = form.formState.errors.departments;
  const countOf = (id: string) => departments.find((row) => row.id === id)?.employeeCount ?? 0;

  const onSubmit = form.handleSubmit(async (values) => {
    const result = await send(saveDepartmentsAction, values);
    if (!result.ok) return applyActionErrors(form, result);
    toast.success("部署を変更しました");
    router.push("/departments");
  });

  return (
    <EntityForm
      onSubmit={onSubmit}
      state={form.formState}
      submitLabel="変更を保存"
      cancelHref="/departments"
      className="max-w-2xl"
    >
      <ul className="divide-y">
        {fields.map((field, index) => {
          const count = countOf(field.departmentId);
          const message = errors?.[index]?.name?.message;
          return (
            <li key={field.id} className="flex items-start gap-2 px-6 py-3">
              <div className="flex-1">
                <Input
                  aria-label={`${index + 1}番目の部署名`}
                  aria-invalid={message ? true : undefined}
                  {...form.register(`departments.${index}.name`)}
                />
                {message && (
                  <p role="alert" className="mt-1 text-xs text-destructive">
                    {message}
                  </p>
                )}
              </div>
              <span className="w-14 pt-1.5 text-right text-sm text-muted-foreground tabular-nums">
                {count}名
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={index === 0}
                aria-label={`${index + 1}番目を上へ移動`}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={index === fields.length - 1}
                aria-label={`${index + 1}番目を下へ移動`}
                onClick={() => move(index, index + 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                // 社員がいる部署は削除できない
                disabled={count > 0}
                aria-label={`${index + 1}番目を削除`}
                onClick={() => remove(index)}
              >
                <Trash2 />
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="border-y px-6 py-4">
        <Button type="button" variant="outline" onClick={() => append({ departmentId: "", name: "" })}>
          <Plus />
          部署を追加
        </Button>
        {errors?.root?.message && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {errors.root.message}
          </p>
        )}
      </div>
    </EntityForm>
  );
}
