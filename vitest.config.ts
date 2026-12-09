import path from "node:path";
import { defineConfig } from "vitest/config";
import { testEnvironment } from "./tests/support/test-env";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // Next.js のビルド時だけ意味を持つ目印なので、テストでは空のモジュールに置き換える
      "server-only": path.resolve(import.meta.dirname, "tests/support/empty.ts"),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}", "tests/integration/**/*.test.ts"],
    globalSetup: "tests/support/global-setup.ts",
    env: testEnvironment("erp_test"),
    // 結合テストは同じデータベースを使うため、ファイル間では並列に実行しない
    fileParallelism: false,
    // 受注から出荷までを通すテストは、ほかの処理で混んでいる PC では、既定の 5 秒を超えることがある
    testTimeout: 20_000,
  },
});
