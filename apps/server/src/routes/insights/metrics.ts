import type { JsonRecord } from "./types.js";

export function dateParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

export function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function localMidnight(date: string, timezone: string) {
  const target = Date.parse(`${date}T00:00:00.000Z`);
  let timestamp = target;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const observed = new Date(timestamp);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(observed);
    const values = Object.fromEntries(
      parts.map(({ type, value }) => [type, value]),
    );
    const represented = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
    );
    timestamp += target - represented;
  }
  return new Date(timestamp).toISOString();
}

export function currentWeek(now: Date, timezone: string) {
  const today = dateParts(now, timezone);
  const day = new Date(`${today}T00:00:00.000Z`).getUTCDay();
  const mondayOffset = (day + 6) % 7;
  const start = addDays(today, -mondayOffset);
  const endExclusive = addDays(start, 7);
  return {
    start,
    end: addDays(endExclusive, -1),
    startAt: localMidnight(start, timezone),
    endAt: localMidnight(endExclusive, timezone),
  };
}

export function previousWeek(now: Date, timezone: string) {
  const today = dateParts(now, timezone);
  const day = new Date(`${today}T00:00:00.000Z`).getUTCDay();
  const mondayOffset = (day + 6) % 7;
  const currentMonday = addDays(today, -mondayOffset);
  const start = addDays(currentMonday, -7);
  const endExclusive = currentMonday;
  return {
    start,
    end: addDays(endExclusive, -1),
    startAt: localMidnight(start, timezone),
    endAt: localMidnight(endExclusive, timezone),
  };
}

function dateKeyInTz(timestamp: string, timezone: string) {
  return dateParts(new Date(timestamp), timezone);
}

export function detailsFor(entry: { details: string }): JsonRecord {
  const parsed: unknown = JSON.parse(entry.details);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    throw new Error("Stored log details are invalid.");
  return parsed as JsonRecord;
}

