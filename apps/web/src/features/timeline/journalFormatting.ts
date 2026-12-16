import type { TFunction } from "i18next";
import { formatElapsed, sleepLocations } from "./journalHelpers";
import type { Entry } from "./journalHelpers";

export type TodayHealthSummary = {
  milkTarget: {
    targetMl: number | null;
    consumedMlToday: number;
    feedingCountToday: number;
    progressPercent: number | null;
    feedingMode: "breastmilk" | "formula" | "mixed";
  };
  wakeWindow: {
    windowMinMinutes: number;
    windowMaxMinutes: number;
    suggestedStart: string | null;
    suggestedEnd: string | null;
  };
};

export type FoodCatalogItem = {
  id: string;
  name: string;
  isCommonAllergen: boolean;
  reactionStatus: string;
  firstIntroducedAt: string | null;
};

export function formatEntryElapsed(entry: Entry, serverNow: number): number {
  if (entry.status === "completed" && entry.durationSec !== null)
    return entry.durationSec;
  if (entry.type === "breastfeed" && Array.isArray(entry.details.segments)) {
    return (
      entry.details.segments as Array<{ startedAt: string; endedAt?: string }>
    ).reduce(
      (sum, segment) =>
        sum +
        Math.max(
          0,
          Math.floor(
            ((segment.endedAt
              ? new Date(segment.endedAt).valueOf()
              : serverNow) -
              new Date(segment.startedAt).valueOf()) /
              1000,
          ),
        ),
      0,
    );
  }
  const wall = Math.max(
    0,
    Math.floor((serverNow - new Date(entry.startedAt).valueOf()) / 1000),
  );
  const pauses = Array.isArray(entry.details.pauses)
    ? (entry.details.pauses as Array<{ startedAt: string; endedAt?: string }>)
    : [];
  return Math.max(
    0,
    wall -
      pauses.reduce(
        (sum, pause) =>
          sum +
          Math.max(
            0,
            Math.floor(
              ((pause.endedAt ? new Date(pause.endedAt).valueOf() : serverNow) -
                new Date(pause.startedAt).valueOf()) /
                1000,
            ),
          ),
        0,
      ),
  );
}

export function computeSleepDurationForDay(
  entry: Entry,
  selectedDate: string,
  serverNow: number,
): number {
  const dayStart = new Date(`${selectedDate}T00:00:00`).valueOf();
  const dayEndDate = new Date(dayStart);
  dayEndDate.setDate(dayEndDate.getDate() + 1);
  const start = Math.max(dayStart, new Date(entry.startedAt).valueOf());
  const end = Math.min(
    dayEndDate.valueOf(),
    entry.endedAt ? new Date(entry.endedAt).valueOf() : serverNow,
  );
  const sleepWall = Math.max(0, Math.floor((end - start) / 1000));
  const pauses = Array.isArray(entry.details.pauses)
    ? (entry.details.pauses as Array<{ startedAt: string; endedAt?: string }>)
    : [];
  const paused = pauses.reduce((sum, pause) => {
    const pauseStart = Math.max(dayStart, new Date(pause.startedAt).valueOf());
    const pauseEnd = Math.min(
      dayEndDate.valueOf(),
      pause.endedAt ? new Date(pause.endedAt).valueOf() : serverNow,
    );
    return sum + Math.max(0, Math.floor((pauseEnd - pauseStart) / 1000));
  }, 0);
  return Math.max(0, sleepWall - paused);
}

