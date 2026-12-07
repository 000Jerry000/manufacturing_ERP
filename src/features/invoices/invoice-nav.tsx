import { SubNav } from "@/components/common/sub-nav";

const ITEMS = [
  { href: "/invoices", label: "請求一覧" },
  { href: "/invoices/closing", label: "締め処理" },
  { href: "/invoices/receivables", label: "売掛金" },
];

export const InvoiceNav = ({ current }: { current: string }) => <SubNav label="請求の画面" current={current} items={ITEMS} />;
