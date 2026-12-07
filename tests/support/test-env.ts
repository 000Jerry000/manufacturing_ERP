/** 開発用 DB を壊さないよう、テストは必ず専用のデータベースに接続する */
export const DEMO_PASSWORD = "Test-Password-123";

const LOCAL_SERVER = "postgresql://erp:erp_local_dev@127.0.0.1:5433";

export type TestDatabase = "erp_test" | "erp_e2e" | "erp_demo";

export function testEnvironment(database: TestDatabase, baseUrl = "http://localhost:3000") {
  return {
    DATABASE_URL: `${process.env.TEST_DATABASE_SERVER ?? LOCAL_SERVER}/${database}`,
    DIRECT_DATABASE_URL: "",
    BETTER_AUTH_SECRET: "test-only-secret-test-only-secret-0000",
    BETTER_AUTH_URL: baseUrl,
    DEMO_USER_PASSWORD: DEMO_PASSWORD,
    SHOW_DEMO_ACCOUNTS: "true",
  };
}
