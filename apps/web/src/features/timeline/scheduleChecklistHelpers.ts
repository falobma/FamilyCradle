import type { TFunction } from "i18next";
import type { CareScheduleCheckItem } from "../family/familyApi";

export type ActiveModal =
  | {
      mode: "check";
      kind: "feeding" | "pumping";
      childId: string | null;
      slotIndex: number;
      defaultTime: string;
    }
  | {
      mode: "edit-check";
      check: CareScheduleCheckItem;
      slotIndex: number;
      defaultTime: string;
    };

export type CheckSubmitMode =
  | "time-only"
  | "bottle"
  | "breastfeed"
  | "pumping"
  | "pumping-timer";

export function formatClockInTz(utcMs: number, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(utcMs));
  } catch {
    return new Date(utcMs).toTimeString().slice(0, 5);
  }
}

export function formatDeltaShort(deltaMs: number, t: TFunction) {
  const absMin = Math.round(Math.abs(deltaMs) / 60_000);
  if (absMin < 1) return t("scheduleDueNow");
  const hours = Math.floor(absMin / 60);
  const mins = absMin % 60;
  const duration =
    hours > 0 ? (mins > 0 ? `${hours}h ${mins}m` : `${hours}h`) : `${mins}m`;
  return deltaMs > 0
    ? t("scheduleNextIn", { duration })
    : t("scheduleOverdueBy", { duration });
}

export function formatIntervalHours(minutes: number) {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}
