import { LogoMark } from "@/components/common/logo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-14 items-center gap-3 bg-sidebar px-4 text-white sm:px-6">
        <LogoMark className="size-7" />
        <span className="leading-tight">
          <span className="block text-sm font-bold">株式会社アークテック製作所</span>
          <span className="block text-xs text-sidebar-muted">Manufacturing ERP Pro</span>
        </span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:py-20">{children}</main>
      <footer className="px-6 py-4 text-center text-xs text-muted-foreground">
        本システムはデモンストレーション用です。会社名・人物・取引データはすべて架空のものです。
      </footer>
    </div>
  );
}
