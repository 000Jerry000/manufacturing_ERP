import { Network } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActiveBadge } from "@/components/common/active-badge";
import { FilterSelect } from "@/components/common/filter-select";
import {
  EmptyRow,
  FilterBar,
  FilterField,
  Pagination,
  SortableHead,
  listHref,
} from "@/components/common/list-controls";
import { MasterListHeader } from "@/components/common/master-list-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listDepartments } from "@/features/departments/service";
import { listEmployees } from "@/features/employees/queries";
import { EMPLOYMENT_TYPE_LABELS, employeeListSchema } from "@/features/employees/schema";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "社員" };

const PATH = "/employees";

export default async function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  const user = await requirePermission("employees.view");
  const params = employeeListSchema.parse(await searchParams);
  const [{ total, rows }, departments] = await Promise.all([listEmployees(params), listDepartments()]);
  const canEdit = user.permissions.has("employees.edit");

  return (
    <>
      <MasterListHeader
        title="社員"
        description="社員の所属と在籍状況を管理します。作業実績と勤怠の記録にも使います。"
        group="人事・勤怠"
        exportHref={listHref("/employees/export", params)}
        create={canEdit ? { href: "/employees/new", label: "社員を登録" } : undefined}
      >
        {canEdit && (
          <Button variant="outline" asChild>
            <Link href="/employees/departments">
              <Network />
              部署の設定
            </Link>
          </Button>
        )}
      </MasterListHeader>

      <FilterBar pathname={PATH} state={params} keep={["sort", "dir", "size"]}>
        <FilterField id="q" label="社員番号・氏名・フリガナ・役職">
          <Input id="q" name="q" defaultValue={params.q} maxLength={100} className="w-72" />
        </FilterField>
        <FilterField id="department" label="部署">
          <FilterSelect
            id="department"
            name="department"
            defaultValue={params.department}
            options={[
              { value: "ALL", label: "すべて" },
              ...departments.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        </FilterField>
        <FilterField id="status" label="在籍状況">
          <FilterSelect
            id="status"
            name="status"
            defaultValue={params.status}
            options={[
              { value: "active", label: "在籍中" },
              { value: "retired", label: "退職" },
              { value: "all", label: "すべて" },
            ]}
          />
        </FilterField>
      </FilterBar>

      <div className="rounded-b-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead pathname={PATH} state={params} sortKey="code">
                社員番号
              </SortableHead>
              <SortableHead pathname={PATH} state={params} sortKey="nameKana">
                氏名
              </SortableHead>
              <TableHead>部署</TableHead>
              <TableHead>役職</TableHead>
              <TableHead>雇用形態</TableHead>
              <SortableHead pathname={PATH} state={params} sortKey="hireDate">
                入社日
              </SortableHead>
              <TableHead>在籍状況</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <EmptyRow colSpan={7}>条件に一致する社員はいません。検索条件を変えてお試しください。</EmptyRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="tabular-nums">{row.code}</TableCell>
                <TableCell>
                  <Link href={`/employees/${row.id}`} className="font-medium text-primary hover:underline">
                    {row.name}
                  </Link>
                  <span className="ml-2 text-xs text-muted-foreground">{row.nameKana}</span>
                </TableCell>
                <TableCell>{row.department.name}</TableCell>
                <TableCell>{row.position || "–"}</TableCell>
                <TableCell>{EMPLOYMENT_TYPE_LABELS[row.employmentType]}</TableCell>
                <TableCell className="tabular-nums">{formatDate(row.hireDate)}</TableCell>
                <TableCell>
                  <ActiveBadge isActive={!row.retirementDate} activeLabel="在籍中" inactiveLabel="退職" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination pathname={PATH} state={params} total={total} />
      </div>
    </>
  );
}
