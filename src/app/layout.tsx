import type { Metadata } from "next";
import { Noto_Sans_JP } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const notoSansJp = Noto_Sans_JP({
  variable: "--font-noto-sans-jp",
  // 日本語は文字範囲ごとに分割配信されるため、先読みせず必要な分だけ取得する
  preload: false,
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Manufacturing ERP Pro", template: "%s | Manufacturing ERP Pro" },
  description: "受注生産型の製造業向け基幹システム",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className={`${notoSansJp.variable} h-full antialiased`}>
      <body className="min-h-full">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster position="top-right" closeButton />
      </body>
    </html>
  );
}
