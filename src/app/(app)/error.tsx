"use client";

import Link from "next/link";
import { ErrorPage } from "@/components/common/error-page";
import { Button } from "@/components/ui/button";

export default function AppError(props: { error: unknown; retry: () => void }) {
  return (
    <ErrorPage {...props}>
      <Button variant="outline" asChild>
        <Link href="/">ホームへ戻る</Link>
      </Button>
    </ErrorPage>
  );
}
