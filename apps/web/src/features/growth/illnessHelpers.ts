import type { Entry } from "../timeline/journalHelpers";
import type { TimelineVaccineItem } from "./VaccineTimeline";

export type IllnessRange = "24h" | "72h" | "7d";
export type TempStatus = "normal" | "elevated" | "fever";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export const RANGE_MS: Record<IllnessRange, number> = {
  "24h": 24 * HOUR_MS,
  "72h": 72 * HOUR_MS,
  "7d": 7 * DAY_MS,
};

export type TempReading = {
  id: string;
  entryType: "symptom" | "medicine";
  startedAt: string;
  timestampMs: number;
  temperatureC: number;
  measurementSite?: string | undefined;
  severity?: string | undefined;
  symptoms: string[];
  medicineName?: string | undefined;
  createdByDisplayName?: string | undefined;
};

export type MedicineDose = {
  id: string;
  startedAt: string;
  timestampMs: number;
  name: string;
  normalizedName: string;
  dose: number;
  unit: string;
  route?: string | undefined;
  reason?: string | undefined;
  nextDoseInHours?: number | undefined;
  temperatureC?: number | undefined;
  symptoms: string[];
  createdByDisplayName?: string | undefined;
};

export type ActiveMedicineGroup = {
  normalizedName: string;
  displayName: string;
  latestDose: MedicineDose;
  dosesLast24h: number;
  dosesLast7d: number;
  high24hCaution: boolean;
  nextDoseAtMs: number | null;
  remainingMs: number | null;
  isOverdue: boolean;
  isDueSoon: boolean;
  isTooEarly: boolean;
  dismissed: boolean;
};

export type FeverSummary = {
  latestReading: TempReading | null;
  previousReading: TempReading | null;
  deltaC: number | null;
  deltaHours: number | null;
  status: TempStatus | null;
  activeSymptoms: string[];
  feverEpisodeActive: boolean;
  feverDayCount: number | null;
  peakTempC: number | null;
  peakTempAt: string | null;
  feverOnsetAt: string | null;
  feverFreeHours: number | null;
  lastMedicineHours: number | null;
};

export type HydrationSummary = {
  wetDiapers24h: number;
  poopDiapers24h: number;
  baselineDailyWetDiapers: number | null;
  lowWetDiaperWarning: boolean;
  intakeMl24h: number;
  feedCount24h: number;
  milkTargetMl: number | null;
  intakePercentOfTarget: number | null;
  hasDiaperData: boolean;
  hasFeedData: boolean;
};

export type RecentVaccineMatch = {
  id: string;
  label: string;
  vaccineCode: string;
  givenDate: string;
  daysAgo: number;
  windowKind: "recent_72h" | "mmr_window";
};

export type FeverChartPoint = {
  timestampMs: number;
  temperatureC: number | null;
  medicineMarkerTemp: number | null;
  entryId: string;
  kind: "temp" | "medicine" | "both";
  measurementSite?: string | undefined;
  medicineLabel?: string | undefined;
  medicineDoseLabel?: string | undefined;
  createdByDisplayName?: string | undefined;
  symptoms: string[];
};

export type SafetyNotice = {
  id: string;
  level: "urgent" | "caution" | "info";
  titleKey: string;
  bodyKey: string;
  params?: Record<string, string | number>;
};

export function classifyTemperature(tempC: number): TempStatus {
  if (tempC >= 38.0) return "fever";
  if (tempC >= 37.5) return "elevated";
  return "normal";
}

