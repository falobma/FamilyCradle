import { z } from "zod";
import { dateInTimeZone, localDateTimeToUtcMs } from "./schedule.ts";

const UuidSchema = z.uuid();
const DateYmdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TimeOfDaySchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

export const MEDICINE_UNITS = [
  "ml",
  "mg",
  "tetes",
  "tablet",
  "sachet",
  "puff",
  "oles",
  "lainnya",
] as const;
export const MedicineUnitSchema = z.enum(MEDICINE_UNITS);

export const MEDICINE_ROUTES = [
  "oral",
  "tetes_hidung",
  "tetes_mata",
  "tetes_telinga",
  "oles",
  "supositoria",
  "inhalasi",
  "lainnya",
] as const;
export const MedicineRouteSchema = z.enum(MEDICINE_ROUTES);

export const MEDICINE_MEAL_TIMINGS = [
  "anytime",
  "before_meal",
  "after_meal",
  "with_meal",
] as const;
export const MedicineMealTimingSchema = z.enum(MEDICINE_MEAL_TIMINGS);
export type MedicineMealTiming = z.infer<typeof MedicineMealTimingSchema>;

export const MedicineScheduleModeSchema = z.enum(["fixed_times", "interval"]);
export type MedicineScheduleMode = z.infer<typeof MedicineScheduleModeSchema>;

export const MedicinePlanStatusSchema = z.enum([
  "active",
  "paused",
  "completed",
]);
export type MedicinePlanStatus = z.infer<typeof MedicinePlanStatusSchema>;

export const CreateMedicinePlanSchema = z
  .strictObject({
    id: UuidSchema.optional(),
    childId: UuidSchema,
    name: z.string().trim().min(1).max(60),
    dose: z.number().positive(),
    unit: MedicineUnitSchema,
    route: MedicineRouteSchema.nullable().optional(),
    concentration: z.string().trim().max(60).nullable().optional(),
    mealTiming: MedicineMealTimingSchema.default("anytime"),
    scheduleMode: MedicineScheduleModeSchema,
    timesOfDay: z.array(TimeOfDaySchema).max(8).default([]),
    intervalHours: z.number().int().min(1).max(48).nullable().optional(),
    maxDosesPer24h: z.number().int().min(1).max(12).nullable().optional(),
    startDate: DateYmdSchema,
    durationDays: z.number().int().min(1).max(365).nullable().optional(),
    instructions: z.string().trim().max(200).nullable().optional(),
  })
  .superRefine((value, context) => {
    if (value.scheduleMode === "fixed_times") {
      if (value.timesOfDay.length === 0) {
        context.addIssue({
          code: "custom",
          path: ["timesOfDay"],
          message: "Select at least one scheduled time of day.",
        });
      }
      if (new Set(value.timesOfDay).size !== value.timesOfDay.length) {
        context.addIssue({
          code: "custom",
          path: ["timesOfDay"],
          message: "Scheduled times must be unique.",
        });
      }
    }
    if (value.scheduleMode === "interval" && !value.intervalHours) {
      context.addIssue({
        code: "custom",
        path: ["intervalHours"],
        message: "Interval mode requires intervalHours between 1 and 48.",
      });
    }
  });
export type CreateMedicinePlanInput = z.infer<typeof CreateMedicinePlanSchema>;

export const UpdateMedicinePlanSchema = z
  .strictObject({
    version: z.number().int().min(1),
    name: z.string().trim().min(1).max(60).optional(),
    dose: z.number().positive().optional(),
    unit: MedicineUnitSchema.optional(),
    route: MedicineRouteSchema.nullable().optional(),
    concentration: z.string().trim().max(60).nullable().optional(),
    mealTiming: MedicineMealTimingSchema.optional(),
    scheduleMode: MedicineScheduleModeSchema.optional(),
    timesOfDay: z.array(TimeOfDaySchema).max(8).optional(),
    intervalHours: z.number().int().min(1).max(48).nullable().optional(),
    maxDosesPer24h: z.number().int().min(1).max(12).nullable().optional(),
    startDate: DateYmdSchema.optional(),
    durationDays: z.number().int().min(1).max(365).nullable().optional(),
    instructions: z.string().trim().max(200).nullable().optional(),
    status: MedicinePlanStatusSchema.optional(),
  })
  .superRefine((value, context) => {
    if (
      value.timesOfDay &&
      new Set(value.timesOfDay).size !== value.timesOfDay.length
    ) {
      context.addIssue({
        code: "custom",
        path: ["timesOfDay"],
        message: "Scheduled times must be unique.",
      });
    }
  });
