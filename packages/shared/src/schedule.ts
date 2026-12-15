import { z } from "zod";

const UuidSchema = z.uuid();
const IsoDateTimeSchema = z.string().datetime({ offset: true });
const TimeOfDaySchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

export const CareScheduleKindSchema = z.enum(["feeding", "pumping"]);
export type CareScheduleKind = z.infer<typeof CareScheduleKindSchema>;

export const CARE_SCHEDULE_INTERVAL_OPTIONS = [
  60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360, 420, 480, 540, 600, 660,
  720,
] as const;

export const CareScheduleIntervalMinutesSchema = z
  .number()
  .int()
  .min(60)
  .max(720)
  .refine(
    (value) => value % 30 === 0,
    "Interval must be in 30-minute increments between 1h and 12h.",
  );

export const CareScheduleConfigSchema = z
  .strictObject({
    childId: UuidSchema.nullable(),
    kind: CareScheduleKindSchema,
    enabled: z.boolean(),
    dailyCount: z.number().int().min(1).max(16),
    intervalMinutes: CareScheduleIntervalMinutesSchema,
    startTime: TimeOfDaySchema,
    carryOverOvernight: z.boolean(),
  })
  .superRefine((value, context) => {
    if (value.kind === "feeding" && value.childId === null) {
      context.addIssue({
        code: "custom",
        path: ["childId"],
        message: "Feeding schedule requires a child ID.",
      });
    }
    if (value.kind === "pumping" && value.childId !== null) {
      context.addIssue({
        code: "custom",
        path: ["childId"],
        message: "Pumping schedule must not have a child ID.",
      });
    }
  });
export type CareScheduleConfigInput = z.infer<typeof CareScheduleConfigSchema>;

export const UpsertCareSchedulesSchema = z.strictObject({
  schedules: z.array(CareScheduleConfigSchema).min(1).max(20),
});

export const CreateCareScheduleCheckSchema = z
  .strictObject({
    id: UuidSchema,
    childId: UuidSchema.nullable().optional(),
    kind: CareScheduleKindSchema,
    checkedAt: IsoDateTimeSchema,
    note: z.string().trim().max(200).nullable().optional(),
  })
  .superRefine((value, context) => {
    if (value.kind === "feeding" && !value.childId) {
      context.addIssue({
        code: "custom",
        path: ["childId"],
        message: "Feeding check requires a child ID.",
      });
    }
    if (value.kind === "pumping" && value.childId) {
      context.addIssue({
        code: "custom",
        path: ["childId"],
        message: "Pumping check must not have a child ID.",
      });
    }
  });

export const UpdateCareScheduleCheckSchema = z.strictObject({
  version: z.number().int().min(1),
  checkedAt: IsoDateTimeSchema,
  note: z.string().trim().max(200).nullable().optional(),
});

export type CareScheduleRule = {
  dailyCount: number;
  intervalMinutes: number;
  startTime: string;
  carryOverOvernight: boolean;
};

export type ScheduleCompletedEvent = {
  id: string;
  source: "log" | "check";
  actualAt: string;
  logType?: "bottle" | "breastfeed" | "pumping";
  summary?: string;
  version?: number;
};

export type ScheduleSlot = {
  index: number;
  status: "done" | "next" | "overdue" | "upcoming";
  timeMs: number;
  timeIso: string;
  rollsToNextDay: boolean;
  event: ScheduleCompletedEvent | null;
};

export type SchedulePlan = {
  slots: ScheduleSlot[];
  extraEvents: ScheduleCompletedEvent[];
  completedCount: number;
  targetCount: number;
  isComplete: boolean;
  nextSlot: ScheduleSlot | null;
  nextDueDeltaMs: number | null;
  anchoredFromOvernight: boolean;
};

function zonedDateTimeParts(utcMs: number, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(new Date(utcMs))
      .map(({ type, value }) => [type, value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function dateInTimeZone(utcMs: number, timeZone: string): string {
  try {
    return zonedDateTimeParts(utcMs, timeZone).date;
  } catch {
    return new Date(utcMs).toISOString().slice(0, 10);
  }
}

export function addCalendarDays(dateYmd: string, days: number): string {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d! + days, 0, 0, 0, 0));
  return date.toISOString().slice(0, 10);
}

export function localDateTimeToUtcMs(
  dateYmd: string,
  hhmm: string,
  timeZone: string,
): number {
  const [year, month, day] = dateYmd.split("-").map(Number);
  const [hour, minute] = hhmm.split(":").map(Number);
  const targetUtc = Date.UTC(year!, month! - 1, day!, hour!, minute!, 0, 0);
  try {
    let estimate = targetUtc;
    for (let pass = 0; pass < 2; pass += 1) {
      const parts = zonedDateTimeParts(estimate, timeZone);
      const shownAsUtc = Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
        0,
      );
      const diff = shownAsUtc - targetUtc;
      if (diff === 0) break;
      estimate -= diff;
    }
    return estimate;
  } catch {
    return targetUtc;
  }
}

