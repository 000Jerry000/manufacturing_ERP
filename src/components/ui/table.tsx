"use client"

import * as React from "react"
import { cn } from "cn"

/**
 * 表が枠の幅に収まるかどうかと、左右に隠れた列があるかどうかを、枠の属性で表す。
 * 見出しの固定(data-fits)、最初の列の影(data-scrolled)、右端の影(data-more)に使う。
 */
function useTableOverflow() {
  const frame = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const scroller = frame.current?.firstElementChild
    const table = scroller?.querySelector("table")
    if (!frame.current || !scroller || !table) return
    const element = frame.current
    const measure = () => {
      const hidden = table.offsetWidth - scroller.clientWidth
      element.toggleAttribute("data-fits", hidden <= 0)
      element.toggleAttribute("data-scrolled", hidden > 0 && scroller.scrollLeft > 0)
      element.toggleAttribute("data-more", hidden - scroller.scrollLeft > 1)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    observer.observe(table)
    scroller.addEventListener("scroll", measure, { passive: true })
    return () => {
      observer.disconnect()
      scroller.removeEventListener("scroll", measure)
    }
  }, [])
  return frame
}

type TableProps = React.ComponentProps<"table"> & { containerClassName?: string }

function Table({ className, containerClassName, ...props }: TableProps) {
  const frame = useTableOverflow()
  return (
    <div ref={frame} className="group/table relative w-full">
      <div data-slot="table-container" className={cn("relative w-full overflow-x-auto", containerClassName)}>
        <table
          data-slot="table"
          className={cn("w-full caption-bottom text-[13px]", className)}
          {...props}
        />
      </div>
      <div
        aria-hidden="true"
        data-print="hidden"
        className="pointer-events-none absolute inset-y-0 right-0 z-[2] w-5 bg-linear-to-l from-[rgb(16_35_63/0.14)] to-transparent opacity-0 transition-opacity group-data-more/table:opacity-100"
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("bg-surface [&_tr]:border-b [&_tr]:bg-surface", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-surface font-medium [&>tr]:bg-surface [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b bg-card transition-colors hover:bg-row-hover data-[state=selected]:bg-accent",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-8 px-(--cell-x) text-left first:pl-4 last:pr-4 align-middle text-xs font-bold whitespace-nowrap text-neutral",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "px-(--cell-x) py-1.5 align-middle first:pl-4 last:pr-4 leading-5 whitespace-nowrap",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
