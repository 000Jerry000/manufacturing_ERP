"use client"

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { businessToday } from "@/lib/format"
import { calendarWeeks } from "@/lib/input-text"
import { cn } from "@/lib/utils"
import { addCalendarDays, addMonths, monthLabel, monthRange, weekdayLabel } from "@/lib/work-calendar"

type CalendarProps = {
  /** 選んでいる日(YYYY-MM-DD)。なければ空 */
  value: string
  onSelect: (isoDate: string) => void
  min?: string
  max?: string
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"]
const weekendClass = (index: number) => (index === 0 ? "text-danger" : index === 6 ? "text-link" : undefined)

/** 同じ日がない月では、その月の末日にする */
function sameDayIn(month: string, isoDate: string) {
  const last = monthRange(month).to
  const target = `${month}${isoDate.slice(7)}`
  return target > last ? last : target
}

/** 1 か月のカレンダー。矢印キーで日を、PageUp と PageDown で月を移動する */
export function Calendar({ value, onSelect, min, max }: CalendarProps) {
  const today = businessToday()
  const [focused, setFocused] = useState(value || today)
  const gridRef = useRef<HTMLTableElement>(null)
  const month = focused.slice(0, 7)
  const isDisabled = (date: string) => (!!min && date < min) || (!!max && date > max)

  useEffect(() => {
    gridRef.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus()
  }, [focused])

  const onKeyDown = (event: KeyboardEvent) => {
    const next = {
      ArrowLeft: () => addCalendarDays(focused, -1),
      ArrowRight: () => addCalendarDays(focused, 1),
      ArrowUp: () => addCalendarDays(focused, -7),
      ArrowDown: () => addCalendarDays(focused, 7),
      PageUp: () => sameDayIn(addMonths(month, -1), focused),
      PageDown: () => sameDayIn(addMonths(month, 1), focused),
      Home: () => monthRange(month).from,
      End: () => monthRange(month).to,
    }[event.key]
    if (!next) return
    event.preventDefault()
    setFocused(next())
  }

  const step = (count: number, label: string, icon: React.ReactNode) => (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      onClick={() => setFocused(sameDayIn(addMonths(month, count), focused))}
    >
      {icon}
    </Button>
  )

  return (
    <div className="p-3">
      <div className="flex items-center justify-between">
        <span>
          {step(-12, "前の年", <ChevronsLeft />)}
          {step(-1, "前の月", <ChevronLeft />)}
        </span>
        <span aria-live="polite" className="text-sm font-bold tabular-nums">
          {monthLabel(month)}
        </span>
        <span>
          {step(1, "次の月", <ChevronRight />)}
          {step(12, "次の年", <ChevronsRight />)}
        </span>
      </div>
      <table ref={gridRef} role="grid" aria-label={monthLabel(month)} onKeyDown={onKeyDown} className="mt-1">
        <thead>
          <tr>
            {WEEKDAYS.map((label, index) => (
              <th key={label} scope="col" className={cn("size-8 text-xs font-medium", weekendClass(index))}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {calendarWeeks(month).map((week) => (
            <tr key={week[0]}>
              {week.map((date, index) => (
                <td key={date} role="gridcell" aria-selected={date === value} className="p-0">
                  <button
                    type="button"
                    tabIndex={date === focused ? 0 : -1}
                    disabled={isDisabled(date)}
                    aria-label={`${monthLabel(date)}${Number(date.slice(8))}日(${weekdayLabel(date)})`}
                    aria-current={date === today ? "date" : undefined}
                    onClick={() => onSelect(date)}
                    className={cn(
                      "size-8 rounded-md text-[13px] tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 pointer-coarse:size-10",
                      weekendClass(index),
                      !date.startsWith(month) && "text-muted-foreground/60",
                      date === today && "font-bold ring-1 ring-control-hover",
                      date === value && "bg-primary font-bold text-primary-foreground hover:bg-primary-hover",
                    )}
                  >
                    {Number(date.slice(8))}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 年ごとに 12 か月を並べた一覧 */
export function MonthGrid({ value, onSelect }: { value: string; onSelect: (month: string) => void }) {
  const current = businessToday().slice(0, 7)
  const [year, setYear] = useState(Number((value || current).slice(0, 4)))
  return (
    <div className="w-60 p-3">
      <div className="flex items-center justify-between">
        <Button type="button" variant="ghost" size="icon-sm" aria-label="前の年" onClick={() => setYear(year - 1)}>
          <ChevronLeft />
        </Button>
        <span aria-live="polite" className="text-sm font-bold tabular-nums">{year}年</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="次の年" onClick={() => setYear(year + 1)}>
          <ChevronRight />
        </Button>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1">
        {Array.from({ length: 12 }, (_, index) => {
          const month = `${year}-${String(index + 1).padStart(2, "0")}`
          return (
            <button
              key={month}
              type="button"
              aria-label={monthLabel(month)}
              aria-pressed={month === value}
              onClick={() => onSelect(month)}
              className={cn(
                "h-9 rounded-md text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11",
                month === current && "font-bold ring-1 ring-control-hover",
                month === value && "bg-primary font-bold text-primary-foreground hover:bg-primary-hover",
              )}
            >
              {index + 1}月
            </button>
          )
        })}
      </div>
    </div>
  )
}
