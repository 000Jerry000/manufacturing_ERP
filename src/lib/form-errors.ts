import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import { toast } from "sonner";

/** サーバー側の検証結果を、該当する入力項目とトーストに反映する */
export function applyActionErrors<T extends FieldValues, C, O>(
  form: UseFormReturn<T, C, O>,
  result: { error: string; fieldErrors?: Record<string, string> },
) {
  const names = Object.keys(form.getValues());
  let shouldFocus = true;
  for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
    // 更新時は { userId, values: {...} } の形で送るため、接頭辞を取り除いて照合する
    const name = path.replace(/^values\./, "");
    if (names.includes(name.split(".")[0]!)) {
      form.setError(name as Path<T>, { type: "server", message }, { shouldFocus });
      shouldFocus = false;
    }
  }
  toast.error(result.error);
}