export function normalizeMedicineName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function extractTempReadings(entries: Entry[]): TempReading[] {
  const readings: TempReading[] = [];
  for (const entry of entries) {
    if (entry.type !== "symptom" && entry.type !== "medicine") continue;
    const rawTemp = entry.details.temperatureC;
    if (typeof rawTemp !== "number" || !Number.isFinite(rawTemp)) continue;
    const timestampMs = Date.parse(entry.startedAt);
    if (!Number.isFinite(timestampMs)) continue;
    const symptoms = Array.isArray(entry.details.symptoms)
      ? entry.details.symptoms.filter(
          (item): item is string => typeof item === "string",
        )
      : [];
    readings.push({
      id: entry.id,
      entryType: entry.type,
      startedAt: entry.startedAt,
      timestampMs,
      temperatureC: rawTemp,
      measurementSite:
        typeof entry.details.measurementSite === "string"
          ? entry.details.measurementSite
          : undefined,
      severity:
        typeof entry.details.severity === "string"
          ? entry.details.severity
          : undefined,
      symptoms,
      medicineName:
        entry.type === "medicine" && typeof entry.details.name === "string"
          ? entry.details.name.trim()
          : undefined,
      createdByDisplayName: entry.createdByDisplayName,
    });
  }
  return readings.sort((a, b) => b.timestampMs - a.timestampMs);
}

export function extractMedicineDoses(entries: Entry[]): MedicineDose[] {
  const doses: MedicineDose[] = [];
  for (const entry of entries) {
    if (entry.type !== "medicine") continue;
    const name =
      typeof entry.details.name === "string" ? entry.details.name.trim() : "";
    if (!name) continue;
    const timestampMs = Date.parse(entry.startedAt);
    if (!Number.isFinite(timestampMs)) continue;
    const dose =
      typeof entry.details.dose === "number" &&
      Number.isFinite(entry.details.dose)
        ? entry.details.dose
        : 0;
    const unit =
      typeof entry.details.unit === "string" ? entry.details.unit : "";
    const symptoms = Array.isArray(entry.details.symptoms)
      ? entry.details.symptoms.filter(
          (item): item is string => typeof item === "string",
        )
      : [];
    doses.push({
      id: entry.id,
      startedAt: entry.startedAt,
      timestampMs,
      name,
      normalizedName: normalizeMedicineName(name),
      dose,
      unit,
      route:
        typeof entry.details.route === "string" && entry.details.route
          ? entry.details.route
          : undefined,
      reason:
        typeof entry.details.reason === "string" && entry.details.reason
          ? entry.details.reason
          : undefined,
      nextDoseInHours:
        typeof entry.details.nextDoseInHours === "number" &&
        Number.isFinite(entry.details.nextDoseInHours)
          ? entry.details.nextDoseInHours
          : undefined,
      temperatureC:
        typeof entry.details.temperatureC === "number" &&
        Number.isFinite(entry.details.temperatureC)
          ? entry.details.temperatureC
          : undefined,
      symptoms,
      createdByDisplayName: entry.createdByDisplayName,
    });
  }
  return doses.sort((a, b) => b.timestampMs - a.timestampMs);
}

