"use client"

import { CalendarDays } from "lucide-react"
import { type ChangeEvent, type ComponentProps, type FocusEvent, type KeyboardEvent, type ReactNode, useState } from "react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"
import { Calendar, MonthGrid } from "@/components/ui/calendar"
import { InputBase } from "@/components/ui/input-base"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { businessToday } from "@/lib/format"
import { groupedNumber, parseDateText, parseMonthText, parseTimeText, plainNumber, slashed } from "@/lib/input-text"
import { cn } from "@/lib/utils"

/**
 * 日付・月・時刻・数値の入力欄。Input が種類を見て選ぶので、画面からは直接使わない。
 * 表示は日本の書式にそろえ、値は「2026-12-08」や「1200.5」のような決まった形で渡す。
 * 読み取れない文字は、そのまま値にする。空欄として保存せず、検証でエラーにするため。
 */

type Props = Omit<ComponentProps<"input">, "type">

type Format = {
  /** 打ち込んだ文字から値を求める */
  parse: (text: string) => string
  /** 入力していないときに表示する文字 */
  display: (value: string) => string
  /** 入力を始めたときに表示する文字。省略すると display と同じ */
  edit?: (value: string) => string
}

const same = (value: string) => value

function useTypedInput(
  { value, defaultValue, name, onChange, onFocus, onBlur }: Props,
  { parse, display, edit = display }: Format,
) {
  const [inner, setInner] = useState(String(defaultValue ?? ""))
  // 打ち込んでいる間は文字をそのまま見せ、離れたときに書式をそろえる
  const [draft, setDraft] = useState<string | null>(null)
  const current = value === undefined ? inner : String(value)

  const emit = (next: string) => {
    setInner(next)
    const target = { name, value: next }
    onChange?.({ type: "change", target, currentTarget: target } as ChangeEvent<HTMLInputElement>)
  }

  return {
    current,
    /** カレンダーで選んだときなど、打ち込まずに値を決める */
    pick: (next: string) => {
      setDraft(null)
      emit(next)
    },
    /** フォームの送信には、表示している文字ではなく値を使う */
    hidden: name && <input type="hidden" name={name} value={current} />,
    inputProps: {
      autoComplete: "off",
      value: draft ?? display(current),
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        setDraft(event.target.value)
        emit(parse(event.target.value))
      },
      onFocus: (event: FocusEvent<HTMLInputElement>) => {
        const input = event.currentTarget
        onFocus?.(event)
        if (input.readOnly) return
        // 桁区切りを外した文字に替えてから、すぐに打ち直せるように全体を選ぶ
        flushSync(() => setDraft(edit(current)))
        input.select()
      },
      onBlur: (event: FocusEvent<HTMLInputElement>) => {
        setDraft(null)
        onBlur?.(event)
      },
    },
  }
}

const numberFormat: Format = { parse: plainNumber, display: groupedNumber, edit: same }

/** 右にそろえ、入力していないときは桁区切りを付ける */
export function NumberInput({ className, name, ...props }: Props) {
  const { inputProps, hidden } = useTypedInput({ name, ...props }, numberFormat)
  return (
    <>
      <InputBase inputMode="decimal" {...props} defaultValue={undefined} {...inputProps} className={cn("text-right tabular-nums", className)} />
      {hidden}
    </>
  )
}

const timeFormat: Format = { parse: (text) => parseTimeText(text) ?? text.trim(), display: same }

/** 「830」と打つと「08:30」になる */
export function TimeInput({ className, name, ...props }: Props) {
  const { inputProps, hidden } = useTypedInput({ name, ...props }, timeFormat)
  return (
    <>
      <InputBase
        inputMode="numeric"
        placeholder="--:--"
        maxLength={8}
        {...props}
        defaultValue={undefined}
        {...inputProps}
        className={cn("tabular-nums", className)}
      />
      {hidden}
    </>
  )
}

const dateFormat: Format = { parse: (text) => parseDateText(text, businessToday()) ?? text.trim(), display: slashed }
const monthFormat: Format = { parse: (text) => parseMonthText(text, businessToday()) ?? text.trim(), display: slashed }

export function DateInput({ min, max, ...props }: Props) {
  return (
    <PickerInput
      {...props}
      format={dateFormat}
      placeholder={props.placeholder ?? "年/月/日"}
      today={{ label: "今日", value: () => businessToday() }}
      panel={(value, select) => (
        <Calendar
          value={parseDateText(value, businessToday()) ?? ""}
          min={min ? String(min) : undefined}
          max={max ? String(max) : undefined}
          onSelect={select}
        />
      )}
    />
  )
}

export function MonthInput(props: Props) {
  return (
    <PickerInput
      {...props}
      format={monthFormat}
      placeholder={props.placeholder ?? "年/月"}
      today={{ label: "今月", value: () => businessToday().slice(0, 7) }}
      panel={(value, select) => <MonthGrid value={value} onSelect={select} />}
    />
  )
}

type PickerInputProps = Props & {
  format: Format
  today: { label: string; value: () => string }
  panel: (value: string, select: (value: string) => void) => ReactNode
}

/** 打ち込むことも、カレンダーから選ぶこともできる欄。下矢印キーでカレンダーを開く */
function PickerInput({ className, name, format, today, panel, ...props }: PickerInputProps) {
  const [open, setOpen] = useState(false)
  const { current, pick, hidden, inputProps } = useTypedInput({ name, ...props }, format)
  const locked = props.disabled || props.readOnly
  const select = (value: string) => {
    pick(value)
    setOpen(false)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" || locked) return
    event.preventDefault()
    setOpen(true)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className={cn("relative w-full min-w-0", className)}>
          <InputBase
            inputMode="numeric"
            maxLength={12}
            {...props}
            defaultValue={undefined}
            {...inputProps}
            onKeyDown={onKeyDown}
            className="pr-8 tabular-nums pointer-coarse:pr-10"
          />
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={locked}
              aria-label="カレンダーを開く"
              className="absolute top-1/2 right-0.5 -translate-y-1/2 text-muted-foreground"
            >
              <CalendarDays />
            </Button>
          </PopoverTrigger>
          {hidden}
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" className="w-auto gap-0 p-0" onOpenAutoFocus={(event) => event.preventDefault()}>
        {panel(current, select)}
        <div className="flex justify-between border-t px-3 py-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => select("")}>
            クリア
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => select(today.value())}>
            {today.label}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