export type UpdateMedicinePlanInput = z.infer<typeof UpdateMedicinePlanSchema>;

export type MedicinePlanRecord = {
  id: string;
  familyId: string;
  childId: string;
  name: string;
  dose: number;
  unit: (typeof MEDICINE_UNITS)[number];
  route: (typeof MEDICINE_ROUTES)[number] | null;
  concentration: string | null;
  mealTiming: MedicineMealTiming;
  scheduleMode: MedicineScheduleMode;
  timesOfDay: string[];
  intervalHours: number | null;
  maxDosesPer24h: number | null;
  startDate: string;
  durationDays: number | null;
  instructions: string | null;
  status: MedicinePlanStatus;
  version: number;
  createdByDisplayName?: string | undefined;
};

export type MedicineLogForPlan = {
  id: string;
  childId: string | null;
  startedAt: string;
  name: string;
  planId?: string | undefined;
  slotTime?: string | undefined;
  createdByDisplayName?: string | undefined;
};

export type MedicinePlanSlot = {
  time: string;
  timeMs: number;
  status: "done" | "due" | "overdue" | "upcoming";
  matchedLog: MedicineLogForPlan | null;
};

export type MedicinePlanDayState = {
  plan: MedicinePlanRecord;
  dayNumber: number | null;
  isBeforeStart: boolean;
  isCourseFinished: boolean;
  slots: MedicinePlanSlot[];
  completedTodayCount: number;
  targetTodayCount: number | null;
  dosesLast24h: number;
  completedCourseDoses: number;
  totalCourseDoses: number | null;
  latestLog: MedicineLogForPlan | null;
  nextDueMs: number | null;
  remainingMs: number | null;
  isDueNow: boolean;
  isOverdue: boolean;
  isTooEarly: boolean;
  at24hCap: boolean;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DUE_LEAD_MS = 15 * 60 * 1000;
const OVERDUE_GRACE_MS = 30 * 60 * 1000;

export function normalizeMedicineKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function doesLogMatchPlan(
  log: MedicineLogForPlan,
  plan: MedicinePlanRecord,
): boolean {
  if (log.childId !== plan.childId) return false;
  if (log.planId) return log.planId === plan.id;
  return normalizeMedicineKey(log.name) === normalizeMedicineKey(plan.name);
}

function diffYmdDays(fromYmd: string, toYmd: string): number {
  const fromMs = Date.parse(`${fromYmd}T00:00:00Z`);
  const toMs = Date.parse(`${toYmd}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.round((toMs - fromMs) / DAY_MS);
}

export function computeMedicinePlanDay(input: {
  plan: MedicinePlanRecord;
  dayDate: string;
  familyTimezone: string;
  logs: MedicineLogForPlan[];
  nowMs: number;
}): MedicinePlanDayState {
  const { plan, dayDate, familyTimezone, logs, nowMs } = input;
  const matched = logs
    .filter((log) => doesLogMatchPlan(log, plan))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));

  const dayOffset = diffYmdDays(plan.startDate, dayDate);
  const isBeforeStart = dayOffset < 0;
  const dayNumber = isBeforeStart ? null : dayOffset + 1;
  const isCourseFinished =
    plan.durationDays !== null &&
    dayNumber !== null &&
    dayNumber > plan.durationDays;

  const dayAgoMs = nowMs - DAY_MS;
  const dosesLast24h = matched.filter(
    (log) => Date.parse(log.startedAt) >= dayAgoMs,
  ).length;
  const at24hCap =
    plan.maxDosesPer24h !== null && dosesLast24h >= plan.maxDosesPer24h;

  const completedCourseDoses = matched.filter(
    (log) =>
      dateInTimeZone(Date.parse(log.startedAt), familyTimezone) >=
      plan.startDate,
  ).length;
  const totalCourseDoses =
    plan.scheduleMode === "fixed_times" && plan.durationDays !== null
      ? plan.timesOfDay.length * plan.durationDays
      : null;

  const todayLogsAsc = matched
    .filter(
      (log) =>
        dateInTimeZone(Date.parse(log.startedAt), familyTimezone) === dayDate,
    )
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

  const latestLog = matched[0] ?? null;

  if (plan.scheduleMode === "fixed_times") {
    const sortedTimes = [...plan.timesOfDay].sort();
    const usedLogIds = new Set<string>();
    const assigned = new Map<string, MedicineLogForPlan>();

    // Pass 1: exact slotTime matches
    for (const time of sortedTimes) {
      const exact = todayLogsAsc.find(
        (log) => log.slotTime === time && !usedLogIds.has(log.id),
      );
      if (exact) {
        assigned.set(time, exact);
        usedLogIds.add(exact.id);
      }
    }

    // Pass 2: match remaining today logs (e.g. manual logs) to nearest unassigned slot
    const remainingLogs = todayLogsAsc.filter((log) => !usedLogIds.has(log.id));
    for (const log of remainingLogs) {
      const logMs = Date.parse(log.startedAt);
      let bestTime: string | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const time of sortedTimes) {
        if (assigned.has(time)) continue;
        const slotMs = localDateTimeToUtcMs(dayDate, time, familyTimezone);
        const dist = Math.abs(logMs - slotMs);
        if (dist < bestDist) {
          bestDist = dist;
          bestTime = time;
        }
      }
      if (bestTime) {
        assigned.set(bestTime, log);
        usedLogIds.add(log.id);
      }
    }

    const slots: MedicinePlanSlot[] = sortedTimes.map((time) => {
      const timeMs = localDateTimeToUtcMs(dayDate, time, familyTimezone);
      const matchedLog = assigned.get(time) ?? null;
      let status: MedicinePlanSlot["status"];
      if (matchedLog) {
        status = "done";
      } else if (nowMs >= timeMs + OVERDUE_GRACE_MS) {
        status = "overdue";
      } else if (nowMs >= timeMs - DUE_LEAD_MS) {
        status = "due";
      } else {
        status = "upcoming";
      }
      return { time, timeMs, status, matchedLog };
    });

    const completedTodayCount = slots.filter((s) => s.status === "done").length;
    const nextPendingSlot = slots.find((s) => s.status !== "done") ?? null;
    const nextDueMs = nextPendingSlot ? nextPendingSlot.timeMs : null;
    const remainingMs = nextDueMs !== null ? nextDueMs - nowMs : null;

    return {
      plan,
      dayNumber,
      isBeforeStart,
      isCourseFinished,
      slots,
      completedTodayCount,
      targetTodayCount: slots.length,
      dosesLast24h,
      completedCourseDoses,
      totalCourseDoses,
      latestLog,
      nextDueMs,
      remainingMs,
      isDueNow: slots.some((s) => s.status === "due"),
      isOverdue: slots.some((s) => s.status === "overdue"),
      isTooEarly:
        remainingMs !== null &&
        remainingMs > DUE_LEAD_MS &&
        !slots.some((s) => s.status === "due" || s.status === "overdue"),
      at24hCap,
    };
  }

  // Interval mode (e.g., every 4h / 6h / 8h)
  const intervalMs = (plan.intervalHours ?? 4) * HOUR_MS;
  const nextDueMs = latestLog
    ? Date.parse(latestLog.startedAt) + intervalMs
    : null;
  const remainingMs = nextDueMs !== null ? nextDueMs - nowMs : null;
  const isOverdue = remainingMs !== null && remainingMs <= 0;
  const isDueNow =
    remainingMs !== null && remainingMs > 0 && remainingMs <= DUE_LEAD_MS;
  const isTooEarly = remainingMs !== null && remainingMs > DUE_LEAD_MS;

  return {
    plan,
    dayNumber,
    isBeforeStart,
    isCourseFinished,
    slots: [],
    completedTodayCount: todayLogsAsc.length,
    targetTodayCount: plan.maxDosesPer24h,
    dosesLast24h,
    completedCourseDoses,
    totalCourseDoses: null,
    latestLog,
    nextDueMs,
    remainingMs,
    isDueNow,
    isOverdue,
    isTooEarly,
    at24hCap,
  };
}
