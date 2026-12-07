"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { markNotificationsRead } from "@/features/notifications/service";
import { authorizedAction } from "@/server/authorized";

export const markNotificationsReadAction = authorizedAction({
  permission: null,
  schema: z.object({ ids: z.array(z.uuid()).max(100).optional() }),
  handler: async ({ actor }, { ids }) => {
    await markNotificationsRead(actor.id, ids);
    revalidatePath("/", "layout");
  },
});
