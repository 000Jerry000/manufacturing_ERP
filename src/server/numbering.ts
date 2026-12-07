import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/**
 * 連番を 1 つ進めて返す。
 * 行ロックにより同時に実行しても重複せず、処理が取り消されれば番号も元に戻る。
 */
export async function nextSequence(tx: Prisma.TransactionClient, key: string): Promise<number> {
  const rows = await tx.$queryRaw<{ last_value: number }[]>`
    INSERT INTO number_sequences (key, last_value, updated_at)
    VALUES (${key}, 1, now())
    ON CONFLICT (key) DO UPDATE
      SET last_value = number_sequences.last_value + 1, updated_at = now()
    RETURNING last_value`;
  return rows[0]!.last_value;
}

type MasterCodeOptions = {
  key: string;
  prefix: string;
  digits: number;
  isTaken: (code: string) => Promise<boolean>;
};

/** マスタのコードを採番する。手入力で使用済みの番号は飛ばす */
export async function nextMasterCode(
  tx: Prisma.TransactionClient,
  { key, prefix, digits, isTaken }: MasterCodeOptions,
): Promise<string> {
  for (;;) {
    const code = `${prefix}${String(await nextSequence(tx, key)).padStart(digits, "0")}`;
    if (!(await isTaken(code))) return code;
  }
}
