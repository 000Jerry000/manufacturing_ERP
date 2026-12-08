import "server-only";
import { businessToday, fromIsoDate } from "@/lib/format";
import type { Permission } from "@/lib/permissions";
import { db } from "@/server/db";

/** マスタの一覧。登録の状況をまとめ、それぞれの管理画面を開く入り口にする */

type Summary = { total: number; inactive: number | null; updatedAt: Date | null };

type Master = {
  label: string;
  href: string;
  description: string;
  view: Permission;
  edit: Permission;
  load: () => Promise<Summary>;
};

const all = { _count: { _all: true }, _max: { updatedAt: true } } as const;
type Aggregate = { _count: { _all: number }; _max: { updatedAt: Date | null } };

/** inactive は、使用停止や取引停止など、新しい記録では選べないものの数。止める仕組みのないマスタでは省略する */
async function summarize(rows: Promise<Aggregate>, inactive?: Promise<number>): Promise<Summary> {
  const [{ _count, _max }, stopped] = await Promise.all([rows, inactive ?? null]);
  return { total: _count._all, inactive: stopped, updatedAt: _max.updatedAt };
}

const stopped = { where: { isActive: false } } as const;

export const MASTER_GROUPS: readonly { label: string; masters: readonly Master[] }[] = [
  {
    label: "取引先",
    masters: [
      {
        label: "得意先",
        href: "/customers",
        description: "請求先、締日と支払条件、与信限度額",
        view: "customers.view",
        edit: "customers.edit",
        load: () => summarize(db.customer.aggregate(all), db.customer.count(stopped)),
      },
      {
        label: "仕入先",
        href: "/suppliers",
        description: "材料の仕入先と外注先、支払条件",
        view: "suppliers.view",
        edit: "suppliers.edit",
        load: () => summarize(db.supplier.aggregate(all), db.supplier.count(stopped)),
      },
    ],
  },
  {
    label: "品目",
    masters: [
      {
        label: "製品",
        href: "/products",
        description: "図番、標準販売単価、標準原価",
        view: "products.view",
        edit: "products.edit",
        load: () =>
          summarize(
            db.item.aggregate({ ...all, where: { type: "PRODUCT" } }),
            db.item.count({ where: { type: "PRODUCT", isActive: false } }),
          ),
      },
      {
        label: "製品の区分",
        href: "/product-categories",
        description: "製品の絞り込みと集計に使う区分",
        view: "products.view",
        edit: "products.edit",
        load: () => summarize(db.productCategory.aggregate(all), db.productCategory.count(stopped)),
      },
      {
        label: "材料",
        href: "/materials",
        description: "材質と寸法、標準仕入先、発注点",
        view: "materials.view",
        edit: "materials.edit",
        load: () =>
          summarize(
            db.item.aggregate({ ...all, where: { type: "MATERIAL" } }),
            db.item.count({ where: { type: "MATERIAL", isActive: false } }),
          ),
      },
      {
        label: "材料の区分",
        href: "/material-categories",
        description: "材料の絞り込みと集計に使う区分",
        view: "materials.view",
        edit: "materials.edit",
        load: () => summarize(db.materialCategory.aggregate(all), db.materialCategory.count(stopped)),
      },
    ],
  },
  {
    label: "生産",
    masters: [
      {
        label: "部品構成",
        href: "/boms",
        description: "製品に使う部材と数量。版と適用日で管理",
        view: "products.view",
        edit: "products.edit",
        load: () => summarize(db.bom.aggregate(all)),
      },
      {
        label: "工程順序",
        href: "/routings",
        description: "製品を作る工程の順番と標準時間",
        view: "products.view",
        edit: "products.edit",
        load: () => summarize(db.routing.aggregate(all)),
      },
      {
        label: "工程マスタ",
        href: "/process-master",
        description: "工程の種類、1日の能力、外注の区別",
        view: "processes.view",
        edit: "processes.edit",
        load: () => summarize(db.process.aggregate(all), db.process.count(stopped)),
      },
      {
        label: "稼働日カレンダー",
        href: "/calendar",
        description: "会社の休業日と、休日の稼働日",
        view: "productionPlans.view",
        edit: "productionPlans.edit",
        load: () => summarize(db.calendarDay.aggregate(all)),
      },
      {
        label: "倉庫と棚番",
        href: "/inventory/warehouses",
        description: "在庫を置く倉庫と、その中の棚番",
        view: "inventory.view",
        edit: "inventory.edit",
        load: () => summarize(db.warehouse.aggregate(all), db.warehouse.count(stopped)),
      },
    ],
  },
  {
    label: "品質",
    masters: [
      {
        label: "検査基準",
        href: "/inspection-standards",
        description: "品目ごとの検査項目と合格の範囲",
        view: "inspections.view",
        edit: "inspections.edit",
        load: () =>
          summarize(
            db.inspectionStandard.aggregate(all),
            db.inspectionStandard.count({ where: { retiredAt: { not: null } } }),
          ),
      },
      {
        label: "不良の分類",
        href: "/defect-categories",
        description: "作業実績と検査で選ぶ不良の種類",
        view: "inspections.view",
        edit: "inspections.edit",
        load: () => summarize(db.defectCategory.aggregate(all), db.defectCategory.count(stopped)),
      },
    ],
  },
  {
    label: "人事と原価",
    masters: [
      {
        label: "社員",
        href: "/employees",
        description: "所属、雇用形態、在籍の状況",
        view: "employees.view",
        edit: "employees.edit",
        load: () =>
          summarize(
            db.employee.aggregate(all),
            db.employee.count({ where: { retirementDate: { lt: fromIsoDate(businessToday()) } } }),
          ),
      },
      {
        label: "部署",
        href: "/departments",
        description: "社員の所属と、仕事の担当に使う部署",
        view: "employees.view",
        edit: "employees.edit",
        load: () => summarize(db.department.aggregate(all)),
      },
      {
        label: "勤務パターン",
        href: "/schedules/patterns",
        description: "始業と終業の時刻、休憩",
        view: "attendance.view",
        edit: "attendance.edit",
        load: () => summarize(db.workPattern.aggregate(all), db.workPattern.count(stopped)),
      },
      {
        label: "時間単価",
        href: "/costs/rates",
        description: "原価の計算に使う、社員と工程の時間単価",
        view: "costs.view",
        edit: "costs.edit",
        load: async () => {
          const rows = await Promise.all([db.employeeRate.aggregate(all), db.processRate.aggregate(all)]);
          const dates = rows.flatMap((row) => row._max.updatedAt?.getTime() ?? []);
          return {
            total: rows.reduce((total, row) => total + row._count._all, 0),
            inactive: null,
            updatedAt: dates.length > 0 ? new Date(Math.max(...dates)) : null,
          };
        },
      },
    ],
  },
];

/** 見られるマスタだけの登録状況 */
export async function loadMasterOverview(permissions: ReadonlySet<Permission>) {
  const groups = await Promise.all(
    MASTER_GROUPS.map(async ({ label, masters }) => ({
      label,
      masters: await Promise.all(
        masters
          .filter((master) => permissions.has(master.view))
          .map(async ({ label: name, href, description, edit, load }) => ({
            label: name,
            href,
            description,
            canEdit: permissions.has(edit),
            ...(await load()),
          })),
      ),
    })),
  );
  return groups.filter((group) => group.masters.length > 0);
}
