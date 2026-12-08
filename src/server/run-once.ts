import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { BusinessError } from "@/server/context";
import { db } from "@/server/db";

/**
 * 同じ送信が 2 回届いても、処理を 1 回だけ行う。
 *
 * 通信が切れて応答が届かなかったとき、画面には失敗したように見えるが、登録は終わっていることがある。
 * 画面は送信ごとに番号を決め、応答が届くまでは、同じ内容を同じ番号で送り直す。
 * 処理を始める前に番号を記録し、終わっている番号には、処理をせずに前回の結果を返す。
 */

const KEEP_MILLISECONDS = 24 * 60 * 60 * 1000;

/** 前回の送信が終わったかどうか分からない。画面は番号を変えずに、もう一度送る */
export class UnsettledRequestError extends BusinessError {
  constructor() {
    super(
      "前回の送信の結果を確認しています。少し待ってからもう一度押すか、画面を開き直して、登録されていないか確かめてください。",
    );
  }
}

/** 残してよい結果の項目。ここにない項目(仮パスワードなど)を含む結果は、データベースに残さない */
const STORED_FIELDS = new Set([
  "id",
  "code",
  "number",
  "version",
  "revision",
  "status",
  "productionOrderId",
  "href",
  "message",
  "succeeded",
  "failures",
  "error",
]);

function isStorable(value: unknown): boolean {
  if (value === null || typeof value !== "object") return true;
  if (Array.isArray(value)) return value.every(isStorable);
  return Object.entries(value).every(([key, item]) => STORED_FIELDS.has(key) && isStorable(item));
}

type OnceRequest = { key: string; userId: string; content: unknown };

export async function runOnce<Result>(
  { key, userId, content }: OnceRequest,
  run: () => Promise<Result>,
): Promise<Result> {
  const contentHash = createHash("sha256")
    .update(JSON.stringify(content) ?? "")
    .digest("hex");
  await db.operationRequest.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_MILLISECONDS) } } });
  const { count } = await db.operationRequest.createMany({ data: [{ key, userId, contentHash }], skipDuplicates: true });
  if (count === 0) return previousResult<Result>(key, userId, contentHash);

  let data: Result;
  try {
    data = await run();
  } catch (error) {
    // 業務エラーは何も登録せずに終わっているため、同じ番号で送り直せる。ほかのエラーは、登録が終わっていることもある
    if (error instanceof BusinessError) await db.operationRequest.delete({ where: { key } });
    throw error;
  }
  const result = isStorable(data) ? ({ data } as Prisma.InputJsonObject) : Prisma.DbNull;
  try {
    await db.operationRequest.update({ where: { key }, data: { completedAt: new Date(), result } });
  } catch (error) {
    // 登録は終わっているため、成功として返す
    console.error("送信の結果を記録できませんでした", error);
  }
  return data;
}

async function previousResult<Result>(key: string, userId: string, contentHash: string): Promise<Result> {
  const previous = await db.operationRequest.findUnique({ where: { key } });
  // 登録に失敗して番号が空いたときは、もう一度押せば処理される
  if (!previous) throw new UnsettledRequestError();
  if (previous.userId !== userId || previous.contentHash !== contentHash) {
    throw new BusinessError("送信の内容を確認できません。画面を開き直してください。");
  }
  if (!previous.completedAt) throw new UnsettledRequestError();
  if (!previous.result) throw new BusinessError("前回の送信で、処理は終わっています。画面を開き直して確認してください。");
  return (previous.result as { data?: Result }).data as Result;
}
