/**
 * デプロイした環境の動作を、外から確かめる。データは変更しない(ログインの記録と、出力の監査ログだけが残る)。
 *
 *   npm run verify:deployment -- https://<プロジェクト>.vercel.app
 *   VERIFY_EMAIL=admin@example.co.jp VERIFY_PASSWORD='…' npm run verify:deployment -- https://…
 *
 * ログインしない確認: 稼働の確認(データベースへの接続)、ログイン画面、未ログインの拒否、公開していない
 * 認証の入り口、別のサイトからのログインの拒否、存在しない画面、セキュリティのヘッダー、配信する JavaScript に
 * 秘密の値がないこと。
 * VERIFY_EMAIL と VERIFY_PASSWORD があれば、ログインして、画面、CSV・Excel・PDF の出力、不正な入力の扱いも確かめる。
 * パスワードの変更を求められている(初回ログイン前の)アカウントは使えない。先に画面からログインして変更する。
 */
import "dotenv/config";

type Result = { name: string; ok: boolean | "warn"; detail: string };

const results: Result[] = [];
const check = (name: string, ok: boolean | "warn", detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok === true ? "OK  " : ok === "warn" ? "注意" : "NG  "} ${name}${detail ? ` — ${detail}` : ""}`);
};

const base = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
if (!base) {
  console.error("確かめる URL を指定してください。例: npm run verify:deployment -- https://example.vercel.app");
  process.exit(1);
}
const origin = new URL(base).origin;
const isHttps = origin.startsWith("https://");
const TIMEOUT = 90_000;

async function request(path: string, init: RequestInit & { cookie?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  const started = performance.now();
  const response = await fetch(`${origin}${path}`, {
    ...init,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT),
  });
  return { response, ms: Math.round(performance.now() - started) };
}

const signIn = (email: string, password: string, from = origin) =>
  request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: from },
    body: JSON.stringify({ email, password }),
  });

/** ログインしないで確かめるもの */
async function checkPublic() {
  const { response: health, ms } = await request("/api/health");
  const body = (await health.json().catch(() => null)) as Record<string, unknown> | null;
  check(
    "稼働の確認(/api/health)とデータベースへの接続",
    health.status === 200 && body?.database === "ok",
    `HTTP ${health.status}、${JSON.stringify(body)}、${ms} ms`,
  );
  if (body?.initialized === false) check("初期設定(npm run db:init)", false, "自社情報がありません");
  if (body && "region" in body && body.region !== null) {
    check("関数の実行リージョン", body.region === "iad1" ? true : "warn", String(body.region));
  }
  check("稼働の確認を保存しない", health.headers.get("cache-control")?.includes("no-store") === true);

  const { response: login } = await request("/login");
  const html = await login.text();
  check("ログイン画面", login.status === 200 && html.includes("ログイン"), `HTTP ${login.status}`);
  const expectHeader = (name: string, expected: string) =>
    check(`ヘッダー ${name}`, login.headers.get(name)?.toLowerCase() === expected.toLowerCase(), login.headers.get(name) ?? "(なし)");
  expectHeader("x-frame-options", "DENY");
  expectHeader("x-content-type-options", "nosniff");
  expectHeader("referrer-policy", "strict-origin-when-cross-origin");
  check("ヘッダー x-powered-by を出さない", !login.headers.has("x-powered-by"));
  if (isHttps) check("ヘッダー strict-transport-security", login.headers.has("strict-transport-security") ? true : "warn");

  // 配信する JavaScript に、接続先や秘密の値が入っていないこと
  const scripts = [...new Set([...html.matchAll(/\/_next\/static\/[^"'\s]+\.js/g)].map(([path]) => path))];
  const leaks: string[] = [];
  for (const path of scripts) {
    const text = await (await request(path)).response.text();
    for (const marker of ["postgresql://", "postgres://", "DATABASE_URL", "BETTER_AUTH_SECRET", "DIRECT_URL", "npg_"]) {
      if (text.includes(marker)) leaks.push(`${path}: ${marker}`);
    }
  }
  check("配信する JavaScript に秘密の値がない", scripts.length > 0 && leaks.length === 0, leaks.join(", ") || `${scripts.length} ファイル`);

  const { response: home } = await request("/");
  check("未ログインで画面を開くとログイン画面へ", [302, 303, 307].includes(home.status) && (home.headers.get("location") ?? "").includes("/login"), `HTTP ${home.status} → ${home.headers.get("location")}`);
  const { response: exportResponse } = await request("/customers/export?format=csv");
  check("未ログインで出力すると 401", exportResponse.status === 401, `HTTP ${exportResponse.status}`);
  const { response: signUp } = await request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email: "nobody@example.invalid", password: "x".repeat(12), name: "x" }),
  });
  check("利用者の自己登録はできない", signUp.status === 404, `HTTP ${signUp.status}`);
  const { response: wrong } = await signIn("deployment-check@example.invalid", "wrong-password-0000");
  check("誤ったパスワードは 401", wrong.status === 401, `HTTP ${wrong.status}`);
  const { response: crossSite } = await signIn("deployment-check@example.invalid", "wrong-password-0000", "https://attacker.example");
  check("別のサイトからのログインは 403", crossSite.status === 403, `HTTP ${crossSite.status}`);
  const { response: missing } = await request("/this-page-does-not-exist");
  check("存在しない画面は 404", missing.status === 404, `HTTP ${missing.status}`);
}

/** ログインして確かめるもの */
async function checkSignedIn(email: string, password: string) {
  const { response, ms } = await signIn(email, password);
  const cookies = response.headers.getSetCookie();
  const session = cookies.find((cookie) => /^(__Secure-)?erp\.session_token=/.test(cookie));
  check("ログイン", response.status === 200 && session !== undefined, `HTTP ${response.status}、${ms} ms`);
  if (!session) return;
  const flags = session.toLowerCase();
  check("セッションの Cookie は HttpOnly", flags.includes("httponly"));
  check("セッションの Cookie は SameSite=Lax", flags.includes("samesite=lax"));
  if (isHttps) check("セッションの Cookie は Secure", flags.includes("secure") && session.startsWith("__Secure-"));
  const cookie = cookies.map((value) => value.split(";")[0]).join("; ");

  const { response: home, ms: homeMs } = await request("/", { cookie });
  if (home.status !== 200 && (home.headers.get("location") ?? "").includes("password-change")) {
    check("ホーム画面", false, "パスワードの変更を求められています。画面からログインして変更してから、もう一度実行してください");
    return;
  }
  check("ホーム画面", home.status === 200, `HTTP ${home.status}、${homeMs} ms`);

  const exports: [string, string, (bytes: Uint8Array, type: string) => boolean][] = [
    // ログインした本人が、データベースから読んだ一覧に入っていること
    ["CSV", "/users/export?format=csv", (bytes, type) => type.startsWith("text/csv") && new TextDecoder().decode(bytes).includes(email.toLowerCase())],
    ["Excel", "/users/export?format=xlsx", (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b],
    ["PDF(一覧)", "/users/export?format=pdf", (bytes) => new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-"],
    // 100 行を超える一覧は、別のスレッドで作る。デモデータでは約 600 行
    ["PDF(入出庫の履歴)", "/inventory/movements/export?format=pdf", (bytes) => new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-"],
  ];
  for (const [label, path, valid] of exports) {
    const { response: file, ms: fileMs } = await request(path, { cookie });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = file.headers.get("content-type") ?? "";
    check(`出力: ${label}`, file.status === 200 && valid(bytes, type), `HTTP ${file.status}、${type}、${bytes.length} バイト、${fileMs} ms`);
  }

  const { response: badDate } = await request("/audit-logs?from=9999-12-31", { cookie });
  check("不正な日付の条件でも画面を返す", badDate.status === 200, `HTTP ${badDate.status}`);
  const { response: missingRecord } = await request("/customers/00000000-0000-0000-0000-000000000000", { cookie });
  check("存在しないデータは 404", missingRecord.status === 404, `HTTP ${missingRecord.status}`);
}

async function main() {
  console.log(`確認する環境: ${origin}\n`);
  await checkPublic();
  const { VERIFY_EMAIL: email, VERIFY_PASSWORD: password } = process.env;
  if (email && password) await checkSignedIn(email, password);
  else console.log("\nVERIFY_EMAIL と VERIFY_PASSWORD がないため、ログインしての確認は行いません。");

  const failed = results.filter((result) => result.ok === false);
  console.log(`\n${results.length} 項目のうち、問題 ${failed.length} 件、注意 ${results.filter((result) => result.ok === "warn").length} 件`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
