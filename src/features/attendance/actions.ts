"use server";

import { z } from "zod";
import * as correction from "@/features/attendance/correction-service";
import * as grants from "@/features/attendance/leave-grant-service";
import * as leave from "@/features/attendance/leave-service";
import { correctionSchema, leaveGrantSchema, leaveRequestSchema } from "@/features/attendance/schema";
import * as service from "@/features/attendance/service";
import { idInput, reasonInput, versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

// 打刻と申請は、すべての利用者が自分の勤怠に対して行える。
// ほかの社員の分を申請できるかどうかは、サービス側で attendance.edit を確認する。

export const clockInAction = authorizedMutation({
  permission: null,
  schema: z.object({}),
  handler: (context) => service.clockIn(context),
});

export const clockOutAction = authorizedMutation({
  permission: null,
  schema: z.object({}),
  handler: (context) => service.clockOut(context),
});

export const startBreakAction = authorizedMutation({
  permission: null,
  schema: z.object({}),
  handler: (context) => service.startBreak(context),
});

export const endBreakAction = authorizedMutation({
  permission: null,
  schema: z.object({}),
  handler: (context) => service.endBreak(context),
});

export const requestCorrectionAction = authorizedMutation({
  permission: null,
  schema: correctionSchema,
  handler: correction.requestCorrection,
});

export const withdrawCorrectionAction = authorizedMutation({
  permission: null,
  schema: versionedId,
  handler: correction.withdrawCorrection,
});

export const correctAttendanceAction = authorizedMutation({
  permission: "attendance.edit",
  schema: correctionSchema,
  handler: correction.correctAttendance,
});

export const approveCorrectionAction = authorizedMutation({
  permission: "attendance.approve",
  schema: versionedId,
  handler: correction.approveCorrection,
});

export const approveCorrectionsAction = authorizedMutation(bulk("attendance.approve", correction.approveCorrection));

export const rejectCorrectionAction = authorizedMutation({
  permission: "attendance.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => correction.rejectCorrection(context, target, reason),
});

export const requestAttendanceApprovalAction = authorizedMutation({
  permission: null,
  schema: versionedId,
  handler: service.requestAttendanceApproval,
});

export const withdrawAttendanceAction = authorizedMutation({
  permission: null,
  schema: versionedId,
  handler: service.withdrawAttendance,
});

export const approveAttendanceAction = authorizedMutation({
  permission: "attendance.approve",
  schema: versionedId,
  handler: service.approveAttendance,
});

export const approveAttendancesAction = authorizedMutation(bulk("attendance.approve", service.approveAttendance));

export const returnAttendanceAction = authorizedMutation({
  permission: "attendance.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => service.returnAttendance(context, target, reason),
});

export const requestLeaveAction = authorizedMutation({
  permission: null,
  schema: leaveRequestSchema,
  handler: leave.requestLeave,
});

export const approveLeaveAction = authorizedMutation({
  permission: "attendance.approve",
  schema: versionedId,
  handler: leave.approveLeave,
});

export const approveLeavesAction = authorizedMutation(bulk("attendance.approve", leave.approveLeave));

export const rejectLeaveAction = authorizedMutation({
  permission: "attendance.approve",
  schema: reasonInput,
  handler: (context, { reason, ...target }) => leave.rejectLeave(context, target, reason),
});

export const cancelLeaveAction = authorizedMutation({
  permission: null,
  schema: reasonInput,
  handler: (context, { reason, ...target }) => leave.cancelLeave(context, target, reason),
});

export const grantLeaveAction = authorizedMutation({
  permission: "attendance.edit",
  schema: leaveGrantSchema,
  handler: grants.grantLeave,
});

export const removeLeaveGrantAction = authorizedMutation({
  permission: "attendance.edit",
  schema: idInput,
  handler: grants.removeLeaveGrant,
});

export const grantStatutoryLeaveAction = authorizedMutation({
  permission: "attendance.edit",
  schema: z.object({}),
  handler: (context) => grants.grantStatutoryLeave(context),
});
