import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { Permission } from "@/lib/permissions";
import type { CurrentUser } from "@/server/auth/session";
import { BusinessError } from "@/server/context";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/server/auth/session", () => ({
  getCurrentUser: async () => session.user,
  getRequestOrigin: async () => ({ ipAddress: null, userAgent: null }),
}));

const { authorizedAction, authorizedRoute } = await import("@/server/authorized");

const userWith = (permissions: Permission[], mustChangePassword = false): CurrentUser => ({
  id: "u1",
  name: "試験 太郎",
  email: "t@arctech.example",
  employeeId: null,
  isAdmin: false,
  roleNames: [],
  mustChangePassword,
  permissions: new Set(permissions),
});

const handler = vi.fn(async () => "done");
const action = authorizedAction({
  permission: "quotations.edit",
  schema: z.object({ title: z.string().min(1, "件名を入力してください") }),
  handler,
});

beforeEach(() => {
  session.user = userWith(["quotations.edit"]);
  handler.mockReset().mockResolvedValue("done");
});

describe("サーバーアクションの共通入口", () => {
  it("権限と入力が正しければ処理を実行する", async () => {
    expect(await action({ title: "A" })).toEqual({ ok: true, data: "done" });
  });

  it.each([
    ["未ログイン", null],
    ["権限なし", userWith(["quotations.view"])],
    ["仮パスワードのまま", userWith(["quotations.edit"], true)],
  ])("%s では処理を実行しない", async (_label, user) => {
    session.user = user;
    expect((await action({ title: "A" })).ok).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it("入力エラーを項目ごとに返す", async () => {
    expect(await action({ title: "" })).toMatchObject({
      ok: false,
      fieldErrors: { title: "件名を入力してください" },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("業務エラーは利用者に見せ、想定外の例外の内容は隠す", async () => {
    handler.mockRejectedValueOnce(new BusinessError("在庫が不足しています。"));
    expect(await action({ title: "A" })).toMatchObject({ ok: false, error: "在庫が不足しています。" });

    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    handler.mockRejectedValueOnce(new Error("password=secret"));
    const result = await action({ title: "A" });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("選択したデータが保存前に削除されていたら、選び直しを求める", async () => {
    handler.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("violates foreign key", { code: "P2003", clientVersion: "7" }),
    );
    expect(await action({ title: "A" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("選び直してください"),
    });
  });
});

describe("Route Handler の共通入口", () => {
  const route = authorizedRoute("users.view", async () => new Response("csv"));
  const status = async () => (await route(new Request("http://localhost/x"))).status;

  it("未ログインは 401、権限なしは 403 を返す", async () => {
    session.user = null;
    expect(await status()).toBe(401);
    session.user = userWith([]);
    expect(await status()).toBe(403);
    session.user = userWith(["users.view"]);
    expect(await status()).toBe(200);
  });
});
