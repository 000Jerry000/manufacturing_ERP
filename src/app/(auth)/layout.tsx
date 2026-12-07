import { LogoMark } from "@/components/common/logo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-sidebar text-white">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-3 px-6">
          <LogoMark className="size-7" />
          <span className="text-sm font-medium">株式会社アークテック製作所</span>
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-12 sm:py-20">{children}</main>
      <footer className="px-6 py-4 text-center text-xs text-muted-foreground">
        本システムはデモンストレーション用です。会社名・人物・取引データはすべて架空のものです。
      </footer>
    </div>
  );
}
