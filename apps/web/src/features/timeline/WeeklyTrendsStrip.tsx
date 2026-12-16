import { useTranslation } from "react-i18next";
import type { Entry } from "./journalHelpers";

const DAY_MS = 24 * 60 * 60 * 1000;

function formatMinutes(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function computeMedianFeedIntervalMs(
  entries: Entry[],
  nowMs: number,
): number | null {
  const cutoff = nowMs - 7 * DAY_MS;
  const feedTimes = entries
    .filter(
      (entry) =>
        (entry.type === "bottle" || entry.type === "breastfeed") &&
        Date.parse(entry.startedAt) >= cutoff,
    )
    .map((entry) => Date.parse(entry.startedAt))
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b);

  const gaps: number[] = [];
  for (let i = 1; i < feedTimes.length; i += 1) {
    const gap = feedTimes[i]! - feedTimes[i - 1]!;
    // Keep realistic feed intervals between 30 minutes and 8 hours
    if (gap >= 30 * 60_000 && gap <= 8 * 3600_000) {
      gaps.push(gap);
    }
  }
  if (gaps.length < 2) return null;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? null;
}

function summarizeWindow(entries: Entry[], startMs: number, endMs: number) {
  let milkMl = 0;
  let sleepMin = 0;
  let diapers = 0;
  const activeDays = new Set<string>();

  for (const entry of entries) {
    const t = Date.parse(entry.startedAt);
    if (!Number.isFinite(t) || t < startMs || t >= endMs) continue;
    activeDays.add(entry.startedAt.slice(0, 10));
    if (entry.type === "bottle") {
      milkMl += Math.max(
        0,
        (entry.amountMl ?? 0) - Number(entry.details.leftoverMl ?? 0),
      );
    } else if (entry.type === "sleep" && entry.endedAt) {
      const endT = Date.parse(entry.endedAt);
      if (Number.isFinite(endT) && endT > t) {
        sleepMin += (endT - t) / 60_000;
      }
    } else if (entry.type === "diaper") {
      diapers += 1;
    }
  }

  const divisor = Math.max(1, activeDays.size);
  return {
    days: activeDays.size,
    avgMilkMl: Math.round(milkMl / divisor),
    avgSleepMin: Math.round(sleepMin / divisor),
    avgDiapers: Number((diapers / divisor).toFixed(1)),
  };
}

function deltaBadge(current: number, previous: number): string | null {
  if (previous <= 0 || current <= 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return null;
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

export function WeeklyTrendsStrip({
  entries,
  nowMs,
}: {
  entries: Entry[];
  nowMs: number;
}) {
  const { t } = useTranslation();
  const currentStart = nowMs - 7 * DAY_MS;
  const priorStart = nowMs - 14 * DAY_MS;
  const current = summarizeWindow(entries, currentStart, nowMs);
  if (current.days === 0) return null;

  const prior = summarizeWindow(entries, priorStart, currentStart);
  const medianGapMs = computeMedianFeedIntervalMs(entries, nowMs);
  const milkDelta = prior.days > 0 ? deltaBadge(current.avgMilkMl, prior.avgMilkMl) : null;
  const sleepDelta =
    prior.days > 0 ? deltaBadge(current.avgSleepMin, prior.avgSleepMin) : null;

  const hasComparison = Boolean(milkDelta || sleepDelta);
  const sectionHeading = hasComparison
    ? t("weeklyTrendsTitle")
    : t("weeklyTrendsTitle").replace(/\s+vs\.?\s+.*$/i, "");

  return (
    <section className="weekly-trends-card" aria-label={sectionHeading}>
      <span className="today-section-label">{sectionHeading}</span>
      <div className="weekly-trends-grid">
        <div className="weekly-trend-tile is-milk">
          <span>{t("trendAvgMilk")}</span>
          <strong>
            {current.avgMilkMl} ml
            {milkDelta && <em className="weekly-trend-delta">{milkDelta}</em>}
          </strong>
        </div>
        <div className="weekly-trend-tile is-sleep">
          <span>{t("trendAvgSleep")}</span>
          <strong>
            {formatMinutes(current.avgSleepMin)}
            {sleepDelta && <em className="weekly-trend-delta">{sleepDelta}</em>}
          </strong>
        </div>
        <div className="weekly-trend-tile is-diaper">
          <span>{t("trendAvgDiapers")}</span>
          <strong>{current.avgDiapers}</strong>
        </div>
        {medianGapMs !== null && (
          <div className="weekly-trend-tile is-gap">
            <span>{t("trendFeedInterval")}</span>
            <strong>{formatMinutes(medianGapMs / 60_000)}</strong>
          </div>
        )}
      </div>
    </section>
  );
}
