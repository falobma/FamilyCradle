import {
  computeCareSchedulePlan,
  computeMedicinePlanDay,
  dateInTimeZone,
  isFeedingEnabled,
  isModuleEnabled,
  normalizeMedicineKey,
} from "@familycradle/shared";
import type {
  MedicineLogForPlan,
  MedicinePlanRecord,
  ScheduleCompletedEvent,
  TrackableModule,
} from "@familycradle/shared";
import type {
  CareScheduleCheckItem,
  CareScheduleItem,
} from "../features/family/familyApi";
import type { Entry } from "../features/timeline/journalHelpers";
import type { CachedFamilySnapshot } from "../lib/offlineCache";

const HOUR_MS = 60 * 60 * 1000;
const DUE_LEAD_MS = 15 * 60 * 1000;
const AD_HOC_WINDOW_MS = 36 * HOUR_MS;

export type DrawerBadgeCounts = {
  illnessDueCount: number;
  openTasksCount: number;
  overdueTasksCount: number;
  stashMl: number;
};

export const EMPTY_DRAWER_BADGES: DrawerBadgeCounts = {
  illnessDueCount: 0,
  openTasksCount: 0,
  overdueTasksCount: 0,
  stashMl: 0,
};

function readAsipBaselineMl(familyId: string): number {
  try {
    const raw = localStorage.getItem(`familycradle.asipBaseline:${familyId}`);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
  } catch {
    return 0;
  }
}

function asEntries(raw: unknown): Entry[] {
  return Array.isArray(raw) ? (raw as Entry[]) : [];
}

function asSchedules(raw: unknown): CareScheduleItem[] {
  return Array.isArray(raw) ? (raw as CareScheduleItem[]) : [];
}

function asChecks(raw: unknown): CareScheduleCheckItem[] {
  return Array.isArray(raw) ? (raw as CareScheduleCheckItem[]) : [];
}

function asMedicinePlans(raw: unknown): MedicinePlanRecord[] {
  return Array.isArray(raw) ? (raw as MedicinePlanRecord[]) : [];
}

function toMedicineLogs(entries: Entry[]): MedicineLogForPlan[] {
  const logs: MedicineLogForPlan[] = [];
  for (const entry of entries) {
    if (entry.type !== "medicine") continue;
    const rawName = entry.details?.name ?? entry.details?.medicineName;
    if (typeof rawName !== "string" || !rawName.trim()) continue;
    logs.push({
      id: entry.id,
      childId: entry.childId,
      name: rawName.trim(),
      startedAt: entry.startedAt,
      planId:
        typeof entry.details?.planId === "string"
          ? entry.details.planId
          : undefined,
      slotTime:
        typeof entry.details?.slotTime === "string"
          ? entry.details.slotTime
          : undefined,
    });
  }
  return logs;
}