export function computeCareSchedulePlan(input: {
  config: CareScheduleRule;
  dayDate: string;
  familyTimezone: string;
  todayEvents: ScheduleCompletedEvent[];
  previousDayLastEventAt?: string | null;
  nowMs: number;
}): SchedulePlan {
  const {
    config,
    dayDate,
    familyTimezone,
    todayEvents,
    previousDayLastEventAt,
    nowMs,
  } = input;

  const sortedEvents = [...todayEvents]
    .filter((event) => Number.isFinite(Date.parse(event.actualAt)))
    .sort((a, b) => {
      const delta = Date.parse(a.actualAt) - Date.parse(b.actualAt);
      return delta !== 0 ? delta : a.id.localeCompare(b.id);
    });

  const intervalMs = config.intervalMinutes * 60_000;
  const dayStartMs = localDateTimeToUtcMs(dayDate, "00:00", familyTimezone);
  const nextDayYmd = addCalendarDays(dayDate, 1);
  const nextDayStartMs = localDateTimeToUtcMs(
    nextDayYmd,
    "00:00",
    familyTimezone,
  );
  const configuredStartMs = localDateTimeToUtcMs(
    dayDate,
    config.startTime,
    familyTimezone,
  );

  let slot1AnchorMs = configuredStartMs;
  let anchoredFromOvernight = false;

  if (config.carryOverOvernight && previousDayLastEventAt) {
    const prevMs = Date.parse(previousDayLastEventAt);
    if (Number.isFinite(prevMs) && prevMs < dayStartMs) {
      const carriedMs = prevMs + intervalMs;
      if (carriedMs >= dayStartMs && carriedMs < nextDayStartMs) {
        slot1AnchorMs = carriedMs;
        anchoredFromOvernight = true;
      }
    }
  }

  const targetCount = config.dailyCount;
  const doneCount = Math.min(sortedEvents.length, targetCount);
  const slots: ScheduleSlot[] = [];

  for (let i = 0; i < doneCount; i += 1) {
    const event = sortedEvents[i]!;
    const actualMs = Date.parse(event.actualAt);
    slots.push({
      index: i + 1,
      status: "done",
      timeMs: actualMs,
      timeIso: new Date(actualMs).toISOString(),
      rollsToNextDay: false,
      event,
    });
  }

  const lastDoneMs =
    doneCount > 0 ? Date.parse(sortedEvents[doneCount - 1]!.actualAt) : null;

  for (let i = doneCount; i < targetCount; i += 1) {
    const plannedMs =
      lastDoneMs !== null
        ? lastDoneMs + (i - doneCount + 1) * intervalMs
        : slot1AnchorMs + i * intervalMs;
    const plannedDate = dateInTimeZone(plannedMs, familyTimezone);
    const isNext = i === doneCount;
    const status: ScheduleSlot["status"] = isNext
      ? plannedMs <= nowMs
        ? "overdue"
        : "next"
      : "upcoming";
    slots.push({
      index: i + 1,
      status,
      timeMs: plannedMs,
      timeIso: new Date(plannedMs).toISOString(),
      rollsToNextDay: plannedDate > dayDate,
      event: null,
    });
  }

  const extraEvents = sortedEvents.slice(targetCount);
  const nextSlot =
    slots.find((slot) => slot.status === "next" || slot.status === "overdue") ??
    null;
  const nextDueDeltaMs = nextSlot ? nextSlot.timeMs - nowMs : null;

  return {
    slots,
    extraEvents,
    completedCount: sortedEvents.length,
    targetCount,
    isComplete: sortedEvents.length >= targetCount,
    nextSlot,
    nextDueDeltaMs,
    anchoredFromOvernight,
  };
}

export function previewScheduleTimes(
  config: Pick<CareScheduleRule, "dailyCount" | "intervalMinutes" | "startTime">,
): Array<{ time: string; nextDay: boolean }> {
  const [startH, startM] = config.startTime.split(":").map(Number);
  const baseMinutes = (startH ?? 0) * 60 + (startM ?? 0);
  const result: Array<{ time: string; nextDay: boolean }> = [];
  for (let i = 0; i < config.dailyCount; i += 1) {
    const totalMinutes = baseMinutes + i * config.intervalMinutes;
    const nextDay = totalMinutes >= 24 * 60;
    const wrapped = totalMinutes % (24 * 60);
    const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
    const mm = String(wrapped % 60).padStart(2, "0");
    result.push({ time: `${hh}:${mm}`, nextDay });
  }
  return result;
}
