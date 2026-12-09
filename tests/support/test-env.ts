import { LOCAL_SERVER_URL } from "../../scripts/local-server";

/** 開発用 DB を壊さないよう、テストは必ず専用のデータベースに接続する */
export const DEMO_PASSWORD = "Test-Password-123";

export type TestDatabase = "erp_test" | "erp_e2e" | "erp_demo_test";

export function testEnvironment(database: TestDatabase, baseUrl = "http://localhost:3000") {
  return {
    DATABASE_URL: `${process.env.TEST_DATABASE_SERVER ?? LOCAL_SERVER_URL}/${database}`,
    DIRECT_URL: "",
    DATABASE_URL_UNPOOLED: "",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret-0000",
    BETTER_AUTH_URL: baseUrl,
    DEMO_USER_PASSWORD: DEMO_PASSWORD,
    SHOW_DEMO_ACCOUNTS: "true",
  };
}