export function computeDrawerBadges(input: {
  snapshot: CachedFamilySnapshot | null;
  familyId: string | null;
  activeChildId: string | null;
  familyTimezone?: string | undefined;
  enabledModules?: TrackableModule[] | undefined;
  nowMs?: number;
}): DrawerBadgeCounts {
  const {
    snapshot,
    familyId,
    activeChildId,
    familyTimezone = "Asia/Jakarta",
    enabledModules,
    nowMs = Date.now(),
  } = input;

  if (!snapshot || !familyId) return EMPTY_DRAWER_BADGES;

  const entries = asEntries(snapshot.entries);
  const schedules = asSchedules(snapshot.schedules);
  const checks = asChecks(snapshot.checks);
  const plans = asMedicinePlans(snapshot.medicinePlans);
  const todayYmd = dateInTimeZone(nowMs, familyTimezone);

  // 1. Illness & Medicine due count (active plans + ad-hoc recent medicine entries)
  let illnessDueCount = 0;
  if (isModuleEnabled(enabledModules, "illness") && activeChildId) {
    const medLogs = toMedicineLogs(entries);
    const activeChildPlans = plans.filter(
      (plan) => plan.status === "active" && plan.childId === activeChildId,
    );
    const coveredKeys = new Set<string>();

    for (const plan of activeChildPlans) {
      coveredKeys.add(normalizeMedicineKey(plan.name));
      const state = computeMedicinePlanDay({
        plan,
        dayDate: todayYmd,
        familyTimezone,
        logs: medLogs,
        nowMs,
      });
      if (state.isBeforeStart || state.isCourseFinished || state.at24hCap) {
        continue;
      }
      const hasDueSlot = state.slots.some(
        (slot) => slot.status === "due" || slot.status === "overdue",
      );
      if (state.isDueNow || state.isOverdue || hasDueSlot) {
        illnessDueCount += 1;
      }
    }

    // Check ad-hoc medicines logged in the last 36h with a nextDoseInHours interval
    const latestAdHocByKey = new Map<
      string,
      { startedAtMs: number; nextDoseInHours: number }
    >();
    for (const entry of entries) {
      if (entry.type !== "medicine" || entry.childId !== activeChildId) {
        continue;
      }
      const rawName = entry.details?.name ?? entry.details?.medicineName;
      const nextHours = Number(entry.details?.nextDoseInHours);
      if (
        typeof rawName !== "string" ||
        !rawName.trim() ||
        !Number.isFinite(nextHours) ||
        nextHours <= 0
      ) {
        continue;
      }
      const key = normalizeMedicineKey(rawName);
      if (coveredKeys.has(key)) continue;
      const startedAtMs = Date.parse(entry.startedAt);
      if (!Number.isFinite(startedAtMs) || nowMs - startedAtMs > AD_HOC_WINDOW_MS) {
        continue;
      }
      const prev = latestAdHocByKey.get(key);
      if (!prev || startedAtMs > prev.startedAtMs) {
        latestAdHocByKey.set(key, { startedAtMs, nextDoseInHours: nextHours });
      }
    }
    for (const item of latestAdHocByKey.values()) {
      const nextDueMs = item.startedAtMs + item.nextDoseInHours * HOUR_MS;
      if (nowMs >= nextDueMs - DUE_LEAD_MS) {
        illnessDueCount += 1;
      }
    }
  }

  // 2. Caregiver Tasks (open & overdue schedule slots today)
  let openTasksCount = 0;
  let overdueTasksCount = 0;
  const activeSchedules = schedules.filter((schedule) => {
    if (!schedule.enabled) return false;
    if (schedule.kind === "feeding") {
      return (
        isFeedingEnabled(enabledModules) &&
        (!activeChildId || schedule.childId === activeChildId)
      );
    }
    if (schedule.kind === "pumping") {
      return isModuleEnabled(enabledModules, "pumping");
    }
    return false;
  });

  for (const schedule of activeSchedules) {
    const todayEvents: ScheduleCompletedEvent[] = [];

    for (const entry of entries) {
      const entryDate = dateInTimeZone(Date.parse(entry.startedAt), familyTimezone);
      if (entryDate !== todayYmd) continue;
      if (
        schedule.kind === "feeding" &&
        (entry.type === "bottle" || entry.type === "breastfeed") &&
        (!schedule.childId || entry.childId === schedule.childId)
      ) {
        todayEvents.push({
          id: entry.id,
          source: "log",
          actualAt: entry.startedAt,
        });
      } else if (schedule.kind === "pumping" && entry.type === "pumping") {
        todayEvents.push({
          id: entry.id,
          source: "log",
          actualAt: entry.startedAt,
        });
      }
    }

    for (const check of checks) {
      if (check.kind !== schedule.kind) continue;
      if (
        schedule.kind === "feeding" &&
        schedule.childId &&
        check.childId !== schedule.childId
      ) {
        continue;
      }
      if (dateInTimeZone(Date.parse(check.checkedAt), familyTimezone) !== todayYmd) {
        continue;
      }
      todayEvents.push({
        id: check.id,
        source: "check",
        actualAt: check.checkedAt,
        version: check.version,
      });
    }

    const plan = computeCareSchedulePlan({
      config: {
        startTime: schedule.startTime,
        intervalMinutes: schedule.intervalMinutes,
        dailyCount: schedule.dailyCount,
        carryOverOvernight: schedule.carryOverOvernight,
      },
      dayDate: todayYmd,
      familyTimezone,
      todayEvents,
      nowMs,
    });

    const remaining = Math.max(0, plan.targetCount - plan.completedCount);
    openTasksCount += remaining;
    overdueTasksCount += plan.slots.filter(
      (slot) => slot.status === "overdue",
    ).length;
  }

  // 3. Pumped Milk (ASIP) Stash ml
  let stashMl = 0;
  if (isModuleEnabled(enabledModules, "pumping")) {
    const baselineMl = readAsipBaselineMl(familyId);
    const totalPumpedMl = entries.reduce(
      (sum, entry) =>
        entry.type === "pumping" && (entry.amountMl ?? 0) > 0
          ? sum + (entry.amountMl ?? 0)
          : sum,
      0,
    );
    const totalAsipUsedMl = entries.reduce(
      (sum, entry) =>
        entry.type === "bottle" &&
        String(entry.details?.milkType ?? "") === "asip"
          ? sum + (entry.amountMl ?? 0)
          : sum,
      0,
    );
    if (baselineMl > 0 || totalPumpedMl > 0 || totalAsipUsedMl > 0) {
      stashMl = Math.max(0, baselineMl + totalPumpedMl - totalAsipUsedMl);
    }
  }

  return {
    illnessDueCount,
    openTasksCount,
    overdueTasksCount,
    stashMl,
  };
}
