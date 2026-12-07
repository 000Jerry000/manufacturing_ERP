import { Download, Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { DataTable, type TableColumns } from "@/components/common/data-table";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField, Pagination, listHref } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ListParams = Record<string, string | number> & {
  sort: string;
  dir: string;
  page: number;
  size: number;
};

export type ListFilter =
  | { type: "text"; name: string; label: string }
  | { type: "date"; name: string; label: string }
  | { type: "month"; name: string; label: string }
  | { type: "select"; name: string; label: string; options: { value: string; label: string }[] };

type DataListProps<Row> = {
  title: string;
  description: string;
  trail: { label: string; href?: string }[];
  /** 一覧の URL。出力は「{path}/export」に同じ検索条件を渡す */
  path: string;
  params: ListParams;
  total: number;
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  filters: ListFilter[];
  columns: TableColumns<Row>;
  empty: string;
  /** 登録権限がない場合は省略する */
  create?: { href: string; label: string } | false;
  /** 見出しの右に追加する操作 */
  actions?: ReactNode;
  /** 検索条件の上に置く内容(切り替えタブや集計など) */
  children?: ReactNode;
  rowClassName?: (row: Row) => string | undefined;
};

/** 検索・並べ替え・ページ送り・出力を備えた、一覧画面の共通の形 */
export function DataList<Row>(props: DataListProps<Row>) {
  const { path, params, filters, create } = props;
  const exportPath = `${path}/export`;
  return (
    <>
      <PageHeader
        title={props.title}
        description={props.description}
        trail={props.trail}
        actions={
          <>
            {props.actions}
            <Button variant="outline" asChild>
              <a href={listHref(exportPath, params)} download>
                <Download />
                CSV出力
              </a>
            </Button>
            <Button variant="outline" asChild>
              <a href={listHref(exportPath, params, { format: "xlsx" })} download>
                <Download />
                Excel出力
              </a>
            </Button>
            {create && (
              <Button asChild>
                <Link href={create.href}>
                  <Plus />
                  {create.label}
                </Link>
              </Button>
            )}
          </>
        }
      />
      {props.children}

      <FilterBar pathname={path} state={params} keep={["sort", "dir", "size"]}>
        {filters.map((filter) => (
          <FilterField key={filter.name} id={filter.name} label={filter.label}>
            {filter.type === "select" ? (
              <FilterSelect
                id={filter.name}
                name={filter.name}
                defaultValue={String(params[filter.name])}
                options={filter.options}
              />
            ) : (
              <Input
                id={filter.name}
                name={filter.name}
                type={filter.type}
                defaultValue={params[filter.name]}
                maxLength={filter.type === "text" ? 100 : undefined}
                className={filter.type === "text" ? "w-72" : "w-40"}
              />
            )}
          </FilterField>
        ))}
      </FilterBar>

      <div className="rounded-b-lg border bg-card">
        <DataTable
          columns={props.columns}
          rows={props.rows}
          rowKey={props.rowKey}
          empty={props.empty}
          sorting={{ path, state: params }}
          rowClassName={props.rowClassName}
        />
        <Pagination pathname={path} state={params} total={props.total} />
      </div>
    </>
  );
}

/** 一覧の主項目。詳細画面へのリンク */
export function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-primary hover:underline">
      {children}
    </Link>
  );
}
