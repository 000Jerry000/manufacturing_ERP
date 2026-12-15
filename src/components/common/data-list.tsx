import { Plus } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import type { BulkActionItem } from "@/components/common/bulk-action-button";
import type { Trail } from "@/components/common/breadcrumbs";
import type { TableColumns } from "@/components/common/data-table";
import { EmptyState } from "@/components/common/empty-state";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField, Pagination } from "@/components/common/list-controls";
import { ListTable } from "@/components/common/list-table";
import { PageHeader } from "@/components/common/page-header";
import { Panel } from "@/components/common/panel";
import { sortStateOf } from "@/components/common/sort-head";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BulkTarget } from "@/lib/bulk";
import { listHref } from "@/lib/list-href";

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

/** 選択した行をまとめて処理する操作。行ごとの対象は、この操作ができる行だけに限る */
export type BulkAction<Row> = Omit<BulkActionItem, "targets"> & {
  /** この行を対象にできないときは null */
  target: (row: Row) => BulkTarget | null;
};

type DataListProps<Row> = {
  title: string;
  description: string;
  /** 業務のグループと、この一覧の間にある画面 */
  trail?: Trail;
  /** 一覧の URL。出力は「{path}/export」に同じ検索条件を渡す */
  path: string;
  params: ListParams;
  total: number;
  rows: readonly Row[];
  /** 選択した行の出力にも使うため、出力の行と同じ値にする(exportTable の rowKey) */
  rowKey: (row: Row) => string;
  /** 選択欄の読み上げや、まとめて処理する対象の確認に使う名前 */
  rowName: (row: Row) => string;
  filters: ListFilter[];
  columns: TableColumns<Row>;
  empty: string;
  /** 登録権限がない場合は省略する */
  create?: { href: string; label: string } | false;
  /** 見出しの右に追加する操作 */
  actions?: ReactNode;
  /** 選択した行をまとめて処理する操作。権限がない場合は false にする */
  bulkActions?: readonly (BulkAction<Row> | false)[];
  /** 件数の横に示す、検索条件に一致するすべての行の合計 */
  summary?: ReactNode;
  /** 検索条件の上に置く内容(切り替えタブや集計など) */
  children?: ReactNode;
  rowClassName?: (row: Row) => string | undefined;
};

/** 検索・並べ替え・ページ送り・選択・列の切り替え・出力を備えた、一覧画面の共通の形 */
export async function DataList<Row>(props: DataListProps<Row>) {
  const { path, params, total, rows, rowKey, rowName, filters, create } = props;
  const columns = props.columns.filter((column) => !!column);
  const cookieName = `columns${path.replaceAll("/", "_")}`;
  const hidden = (await cookies()).get(cookieName)?.value.split(",") ?? [];
  const bulkActions = (props.bulkActions ?? [])
    .filter((action) => !!action)
    .map(({ target, ...action }) => ({
      ...action,
      targets: Object.fromEntries(
        rows.flatMap((row) => {
          const found = target(row);
          return found ? [[rowKey(row), { ...found, name: rowName(row) }]] : [];
        }),
      ),
    }))
    // この一覧に対象の行がなければ、押せないボタンを出さない
    .filter((action) => Object.keys(action.targets).length > 0);

  return (
    <>
      <PageHeader
        title={props.title}
        description={props.description}
        trail={props.trail}
        actions={
          <>
            {props.actions}
            <ExportButtons path={`${path}/export`} params={params} />
            {create && <CreateButton {...create} />}
          </>
        }
      />
      {props.children}

      <ListFilters path={path} params={params} filters={filters} />

      <Panel>
        <ListTable
          scope={JSON.stringify(params)}
          total={total}
          summary={props.summary}
          heads={columns.map(({ label, align, className, sortKey }) => ({
            label,
            align,
            className,
            sort: sortKey ? sortStateOf(path, params, sortKey) : undefined,
          }))}
          rows={rows.map((row) => ({
            key: rowKey(row),
            name: rowName(row),
            cells: columns.map((column) => <Fragment key={column.label}>{column.value(row)}</Fragment>),
            className: props.rowClassName?.(row),
          }))}
          empty={<ListEmpty {...props} />}
          columnCookie={{ name: cookieName, path }}
          defaultHidden={columns.map(({ label }) => label).filter((label) => hidden.includes(label))}
          exportPath={`${path}/export`}
          exportParams={params}
          bulkActions={bulkActions}
        />
        <Pagination pathname={path} state={params} total={total} />
      </Panel>
    </>
  );
}

function CreateButton({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild>
      <Link href={href}>
        <Plus />
        {label}
      </Link>
    </Button>
  );
}

function ListEmpty<Row>({ path, params, total, filters, empty, create }: DataListProps<Row>) {
  const link = (href: string, label: string) => (
    <Button variant="outline" asChild>
      <Link href={href}>{label}</Link>
    </Button>
  );
  // 表示している間に行が減り、開いているページがなくなった場合
  if (total > 0) {
    return (
      <EmptyState action={link(listHref(path, params, { page: 1 }), "最初のページを表示")}>
        このページに表示するものはありません。
      </EmptyState>
    );
  }
  const isFiltered = filters.some(({ name, type }) => type !== "month" && !["", "ALL"].includes(String(params[name])));
  return (
    <EmptyState action={isFiltered ? link(path, "検索条件をクリア") : create && <CreateButton {...create} />}>
      {empty}
    </EmptyState>
  );
}

type ListFiltersProps = {
  path: string;
  params: Record<string, string | number>;
  filters: readonly ListFilter[];
};

/** 一覧の検索条件。DataList を使わず、独自の表を置く画面でも使う */
export function ListFilters({ path, params, filters }: ListFiltersProps) {
  return (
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
  );
}

/** 一覧の主項目。詳細画面へのリンク */
export function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-link hover:underline">
      {children}
    </Link>
  );
}
