import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listHref } from "@/lib/list-href";

type ExportButtonsProps = {
  /** exportTable を使う Route Handler の URL */
  path: string;
  /** 画面と同じ検索条件 */
  params?: Record<string, string | number>;
  size?: "default" | "sm";
  /** 画面に複数の表があるときなど、出力する内容を区別する名前 */
  label?: string;
};

const FORMATS = [
  { label: "CSV", changes: {} },
  { label: "Excel", changes: { format: "xlsx" } },
  { label: "PDF", changes: { format: "pdf" } },
] as const;

/** PDF はブラウザーで開き、CSV と Excel はダウンロードする */
export function ExportButtons({ path, params = {}, size = "default", label: target }: ExportButtonsProps) {
  return (
    <div role="group" aria-label={target ? `${target}の出力` : "出力"} className="flex">
      {FORMATS.map(({ label, changes }, index) => (
        <Button
          key={label}
          variant="outline"
          size={size}
          asChild
          className="rounded-none border-l-0 px-3 first:rounded-l-md first:border-l last:rounded-r-md focus-visible:z-10"
        >
          <a
            href={listHref(path, params, changes)}
            aria-label={target ? `${target}を${label}で出力` : `${label}出力`}
            {...(label === "PDF" ? { target: "_blank", rel: "noopener" } : { download: true })}
          >
            {index === 0 && <Download />}
            {label}
          </a>
        </Button>
      ))}
    </div>
  );
}
