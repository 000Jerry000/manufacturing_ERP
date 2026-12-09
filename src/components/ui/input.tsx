import type { ComponentProps } from "react"
import { InputBase } from "@/components/ui/input-base"
import { DateInput, MonthInput, NumberInput, TimeInput } from "@/components/ui/typed-input"

/**
 * 入力欄。日付・月・時刻と、数値(inputMode が decimal か numeric)は、ブラウザーの設定に左右されない専用の欄にする。
 * 専用の欄は React の値で動くため、React Hook Form の register ではなく、useController の field を渡すこと。
 */
export function Input({ type, ...props }: ComponentProps<"input">) {
  switch (type) {
    case "date":
      return <DateInput {...props} />
    case "month":
      return <MonthInput {...props} />
    case "time":
      return <TimeInput {...props} />
    case undefined:
    case "text":
      if (props.inputMode === "decimal" || props.inputMode === "numeric") return <NumberInput {...props} />
  }
  return <InputBase type={type} {...props} />
}
