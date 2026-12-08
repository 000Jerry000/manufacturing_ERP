import { z } from "zod";
import { optionalText, selectableId, versionedId } from "@/lib/fields";

const fields = {
  code: z
    .string()
    .transform((value) => value.normalize("NFKC").trim().toUpperCase())
    .pipe(
      z
        .string()
        .min(1, "棚番を入力してください")
        .max(20, "20文字以内で入力してください")
        .regex(/^[A-Z0-9-]+$/, "英数字とハイフンで入力してください"),
    ),
  name: optionalText(50),
};

export const createLocationSchema = z.object({ warehouseId: z.uuid(), ...fields });
export const updateLocationSchema = versionedId.extend(fields);

/** 品目を置く場所を決める。「未設定」を選ぶと外す */
export const setItemLocationSchema = z.object({
  itemId: z.uuid(),
  warehouseId: z.uuid(),
  locationId: selectableId,
});

export type CreateLocationInput = z.output<typeof createLocationSchema>;
export type UpdateLocationInput = z.output<typeof updateLocationSchema>;
export type SetItemLocationInput = z.output<typeof setItemLocationSchema>;
