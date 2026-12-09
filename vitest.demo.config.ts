import { defineConfig, mergeConfig } from "vitest/config";
import { testEnvironment } from "./tests/support/test-env";
import base from "./vitest.config";

/** デモの取引の履歴を登録し、数字のつじつまを確かめる。数分かかるため、ふだんのテストとは分ける */
export default mergeConfig(
  { ...base, test: { ...base.test, include: [], globalSetup: [] } },
  defineConfig({
    test: {
      include: ["tests/demo/**/*.test.ts"],
      globalSetup: "tests/support/demo-setup.ts",
      env: testEnvironment("erp_demo_test"),
    },
  }),
);
