import { Download, Plus } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";

type MasterListHeaderProps = {
  title: string;
  description: string;
  group: string;
  exportHref: string;
  /** 登録権限がない場合は省略する */
  create?: { href: string; label: string };
  children?: React.ReactNode;
};

/** 一覧画面の見出し。CSV 出力と新規登録の位置をそろえる */
export function MasterListHeader({
  title,
  description,
  group,
  exportHref,
  create,
  children,
}: MasterListHeaderProps) {
  return (
    <PageHeader
      title={title}
      description={description}
      trail={[{ label: group }]}
      actions={
        <>
          {children}
          <Button variant="outline" asChild>
            <a href={exportHref} download>
              <Download />
              CSV出力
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
  );
}
