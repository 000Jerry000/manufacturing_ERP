import { z } from "zod";
import { requiredText } from "@/lib/fields";

export const departmentsSchema = z.object({
  departments: z
    .array(
      z.object({
        /** 新しく追加した行は空 */
        departmentId: z.union([z.literal(""), z.uuid()]),
        name: requiredText("部署名", 50),
      }),
    )
    .min(1, "部署を1つ以上登録してください")
    .max(100, "100件以内で登録してください")
    .superRefine((rows, context) => {
      const seen = new Set<string>();
      rows.forEach((row, index) => {
        if (seen.has(row.name)) {
          context.addIssue({
            code: "custom",
            path: [index, "name"],
            message: "同じ名前の部署があります",
          });
        }
        seen.add(row.name);
      });
    }),
});

export type DepartmentsInput = z.output<typeof departmentsSchema>;
