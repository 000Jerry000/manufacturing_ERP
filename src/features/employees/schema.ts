import { z } from "zod";
import type { EmploymentType } from "@/generated/prisma/enums";
import {
  enumOf,
  idInput,
  kanaText,
  masterCode,
  optionalEmail,
  optionalPhone,
  optionalText,
  requiredDate,
  requiredId,
  requiredText,
  selectableId,
  versionedInput,
} from "@/lib/fields";
import { businessToday } from "@/lib/format";
import { listParams } from "@/lib/list-params";

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  REGULAR: "正社員",
  CONTRACT: "契約社員",
  PART_TIME: "パート",
  TEMPORARY: "派遣",
};

const fields = z.object({
  name: requiredText("氏名", 100),
  nameKana: kanaText("フリガナ"),
  departmentId: requiredId("部署"),
  position: optionalText(50),
  employmentType: enumOf(EMPLOYMENT_TYPE_LABELS, "雇用形態"),
  hireDate: requiredDate("入社日"),
  workPatternId: selectableId,
  email: optionalEmail,
  phone: optionalPhone,
  notes: optionalText(1000),
});

export const createEmployeeSchema = fields.extend({ code: masterCode(20) });
export const updateEmployeeSchema = versionedInput(fields);

export const retireEmployeeSchema = idInput.extend({
  retirementDate: requiredDate("退職日").refine(
    (value) => value <= businessToday(),
    "今日以前の日付を入力してください。退職日を過ぎてから処理します",
  ),
});

export type EmployeeFormValues = z.input<typeof createEmployeeSchema>;
export type CreateEmployeeInput = z.output<typeof createEmployeeSchema>;
export type EmployeeInput = z.output<typeof fields>;

export const employeeListSchema = z.object({
  q: listParams.text,
  /** 部署の ID。該当がなければ 0 件になる */
  department: listParams.id,
  status: listParams.choice(["active", "retired", "all"], "active"),
  sort: listParams.choice(["code", "nameKana", "hireDate"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type EmployeeListParams = z.output<typeof employeeListSchema>;
