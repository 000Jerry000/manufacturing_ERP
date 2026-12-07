"use server";

import { z } from "zod";
import { visibleNavigation } from "@/lib/navigation";
import { authorizedAction } from "@/server/authorized";
import { db } from "@/server/db";

export type SearchResult = { id: string; title: string; description: string; href: string };
export type SearchGroup = { label: string; results: SearchResult[] };

const LIMIT_PER_GROUP = 6;

/**
 * 画面上部の横断検索。権限のあるデータだけを検索対象にする。
 * モジュールを追加したら、ここに検索対象を追記する。
 */
export const searchAction = authorizedAction({
  permission: null,
  schema: z.object({ query: z.string().trim().min(1).max(50) }),
  handler: async ({ actor }, { query }): Promise<SearchGroup[]> => {
    const groups: SearchGroup[] = [];

    const screens = visibleNavigation(actor.permissions)
      .flatMap((group) => group.items.map((item) => ({ ...item, group: group.label })))
      .filter((item) => !item.upcoming && `${item.group} ${item.label}`.includes(query))
      .slice(0, LIMIT_PER_GROUP);
    groups.push({
      label: "画面",
      results: screens.map((item) => ({
        id: item.href,
        title: item.label,
        description: item.group,
        href: item.href,
      })),
    });

    if (actor.permissions.has("users.view")) {
      const users = await db.user.findMany({
        where: {
          OR: [
            { name: { contains: query, mode: "insensitive" } },
            { nameKana: { contains: query } },
            { email: { contains: query, mode: "insensitive" } },
          ],
        },
        orderBy: { nameKana: "asc" },
        take: LIMIT_PER_GROUP,
        select: { id: true, name: true, email: true },
      });
      groups.push({
        label: "利用者",
        results: users.map((user) => ({
          id: user.id,
          title: user.name,
          description: user.email,
          href: `/users/${user.id}`,
        })),
      });
    }

    return groups.filter((group) => group.results.length > 0);
  },
});
