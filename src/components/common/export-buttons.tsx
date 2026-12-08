import { Download } from "lucide-react";
import { listHref } from "@/components/common/list-controls";
import { Button } from "@/components/ui/button";

type ExportButtonsProps = {
  /** exportTable を使う Route Handler の URL */
  path: string;
  /** 画面と同じ検索条件 */
  params?: Record<string, string | number>;
};

const FORMATS = [
  { label: "CSV", changes: {} },
  { label: "Excel", changes: { format: "xlsx" } },
  { label: "PDF", changes: { format: "pdf" } },
] as const;

/** PDF はブラウザーで開き、CSV と Excel はダウンロードする */
export function ExportButtons({ path, params = {} }: ExportButtonsProps) {
  return (
    <div role="group" aria-label="出力" className="flex">
      {FORMATS.map(({ label, changes }, index) => (
        <Button
          key={label}
          variant="outline"
          asChild
          className="rounded-none border-l-0 px-3 first:rounded-l-md first:border-l last:rounded-r-md focus-visible:z-10"
        >
          <a
            href={listHref(path, params, changes)}
            aria-label={`${label}出力`}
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