function durationMinutes(entry: {
  durationSec: number | null;
  startedAt: string;
  endedAt: string | null;
}) {
  if (entry.durationSec !== null) return Math.round(entry.durationSec / 60);
  if (!entry.endedAt) return 0;
  return Math.max(
    0,
    Math.round(
      (Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / 60_000,
    ),
  );
}

export function consumedBottleMl(entry: {
  amountMl: number | null;
  details: string;
}) {
  let leftover = 0;
  try {
    const details = detailsFor(entry);
    if (
      typeof details.leftoverMl === "number" &&
      Number.isFinite(details.leftoverMl)
    ) {
      leftover = Math.max(0, details.leftoverMl);
    }
  } catch {
    leftover = 0;
  }
  return Math.max(0, (entry.amountMl ?? 0) - leftover);
}

export function calculateMetrics(
  logs: Array<{
    type: string;
    startedAt: string;
    endedAt: string | null;
    amountMl: number | null;
    durationSec: number | null;
    details: string;
  }>,
  growth: Array<{
    measuredAt: string;
    weightG: number | null;
    lengthMm: number | null;
    headCircMm: number | null;
  }>,
  familyPumping: Array<{
    startedAt: string;
    endedAt: string | null;
    amountMl: number | null;
    durationSec: number | null;
  }>,
  timezone: string,
  dateOfBirth: string,
) {
  const logsByType = (type: string) =>
    logs.filter((entry) => entry.type === type);
  const bottle = logsByType("bottle");
  const breastfeeding = logsByType("breastfeed");
  const pumping = familyPumping;
  const sleep = logsByType("sleep");
  const mpasi = logsByType("mpasi");
  const dayKeys = new Set(
    logs.map((entry) => dateKeyInTz(entry.startedAt, timezone)),
  );
  const dailyMap = new Map<
    string,
    {
      date: string;
      bottleSessions: number;
      bottleMl: number;
      breastfeedingSessions: number;
      pumpingSessions: number;
      pumpingMl: number;
      sleepMinutes: number;
      mpasiMeals: number;
    }
  >();
  const ensureDaily = (timestamp: string) => {
    const date = dateKeyInTz(timestamp, timezone);
    const daily = dailyMap.get(date) ?? {
      date,
      bottleSessions: 0,
      bottleMl: 0,
      breastfeedingSessions: 0,
      pumpingSessions: 0,
      pumpingMl: 0,
      sleepMinutes: 0,
      mpasiMeals: 0,
    };
    dailyMap.set(date, daily);
    return daily;
  };
  for (const entry of logs) {
    const daily = ensureDaily(entry.startedAt);
    if (entry.type === "bottle") {
      daily.bottleSessions += 1;
      daily.bottleMl += consumedBottleMl(entry);
    } else if (entry.type === "breastfeed") {
      daily.breastfeedingSessions += 1;
    } else if (entry.type === "pumping") {
      daily.pumpingSessions += 1;
      daily.pumpingMl += entry.amountMl ?? 0;
    } else if (entry.type === "sleep") {
      daily.sleepMinutes += durationMinutes(entry);
    } else if (entry.type === "mpasi") {
      daily.mpasiMeals += 1;
    }
  }
  for (const entry of familyPumping) {
    const daily = ensureDaily(entry.startedAt);
    daily.pumpingSessions += 1;
    daily.pumpingMl += entry.amountMl ?? 0;
  }
  const growthPoints = growth
    .slice()
    .sort((left, right) => left.measuredAt.localeCompare(right.measuredAt))
    .map((point) => ({
      ageDays: Math.max(
        0,
        Math.floor(
          (Date.parse(`${point.measuredAt.slice(0, 10)}T00:00:00Z`) -
            Date.parse(`${dateOfBirth}T00:00:00Z`)) /
            86_400_000,
        ),
      ),
      weightG: point.weightG,
      lengthMm: point.lengthMm,
      headCircMm: point.headCircMm,
    }))
    .slice(-8);
  const numericGrowth = (key: "weightG" | "lengthMm" | "headCircMm") =>
    growthPoints.filter((point) => point[key] !== null);
  const growthChange = (key: "weightG" | "lengthMm" | "headCircMm") => {
    const points = numericGrowth(key);
    if (points.length < 2) return null;
    const first = points[0]![key];
    const latest = points.at(-1)![key];
    return first === null || latest === null ? null : latest - first;
  };
  const weightChangeG = growthChange("weightG");
  const lengthChangeMm = growthChange("lengthMm");
  const headCircChangeMm = growthChange("headCircMm");
  const sleepMinutes = sleep.reduce(
    (total, entry) => total + durationMinutes(entry),
    0,
  );
  const bottleMl = bottle.reduce(
    (total, entry) => total + consumedBottleMl(entry),
    0,
  );
  const offeredBottleMl = bottle.reduce(
    (total, entry) => total + (entry.amountMl ?? 0),
    0,
  );
  const leftoverTotalMl = Math.max(0, offeredBottleMl - bottleMl);
  const leftoverWastePercent =
    offeredBottleMl > 0
      ? Math.round((leftoverTotalMl / offeredBottleMl) * 100)
      : 0;
  let asipBottleSessions = 0;
  let asipBottleMl = 0;
  let formulaBottleSessions = 0;
  let formulaBottleMl = 0;
  let mixedBottleSessions = 0;
  let mixedBottleMl = 0;
  for (const entry of bottle) {
    const ml = consumedBottleMl(entry);
    const mt = detailsFor(entry).milkType;
    if (mt === "formula") {
      formulaBottleSessions += 1;
      formulaBottleMl += ml;
    } else if (mt === "mixed") {
      mixedBottleSessions += 1;
      mixedBottleMl += ml;
    } else {
      asipBottleSessions += 1;
      asipBottleMl += ml;
    }
  }
  const breastfeedingMinutes = breastfeeding.reduce(
    (total, entry) => total + durationMinutes(entry),
    0,
  );
  const pumpingMl = pumping.reduce(
    (total, entry) => total + (entry.amountMl ?? 0),
    0,
  );
  const feedDaysCount = [...dailyMap.values()].filter(
    (d) => d.bottleSessions > 0 || d.breastfeedingSessions > 0,
  ).length;
  const totalFeedSessions = bottle.length + breastfeeding.length;
  const averageDailyBottleMl =
    feedDaysCount > 0 ? Math.round(bottleMl / feedDaysCount) : 0;
  const averageDailyFeeds =
    feedDaysCount > 0
      ? Math.round((totalFeedSessions / feedDaysCount) * 10) / 10
      : 0;
  const sortedFeedTimestamps = [...bottle, ...breastfeeding]
    .map((entry) => Date.parse(entry.startedAt))
    .filter((ts) => Number.isFinite(ts))
    .sort((a, b) => a - b);
  const intervalMinutes: number[] = [];
  for (let idx = 1; idx < sortedFeedTimestamps.length; idx += 1) {
    const gapMin = Math.round(
      (sortedFeedTimestamps[idx]! - sortedFeedTimestamps[idx - 1]!) / 60_000,
    );
    if (gapMin >= 15 && gapMin <= 720) {
      intervalMinutes.push(gapMin);
    }
  }
  const averageFeedIntervalMinutes =
    intervalMinutes.length > 0
      ? Math.round(
          intervalMinutes.reduce((sum, v) => sum + v, 0) /
            intervalMinutes.length,
        )
      : null;
  const sortedIntervals = intervalMinutes.slice().sort((a, b) => a - b);
  const medianFeedIntervalMinutes =
    sortedIntervals.length > 0
      ? sortedIntervals[Math.floor(sortedIntervals.length / 2)]!
      : null;
  const longestStretchMinutes =
    sortedIntervals.length > 0 ? sortedIntervals.at(-1)! : null;
  const pumpingNetStashBalanceMl = pumpingMl - asipBottleMl;

  const diaper = logsByType("diaper");
  let diaperWet = 0;
  let diaperPup = 0;
  let diaperRash = 0;
  const poopColors: Record<string, number> = {};
  const poopTextures: Record<string, number> = {};
  for (const entry of diaper) {
    const d = detailsFor(entry);
    if (d.kind === "wet" || d.kind === "mixed") diaperWet += 1;
    if (d.kind === "pup" || d.kind === "mixed") diaperPup += 1;
    if (typeof d.color === "string" && d.color) {
      poopColors[d.color] = (poopColors[d.color] ?? 0) + 1;
    }
    if (typeof d.consistency === "string" && d.consistency) {
      poopTextures[d.consistency] = (poopTextures[d.consistency] ?? 0) + 1;
    }
    if (d.rash === true) diaperRash += 1;
  }

  const categoryCount = (entries: typeof sleep, category: string) =>
    entries.filter((entry) => detailsFor(entry).category === category).length;

  return {
    daysWithLogs: dayKeys.size,
    daily: [...dailyMap.values()].sort((left, right) =>
      left.date.localeCompare(right.date),
    ),
    diaper: {
      total: diaper.length,
      wet: diaperWet,
      pup: diaperPup,
      rashCount: diaperRash,
      poopColors,
      poopTextures,
    },
    feeding: {
      bottleSessions: bottle.length,
      bottleMl,
      offeredBottleMl,
      leftoverTotalMl,
      leftoverWastePercent,
      asipBottleSessions,
      asipBottleMl,
      formulaBottleSessions,
      formulaBottleMl,
      mixedBottleSessions,
      mixedBottleMl,
      breastfeedingSessions: breastfeeding.length,
      breastfeedingMinutes,
      pumpingSessions: pumping.length,
      pumpingMl,
      pumpingNetStashBalanceMl,
      feedDaysCount,
      averageDailyBottleMl,
      averageDailyFeeds,
      averageFeedIntervalMinutes,
      medianFeedIntervalMinutes,
      longestStretchMinutes,
    },
    sleep: {
      sessions: sleep.length,
      totalMinutes: sleepMinutes,
      averageMinutesPerSession: sleep.length
        ? Math.round(sleepMinutes / sleep.length)
        : 0,
      naps: categoryCount(sleep, "nap"),
      nights: categoryCount(sleep, "night"),
    },
    mpasiMeals: mpasi.length,
    growth: {
      measurementCount: growth.length,
      points: growthPoints,
      weightChangeG,
      lengthChangeMm,
      weightChangeKg: weightChangeG === null ? null : weightChangeG / 1000,
      lengthChangeCm: lengthChangeMm === null ? null : lengthChangeMm / 10,
      headCircChangeMm,
    },
  };
}