export function computeFeverSummary(
  entries: Entry[],
  nowMs: number,
): FeverSummary {
  const sevenDaysAgo = nowMs - 7 * DAY_MS;
  const recentEntries = entries.filter((entry) => {
    const ts = Date.parse(entry.startedAt);
    return Number.isFinite(ts) && ts >= sevenDaysAgo;
  });

  const readings = extractTempReadings(recentEntries);
  const medicines = extractMedicineDoses(recentEntries);

  const latestReading = readings[0] ?? null;
  const previousReading = readings[1] ?? null;
  const deltaC =
    latestReading && previousReading
      ? Math.round(
          (latestReading.temperatureC - previousReading.temperatureC) * 10,
        ) / 10
      : null;
  const deltaHours =
    latestReading && previousReading
      ? Math.max(
          0,
          Math.round(
            ((latestReading.timestampMs - previousReading.timestampMs) /
              HOUR_MS) *
              10,
          ) / 10,
        )
      : null;

  // Collect symptoms reported in the last 24 hours, ordered by recency
  const activeSymptomSet = new Set<string>();
  const dayAgo = nowMs - DAY_MS;
  const illnessSorted = recentEntries
    .filter(
      (entry) =>
        (entry.type === "symptom" || entry.type === "medicine") &&
        Date.parse(entry.startedAt) >= dayAgo,
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  for (const entry of illnessSorted) {
    if (!Array.isArray(entry.details.symptoms)) continue;
    for (const sym of entry.details.symptoms) {
      if (typeof sym === "string") activeSymptomSet.add(sym);
    }
  }

  // Contiguous fever cluster (gap <= 48h between fever readings >= 38.0°C)
  const feverReadings = readings.filter((r) => r.temperatureC >= 38.0);
  const latestFever = feverReadings[0] ?? null;
  const feverEpisodeActive =
    latestFever !== null && nowMs - latestFever.timestampMs <= DAY_MS;

  let clusterReadings: TempReading[] = [];
  if (latestFever) {
    clusterReadings = [latestFever];
    for (let i = 1; i < feverReadings.length; i += 1) {
      const prev = clusterReadings[clusterReadings.length - 1]!;
      const candidate = feverReadings[i]!;
      if (prev.timestampMs - candidate.timestampMs <= 48 * HOUR_MS) {
        clusterReadings.push(candidate);
      } else {
        break;
      }
    }
  }

  const feverOnset = clusterReadings[clusterReadings.length - 1] ?? null;
  const feverDayCount =
    feverEpisodeActive && feverOnset
      ? Math.max(
          1,
          Math.floor((nowMs - feverOnset.timestampMs) / DAY_MS) + 1,
        )
      : null;

  const peakSource =
    clusterReadings.length > 0 ? clusterReadings : readings;
  let peakReading: TempReading | null = null;
  for (const r of peakSource) {
    if (!peakReading || r.temperatureC > peakReading.temperatureC) {
      peakReading = r;
    }
  }

  const feverFreeHours =
    !feverEpisodeActive &&
    latestFever !== null &&
    latestReading !== null &&
    latestReading.temperatureC < 38.0
      ? Math.max(1, Math.floor((nowMs - latestFever.timestampMs) / HOUR_MS))
      : null;

  const latestMed = medicines[0] ?? null;
  const lastMedicineHours = latestMed
    ? Math.max(0, Math.floor((nowMs - latestMed.timestampMs) / HOUR_MS))
    : null;

  return {
    latestReading,
    previousReading,
    deltaC,
    deltaHours,
    status: latestReading
      ? classifyTemperature(latestReading.temperatureC)
      : null,
    activeSymptoms: [...activeSymptomSet],
    feverEpisodeActive,
    feverDayCount,
    peakTempC: peakReading ? peakReading.temperatureC : null,
    peakTempAt: peakReading ? peakReading.startedAt : null,
    feverOnsetAt: feverOnset ? feverOnset.startedAt : null,
    feverFreeHours,
    lastMedicineHours,
  };
}

export function groupActiveMedicines(
  entries: Entry[],
  nowMs: number,
  dismissedIds: ReadonlySet<string> = new Set(),
): ActiveMedicineGroup[] {
  const sevenDaysAgo = nowMs - 7 * DAY_MS;
  const dayAgo = nowMs - DAY_MS;
  const doses = extractMedicineDoses(entries).filter(
    (dose) => dose.timestampMs >= sevenDaysAgo,
  );

  const byName = new Map<string, MedicineDose[]>();
  for (const dose of doses) {
    const list = byName.get(dose.normalizedName) ?? [];
    list.push(dose);
    byName.set(dose.normalizedName, list);
  }

  const groups: ActiveMedicineGroup[] = [];
  for (const [normalizedName, list] of byName.entries()) {
    list.sort((a, b) => b.timestampMs - a.timestampMs);
    const latestDose = list[0]!;
    const dosesLast24h = list.filter((d) => d.timestampMs >= dayAgo).length;
    const nextDoseAtMs =
      typeof latestDose.nextDoseInHours === "number"
        ? latestDose.timestampMs + latestDose.nextDoseInHours * HOUR_MS
        : null;
    const dismissed = dismissedIds.has(latestDose.id);
    const remainingMs =
      nextDoseAtMs !== null && !dismissed ? nextDoseAtMs - nowMs : null;

    groups.push({
      normalizedName,
      displayName: latestDose.name,
      latestDose,
      dosesLast24h,
      dosesLast7d: list.length,
      high24hCaution: dosesLast24h >= 4,
      nextDoseAtMs: dismissed ? null : nextDoseAtMs,
      remainingMs,
      isOverdue: remainingMs !== null && remainingMs <= 0,
      isDueSoon:
        remainingMs !== null && remainingMs > 0 && remainingMs <= 30 * 60_000,
      isTooEarly: remainingMs !== null && remainingMs > 15 * 60_000,
      dismissed,
    });
  }

  // Sort: overdue/soonest active schedules first, then by most recent dose
  return groups.sort((a, b) => {
    const aHasNext = a.remainingMs !== null;
    const bHasNext = b.remainingMs !== null;
    if (aHasNext && bHasNext) return a.remainingMs! - b.remainingMs!;
    if (aHasNext !== bHasNext) return aHasNext ? -1 : 1;
    return b.latestDose.timestampMs - a.latestDose.timestampMs;
  });
}

export function computeHydrationSummary(
  entries: Entry[],
  nowMs: number,
  milkTargetMl: number | null,
): HydrationSummary {
  const dayAgo = nowMs - DAY_MS;
  const sevenDaysAgo = nowMs - 7 * DAY_MS;

  let wetDiapers24h = 0;
  let poopDiapers24h = 0;
  let priorWetDiapers = 0;
  const priorDiaperDays = new Set<string>();
  let totalDiapers7d = 0;

  let intakeMl24h = 0;
  let feedCount24h = 0;
  let totalFeeds7d = 0;

  for (const entry of entries) {
    const ts = Date.parse(entry.startedAt);
    if (!Number.isFinite(ts) || ts < sevenDaysAgo) continue;

    if (entry.type === "diaper") {
      totalDiapers7d += 1;
      const kind =
        typeof entry.details.kind === "string" ? entry.details.kind : "";
      const isWet = kind === "wet" || kind === "mixed";
      const isPoop = kind === "pup" || kind === "mixed";
      if (ts >= dayAgo) {
        if (isWet) wetDiapers24h += 1;
        if (isPoop) poopDiapers24h += 1;
      } else {
        priorDiaperDays.add(entry.startedAt.slice(0, 10));
        if (isWet) priorWetDiapers += 1;
      }
    } else if (entry.type === "bottle" || entry.type === "breastfeed") {
      totalFeeds7d += 1;
      if (ts >= dayAgo) {
        feedCount24h += 1;
        if (typeof entry.amountMl === "number" && entry.amountMl > 0) {
          intakeMl24h += entry.amountMl;
        }
      }
    }
  }

  const baselineDailyWetDiapers =
    priorDiaperDays.size >= 2
      ? Math.round((priorWetDiapers / priorDiaperDays.size) * 10) / 10
      : null;

  const lowWetDiaperWarning =
    totalDiapers7d > 0 &&
    ((baselineDailyWetDiapers !== null &&
      baselineDailyWetDiapers >= 5 &&
      wetDiapers24h < 4) ||
      (baselineDailyWetDiapers === null && wetDiapers24h < 3));

  const intakePercentOfTarget =
    milkTargetMl !== null && milkTargetMl > 0 && intakeMl24h > 0
      ? Math.round((intakeMl24h / milkTargetMl) * 100)
      : null;

  return {
    wetDiapers24h,
    poopDiapers24h,
    baselineDailyWetDiapers,
    lowWetDiaperWarning,
    intakeMl24h,
    feedCount24h,
    milkTargetMl,
    intakePercentOfTarget,
    hasDiaperData: totalDiapers7d > 0,
    hasFeedData: totalFeeds7d > 0,
  };
}

export function findRecentVaccines(
  vaccines: TimelineVaccineItem[],
  todayIsoDate: string,
  language: "id" | "en",
): RecentVaccineMatch[] {
  const todayMs = Date.parse(`${todayIsoDate}T12:00:00Z`);
  if (!Number.isFinite(todayMs)) return [];
  const matches: RecentVaccineMatch[] = [];
  for (const vaccine of vaccines) {
    if (!vaccine.givenDate) continue;
    const givenMs = Date.parse(`${vaccine.givenDate}T12:00:00Z`);
    if (!Number.isFinite(givenMs)) continue;
    const daysAgo = Math.round((todayMs - givenMs) / DAY_MS);
    if (daysAgo < 0 || daysAgo > 14) continue;

    const codeUpper = `${vaccine.vaccineCode} ${vaccine.customName ?? ""}`.toUpperCase();
    const isMmrLike =
      codeUpper.includes("MMR") ||
      codeUpper.includes("MR") ||
      codeUpper.includes("CAMPAK") ||
      codeUpper.includes("MEASLES");

    if (daysAgo <= 3) {
      matches.push({
        id: vaccine.id,
        label:
          vaccine.customName ??
          (language === "id" ? vaccine.doseLabelId : vaccine.doseLabelEn),
        vaccineCode: vaccine.vaccineCode,
        givenDate: vaccine.givenDate,
        daysAgo,
        windowKind: "recent_72h",
      });
    } else if (isMmrLike && daysAgo >= 5 && daysAgo <= 14) {
      matches.push({
        id: vaccine.id,
        label:
          vaccine.customName ??
          (language === "id" ? vaccine.doseLabelId : vaccine.doseLabelEn),
        vaccineCode: vaccine.vaccineCode,
        givenDate: vaccine.givenDate,
        daysAgo,
        windowKind: "mmr_window",
      });
    }
  }
  return matches.sort((a, b) => a.daysAgo - b.daysAgo);
}

export function buildFeverChartData(
  entries: Entry[],
  range: IllnessRange,
  nowMs: number,
): FeverChartPoint[] {
  const cutoffMs = nowMs - RANGE_MS[range];
  const readings = extractTempReadings(entries)
    .filter((r) => r.timestampMs >= cutoffMs)
    .sort((a, b) => a.timestampMs - b.timestampMs);
  const medicines = extractMedicineDoses(entries)
    .filter((m) => m.timestampMs >= cutoffMs)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  // Helper to estimate a clean y-value for medicine-only doses without temperatureC
  function interpolateTemp(targetMs: number): number {
    if (readings.length === 0) return 37.0;
    let before: TempReading | null = null;
    let after: TempReading | null = null;
    for (const r of readings) {
      if (r.timestampMs <= targetMs) before = r;
      else if (!after) after = r;
    }
    if (before && after) {
      const span = after.timestampMs - before.timestampMs;
      if (span <= 0) return before.temperatureC;
      const ratio = (targetMs - before.timestampMs) / span;
      return (
        Math.round(
          (before.temperatureC +
            (after.temperatureC - before.temperatureC) * ratio) *
            10,
        ) / 10
      );
    }
    return (before ?? after)!.temperatureC;
  }

  const points: FeverChartPoint[] = [];
  const medicineIdsWithTemp = new Set<string>();

  for (const r of readings) {
    const matchingMed =
      r.entryType === "medicine"
        ? medicines.find((m) => m.id === r.id)
        : undefined;
    if (matchingMed) medicineIdsWithTemp.add(matchingMed.id);
    points.push({
      timestampMs: r.timestampMs,
      temperatureC: r.temperatureC,
      medicineMarkerTemp: matchingMed ? r.temperatureC : null,
      entryId: r.id,
      kind: matchingMed ? "both" : "temp",
      measurementSite: r.measurementSite,
      medicineLabel: matchingMed?.name,
      medicineDoseLabel: matchingMed
        ? `${matchingMed.dose} ${matchingMed.unit}`
        : undefined,
      createdByDisplayName: r.createdByDisplayName,
      symptoms: r.symptoms,
    });
  }

  for (const m of medicines) {
    if (medicineIdsWithTemp.has(m.id)) continue;
    points.push({
      timestampMs: m.timestampMs,
      temperatureC: null,
      medicineMarkerTemp: interpolateTemp(m.timestampMs),
      entryId: m.id,
      kind: "medicine",
      medicineLabel: m.name,
      medicineDoseLabel: `${m.dose} ${m.unit}`,
      createdByDisplayName: m.createdByDisplayName,
      symptoms: m.symptoms,
    });
  }

  return points.sort((a, b) => a.timestampMs - b.timestampMs);
}

export function buildAgeAwareSafetyNotices({
  ageDays,
  feverSummary,
  hydration,
}: {
  ageDays: number;
  feverSummary: FeverSummary;
  hydration: HydrationSummary;
}): SafetyNotice[] {
  const notices: SafetyNotice[] = [];
  const peak = feverSummary.peakTempC;
  const latest = feverSummary.latestReading?.temperatureC ?? null;
  const highestRecent = Math.max(peak ?? 0, latest ?? 0);

  if (ageDays < 90) {
    notices.push({
      id: "infant-under-3m",
      level: highestRecent >= 38.0 ? "urgent" : "info",
      titleKey: "illnessSafetyUnder3mTitle",
      bodyKey: "illnessSafetyUnder3mBody",
    });
  } else if (ageDays < 180) {
    notices.push({
      id: "infant-3-6m",
      level: highestRecent >= 38.9 ? "urgent" : "info",
      titleKey: "illnessSafety3to6mTitle",
      bodyKey: "illnessSafety3to6mBody",
    });
  }

  if (feverSummary.feverDayCount !== null && feverSummary.feverDayCount >= 3) {
    notices.push({
      id: "persistent-fever",
      level: "caution",
      titleKey: "illnessSafetyPersistentTitle",
      bodyKey: "illnessSafetyPersistentBody",
      params: { days: feverSummary.feverDayCount },
    });
  }

  if (hydration.lowWetDiaperWarning) {
    notices.push({
      id: "low-wet-diapers",
      level: "caution",
      titleKey: "illnessSafetyHydrationTitle",
      bodyKey: "illnessSafetyHydrationBody",
      params: { count: hydration.wetDiapers24h },
    });
  }

  notices.push({
    id: "general-red-flags",
    level: "info",
    titleKey: "illnessSafetyGeneralTitle",
    bodyKey: "illnessSafetyGeneralBody",
  });

  return notices;
}

export function formatCountdownShort(
  ms: number,
  locale: "id" | "en",
): string {
  const absMinutes = Math.max(0, Math.round(Math.abs(ms) / 60_000));
  const hours = Math.floor(absMinutes / 60);
  const minutes = absMinutes % 60;
  if (locale === "id") {
    if (hours === 0) return `${minutes} mnt`;
    return minutes > 0 ? `${hours} j ${minutes} mnt` : `${hours} jam`;
  }
  if (hours === 0) return `${minutes}m`;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function buildDoctorSummaryText({
  childName,
  ageLabel,
  correctedAgeLabel,
  weightG,
  weightMeasuredAt,
  weightIsStale,
  feverSummary,
  hydration,
  recentVaccines,
  recentMedicines,
  symptomLabels,
  formatDateTime,
  reportUrl,
  language,
}: {
  childName: string;
  ageLabel: string;
  correctedAgeLabel?: string | null;
  weightG: number | null;
  weightMeasuredAt: string | null;
  weightIsStale: boolean;
  feverSummary: FeverSummary;
  hydration: HydrationSummary;
  recentVaccines: RecentVaccineMatch[];
  recentMedicines: MedicineDose[];
  symptomLabels: (key: string) => string;
  formatDateTime: (iso: string) => string;
  reportUrl: string;
  language: "id" | "en";
}): string {
  const isId = language === "id";
  const lines: string[] = [];

  lines.push(
    isId
      ? `🩺 *Ringkasan Sakit & Obat — ${childName}*`
      : `🩺 *Illness & Medicine Summary — ${childName}*`,
  );

  const agePart = correctedAgeLabel
    ? `${ageLabel} (${correctedAgeLabel})`
    : ageLabel;
  lines.push(isId ? `Usia: ${agePart}` : `Age: ${agePart}`);

  if (weightG !== null) {
    const kg = (weightG / 1000).toFixed(2);
    const dateNote = weightMeasuredAt ? ` (${weightMeasuredAt})` : "";
    const staleNote = weightIsStale
      ? isId
        ? " — perlu timbang ulang"
        : " — weight may be outdated"
      : "";
    lines.push(
      isId
        ? `Berat terakhir: ${kg} kg${dateNote}${staleNote}`
        : `Latest weight: ${kg} kg${dateNote}${staleNote}`,
    );
  }

  if (feverSummary.latestReading) {
    const latest = feverSummary.latestReading;
    const peakPart =
      feverSummary.peakTempC !== null
        ? isId
          ? ` | Puncak: ${feverSummary.peakTempC.toFixed(1)}°C`
          : ` | Peak: ${feverSummary.peakTempC.toFixed(1)}°C`
        : "";
    const dayPart =
      feverSummary.feverDayCount !== null
        ? isId
          ? ` (Hari ke-${feverSummary.feverDayCount})`
          : ` (Day ${feverSummary.feverDayCount})`
        : "";
    lines.push(
      isId
        ? `Suhu terakhir: ${latest.temperatureC.toFixed(1)}°C @ ${formatDateTime(latest.startedAt)}${peakPart}${dayPart}`
        : `Latest temp: ${latest.temperatureC.toFixed(1)}°C @ ${formatDateTime(latest.startedAt)}${peakPart}${dayPart}`,
    );
    if (feverSummary.feverOnsetAt) {
      lines.push(
        isId
          ? `Mulai demam: ${formatDateTime(feverSummary.feverOnsetAt)}`
          : `Fever onset: ${formatDateTime(feverSummary.feverOnsetAt)}`,
      );
    }
  } else {
    lines.push(
      isId
        ? "Suhu: belum ada catatan dalam 7 hari terakhir"
        : "Temperature: none recorded in the last 7 days",
    );
  }

  if (feverSummary.activeSymptoms.length > 0) {
    const symList = feverSummary.activeSymptoms
      .map((s) => symptomLabels(s))
      .join(", ");
    lines.push(isId ? `Gejala (24 jam): ${symList}` : `Symptoms (24h): ${symList}`);
  }

  if (hydration.hasDiaperData || hydration.hasFeedData) {
    const parts: string[] = [];
    if (hydration.hasDiaperData) {
      const baseline =
        hydration.baselineDailyWetDiapers !== null
          ? isId
            ? ` (biasanya ~${hydration.baselineDailyWetDiapers}/hari)`
            : ` (usually ~${hydration.baselineDailyWetDiapers}/day)`
          : "";
      parts.push(
        isId
          ? `Popok basah 24j: ${hydration.wetDiapers24h}${baseline}`
          : `Wet diapers 24h: ${hydration.wetDiapers24h}${baseline}`,
      );
    }
    if (hydration.hasFeedData) {
      const intake =
        hydration.intakeMl24h > 0
          ? `${hydration.intakeMl24h} ml (${hydration.feedCount24h}×)`
          : `${hydration.feedCount24h}×`;
      parts.push(isId ? `Asupan susu 24j: ${intake}` : `Milk intake 24h: ${intake}`);
    }
    lines.push(parts.join(" · "));
  }

  if (recentVaccines.length > 0) {
    const vacList = recentVaccines
      .map((v) => `${v.label} (${v.givenDate})`)
      .join(", ");
    lines.push(isId ? `Imunisasi terbaru: ${vacList}` : `Recent vaccine: ${vacList}`);
  }

  if (recentMedicines.length > 0) {
    lines.push(isId ? "\nObat (72 jam terakhir):" : "\nMedicines (last 72h):");
    for (const dose of recentMedicines.slice(0, 12)) {
      const by = dose.createdByDisplayName
        ? ` — ${dose.createdByDisplayName}`
        : "";
      lines.push(
        `• ${formatDateTime(dose.startedAt)}: ${dose.name} ${dose.dose} ${dose.unit}${by}`,
      );
    }
  }

  lines.push(
    isId
      ? `\nLaporan PDF lengkap: ${reportUrl}`
      : `\nFull PDF report: ${reportUrl}`,
  );
  return lines.join("\n");
}