export function formatClockTime(
  value: string | Date,
  timeLocale: string,
): string {
  return new Date(value).toLocaleTimeString(timeLocale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatRelativeTimeAgo(
  value: string | Date,
  serverNow: number,
  t: TFunction,
): string {
  const ms = typeof value === "string" ? Date.parse(value) : value.valueOf();
  if (!Number.isFinite(ms)) return "";
  const diffMin = Math.max(0, Math.floor((serverNow - ms) / 60_000));
  if (diffMin < 1) return t("justNow");
  if (diffMin < 60) return t("timeAgoMinutes", { minutes: diffMin });
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  const duration = m > 0 ? `${h}h ${m}m` : `${h}h`;
  return t("timeAgoHours", { duration });
}

export function formatEntryDateTime(
  value: string | Date,
  timeLocale: string,
): string {
  return new Date(value).toLocaleString(timeLocale, {
    dateStyle: "medium",
    timeStyle: "short",
    hour12: false,
  });
}

export function formatBreastfeedSummary(
  entry: Entry,
  serverNow: number,
  t: TFunction,
): string {
  const details = entry.details;
  let left = typeof details.leftSec === "number" ? details.leftSec : 0;
  let right = typeof details.rightSec === "number" ? details.rightSec : 0;
  if (Array.isArray(details.segments)) {
    left = 0;
    right = 0;
    for (const segment of details.segments) {
      if (
        typeof segment !== "object" ||
        segment === null ||
        (segment.side !== "left" && segment.side !== "right") ||
        typeof segment.startedAt !== "string"
      )
        continue;
      const start = Date.parse(segment.startedAt);
      const end =
        typeof segment.endedAt === "string"
          ? Date.parse(segment.endedAt)
          : serverNow;
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      const duration = Math.max(0, Math.floor((end - start) / 1000));
      if (segment.side === "left") left += duration;
      else right += duration;
    }
  }
  if (left > 0 && right > 0)
    return `${t("left")} ${formatElapsed(left)} · ${t("right")} ${formatElapsed(right)}`;
  if (left > 0) return `${t("left")} ${formatElapsed(left)}`;
  if (right > 0) return `${t("right")} ${formatElapsed(right)}`;
  return details.lastSide === "left"
    ? t("left")
    : details.lastSide === "right"
      ? t("right")
      : "—";
}

export function formatEntryDetailSummary(
  entry: Entry,
  serverNow: number,
  t: TFunction,
): string {
  const d = entry.details;
  if (entry.type === "bottle")
    return `${entry.amountMl ?? 0} ml · ${d.milkType === "asip" ? "ASI" : d.milkType === "formula" ? t("formula") : d.milkType === "mixed" ? t("mixedMilk") : ""}`;
  if (entry.type === "breastfeed")
    return formatBreastfeedSummary(entry, serverNow, t);
  if (entry.type === "diaper")
    return [
      typeof d.kind === "string"
        ? t(`diaperKind_${d.kind}`, { defaultValue: d.kind })
        : "",
      typeof d.color === "string" && d.color
        ? t(`diaperColor_${d.color}`, { defaultValue: d.color })
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
  if (entry.type === "sleep") {
    const location = sleepLocations.find(([value]) => value === d.location);
    return [
      d.category === "nap" || d.category === "night"
        ? t(d.category)
        : d.category,
      location ? t(location[1]) : d.location,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (entry.type === "mpasi")
    return [
      typeof d.mealType === "string"
        ? t(`mealType_${d.mealType}`, { defaultValue: d.mealType })
        : "",
      typeof d.texture === "string"
        ? t(`texture_${d.texture}`, { defaultValue: d.texture })
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
  if (entry.type === "pumping") return `${entry.amountMl ?? 0} ml`;
  if (entry.type === "medicine") {
    const unitLabel =
      typeof d.unit === "string"
        ? t(`medUnit_${d.unit}`, { defaultValue: d.unit })
        : "";
    const tempPart =
      typeof d.temperatureC === "number" ? `${d.temperatureC.toFixed(1)}°C` : "";
    const symptomsPart =
      Array.isArray(d.symptoms) && d.symptoms.length > 0
        ? (d.symptoms as string[])
            .map((symptom) =>
              t(`symptom_${symptom}`, { defaultValue: symptom }),
            )
            .join(", ")
        : "";
    return [
      `${String(d.name ?? "")} · ${String(d.dose ?? "")} ${unitLabel}`.trim(),
      tempPart,
      symptomsPart,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (entry.type === "symptom") {
    const tempPart =
      typeof d.temperatureC === "number"
        ? `${d.temperatureC.toFixed(1)}°C${d.temperatureC >= 38 ? ` (${t("feverAlertBadge")})` : ""}`
        : "";
    const sitePart =
      typeof d.measurementSite === "string" && d.measurementSite
        ? t(`tempSite_${d.measurementSite}`, {
            defaultValue: d.measurementSite,
          })
        : "";
    const severityPart =
      typeof d.severity === "string" && d.severity
        ? t(`symptomSeverity_${d.severity}`, { defaultValue: d.severity })
        : "";
    const symptomsPart =
      Array.isArray(d.symptoms) && d.symptoms.length > 0
        ? (d.symptoms as string[])
            .map((symptom) =>
              t(`symptom_${symptom}`, { defaultValue: symptom }),
            )
            .join(", ")
        : "";
    return [
      [tempPart, sitePart].filter(Boolean).join(" · "),
      severityPart,
      symptomsPart,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return "";
}
