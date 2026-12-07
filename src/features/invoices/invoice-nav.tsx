import { SubNav } from "@/components/common/sub-nav";
import type { Permission } from "@/lib/permissions";

type InvoiceNavProps = { current: string; permissions: ReadonlySet<Permission> };

export const InvoiceNav = ({ current, permissions }: InvoiceNavProps) => (
  <SubNav
    label="請求の画面"
    current={current}
    items={[
      { href: "/invoices", label: "請求一覧" },
      { href: "/invoices/closing", label: "締め処理" },
      permissions.has("invoices.edit") && { href: "/invoices/individual", label: "都度請求" },
      { href: "/invoices/receivables", label: "売掛金" },
    ]}
  />
);
