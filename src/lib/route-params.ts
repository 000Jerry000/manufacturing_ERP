import { notFound } from "next/navigation";
import { z } from "zod";

/** URL の ID が正しい形式で、データも存在する場合だけ返す。それ以外は 404 にする */
export async function findByRouteId<T>(
  params: Promise<{ id: string }>,
  find: (id: string) => Promise<T | null>,
): Promise<T> {
  const id = z.uuid().safeParse((await params).id);
  const row = id.success ? await find(id.data) : null;
  if (row === null) notFound();
  return row;
}
