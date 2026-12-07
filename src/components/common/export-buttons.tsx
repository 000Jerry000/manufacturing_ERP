import { Download } from "lucide-react";
import { listHref } from "@/components/common/list-controls";
import { Button } from "@/components/ui/button";

type ExportButtonsProps = {
  /** exportTable を使う Route Handler の URL */
  path: string;
  /** 画面と同じ検索条件 */
  params?: Record<string, string | number>;
};

export function ExportButtons({ path, params = {} }: ExportButtonsProps) {
  return (
    <>
      <Button variant="outline" asChild>
        <a href={listHref(path, params)} download>
          <Download />
          CSV出力
        </a>
      </Button>
      <Button variant="outline" asChild>
        <a href={listHref(path, params, { format: "xlsx" })} download>
          <Download />
          Excel出力
        </a>
      </Button>
    </>
  );
}
