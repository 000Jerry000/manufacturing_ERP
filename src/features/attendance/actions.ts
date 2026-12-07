"use server";

import { z } from "zod";
import * as leave from "@/features/attendance/leave-service";
import { attendanceDayKey, attendanceSchema, leaveRequestSchema } from "@/features/attendance/schema";
import * as service from "@/features/attendance/service";
import { reasonInput, versionedId } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

// 打刻・入力・申請は、すべての利用者が自分の勤怠に対して行える。
// ほかの社員の勤怠を変更できるかどうかは、サービス側で attendance.edit を確認する。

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

export const saveAttendanceAction = authorizedMutation({
  permission: null,
  schema: attendanceSchema,
  handler: service.saveAttendance,
});

export const removeAttendanceAction = authorizedMutation({
  permission: null,
  schema: attendanceDayKey,
  handler: service.removeAttendance,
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
