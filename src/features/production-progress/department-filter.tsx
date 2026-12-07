import type { ReactNode } from "react";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { listDepartments } from "@/features/departments/service";

type DepartmentFilterProps = {
  path: string;
  params: Record<string, string> & { department: string };
  /** 絞り込んでも引き継ぐ項目 */
  keep?: string[];
  children?: ReactNode;
};

/** 部署で絞り込む。どの画面でも、同じ条件で集計する */
export async function DepartmentFilter({ path, params, keep = [], children }: DepartmentFilterProps) {
  const departments = await listDepartments();
  return (
    <div className="mb-5 [&>form]:rounded-b-lg [&>form]:border-b">
      <FilterBar pathname={path} state={params} keep={keep} submitLabel="表示">
        <FilterField id="department" label="担当部署">
          <FilterSelect
            id="department"
            name="department"
            defaultValue={params.department}
            options={[
              { value: "ALL", label: "すべて" },
              ...departments.map((row) => ({ value: row.id, label: row.name })),
            ]}
          />
        </FilterField>
        {children}
      </FilterBar>
    </div>
  );
}
