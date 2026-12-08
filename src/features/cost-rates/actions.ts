"use server";

import { costPolicySchema, employeeRateSchema, processRateSchema, removeRateSchema } from "@/features/cost-rates/schema";
import * as service from "@/features/cost-rates/service";
import { authorizedMutation } from "@/server/authorized";

export const addCostPolicyAction = authorizedMutation({
  permission: "costs.edit",
  schema: costPolicySchema,
  handler: service.addCostPolicy,
});

export const removeCostPolicyAction = authorizedMutation({
  permission: "costs.edit",
  schema: removeRateSchema,
  handler: service.removeCostPolicy,
});

export const addProcessRateAction = authorizedMutation({
  permission: "costs.edit",
  schema: processRateSchema,
  handler: service.addProcessRate,
});

export const removeProcessRateAction = authorizedMutation({
  permission: "costs.edit",
  schema: removeRateSchema,
  handler: service.removeProcessRate,
});

export const addEmployeeRateAction = authorizedMutation({
  permission: "costs.edit",
  schema: employeeRateSchema,
  handler: service.addEmployeeRate,
});

export const removeEmployeeRateAction = authorizedMutation({
  permission: "costs.edit",
  schema: removeRateSchema,
  handler: service.removeEmployeeRate,
});
