import {
  hcfaReferenceFemale,
  hcfaReferenceMale,
  lhfaReferenceFemale,
  lhfaReferenceMale,
  wfaReferenceFemale,
  wfaReferenceMale,
  wflhReferenceFemale,
  wflhReferenceMale,
} from "@familycradle/shared";
import type {
  child,
  childMilestone,
  childVaccine,
  growthMeasurement,
  logEntry,
  medicinePlan,
  milestoneDefinition,
  mpasiFood,
} from "../../db/schema.js";
import { lmsZScore, percentileFromZ } from "../../health/growth-lms.js";
import type { LmsParameters } from "../../health/growth-lms.js";
import {
  addOffset,
  ageMonths,
  calculateMilkTarget,
  calculateWakeWindow,
  correctedAgeDays,
  correctedAgeMonths,
  correctedAgeRemainderDays,
  familyDate,
  vaccineStatus,
} from "../../health/rules.js";

export type ReportLanguage = "id" | "en";
export type VisitType = "auto" | "routine" | "sick";
export type ResolvedVisitType = "routine" | "sick";
export type ReportSection =
  | "feeding"
  | "sleep"
  | "diaper"
  | "medicine"
  | "growth"
  | "vaccines";

export type InsightSeverity = "attention" | "watch" | "positive" | "info";
export type KpiStatus = "attention" | "watch" | "positive" | "neutral";

export type ClinicalInsight = {
  severity: InsightSeverity;
  category: string;
  title: string;
  detail: string;
};

export type KpiCard = {
  id: string;
  label: string;
  value: string;
  subtext: string;
  status: KpiStatus;
};

export type DailyFeedingRow = {
  date: string;
  totalFeeds: number;
  bottleSessions: number;
  bottleMl: number;
  asipMl: number;
  formulaMl: number;
  mixedMl: number;
  bfSessions: number;
  bfMinutes: number;
  mpasiMeals: number;
  pumpingMl: number;
};

export type DailySleepRow = {
  date: string;
  totalMin: number;
  nightMin: number;
  napMin: number;
  napCount: number;
  nightCount: number;
  longestStretchMin: number;
  qualityCounts: { nyenyak: number; gelisah: number; sering_bangun: number };
};

export type DailyDiaperRow = {
  date: string;
  total: number;
  wet: number;
  pup: number;
  mixed: number;
  dry: number;
  rash: number;
  dominantColor: string | null;
  dominantConsistency: string | null;
};

export type DiaperFlagEvent = {
  startedAt: string;
  reason: string;
  detail: string;
  note: string | null;
};

export type MedicineGroupSummary = {
  name: string;
  doses: number;
  doseLabel: string;
  route: string | null;
  firstGivenAt: string;
  lastGivenAt: string;
  avgIntervalHours: number | null;
};

export type TemperatureReading = {
  startedAt: string;
  temperatureC: number;
  site: string | null;
  source: "symptom" | "medicine";
};

export type IllnessTimelineEvent = {
  startedAt: string;
  type: "medicine" | "symptom";
  summary: string;
  temperatureC: number | null;
  severity: string | null;
  note: string | null;
};

export type ActiveMedicinePlanSummary = {
  name: string;
  doseLabel: string;
  route: string | null;
  scheduleSummary: string;
  mealTiming: string;
  startDate: string;
  durationDays: number | null;
  status: "active" | "paused" | "completed";
  instructions: string | null;
};

export type WhoIndicator = {
  code: "WFA" | "LHFA" | "HCFA" | "WFLH";
  label: string;
  valueText: string;
  zScore: number;
  percentile: number;
  inReferenceBand: boolean;
};

export type GrowthTrajectoryRow = {
  measuredAt: string;
  ageLabel: string;
  weightG: number | null;
  lengthMm: number | null;
  headCircMm: number | null;
  wfaZ: number | null;
  lhfaZ: number | null;
  hcfaZ: number | null;
  place: string | null;
  note: string | null;
  isBirth: boolean;
  inPeriod: boolean;
};

export type VaccineRowSummary = {
  label: string;
  category: string;
  dueDate: string;
  givenDate: string | null;
  givenPlace: string | null;
  batchNumber: string | null;
  status: "done" | "late" | "due" | "due_soon" | "upcoming" | "skipped";
  note: string | null;
};

export type MilestoneAchievedSummary = {
  title: string;
  domain: string;
  achievedOn: string | null;
};

export type SickVsBaselineComparison = {
  sickDays: number;
  baselineDays: number;
  sickAvgBottleMl: number | null;
  baselineAvgBottleMl: number | null;
  bottleDeltaPct: number | null;
  sickAvgSleepMin: number | null;
  baselineAvgSleepMin: number | null;
  sleepDeltaMin: number | null;
  sickAvgWetDiapers: number | null;
  baselineAvgWetDiapers: number | null;
};

export type MedicineResponseSummary = {
  medicineName: string;
  doseLabel: string;
  givenAt: string;
  beforeC: number;
  afterC: number;
  deltaC: number;
  elapsedHours: number;
};

export type MedicineDoseMarker = {
  startedAt: string;
  name: string;
  doseLabel: string;
};

export type GrowthChannelDrift = {
  code: "WFA" | "LHFA" | "HCFA";
  label: string;
  fromDate: string;
  toDate: string;
  fromZ: number;
  toZ: number;
  deltaZ: number;
};

export type FoodCorrelation = {
  foodName: string;
  introducedAt: string;
  eventAt: string;
  eventSummary: string;
};

export type RhythmDay = {
  date: string;
  sleepSpans: Array<{
    startMin: number;
    endMin: number;
    category: "night" | "nap";
  }>;
  feedMarks: Array<{
    min: number;
    kind: "bottle" | "bf" | "mpasi";
  }>;
  feverMarks: Array<{
    min: number;
    tempC: number;
  }>;
  medMarks: Array<{
    min: number;
    name: string;
  }>;
};

export type WhoCurveSeries = {
  metric: "weight" | "length";
  unit: "kg" | "cm";
  minAgeDays: number;
  maxAgeDays: number;
  reference: Array<{
    ageDays: number;
    minus2: number;
    median: number;
    plus2: number;
  }>;
  points: Array<{
    ageDays: number;
    value: number;
    inPeriod: boolean;
  }>;
};

export type DoctorSummaryInput = {
  childProfile: typeof child.$inferSelect;
  familyName: string;
  timezone: string;
  from: string;
  to: string;
  language: ReportLanguage;
  visitType?: VisitType | undefined;
  note: string | undefined;
  sections: ReportSection[];
  preparedAt: string;
  preparedBy: string;
  entries: Array<typeof logEntry.$inferSelect>;
  allGrowthMeasurements: Array<typeof growthMeasurement.$inferSelect>;
  allVaccines: Array<typeof childVaccine.$inferSelect>;
  foods: Array<typeof mpasiFood.$inferSelect>;
  medicinePlans: Array<typeof medicinePlan.$inferSelect>;
  recentMilestones: Array<{
    milestone: typeof childMilestone.$inferSelect;
    definition: typeof milestoneDefinition.$inferSelect;
  }>;
};

export type DoctorSummaryData = {
  language: ReportLanguage;
  visitType: VisitType;
  resolvedVisitType: ResolvedVisitType;
  timezone: string;
  from: string;
  to: string;
  periodDays: number;
  loggedDays: number;
  coveragePercent: number;
  preparedAt: string;
  preparedBy: string;
  familyName: string;
  parentNote: string | null;
  sections: ReportSection[];
  child: {
    name: string;
    nickname: string | null;
    sex: "male" | "female";
    sexLabel: string;
    dateOfBirth: string;
    ageDays: number;
    ageLabel: string;
    isPremature: boolean;
    gestationalAgeLabel: string | null;
    correctedAgeLabel: string | null;
    birthWeightG: number;
    birthLengthMm: number | null;
    birthHeadCircMm: number | null;
    feedingMode: "breastmilk" | "formula" | "mixed";
    feedingModeLabel: string;
    allergiesNote: string | null;
    avoidedFoods: string[];
    suspectedFoods: string[];
  };
  kpis: KpiCard[];
  insights: ClinicalInsight[];
  discussionTopics: string[];
  sickVsBaseline: SickVsBaselineComparison | null;
  foodCorrelations: FoodCorrelation[];
  rhythmDays: RhythmDay[];
  feeding: {
    hasData: boolean;
    feedDaysCount: number;
    totalFeeds: number;
    avgDailyFeeds: number;
    bottleSessions: number;
    bottleConsumedMl: number;
    bottleOfferedMl: number;
    leftoverPercent: number;
    avgDailyBottleMl: number;
    asipMl: number;
    formulaMl: number;
    mixedMl: number;
    bfSessions: number;
    bfMinutes: number;
    bfLeftMinutes: number;
    bfRightMinutes: number;
    pumpingSessions: number;
    pumpingMl: number;
    mpasiMeals: number;
    mpasiAcceptanceCounts: Record<string, number>;
    mpasiTextures: string[];
    mpasiReactions: Array<{ startedAt: string; kind: string; foods: string[]; note: string | null }>;
    newFoodsInPeriod: string[];
    medianIntervalMin: number | null;
    avgIntervalMin: number | null;
    longestStretchMin: number | null;
    intakeTrendPct: number | null;
    milkTargetMl: number | null;
    milkRangeMinMl: number | null;
    milkRangeMaxMl: number | null;
    milkTargetMode: "auto" | "manual" | "frequency";
    daily: DailyFeedingRow[];
    notableNotes: Array<{ startedAt: string; label: string; note: string }>;
  };
  sleep: {
    hasData: boolean;
    sleepDaysCount: number;
    totalSessions: number;
    totalMinutes: number;
    avgDailyMinutes: number;
    avgNightMinutesPerDay: number;
    avgNapMinutesPerDay: number;
    avgNapsPerDay: number;
    avgSessionMinutes: number;
    longestStretchMinutes: number;
    typicalSleepHours: string;
    typicalNapsPerDay: string;
    qualityCounts: { nyenyak: number; gelisah: number; sering_bangun: number };
    sleepTrendPct: number | null;
    daily: DailySleepRow[];
    notableNotes: Array<{ startedAt: string; label: string; note: string }>;
  };
  diaper: {
    hasData: boolean;
    diaperDaysCount: number;
    total: number;
    wetTotal: number;
    pupTotal: number;
    mixedTotal: number;
    dryTotal: number;
    avgWetPerDay: number;
    avgPupPerDay: number;
    rashCount: number;
    colors: Record<string, number>;
    consistencies: Record<string, number>;
    flagEvents: DiaperFlagEvent[];
    daily: DailyDiaperRow[];
  };
  medicine: {
    hasData: boolean;
    feverCount: number;
    lowGradeCount: number;
    peakTemperatureC: number | null;
    peakTemperatureAt: string | null;
    symptomDays: number;
    symptomCounts: Record<string, number>;
    totalMedicineDoses: number;
    medicineGroups: MedicineGroupSummary[];
    activePlans: ActiveMedicinePlanSummary[];
    temperatureReadings: TemperatureReading[];
    medicineDoseMarkers: MedicineDoseMarker[];
    medicineResponses: MedicineResponseSummary[];
    timeline: IllnessTimelineEvent[];
  };
  growth: {
    hasData: boolean;
    inPeriodCount: number;
    latestDate: string | null;
    latestWeightG: number | null;
    latestLengthMm: number | null;
    latestHeadCircMm: number | null;
    weightVelocityGPerWeek: number | null;
    weightDeltaFromPriorG: number | null;
    weightDeltaDays: number | null;
    lengthDeltaFromPriorMm: number | null;
    headDeltaFromPriorMm: number | null;
    indicators: WhoIndicator[];
    channelDrifts: GrowthChannelDrift[];
    whoCurves: {
      weight: WhoCurveSeries | null;
      length: WhoCurveSeries | null;
    };
    trajectory: GrowthTrajectoryRow[];
    recentMilestones: MilestoneAchievedSummary[];
  };
  vaccines: {
    hasData: boolean;
    counts: {
      done: number;
      late: number;
      due: number;
      dueSoon: number;
      upcoming: number;
      skipped: number;
    };
    actionable: VaccineRowSummary[];
    recentlyGiven: VaccineRowSummary[];
    upcomingNext60d: VaccineRowSummary[];
  };
};

const DAY_MS = 86_400_000;

function t(lang: ReportLanguage, id: string, en: string): string {
  return lang === "id" ? id : en;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed historical JSON
  }
  return {};
}

function calendarDaysBetween(earlier: string, later: string): number {
  const start = Date.parse(`${earlier.slice(0, 10)}T00:00:00.000Z`);
  const end = Date.parse(`${later.slice(0, 10)}T00:00:00.000Z`);
  return Math.round((end - start) / DAY_MS);
}

function durationMinutes(entry: {
  durationSec: number | null;
  startedAt: string;
  endedAt: string | null;
}): number {
  if (entry.durationSec !== null && Number.isFinite(entry.durationSec)) {
    return Math.max(0, Math.round(entry.durationSec / 60));
  }
  if (!entry.endedAt) return 0;
  const diff = Date.parse(entry.endedAt) - Date.parse(entry.startedAt);
  return Number.isFinite(diff) && diff > 0 ? Math.round(diff / 60_000) : 0;
}

function consumedBottleMl(
  amountMl: number | null,
  details: Record<string, unknown>,
): number {
  const offered = amountMl ?? 0;
  const leftover =
    typeof details.leftoverMl === "number" && Number.isFinite(details.leftoverMl)
      ? Math.max(0, details.leftoverMl)
      : 0;
  return Math.max(0, offered - leftover);
}

export function formatAgeCompact(
  birthDate: string,
  onDate: string,
  lang: ReportLanguage,
): string {
  const days = Math.max(0, calendarDaysBetween(birthDate, onDate));
  if (days < 31) {
    return lang === "id" ? `${days} hari` : `${days}d`;
  }
  const months = ageMonths(birthDate, onDate);
  const remDays = Math.max(
    0,
    calendarDaysBetween(addOffset(birthDate, `P${months}M`), onDate),
  );
  if (months < 24) {
    if (remDays === 0) return lang === "id" ? `${months} bln` : `${months}m`;
    return lang === "id"
      ? `${months} bln ${remDays} hr`
      : `${months}m ${remDays}d`;
  }
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  if (remMonths === 0) return lang === "id" ? `${years} thn` : `${years}y`;
  return lang === "id"
    ? `${years} thn ${remMonths} bln`
    : `${years}y ${remMonths}m`;
}

export function formatMinutesHm(minutes: number, lang: ReportLanguage): string {
  const rounded = Math.max(0, Math.round(minutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return lang === "id" ? `${m} mnt` : `${m}m`;
  if (m === 0) return lang === "id" ? `${h} jam` : `${h}h`;
  return lang === "id" ? `${h}j ${m}m` : `${h}h ${m}m`;
}

export function formatHoursDecimal(minutes: number, lang: ReportLanguage): string {
  const hours = minutes / 60;
  const val = hours.toFixed(1);
  return lang === "id" ? `${val} jam` : `${val} hrs`;
}

export function labelSymptom(kind: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    fever: { id: "Demam", en: "Fever" },
    cough: { id: "Batuk", en: "Cough" },
    runny_nose: { id: "Pilek", en: "Runny nose" },
    congestion: { id: "Hidung tersumbat", en: "Congestion" },
    vomiting: { id: "Muntah", en: "Vomiting" },
    diarrhea: { id: "Diare", en: "Diarrhea" },
    rash: { id: "Ruam", en: "Rash" },
    fussy: { id: "Rewel", en: "Fussy" },
    ear_pain: { id: "Nyeri telinga", en: "Ear pain" },
    poor_appetite: { id: "Nafsu makan turun", en: "Poor appetite" },
  };
  return map[kind]?.[lang] ?? kind;
}

export function labelDiaperColor(color: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    kuning: { id: "Kuning", en: "Yellow" },
    hijau: { id: "Hijau", en: "Green" },
    coklat: { id: "Coklat", en: "Brown" },
    hitam: { id: "Hitam", en: "Black" },
    merah: { id: "Merah", en: "Red" },
    pucat_putih: { id: "Pucat/Putih", en: "Pale/White" },
    lainnya: { id: "Lainnya", en: "Other" },
  };
  return map[color]?.[lang] ?? color;
}

export function labelDiaperConsistency(
  consistency: string,
  lang: ReportLanguage,
): string {
  const map: Record<string, { id: string; en: string }> = {
    cair: { id: "Cair", en: "Watery" },
    lembek: { id: "Lembek", en: "Soft" },
    normal: { id: "Normal", en: "Normal" },
    keras: { id: "Keras", en: "Hard" },
    berbiji: { id: "Berbiji", en: "Seedy" },
  };
  return map[consistency]?.[lang] ?? consistency;
}

export function labelReactionKind(kind: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    ruam: { id: "Ruam", en: "Rash" },
    muntah: { id: "Muntah", en: "Vomiting" },
    diare: { id: "Diare", en: "Diarrhea" },
    bengkak: { id: "Bengkak", en: "Swelling" },
    gatal: { id: "Gatal", en: "Itching" },
    lainnya: { id: "Lainnya", en: "Other" },
  };
  return map[kind]?.[lang] ?? kind;
}

export function labelTexture(texture: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    puree_halus: { id: "Puree halus", en: "Smooth puree" },
    saring_lumat: { id: "Saring/lumat", en: "Mashed" },
    cincang_halus: { id: "Cincang halus", en: "Finely minced" },
    cincang_kasar: { id: "Cincang kasar", en: "Coarsely chopped" },
    finger_food: { id: "Finger food", en: "Finger food" },
    makanan_keluarga: { id: "Makanan keluarga", en: "Family food" },
  };
  return map[texture]?.[lang] ?? texture;
}

export function labelMeasurementSite(site: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    forehead: { id: "Dahi", en: "Forehead" },
    ear: { id: "Telinga", en: "Ear" },
    armpit: { id: "Ketiak", en: "Axillary" },
    rectal: { id: "Rektal", en: "Rectal" },
    oral: { id: "Oral", en: "Oral" },
  };
  return map[site]?.[lang] ?? site;
}

export function labelSeverity(severity: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    mild: { id: "Ringan", en: "Mild" },
    moderate: { id: "Sedang", en: "Moderate" },
    severe: { id: "Berat", en: "Severe" },
  };
  return map[severity]?.[lang] ?? severity;
}

export function labelRoute(route: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    oral: { id: "Oral", en: "Oral" },
    tetes_hidung: { id: "Tetes hidung", en: "Nasal drops" },
    tetes_mata: { id: "Tetes mata", en: "Eye drops" },
    tetes_telinga: { id: "Tetes telinga", en: "Ear drops" },
    oles: { id: "Oles", en: "Topical" },
    supositoria: { id: "Supositoria", en: "Suppository" },
    inhalasi: { id: "Inhalasi", en: "Inhaled" },
    lainnya: { id: "Lainnya", en: "Other" },
  };
  return map[route]?.[lang] ?? route;
}

export function labelMealTiming(timing: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    anytime: { id: "Kapan saja", en: "Anytime" },
    before_meal: { id: "Sebelum makan", en: "Before meal" },
    after_meal: { id: "Sesudah makan", en: "After meal" },
    with_meal: { id: "Bersama makan", en: "With meal" },
  };
  return map[timing]?.[lang] ?? timing;
}

export function labelPortionEaten(portion: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    habis: { id: "Habis", en: "Finished" },
    sebagian_besar: { id: "Sebagian besar", en: "Mostly eaten" },
    setengah: { id: "Setengah", en: "Half" },
    sedikit: { id: "Sedikit", en: "A little" },
    menolak: { id: "Menolak", en: "Refused" },
  };
  return map[portion]?.[lang] ?? portion.replaceAll("_", " ");
}

export function labelMedicineUnit(unit: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    ml: { id: "ml", en: "ml" },
    mg: { id: "mg", en: "mg" },
    tetes: { id: "tetes", en: "drops" },
    tablet: { id: "tablet", en: "tablet" },
    sachet: { id: "sachet", en: "sachet" },
    puff: { id: "puff", en: "puff" },
    oles: { id: "oles", en: "application" },
    lainnya: { id: "lainnya", en: "other" },
  };
  return map[unit]?.[lang] ?? unit;
}

export function labelGrowthPlace(place: string, lang: ReportLanguage): string {
  const map: Record<string, { id: string; en: string }> = {
    home: { id: "Rumah", en: "Home" },
    posyandu: { id: "Posyandu", en: "Posyandu" },
    clinic_doctor: { id: "Klinik/Dokter", en: "Clinic/Doctor" },
    hospital: { id: "Rumah sakit", en: "Hospital" },
    other: { id: "Lainnya", en: "Other" },
  };
  return map[place]?.[lang] ?? place;
}

// ---------------------------------------------------------------------------
// WHO LMS Interpolation helpers (matching packages/shared reference tables)
// ---------------------------------------------------------------------------

function interpolateLmsByKey<T extends { l: number; m: number; s: number }>(
  rows: readonly T[],
  keyFn: (row: T) => number,
  target: number,
): LmsParameters | null {
  if (rows.length === 0) return null;
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  if (target < keyFn(first) - 0.5 || target > keyFn(last) + 0.5) return null;
  if (target <= keyFn(first)) return { l: first.l, m: first.m, s: first.s };
  if (target >= keyFn(last)) return { l: last.l, m: last.m, s: last.s };

  let low = 0;
  let high = rows.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (keyFn(rows[mid]!) <= target) low = mid;
    else high = mid;
  }
  const a = rows[low]!;
  const b = rows[high]!;
  const ka = keyFn(a);
  const kb = keyFn(b);
  if (kb === ka) return { l: a.l, m: a.m, s: a.s };
  const ratio = (target - ka) / (kb - ka);
  return {
    l: a.l + (b.l - a.l) * ratio,
    m: a.m + (b.m - a.m) * ratio,
    s: a.s + (b.s - a.s) * ratio,
  };
}

function getWfaLms(sex: "male" | "female", ageDays: number): LmsParameters | null {
  const rows = (sex === "male" ? wfaReferenceMale : wfaReferenceFemale)
    .slice()
    .sort((a, b) => a.ageDays - b.ageDays);
  return interpolateLmsByKey(rows, (r) => r.ageDays, ageDays);
}

function getLhfaLms(sex: "male" | "female", ageDays: number): LmsParameters | null {
  const raw = sex === "male" ? lhfaReferenceMale : lhfaReferenceFemale;
  const filtered = raw
    .filter((row) => {
      if (row.ageDays <= 91) return row.ageUnit === "weeks";
      if (row.ageDays < 730.5)
        return row.measurementType === "recumbent_length" && row.ageUnit === "months";
      return row.measurementType === "standing_height";
    })
    .sort((a, b) => a.ageDays - b.ageDays);
  return interpolateLmsByKey(filtered, (r) => r.ageDays, ageDays);
}

function getHcfaLms(sex: "male" | "female", ageDays: number): LmsParameters | null {
  const raw = sex === "male" ? hcfaReferenceMale : hcfaReferenceFemale;
  const filtered = raw
    .filter((row) => (row.ageDays <= 91 ? row.ageUnit === "weeks" : row.ageUnit === "months"))
    .sort((a, b) => a.ageDays - b.ageDays);
  return interpolateLmsByKey(filtered, (r) => r.ageDays, ageDays);
}

function getWflhLms(
  sex: "male" | "female",
  ageDays: number,
  lengthCm: number,
): LmsParameters | null {
  const mode = ageDays < 730.5 ? "recumbent_length" : "standing_height";
  const raw = sex === "male" ? wflhReferenceMale : wflhReferenceFemale;
  const filtered = raw
    .filter((row) => row.measurementType === mode)
    .sort((a, b) => a.lengthCm - b.lengthCm);
  return interpolateLmsByKey(filtered, (r) => r.lengthCm, lengthCm);
}

function safeZScore(
  value: number,
  lms: LmsParameters | null,
  restricted: boolean,
): number | null {
  if (!lms || !Number.isFinite(value) || value <= 0) return null;
  try {
    return lmsZScore(value, lms, restricted);
  } catch {
    return null;
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function parseSleepRangeHours(band: string): [number, number] | null {
  const match = /(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/.exec(band);
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

function topKey(record: Record<string, number>): string | null {
  let best: string | null = null;
  let bestCount = 0;
  for (const [key, count] of Object.entries(record)) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  return best;
}

function splitHalfTrendPct(dailyValues: number[]): number | null {
  if (dailyValues.length < 4) return null;
  const mid = Math.floor(dailyValues.length / 2);
  const firstHalf = dailyValues.slice(0, mid);
  const secondHalf = dailyValues.slice(mid);
  const avgFirst = firstHalf.reduce((s, v) => s + v, 0) / firstHalf.length;
  const avgSecond = secondHalf.reduce((s, v) => s + v, 0) / secondHalf.length;
  if (avgFirst <= 0) return null;
  return Math.round(((avgSecond - avgFirst) / avgFirst) * 100);
}

function localDateAndMinute(
  instant: string,
  timeZone: string,
): { date: string; minuteOfDay: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    minuteOfDay: Number(map.hour) * 60 + Number(map.minute),
  };
}

function buildWhoCurveSeries(
  metric: "weight" | "length",
  sex: "male" | "female",
  points: Array<{ ageDays: number; value: number; inPeriod: boolean }>,
  currentAgeDays: number,
): WhoCurveSeries | null {
  if (points.length < 2) return null;
  const maxAgeDays = Math.max(
    60,
    currentAgeDays + 15,
    ...points.map((p) => p.ageDays + 15),
  );
  const reference: WhoCurveSeries["reference"] = [];
  if (metric === "weight") {
    const rows = (sex === "male" ? wfaReferenceMale : wfaReferenceFemale)
      .slice()
      .sort((a, b) => a.ageDays - b.ageDays);
    for (const r of rows) {
      if (r.ageDays <= maxAgeDays + 30) {
        reference.push({
          ageDays: r.ageDays,
          minus2: r.zMinus2,
          median: r.p50,
          plus2: r.zPlus2,
        });
      }
    }
  } else {
    const raw = sex === "male" ? lhfaReferenceMale : lhfaReferenceFemale;
    const rows = raw
      .filter((row) => {
        if (row.ageDays <= 91) return row.ageUnit === "weeks";
        if (row.ageDays < 730.5)
          return (
            row.measurementType === "recumbent_length" &&
            row.ageUnit === "months"
          );
        return row.measurementType === "standing_height";
      })
      .sort((a, b) => a.ageDays - b.ageDays);
    for (const r of rows) {
      if (r.ageDays <= maxAgeDays + 30) {
        reference.push({
          ageDays: r.ageDays,
          minus2: r.minus2,
          median: r.median,
          plus2: r.plus2,
        });
      }
    }
  }
  if (reference.length < 2) return null;
  return {
    metric,
    unit: metric === "weight" ? "kg" : "cm",
    minAgeDays: 0,
    maxAgeDays,
    reference,
    points,
  };
}

// ---------------------------------------------------------------------------
// Main Analytics Builder
// ---------------------------------------------------------------------------

export function buildDoctorSummaryData(
  input: DoctorSummaryInput,
): DoctorSummaryData {
  const {
    childProfile,
    familyName,
    timezone,
    from,
    to,
    language,
    visitType = "auto",
    note,
    sections,
    preparedAt,
    preparedBy,
    entries,
    allGrowthMeasurements,
    allVaccines,
    foods,
    medicinePlans,
    recentMilestones,
  } = input;

  const periodDays = Math.max(1, calendarDaysBetween(from, to) + 1);
  const loggedDaySet = new Set<string>();
  for (const entry of entries) {
    loggedDaySet.add(familyDate(entry.startedAt, timezone));
  }
  const loggedDays = loggedDaySet.size;
  const coveragePercent = Math.min(100, Math.round((loggedDays / periodDays) * 100));

  const referenceDate = to;
  const chronoAgeDays = Math.max(
    0,
    calendarDaysBetween(childProfile.dateOfBirth, referenceDate),
  );
  const isPremature = (childProfile.gestationalAgeWeeks ?? 40) < 37;
  const corrMonths = correctedAgeMonths(childProfile, referenceDate);
  const corrRemDays = correctedAgeRemainderDays(childProfile, referenceDate);
  const showCorrectedAge =
    isPremature && ageMonths(childProfile.dateOfBirth, referenceDate) < 24;
  const correctedAgeLabel = showCorrectedAge
    ? language === "id"
      ? `${corrMonths} bln ${corrRemDays} hr`
      : `${corrMonths}m ${corrRemDays}d`
    : null;
  const gestationalAgeLabel =
    childProfile.gestationalAgeWeeks !== null
      ? childProfile.gestationalAgeDays
        ? `${childProfile.gestationalAgeWeeks}w+${childProfile.gestationalAgeDays}d`
        : `${childProfile.gestationalAgeWeeks}w`
      : null;

  const feedingModeLabel =
    childProfile.feedingMode === "breastmilk"
      ? t(language, "ASI", "Breastmilk")
      : childProfile.feedingMode === "formula"
        ? t(language, "Formula", "Formula")
        : t(language, "Campuran (ASI & Formula)", "Mixed (Breastmilk & Formula)");

  const foodNameById = new Map<string, string>();
  const avoidedFoods: string[] = [];
  const suspectedFoods: string[] = [];
  const newFoodsInPeriod: string[] = [];
  for (const food of foods) {
    foodNameById.set(food.id, food.name);
    if (food.reactionStatus === "confirmed_avoid") avoidedFoods.push(food.name);
    if (food.reactionStatus === "suspected") suspectedFoods.push(food.name);
    if (
      food.firstIntroducedAt &&
      food.firstIntroducedAt >= from &&
      food.firstIntroducedAt <= to
    ) {
      newFoodsInPeriod.push(food.name);
    }
  }

  // -------------------------------------------------------------------------
  // 1. FEEDING ANALYTICS
  // -------------------------------------------------------------------------
  const feedingEntries = entries.filter((e) =>
    ["bottle", "breastfeed", "pumping", "mpasi"].includes(e.type),
  );
  const bottleEntries = entries.filter((e) => e.type === "bottle");
  const bfEntries = entries.filter((e) => e.type === "breastfeed");
  const pumpingEntries = entries.filter((e) => e.type === "pumping");
  const mpasiEntries = entries.filter((e) => e.type === "mpasi");

  const feedingDailyMap = new Map<string, DailyFeedingRow>();
  const ensureFeedDay = (date: string): DailyFeedingRow => {
    let row = feedingDailyMap.get(date);
    if (!row) {
      row = {
        date,
        totalFeeds: 0,
        bottleSessions: 0,
        bottleMl: 0,
        asipMl: 0,
        formulaMl: 0,
        mixedMl: 0,
        bfSessions: 0,
        bfMinutes: 0,
        mpasiMeals: 0,
        pumpingMl: 0,
      };
      feedingDailyMap.set(date, row);
    }
    return row;
  };

  let bottleConsumedMl = 0;
  let bottleOfferedMl = 0;
  let asipMl = 0;
  let formulaMl = 0;
  let mixedMl = 0;
  let bfMinutes = 0;
  let bfLeftSec = 0;
  let bfRightSec = 0;
  let pumpingMl = 0;
  const mpasiAcceptanceCounts: Record<string, number> = {};
  const mpasiTextureSet = new Set<string>();
  const mpasiReactions: Array<{
    startedAt: string;
    kind: string;
    foods: string[];
    note: string | null;
  }> = [];
  const feedingNotableNotes: Array<{
    startedAt: string;
    label: string;
    note: string;
  }> = [];

  for (const entry of feedingEntries) {
    const day = ensureFeedDay(familyDate(entry.startedAt, timezone));
    const d = parseJsonObject(entry.details);

    if (entry.type === "bottle") {
      const offered = entry.amountMl ?? 0;
      const consumed = consumedBottleMl(entry.amountMl, d);
      bottleOfferedMl += offered;
      bottleConsumedMl += consumed;
      day.bottleSessions += 1;
      day.totalFeeds += 1;
      day.bottleMl += consumed;
      if (d.milkType === "formula") {
        formulaMl += consumed;
        day.formulaMl += consumed;
      } else if (d.milkType === "mixed") {
        mixedMl += consumed;
        day.mixedMl += consumed;
      } else {
        asipMl += consumed;
        day.asipMl += consumed;
      }
      if (entry.note?.trim()) {
        feedingNotableNotes.push({
          startedAt: entry.startedAt,
          label: `${consumed} ml ${String(d.milkType ?? "bottle")}`,
          note: entry.note.trim(),
        });
      }
    } else if (entry.type === "breastfeed") {
      const mins = durationMinutes(entry);
      bfMinutes += mins;
      if (typeof d.leftSec === "number") bfLeftSec += d.leftSec;
      if (typeof d.rightSec === "number") bfRightSec += d.rightSec;
      if (Array.isArray(d.segments)) {
        for (const seg of d.segments) {
          if (typeof seg === "object" && seg !== null) {
            const s = seg as Record<string, unknown>;
            if (typeof s.startedAt === "string" && typeof s.endedAt === "string") {
              const sec = Math.max(
                0,
                Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 1000),
              );
              if (s.side === "left") bfLeftSec += sec;
              if (s.side === "right") bfRightSec += sec;
            }
          }
        }
      }
      day.bfSessions += 1;
      day.totalFeeds += 1;
      day.bfMinutes += mins;
      if (entry.note?.trim()) {
        feedingNotableNotes.push({
          startedAt: entry.startedAt,
          label: t(language, "Menyusui", "Breastfeed"),
          note: entry.note.trim(),
        });
      }
    } else if (entry.type === "pumping") {
      const ml = entry.amountMl ?? 0;
      pumpingMl += ml;
      day.pumpingMl += ml;
    } else if (entry.type === "mpasi") {
      day.mpasiMeals += 1;
      if (typeof d.portionEaten === "string") {
        mpasiAcceptanceCounts[d.portionEaten] =
          (mpasiAcceptanceCounts[d.portionEaten] ?? 0) + 1;
      }
      if (typeof d.texture === "string") {
        mpasiTextureSet.add(labelTexture(d.texture, language));
      }
      const foodNames: string[] = [];
      if (Array.isArray(d.foodNames)) {
        for (const fn of d.foodNames) {
          if (typeof fn === "string" && fn.trim()) foodNames.push(fn.trim());
        }
      }
      if (Array.isArray(d.foodIds)) {
        for (const fid of d.foodIds) {
          if (typeof fid === "string") {
            const mapped = foodNameById.get(fid);
            if (mapped && !foodNames.includes(mapped)) foodNames.push(mapped);
          }
        }
      }
      if (typeof d.reaction === "object" && d.reaction !== null) {
        const rx = d.reaction as Record<string, unknown>;
        if (typeof rx.kind === "string" && rx.kind !== "none") {
          const rxFoods: string[] = [];
          if (Array.isArray(rx.foodIds)) {
            for (const fid of rx.foodIds) {
              if (typeof fid === "string") {
                const mapped = foodNameById.get(fid);
                if (mapped) rxFoods.push(mapped);
              }
            }
          }
          mpasiReactions.push({
            startedAt: entry.startedAt,
            kind: labelReactionKind(rx.kind, language),
            foods: rxFoods.length > 0 ? rxFoods : foodNames,
            note: typeof rx.note === "string" && rx.note.trim() ? rx.note.trim() : null,
          });
        }
      }
      if (entry.note?.trim()) {
        feedingNotableNotes.push({
          startedAt: entry.startedAt,
          label: `MPASI${foodNames.length ? ` (${foodNames.slice(0, 3).join(", ")})` : ""}`,
          note: entry.note.trim(),
        });
      }
    }
  }

  const dailyFeeding = [...feedingDailyMap.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const feedDaysCount = dailyFeeding.filter(
    (d) => d.bottleSessions > 0 || d.bfSessions > 0,
  ).length;
  const totalFeeds = bottleEntries.length + bfEntries.length;
  const avgDailyFeeds =
    feedDaysCount > 0 ? round1(totalFeeds / feedDaysCount) : 0;
  const avgDailyBottleMl =
    feedDaysCount > 0 ? Math.round(bottleConsumedMl / feedDaysCount) : 0;
  const leftoverPercent =
    bottleOfferedMl > 0
      ? Math.round(
          (Math.max(0, bottleOfferedMl - bottleConsumedMl) / bottleOfferedMl) *
            100,
        )
      : 0;

  // Feed intervals
  const feedTimestamps = [...bottleEntries, ...bfEntries]
    .map((e) => Date.parse(e.startedAt))
    .filter((ts) => Number.isFinite(ts))
    .sort((a, b) => a - b);
  const feedIntervals: number[] = [];
  for (let i = 1; i < feedTimestamps.length; i += 1) {
    const gapMin = Math.round((feedTimestamps[i]! - feedTimestamps[i - 1]!) / 60_000);
    if (gapMin >= 15 && gapMin <= 720) feedIntervals.push(gapMin);
  }
  const sortedFeedIntervals = feedIntervals.slice().sort((a, b) => a - b);
  const avgIntervalMin =
    feedIntervals.length > 0
      ? Math.round(feedIntervals.reduce((s, v) => s + v, 0) / feedIntervals.length)
      : null;
  const medianIntervalMin =
    sortedFeedIntervals.length > 0
      ? sortedFeedIntervals[Math.floor(sortedFeedIntervals.length / 2)]!
      : null;
  const longestStretchMin =
    sortedFeedIntervals.length > 0 ? sortedFeedIntervals.at(-1)! : null;

  const intakeTrendPct = splitHalfTrendPct(
    dailyFeeding.filter((d) => d.bottleMl > 0).map((d) => d.bottleMl),
  );

  const milkTarget = calculateMilkTarget({
    child: childProfile,
    measurements: allGrowthMeasurements,
    bottleEntries: [...bottleEntries, ...bfEntries],
    now: `${referenceDate}T12:00:00.000Z`,
    timeZone: timezone,
  });

  // -------------------------------------------------------------------------
  // 2. SLEEP ANALYTICS
  // -------------------------------------------------------------------------
  const sleepEntries = entries.filter((e) => e.type === "sleep");
  const sleepDailyMap = new Map<string, DailySleepRow>();
  const ensureSleepDay = (date: string): DailySleepRow => {
    let row = sleepDailyMap.get(date);
    if (!row) {
      row = {
        date,
        totalMin: 0,
        nightMin: 0,
        napMin: 0,
        napCount: 0,
        nightCount: 0,
        longestStretchMin: 0,
        qualityCounts: { nyenyak: 0, gelisah: 0, sering_bangun: 0 },
      };
      sleepDailyMap.set(date, row);
    }
    return row;
  };

  let totalSleepMinutes = 0;
  let longestSleepStretch = 0;
  const sleepQualityCounts = { nyenyak: 0, gelisah: 0, sering_bangun: 0 };
  const sleepNotableNotes: Array<{
    startedAt: string;
    label: string;
    note: string;
  }> = [];

  for (const entry of sleepEntries) {
    const d = parseJsonObject(entry.details);
    const mins = durationMinutes(entry);
    const day = ensureSleepDay(familyDate(entry.startedAt, timezone));
    totalSleepMinutes += mins;
    day.totalMin += mins;
    if (mins > longestSleepStretch) longestSleepStretch = mins;
    if (mins > day.longestStretchMin) day.longestStretchMin = mins;
    if (d.category === "night") {
      day.nightMin += mins;
      day.nightCount += 1;
    } else {
      day.napMin += mins;
      day.napCount += 1;
    }
    if (
      d.quality === "nyenyak" ||
      d.quality === "gelisah" ||
      d.quality === "sering_bangun"
    ) {
      sleepQualityCounts[d.quality] += 1;
      day.qualityCounts[d.quality] += 1;
    }
    if (entry.note?.trim()) {
      sleepNotableNotes.push({
        startedAt: entry.startedAt,
        label:
          d.category === "night"
            ? t(language, "Tidur malam", "Night sleep")
            : t(language, "Tidur siang", "Nap"),
        note: entry.note.trim(),
      });
    }
  }

  const dailySleep = [...sleepDailyMap.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const sleepDaysCount = dailySleep.filter((d) => d.totalMin > 0).length;
  const avgDailySleepMin =
    sleepDaysCount > 0 ? Math.round(totalSleepMinutes / sleepDaysCount) : 0;
  const avgNightMinPerDay =
    sleepDaysCount > 0
      ? Math.round(
          dailySleep.reduce((s, d) => s + d.nightMin, 0) / sleepDaysCount,
        )
      : 0;
  const avgNapMinPerDay =
    sleepDaysCount > 0
      ? Math.round(
          dailySleep.reduce((s, d) => s + d.napMin, 0) / sleepDaysCount,
        )
      : 0;
  const totalNaps = dailySleep.reduce((s, d) => s + d.napCount, 0);
  const avgNapsPerDay =
    sleepDaysCount > 0 ? round1(totalNaps / sleepDaysCount) : 0;
  const avgSleepSessionMin =
    sleepEntries.length > 0
      ? Math.round(totalSleepMinutes / sleepEntries.length)
      : 0;
  const sleepTrendPct = splitHalfTrendPct(
    dailySleep.filter((d) => d.totalMin > 0).map((d) => d.totalMin),
  );
  const wakeWindow = calculateWakeWindow(
    childProfile,
    null,
    `${referenceDate}T12:00:00.000Z`,
  );

  // -------------------------------------------------------------------------
  // 3. DIAPER ANALYTICS
  // -------------------------------------------------------------------------
  const diaperEntries = entries.filter((e) => e.type === "diaper");
  const diaperDailyAcc = new Map<
    string,
    {
      date: string;
      total: number;
      wet: number;
      pup: number;
      mixed: number;
      dry: number;
      rash: number;
      colors: Record<string, number>;
      consistencies: Record<string, number>;
    }
  >();
  const ensureDiaperDay = (date: string) => {
    let row = diaperDailyAcc.get(date);
    if (!row) {
      row = {
        date,
        total: 0,
        wet: 0,
        pup: 0,
        mixed: 0,
        dry: 0,
        rash: 0,
        colors: {},
        consistencies: {},
      };
      diaperDailyAcc.set(date, row);
    }
    return row;
  };

  let wetTotal = 0;
  let pupTotal = 0;
  let mixedTotal = 0;
  let dryTotal = 0;
  let rashCount = 0;
  const diaperColors: Record<string, number> = {};
  const diaperConsistencies: Record<string, number> = {};
  const diaperFlagEvents: DiaperFlagEvent[] = [];

  for (const entry of diaperEntries) {
    const d = parseJsonObject(entry.details);
    const day = ensureDiaperDay(familyDate(entry.startedAt, timezone));
    day.total += 1;
    const kind = String(d.kind ?? "");
    if (kind === "wet") {
      wetTotal += 1;
      day.wet += 1;
    } else if (kind === "pup") {
      pupTotal += 1;
      day.pup += 1;
    } else if (kind === "mixed") {
      wetTotal += 1;
      pupTotal += 1;
      mixedTotal += 1;
      day.wet += 1;
      day.pup += 1;
      day.mixed += 1;
    } else if (kind === "dry") {
      dryTotal += 1;
      day.dry += 1;
    }

    const color = typeof d.color === "string" ? d.color : null;
    const consistency = typeof d.consistency === "string" ? d.consistency : null;
    if (color) {
      diaperColors[color] = (diaperColors[color] ?? 0) + 1;
      day.colors[color] = (day.colors[color] ?? 0) + 1;
    }
    if (consistency) {
      diaperConsistencies[consistency] =
        (diaperConsistencies[consistency] ?? 0) + 1;
      day.consistencies[consistency] =
        (day.consistencies[consistency] ?? 0) + 1;
    }
    const hasRash = d.rash === true;
    if (hasRash) {
      rashCount += 1;
      day.rash += 1;
    }

    const entryAgeDays = calendarDaysBetween(
      childProfile.dateOfBirth,
      familyDate(entry.startedAt, timezone),
    );
    const isRedFlagColor =
      color === "pucat_putih" ||
      color === "merah" ||
      (color === "hitam" && entryAgeDays > 7);
    if (isRedFlagColor) {
      diaperFlagEvents.push({
        startedAt: entry.startedAt,
        reason: t(language, "Warna feses perlu diperhatikan", "Unusual stool color"),
        detail: [
          labelDiaperColor(color, language),
          consistency ? labelDiaperConsistency(consistency, language) : "",
        ]
          .filter(Boolean)
          .join(" · "),
        note: entry.note?.trim() || null,
      });
    } else if (consistency === "cair" || consistency === "keras" || hasRash) {
      const reasons: string[] = [];
      if (consistency === "cair")
        reasons.push(t(language, "Feses cair", "Watery stool"));
      if (consistency === "keras")
        reasons.push(t(language, "Feses keras", "Hard stool"));
      if (hasRash) reasons.push(t(language, "Ruam popok", "Diaper rash"));
      diaperFlagEvents.push({
        startedAt: entry.startedAt,
        reason: reasons.join(", "),
        detail: color ? labelDiaperColor(color, language) : "",
        note: entry.note?.trim() || null,
      });
    }
  }

  const dailyDiaper: DailyDiaperRow[] = [...diaperDailyAcc.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const domColor = topKey(d.colors);
      const domCons = topKey(d.consistencies);
      return {
        date: d.date,
        total: d.total,
        wet: d.wet,
        pup: d.pup,
        mixed: d.mixed,
        dry: d.dry,
        rash: d.rash,
        dominantColor: domColor ? labelDiaperColor(domColor, language) : null,
        dominantConsistency: domCons
          ? labelDiaperConsistency(domCons, language)
          : null,
      };
    });
  const diaperDaysCount = dailyDiaper.length;
  const avgWetPerDay =
    diaperDaysCount > 0 ? round1(wetTotal / diaperDaysCount) : 0;
  const avgPupPerDay =
    diaperDaysCount > 0 ? round1(pupTotal / diaperDaysCount) : 0;

  // -------------------------------------------------------------------------
  // 4. MEDICINE, FEVER & SYMPTOMS ANALYTICS
  // -------------------------------------------------------------------------
  const illnessEntries = entries.filter(
    (e) => e.type === "medicine" || e.type === "symptom",
  );
  let feverCount = 0;
  let lowGradeCount = 0;
  let peakTemperatureC: number | null = null;
  let peakTemperatureAt: string | null = null;
  const symptomDaySet = new Set<string>();
  const symptomCounts: Record<string, number> = {};
  const temperatureReadings: TemperatureReading[] = [];
  const medicineDoseMarkers: MedicineDoseMarker[] = [];
  const illnessTimeline: IllnessTimelineEvent[] = [];

  const medGroupMap = new Map<
    string,
    {
      name: string;
      doseLabel: string;
      route: string | null;
      timestamps: string[];
    }
  >();

  for (const entry of illnessEntries) {
    const d = parseJsonObject(entry.details);
    const temp =
      typeof d.temperatureC === "number" && Number.isFinite(d.temperatureC)
        ? d.temperatureC
        : null;
    const site =
      typeof d.measurementSite === "string"
        ? labelMeasurementSite(d.measurementSite, language)
        : null;
    const severity =
      typeof d.severity === "string" ? labelSeverity(d.severity, language) : null;
    const syms = Array.isArray(d.symptoms)
      ? d.symptoms.filter((s): s is string => typeof s === "string")
      : [];

    if (temp !== null) {
      temperatureReadings.push({
        startedAt: entry.startedAt,
        temperatureC: temp,
        site,
        source: entry.type === "medicine" ? "medicine" : "symptom",
      });
      if (temp >= 38.0) feverCount += 1;
      else if (temp >= 37.5) lowGradeCount += 1;
      if (peakTemperatureC === null || temp > peakTemperatureC) {
        peakTemperatureC = temp;
        peakTemperatureAt = entry.startedAt;
      }
    }

    if (entry.type === "symptom" || syms.length > 0 || (temp !== null && temp >= 37.5)) {
      symptomDaySet.add(familyDate(entry.startedAt, timezone));
    }
    for (const sym of syms) {
      symptomCounts[sym] = (symptomCounts[sym] ?? 0) + 1;
    }

    if (entry.type === "medicine") {
      const name = String(d.name ?? t(language, "Obat", "Medicine")).trim();
      const doseText =
        typeof d.dose === "number" && typeof d.unit === "string"
          ? `${d.dose} ${labelMedicineUnit(d.unit, language)}`
          : "";
      const route =
        typeof d.route === "string" ? labelRoute(d.route, language) : null;
      const reason = typeof d.reason === "string" && d.reason.trim() ? d.reason.trim() : null;
      const key = `${name.toLowerCase()}|${doseText}`;
      const existing = medGroupMap.get(key) ?? {
        name,
        doseLabel: doseText,
        route,
        timestamps: [],
      };
      existing.timestamps.push(entry.startedAt);
      medGroupMap.set(key, existing);
      medicineDoseMarkers.push({
        startedAt: entry.startedAt,
        name,
        doseLabel: doseText,
      });

      const parts = [
        `${name}${doseText ? ` (${doseText})` : ""}`,
        route ?? "",
        reason ? `${t(language, "Alasan", "Reason")}: ${reason}` : "",
        syms.length > 0
          ? syms.map((s) => labelSymptom(s, language)).join(", ")
          : "",
      ].filter(Boolean);

      illnessTimeline.push({
        startedAt: entry.startedAt,
        type: "medicine",
        summary: parts.join(" · "),
        temperatureC: temp,
        severity: null,
        note: entry.note?.trim() || null,
      });
    } else {
      const parts = [
        temp !== null ? `${temp.toFixed(1)}°C${site ? ` (${site})` : ""}` : "",
        syms.length > 0
          ? syms.map((s) => labelSymptom(s, language)).join(", ")
          : "",
      ].filter(Boolean);
      illnessTimeline.push({
        startedAt: entry.startedAt,
        type: "symptom",
        summary: parts.join(" · ") || t(language, "Catatan gejala", "Symptom record"),
        temperatureC: temp,
        severity,
        note: entry.note?.trim() || null,
      });
    }
  }

  const medicineGroups: MedicineGroupSummary[] = [...medGroupMap.values()]
    .map((group) => {
      const sorted = group.timestamps.slice().sort();
      let avgIntervalHours: number | null = null;
      if (sorted.length >= 2) {
        const gaps: number[] = [];
        for (let i = 1; i < sorted.length; i += 1) {
          const hrs =
            (Date.parse(sorted[i]!) - Date.parse(sorted[i - 1]!)) / 3_600_000;
          if (hrs > 0.25 && hrs <= 72) gaps.push(hrs);
        }
        if (gaps.length > 0) {
          avgIntervalHours = round1(
            gaps.reduce((s, v) => s + v, 0) / gaps.length,
          );
        }
      }
      return {
        name: group.name,
        doses: sorted.length,
        doseLabel: group.doseLabel,
        route: group.route,
        firstGivenAt: sorted[0]!,
        lastGivenAt: sorted.at(-1)!,
        avgIntervalHours,
      };
    })
    .sort((a, b) => b.doses - a.doses);

  const activePlans: ActiveMedicinePlanSummary[] = medicinePlans
    .filter((p) => p.status === "active" || p.status === "paused")
    .map((p) => {
      let times: string[] = [];
      try {
        const parsed: unknown = JSON.parse(p.timesOfDay);
        if (Array.isArray(parsed)) {
          times = parsed.filter((v): v is string => typeof v === "string");
        }
      } catch {
        times = [];
      }
      const scheduleSummary =
        p.scheduleMode === "interval" && p.intervalHours
          ? t(
              language,
              `Setiap ${p.intervalHours} jam${p.maxDosesPer24h ? ` (maks ${p.maxDosesPer24h}x/24j)` : ""}`,
              `Every ${p.intervalHours}h${p.maxDosesPer24h ? ` (max ${p.maxDosesPer24h}/24h)` : ""}`,
            )
          : times.length > 0
            ? `${times.length}x/${t(language, "hari", "day")} (${times.join(", ")})`
            : t(language, "Jadwal tetap", "Fixed schedule");
      return {
        name: p.name,
        doseLabel: `${p.dose} ${labelMedicineUnit(p.unit, language)}${p.concentration ? ` · ${p.concentration}` : ""}`,
        route: p.route ? labelRoute(p.route, language) : null,
        scheduleSummary,
        mealTiming: labelMealTiming(p.mealTiming, language),
        startDate: p.startDate,
        durationDays: p.durationDays,
        status: p.status,
        instructions: p.instructions?.trim() || null,
      };
    });

  // -------------------------------------------------------------------------
  // 5. GROWTH & ANTHROPOMETRY ANALYTICS (WHO LMS + Trajectory)
  // -------------------------------------------------------------------------
  const sortedMeasurements = allGrowthMeasurements
    .slice()
    .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
  const inPeriodMeasurements = sortedMeasurements.filter(
    (m) => m.measuredAt >= from && m.measuredAt <= to,
  );

  // Build trajectory including birth baseline + up to last 9 historical measurements
  const trajectoryAll: GrowthTrajectoryRow[] = [];
  const birthWfaZ = safeZScore(
    childProfile.birthWeightG / 1000,
    getWfaLms(childProfile.sex, 0),
    true,
  );
  const birthLhfaZ =
    childProfile.birthLengthMm !== null
      ? safeZScore(
          childProfile.birthLengthMm / 10,
          getLhfaLms(childProfile.sex, 0),
          true,
        )
      : null;
  const birthHcfaZ =
    childProfile.birthHeadCircMm !== null
      ? safeZScore(
          childProfile.birthHeadCircMm / 10,
          getHcfaLms(childProfile.sex, 0),
          true,
        )
      : null;

  trajectoryAll.push({
    measuredAt: childProfile.dateOfBirth,
    ageLabel: t(language, "Lahir", "Birth"),
    weightG: childProfile.birthWeightG,
    lengthMm: childProfile.birthLengthMm,
    headCircMm: childProfile.birthHeadCircMm,
    wfaZ: birthWfaZ !== null ? round1(birthWfaZ) : null,
    lhfaZ: birthLhfaZ !== null ? round1(birthLhfaZ) : null,
    hcfaZ: birthHcfaZ !== null ? round1(birthHcfaZ) : null,
    place: null,
    note: null,
    isBirth: true,
    inPeriod: childProfile.dateOfBirth >= from && childProfile.dateOfBirth <= to,
  });

  for (const m of sortedMeasurements) {
    const mAgeDays = correctedAgeDays(childProfile, m.measuredAt);
    const wZ =
      m.weightG !== null
        ? safeZScore(m.weightG / 1000, getWfaLms(childProfile.sex, mAgeDays), true)
        : null;
    const lZ =
      m.lengthMm !== null
        ? safeZScore(m.lengthMm / 10, getLhfaLms(childProfile.sex, mAgeDays), true)
        : null;
    const hZ =
      m.headCircMm !== null
        ? safeZScore(
            m.headCircMm / 10,
            getHcfaLms(childProfile.sex, mAgeDays),
            true,
          )
        : null;
    trajectoryAll.push({
      measuredAt: m.measuredAt,
      ageLabel: formatAgeCompact(childProfile.dateOfBirth, m.measuredAt, language),
      weightG: m.weightG,
      lengthMm: m.lengthMm,
      headCircMm: m.headCircMm,
      wfaZ: wZ !== null ? round1(wZ) : null,
      lhfaZ: lZ !== null ? round1(lZ) : null,
      hcfaZ: hZ !== null ? round1(hZ) : null,
      place: m.place ? labelGrowthPlace(m.place, language) : null,
      note: m.note?.trim() || null,
      isBirth: false,
      inPeriod: m.measuredAt >= from && m.measuredAt <= to,
    });
  }

  // Keep birth + last 8 records so table stays scannable
  const trajectory =
    trajectoryAll.length <= 9
      ? trajectoryAll
      : [trajectoryAll[0]!, ...trajectoryAll.slice(-8)];

  const weightPoints = trajectoryAll.filter((r) => r.weightG !== null);
  const lengthPoints = trajectoryAll.filter((r) => r.lengthMm !== null);
  const headPoints = trajectoryAll.filter((r) => r.headCircMm !== null);

  const latestWeightPoint = weightPoints.at(-1) ?? null;
  const priorWeightPoint =
    weightPoints.length >= 2 ? weightPoints.at(-2)! : null;
  const latestLengthPoint = lengthPoints.at(-1) ?? null;
  const priorLengthPoint =
    lengthPoints.length >= 2 ? lengthPoints.at(-2)! : null;
  const latestHeadPoint = headPoints.at(-1) ?? null;
  const priorHeadPoint = headPoints.length >= 2 ? headPoints.at(-2)! : null;

  const weightDeltaFromPriorG =
    latestWeightPoint?.weightG !== null &&
    latestWeightPoint?.weightG !== undefined &&
    priorWeightPoint?.weightG !== null &&
    priorWeightPoint?.weightG !== undefined
      ? latestWeightPoint.weightG - priorWeightPoint.weightG
      : null;
  const weightDeltaDays =
    latestWeightPoint && priorWeightPoint
      ? Math.max(
          1,
          calendarDaysBetween(
            priorWeightPoint.measuredAt,
            latestWeightPoint.measuredAt,
          ),
        )
      : null;
  const weightVelocityGPerWeek =
    weightDeltaFromPriorG !== null && weightDeltaDays !== null
      ? Math.round((weightDeltaFromPriorG / weightDeltaDays) * 7)
      : null;

  const lengthDeltaFromPriorMm =
    latestLengthPoint?.lengthMm !== null &&
    latestLengthPoint?.lengthMm !== undefined &&
    priorLengthPoint?.lengthMm !== null &&
    priorLengthPoint?.lengthMm !== undefined
      ? latestLengthPoint.lengthMm - priorLengthPoint.lengthMm
      : null;
  const headDeltaFromPriorMm =
    latestHeadPoint?.headCircMm !== null &&
    latestHeadPoint?.headCircMm !== undefined &&
    priorHeadPoint?.headCircMm !== null &&
    priorHeadPoint?.headCircMm !== undefined
      ? latestHeadPoint.headCircMm - priorHeadPoint.headCircMm
      : null;

  // Build WHO indicators for latest available measurements
  const indicators: WhoIndicator[] = [];
  if (latestWeightPoint && latestWeightPoint.weightG !== null) {
    const wAgeDays = correctedAgeDays(childProfile, latestWeightPoint.measuredAt);
    const z = safeZScore(
      latestWeightPoint.weightG / 1000,
      getWfaLms(childProfile.sex, wAgeDays),
      true,
    );
    if (z !== null) {
      indicators.push({
        code: "WFA",
        label: t(language, "Berat / Usia (BB/U)", "Weight-for-Age (WFA)"),
        valueText: `${(latestWeightPoint.weightG / 1000).toFixed(2)} kg`,
        zScore: round1(z),
        percentile: Math.max(1, Math.min(99, Math.round(percentileFromZ(z)))),
        inReferenceBand: z >= -2 && z <= 2,
      });
    }
  }
  if (latestLengthPoint && latestLengthPoint.lengthMm !== null) {
    const lAgeDays = correctedAgeDays(childProfile, latestLengthPoint.measuredAt);
    const z = safeZScore(
      latestLengthPoint.lengthMm / 10,
      getLhfaLms(childProfile.sex, lAgeDays),
      true,
    );
    if (z !== null) {
      indicators.push({
        code: "LHFA",
        label: t(language, "Panjang/Tinggi / Usia (PB/U)", "Length/Height-for-Age"),
        valueText: `${(latestLengthPoint.lengthMm / 10).toFixed(1)} cm`,
        zScore: round1(z),
        percentile: Math.max(1, Math.min(99, Math.round(percentileFromZ(z)))),
        inReferenceBand: z >= -2 && z <= 2,
      });
    }
  }
  if (latestHeadPoint && latestHeadPoint.headCircMm !== null) {
    const hAgeDays = correctedAgeDays(childProfile, latestHeadPoint.measuredAt);
    const z = safeZScore(
      latestHeadPoint.headCircMm / 10,
      getHcfaLms(childProfile.sex, hAgeDays),
      true,
    );
    if (z !== null) {
      indicators.push({
        code: "HCFA",
        label: t(language, "Lingkar Kepala / Usia (LK/U)", "Head Circ.-for-Age"),
        valueText: `${(latestHeadPoint.headCircMm / 10).toFixed(1)} cm`,
        zScore: round1(z),
        percentile: Math.max(1, Math.min(99, Math.round(percentileFromZ(z)))),
        inReferenceBand: z >= -2 && z <= 2,
      });
    }
  }
  // Weight-for-Length from latest record with both weight and length (or same-day pair)
  const latestBothWL = trajectoryAll
    .slice()
    .reverse()
    .find((r) => r.weightG !== null && r.lengthMm !== null);
  if (latestBothWL && latestBothWL.weightG !== null && latestBothWL.lengthMm !== null) {
    const wlAgeDays = correctedAgeDays(childProfile, latestBothWL.measuredAt);
    const lengthCm = latestBothWL.lengthMm / 10;
    const z = safeZScore(
      latestBothWL.weightG / 1000,
      getWflhLms(childProfile.sex, wlAgeDays, lengthCm),
      true,
    );
    if (z !== null) {
      indicators.push({
        code: "WFLH",
        label: t(language, "Berat / Panjang (BB/PB)", "Weight-for-Length"),
        valueText: `${(latestBothWL.weightG / 1000).toFixed(2)} kg / ${lengthCm.toFixed(1)} cm`,
        zScore: round1(z),
        percentile: Math.max(1, Math.min(99, Math.round(percentileFromZ(z)))),
        inReferenceBand: z >= -2 && z <= 2,
      });
    }
  }

  const latestMeasurementDate = sortedMeasurements.at(-1)?.measuredAt ?? null;
  const milestoneSummaries: MilestoneAchievedSummary[] = recentMilestones.map(
    ({ milestone, definition }) => ({
      title: language === "id" ? definition.textId : definition.textEn,
      domain: definition.domain,
      achievedOn: milestone.achievedOn,
    }),
  );

  // -------------------------------------------------------------------------
  // 6. VACCINES ANALYTICS (Full status view across schedule)
  // -------------------------------------------------------------------------
  const vaccineCounts = {
    done: 0,
    late: 0,
    due: 0,
    dueSoon: 0,
    upcoming: 0,
    skipped: 0,
  };
  const actionableVaccines: VaccineRowSummary[] = [];
  const recentlyGivenVaccines: VaccineRowSummary[] = [];
  const upcomingNext60d: VaccineRowSummary[] = [];
  const sixtyDaysAgo = addOffset(referenceDate, "P-60D");
  const sixtyDaysAhead = addOffset(referenceDate, "P60D");

  for (const v of allVaccines) {
    if (v.category === "optional_endemic" && !v.followOptional && !v.givenDate) {
      continue;
    }
    const status = vaccineStatus(
      {
        dueDate: v.dueDate,
        windowEndDate: v.windowEndDate,
        givenDate: v.givenDate,
        statusOverride: v.statusOverride,
      },
      referenceDate,
    );
    if (status === "done") vaccineCounts.done += 1;
    else if (status === "late") vaccineCounts.late += 1;
    else if (status === "due") vaccineCounts.due += 1;
    else if (status === "due_soon") vaccineCounts.dueSoon += 1;
    else if (status === "upcoming") vaccineCounts.upcoming += 1;
    else if (status === "skipped") vaccineCounts.skipped += 1;

    const item: VaccineRowSummary = {
      label: language === "id" ? v.doseLabelId : v.doseLabelEn,
      category: v.category,
      dueDate: v.dueDate,
      givenDate: v.givenDate,
      givenPlace: v.givenPlace,
      batchNumber: v.batchNumber,
      status,
      note: v.note?.trim() || null,
    };

    if (status === "late" || status === "due" || status === "due_soon") {
      actionableVaccines.push(item);
    } else if (
      status === "done" &&
      v.givenDate &&
      (v.givenDate >= from || v.givenDate >= sixtyDaysAgo)
    ) {
      recentlyGivenVaccines.push(item);
    } else if (
      status === "upcoming" &&
      v.dueDate >= referenceDate &&
      v.dueDate <= sixtyDaysAhead
    ) {
      upcomingNext60d.push(item);
    }
  }
  const statusOrder: Record<VaccineRowSummary["status"], number> = {
    late: 0,
    due: 1,
    due_soon: 2,
    upcoming: 3,
    done: 4,
    skipped: 5,
  };
  actionableVaccines.sort(
    (a, b) =>
      statusOrder[a.status] - statusOrder[b.status] ||
      a.dueDate.localeCompare(b.dueDate),
  );
  recentlyGivenVaccines.sort((a, b) =>
    (b.givenDate ?? "").localeCompare(a.givenDate ?? ""),
  );
  upcomingNext60d.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  // -------------------------------------------------------------------------
  // 6B. CROSS-DOMAIN CORRELATIONS, MED RESPONSE, GROWTH DRIFT, WHO CURVES, 24H RHYTHM
  // -------------------------------------------------------------------------
  const resolvedVisitType: ResolvedVisitType =
    visitType === "sick"
      ? "sick"
      : visitType === "routine"
        ? "routine"
        : (peakTemperatureC !== null && peakTemperatureC >= 37.5) ||
            illnessTimeline.length > 0 ||
            activePlans.length > 0
          ? "sick"
          : "routine";

  // A. Sick Days vs Healthy Baseline Comparison
  let sickVsBaseline: SickVsBaselineComparison | null = null;
  if (symptomDaySet.size > 0) {
    const allDatesWithRoutine = new Set<string>([
      ...dailyFeeding.map((d) => d.date),
      ...dailySleep.map((d) => d.date),
      ...dailyDiaper.map((d) => d.date),
    ]);
    const sickDates = [...allDatesWithRoutine].filter((d) => symptomDaySet.has(d));
    const baseDates = [...allDatesWithRoutine].filter((d) => !symptomDaySet.has(d));
    if (sickDates.length >= 1 && baseDates.length >= 2) {
      const avgOf = (vals: number[]) =>
        vals.length > 0 ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
      const feedByDate = new Map(dailyFeeding.map((d) => [d.date, d]));
      const sleepByDate = new Map(dailySleep.map((d) => [d.date, d]));
      const diaperByDate = new Map(dailyDiaper.map((d) => [d.date, d]));

      const sickBottleVals = sickDates
        .map((d) => feedByDate.get(d)?.bottleMl ?? 0)
        .filter((v) => v > 0);
      const baseBottleVals = baseDates
        .map((d) => feedByDate.get(d)?.bottleMl ?? 0)
        .filter((v) => v > 0);
      const sickAvgBottleMl = avgOf(sickBottleVals);
      const baselineAvgBottleMl = avgOf(baseBottleVals);
      const bottleDeltaPct =
        sickAvgBottleMl !== null &&
        baselineAvgBottleMl !== null &&
        baselineAvgBottleMl > 0
          ? Math.round(
              ((sickAvgBottleMl - baselineAvgBottleMl) / baselineAvgBottleMl) *
                100,
            )
          : null;

      const sickSleepVals = sickDates
        .map((d) => sleepByDate.get(d)?.totalMin ?? 0)
        .filter((v) => v > 0);
      const baseSleepVals = baseDates
        .map((d) => sleepByDate.get(d)?.totalMin ?? 0)
        .filter((v) => v > 0);
      const sickAvgSleepMin = avgOf(sickSleepVals);
      const baselineAvgSleepMin = avgOf(baseSleepVals);
      const sleepDeltaMin =
        sickAvgSleepMin !== null && baselineAvgSleepMin !== null
          ? Math.round(sickAvgSleepMin - baselineAvgSleepMin)
          : null;

      const sickWetVals = sickDates
        .map((d) => diaperByDate.get(d)?.wet)
        .filter((v): v is number => v !== undefined);
      const baseWetVals = baseDates
        .map((d) => diaperByDate.get(d)?.wet)
        .filter((v): v is number => v !== undefined);
      const sickAvgWetDiapers = avgOf(sickWetVals);
      const baselineAvgWetDiapers = avgOf(baseWetVals);

      if (
        sickAvgBottleMl !== null ||
        sickAvgSleepMin !== null ||
        sickAvgWetDiapers !== null
      ) {
        sickVsBaseline = {
          sickDays: sickDates.length,
          baselineDays: baseDates.length,
          sickAvgBottleMl:
            sickAvgBottleMl !== null ? Math.round(sickAvgBottleMl) : null,
          baselineAvgBottleMl:
            baselineAvgBottleMl !== null
              ? Math.round(baselineAvgBottleMl)
              : null,
          bottleDeltaPct,
          sickAvgSleepMin:
            sickAvgSleepMin !== null ? Math.round(sickAvgSleepMin) : null,
          baselineAvgSleepMin:
            baselineAvgSleepMin !== null
              ? Math.round(baselineAvgSleepMin)
              : null,
          sleepDeltaMin,
          sickAvgWetDiapers:
            sickAvgWetDiapers !== null ? round1(sickAvgWetDiapers) : null,
          baselineAvgWetDiapers:
            baselineAvgWetDiapers !== null ? round1(baselineAvgWetDiapers) : null,
        };
      }
    }
  }

  // B. Antipyretic / Medication Temperature Response (1h - 6h post-dose)
  const medicineResponses: MedicineResponseSummary[] = [];
  const sortedTemps = temperatureReadings
    .slice()
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const med of medicineDoseMarkers) {
    const medTs = Date.parse(med.startedAt);
    if (!Number.isFinite(medTs)) continue;
    // Closest elevated temp within 60 min before (or at) dose
    const priorCandidates = sortedTemps.filter((r) => {
      const rTs = Date.parse(r.startedAt);
      return rTs <= medTs + 5 * 60_000 && rTs >= medTs - 60 * 60_000 && r.temperatureC >= 37.5;
    });
    const beforeReading = priorCandidates.at(-1);
    if (!beforeReading) continue;
    // Earliest follow-up temp 1h to 6h after dose
    const afterReading = sortedTemps.find((r) => {
      const rTs = Date.parse(r.startedAt);
      const hrs = (rTs - medTs) / 3_600_000;
      return hrs >= 1.0 && hrs <= 6.0;
    });
    if (!afterReading) continue;
    const elapsedHours = round1((Date.parse(afterReading.startedAt) - medTs) / 3_600_000);
    medicineResponses.push({
      medicineName: med.name,
      doseLabel: med.doseLabel,
      givenAt: med.startedAt,
      beforeC: beforeReading.temperatureC,
      afterC: afterReading.temperatureC,
      deltaC: round1(afterReading.temperatureC - beforeReading.temperatureC),
      elapsedHours,
    });
  }

  // C. WHO Percentile Channel-Crossing / Z-Score Drift Detection (|deltaZ| >= 0.67 SD)
  const channelDrifts: GrowthChannelDrift[] = [];
  const checkDrift = (
    code: "WFA" | "LHFA" | "HCFA",
    label: string,
    rows: Array<{ measuredAt: string; z: number | null; isBirth: boolean }>,
  ) => {
    const valid = rows.filter((r) => !r.isBirth && r.z !== null);
    if (valid.length < 2) return;
    const prev = valid.at(-2)!;
    const curr = valid.at(-1)!;
    const delta = round1(curr.z! - prev.z!);
    if (Math.abs(delta) >= 0.67) {
      channelDrifts.push({
        code,
        label,
        fromDate: prev.measuredAt,
        toDate: curr.measuredAt,
        fromZ: prev.z!,
        toZ: curr.z!,
        deltaZ: delta,
      });
    }
  };
  checkDrift(
    "WFA",
    t(language, "Berat / Usia (BB/U)", "Weight-for-Age (WFA)"),
    trajectoryAll.map((r) => ({ measuredAt: r.measuredAt, z: r.wfaZ, isBirth: r.isBirth })),
  );
  checkDrift(
    "LHFA",
    t(language, "Panjang / Usia (PB/U)", "Length-for-Age (LHFA)"),
    trajectoryAll.map((r) => ({ measuredAt: r.measuredAt, z: r.lhfaZ, isBirth: r.isBirth })),
  );
  checkDrift(
    "HCFA",
    t(language, "Lingkar Kepala (LK/U)", "Head Circ.-for-Age (HCFA)"),
    trajectoryAll.map((r) => ({ measuredAt: r.measuredAt, z: r.hcfaZ, isBirth: r.isBirth })),
  );

  // D. WHO Plotted Curve Series (Weight & Length from birth to latest)
  const weightCurvePoints = trajectoryAll
    .filter((r) => r.weightG !== null)
    .map((r) => ({
      ageDays: r.isBirth ? 0 : correctedAgeDays(childProfile, r.measuredAt),
      value: r.weightG! / 1000,
      inPeriod: r.inPeriod && !r.isBirth,
    }));
  const lengthCurvePoints = trajectoryAll
    .filter((r) => r.lengthMm !== null)
    .map((r) => ({
      ageDays: r.isBirth ? 0 : correctedAgeDays(childProfile, r.measuredAt),
      value: r.lengthMm! / 10,
      inPeriod: r.inPeriod && !r.isBirth,
    }));
  const whoCurves = {
    weight: buildWhoCurveSeries(
      "weight",
      childProfile.sex,
      weightCurvePoints,
      correctedAgeDays(childProfile, referenceDate),
    ),
    length: buildWhoCurveSeries(
      "length",
      childProfile.sex,
      lengthCurvePoints,
      correctedAgeDays(childProfile, referenceDate),
    ),
  };

  // E. Food -> Reaction / Stool / Rash 48-hour Correlation
  const foodCorrelations: FoodCorrelation[] = [];
  const newlyIntroducedFoodObjs = foods.filter(
    (f) => f.firstIntroducedAt && f.firstIntroducedAt >= addOffset(from, "P-2D") && f.firstIntroducedAt <= to,
  );
  if (newlyIntroducedFoodObjs.length > 0) {
    const candidateEvents: Array<{ at: string; summary: string }> = [
      ...mpasiReactions.map((r) => ({
        at: r.startedAt,
        summary: `${r.kind}${r.foods.length ? ` (${r.foods.slice(0, 2).join(", ")})` : ""}`,
      })),
      ...diaperFlagEvents
        .filter(
          (e) =>
            e.reason.includes("Watery") ||
            e.reason.includes("cair") ||
            e.reason.includes("rash") ||
            e.reason.includes("Ruam"),
        )
        .map((e) => ({ at: e.startedAt, summary: e.reason })),
    ];
    for (const f of newlyIntroducedFoodObjs) {
      const introTs = Date.parse(`${f.firstIntroducedAt!}T00:00:00.000Z`);
      for (const ev of candidateEvents) {
        const evTs = Date.parse(ev.at);
        const diffHrs = (evTs - introTs) / 3_600_000;
        if (diffHrs >= 0 && diffHrs <= 60) {
          if (
            !foodCorrelations.some(
              (c) => c.foodName === f.name && c.eventSummary === ev.summary,
            )
          ) {
            foodCorrelations.push({
              foodName: f.name,
              introducedAt: f.firstIntroducedAt!,
              eventAt: ev.at,
              eventSummary: ev.summary,
            });
          }
          break;
        }
      }
    }
  }

  // F. 24-Hour Rhythm Strip (latest up to 7 logged days)
  const rhythmMap = new Map<string, RhythmDay>();
  const ensureRhythm = (date: string): RhythmDay => {
    let day = rhythmMap.get(date);
    if (!day) {
      day = { date, sleepSpans: [], feedMarks: [], feverMarks: [], medMarks: [] };
      rhythmMap.set(date, day);
    }
    return day;
  };
  for (const entry of entries) {
    const startLocal = localDateAndMinute(entry.startedAt, timezone);
    if (entry.type === "sleep") {
      const d = parseJsonObject(entry.details);
      const cat: "night" | "nap" = d.category === "night" ? "night" : "nap";
      const mins = durationMinutes(entry);
      if (mins > 0) {
        const endTotal = startLocal.minuteOfDay + mins;
        if (endTotal <= 1440) {
          ensureRhythm(startLocal.date).sleepSpans.push({
            startMin: startLocal.minuteOfDay,
            endMin: endTotal,
            category: cat,
          });
        } else {
          ensureRhythm(startLocal.date).sleepSpans.push({
            startMin: startLocal.minuteOfDay,
            endMin: 1440,
            category: cat,
          });
          const nextDate = addOffset(startLocal.date, "P1D");
          if (nextDate <= to) {
            ensureRhythm(nextDate).sleepSpans.push({
              startMin: 0,
              endMin: Math.min(1440, endTotal - 1440),
              category: cat,
            });
          }
        }
      }
    } else if (entry.type === "bottle" || entry.type === "breastfeed" || entry.type === "mpasi") {
      ensureRhythm(startLocal.date).feedMarks.push({
        min: startLocal.minuteOfDay,
        kind: entry.type === "breastfeed" ? "bf" : entry.type,
      });
    } else if (entry.type === "symptom") {
      const d = parseJsonObject(entry.details);
      if (typeof d.temperatureC === "number" && d.temperatureC >= 37.5) {
        ensureRhythm(startLocal.date).feverMarks.push({
          min: startLocal.minuteOfDay,
          tempC: d.temperatureC,
        });
      }
    } else if (entry.type === "medicine") {
      const d = parseJsonObject(entry.details);
      ensureRhythm(startLocal.date).medMarks.push({
        min: startLocal.minuteOfDay,
        name: String(d.name ?? "Med"),
      });
    }
  }
  const rhythmDays = [...rhythmMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-7);

  // -------------------------------------------------------------------------
  // 7. CLINICAL INSIGHTS & DISCUSSION TOPICS ENGINE
  // -------------------------------------------------------------------------
  const insights: ClinicalInsight[] = [];
  const discussionTopics: string[] = [];

  // -- Cross-Domain Sick Days vs Baseline Insight
  if (
    sickVsBaseline &&
    ((sickVsBaseline.bottleDeltaPct !== null &&
      Math.abs(sickVsBaseline.bottleDeltaPct) >= 12) ||
      (sickVsBaseline.sleepDeltaMin !== null &&
        Math.abs(sickVsBaseline.sleepDeltaMin) >= 45))
  ) {
    const parts: string[] = [];
    if (
      sickVsBaseline.sickAvgBottleMl !== null &&
      sickVsBaseline.baselineAvgBottleMl !== null &&
      sickVsBaseline.bottleDeltaPct !== null
    ) {
      parts.push(
        t(
          language,
          `Botol ${sickVsBaseline.bottleDeltaPct > 0 ? "+" : ""}${sickVsBaseline.bottleDeltaPct}% (${sickVsBaseline.sickAvgBottleMl} vs ${sickVsBaseline.baselineAvgBottleMl} ml/hr)`,
          `Bottle ${sickVsBaseline.bottleDeltaPct > 0 ? "+" : ""}${sickVsBaseline.bottleDeltaPct}% (${sickVsBaseline.sickAvgBottleMl} vs ${sickVsBaseline.baselineAvgBottleMl} ml/d)`,
        ),
      );
    }
    if (
      sickVsBaseline.sickAvgSleepMin !== null &&
      sickVsBaseline.baselineAvgSleepMin !== null &&
      sickVsBaseline.sleepDeltaMin !== null
    ) {
      parts.push(
        t(
          language,
          `Tidur ${sickVsBaseline.sleepDeltaMin > 0 ? "+" : ""}${round1(sickVsBaseline.sleepDeltaMin / 60)} jam/hr`,
          `Sleep ${sickVsBaseline.sleepDeltaMin > 0 ? "+" : ""}${round1(sickVsBaseline.sleepDeltaMin / 60)}h/d`,
        ),
      );
    }
    if (sickVsBaseline.sickAvgWetDiapers !== null) {
      parts.push(
        t(
          language,
          `Popok basah ${sickVsBaseline.sickAvgWetDiapers}/hr`,
          `Wet diapers ${sickVsBaseline.sickAvgWetDiapers}/d`,
        ),
      );
    }
    insights.push({
      severity:
        sickVsBaseline.bottleDeltaPct !== null &&
        sickVsBaseline.bottleDeltaPct <= -20
          ? "attention"
          : "watch",
      category: t(language, "Dampak Hari Sakit", "Sick vs. Baseline"),
      title: t(
        language,
        `Perbandingan ${sickVsBaseline.sickDays} hari bergejala vs ${sickVsBaseline.baselineDays} hari normal`,
        `Impact across ${sickVsBaseline.sickDays} symptom day(s) vs ${sickVsBaseline.baselineDays} baseline day(s)`,
      ),
      detail: parts.join(" · "),
    });
  }

  // -- Antipyretic / Medication Response Insight
  if (sections.includes("medicine") && medicineResponses.length > 0) {
    const latestResp = medicineResponses.at(-1)!;
    const dropped = latestResp.deltaC <= -0.4;
    insights.push({
      severity: dropped ? "info" : "watch",
      category: t(language, "Respons Obat", "Med Response"),
      title: t(
        language,
        `Respons suhu setelah ${latestResp.medicineName}: ${latestResp.beforeC.toFixed(1)}°C -> ${latestResp.afterC.toFixed(1)}°C (${latestResp.deltaC > 0 ? "+" : ""}${latestResp.deltaC.toFixed(1)}°C dalam ${latestResp.elapsedHours}j)`,
        `Temp after ${latestResp.medicineName}: ${latestResp.beforeC.toFixed(1)}°C -> ${latestResp.afterC.toFixed(1)}°C (${latestResp.deltaC > 0 ? "+" : ""}${latestResp.deltaC.toFixed(1)}°C in ${latestResp.elapsedHours}h)`,
      ),
      detail: t(
        language,
        `Dihitung dari pengukuran suhu lanjutan 1–6 jam pasca pemberian dosis. Lihat kurva suhu untuk detail setiap dosis.`,
        `Measured from follow-up temperature reading 1–6h post-dose. See the temperature curve for dose timing.`,
      ),
    });
  }

  // -- WHO Percentile Channel Crossing Insight
  if (sections.includes("growth") && channelDrifts.length > 0) {
    const primary = channelDrifts[0]!;
    insights.push({
      severity: Math.abs(primary.deltaZ) >= 1.0 ? "attention" : "watch",
      category: t(language, "Pergeseran Kurva WHO", "WHO Curve Shift"),
      title: t(
        language,
        `Pergeseran ${primary.code} sebesar ${primary.deltaZ > 0 ? "+" : ""}${primary.deltaZ.toFixed(1)} SD (${primary.fromDate} -> ${primary.toDate})`,
        `${primary.code} shifted ${primary.deltaZ > 0 ? "+" : ""}${primary.deltaZ.toFixed(1)} SD (${primary.fromDate} -> ${primary.toDate})`,
      ),
      detail: t(
        language,
        `Z-score berubah dari ${primary.fromZ > 0 ? "+" : ""}${primary.fromZ.toFixed(1)} ke ${primary.toZ > 0 ? "+" : ""}${primary.toZ.toFixed(1)} SD. Disarankan meninjau lintasan kurva bersama dokter.`,
        `Z-score moved from ${primary.fromZ > 0 ? "+" : ""}${primary.fromZ.toFixed(1)} to ${primary.toZ > 0 ? "+" : ""}${primary.toZ.toFixed(1)} SD. Review growth channel crossing with the pediatrician.`,
      ),
    });
    discussionTopics.push(
      t(
        language,
        `Tinjau pergeseran kurva ${primary.label} (${primary.deltaZ > 0 ? "+" : ""}${primary.deltaZ.toFixed(1)} SD) pada pengukuran terakhir.`,
        `Review the ${primary.deltaZ > 0 ? "+" : ""}${primary.deltaZ.toFixed(1)} SD shift on ${primary.label} between recent measurements.`,
      ),
    );
  }

  // -- Food -> Reaction/Stool 48h Correlation Insight
  if (sections.includes("feeding") && foodCorrelations.length > 0 && mpasiReactions.length === 0) {
    const fc = foodCorrelations[0]!;
    insights.push({
      severity: "watch",
      category: t(language, "Korelasi Makanan", "Food Timing"),
      title: t(
        language,
        `${fc.eventSummary} tercatat dalam 48 jam setelah perkenalan ${fc.foodName}`,
        `${fc.eventSummary} logged within 48h of introducing ${fc.foodName}`,
      ),
      detail: t(
        language,
        `Dikenalkan pada ${fc.introducedAt}. Catatan timing ini dapat membantu dokter menilai apakah terkait atau kebetulan.`,
        `Introduced on ${fc.introducedAt}. Timing correlation noted for clinician review (may be coincidental).`,
      ),
    });
  }

  // -- Fever & Illness Insights
  if (sections.includes("medicine")) {
    if (peakTemperatureC !== null && peakTemperatureC >= 38.0) {
      const infantUnder3m = chronoAgeDays < 90;
      insights.push({
        severity: "attention",
        category: t(language, "Suhu & Gejala", "Fever & Symptoms"),
        title: infantUnder3m
          ? t(
              language,
              `Suhu >= 38.0°C tercatat pada bayi < 3 bulan (puncak ${peakTemperatureC.toFixed(1)}°C)`,
              `Temperature >= 38.0°C recorded in infant under 3 months (peak ${peakTemperatureC.toFixed(1)}°C)`,
            )
          : t(
              language,
              `Peningkatan suhu tercatat ${feverCount}x (puncak ${peakTemperatureC.toFixed(1)}°C)`,
              `Elevated temperature >= 38.0°C logged ${feverCount}x (peak ${peakTemperatureC.toFixed(1)}°C)`,
            ),
        detail: t(
          language,
          `Gejala tercatat pada ${symptomDaySet.size} hari${medicineGroups.length ? `, dengan ${illnessTimeline.filter((e) => e.type === "medicine").length} catatan obat.` : "."} Tinjau linimasa suhu & respons gejala bersama dokter.`,
          `Symptoms spanned ${symptomDaySet.size} day(s)${medicineGroups.length ? ` alongside ${illnessTimeline.filter((e) => e.type === "medicine").length} medication dose(s).` : "."} Review fever pattern and symptom response with the clinician.`,
        ),
      });
      discussionTopics.push(
        t(
          language,
          `Evaluasi episode suhu tinggi (puncak ${peakTemperatureC.toFixed(1)}°C, ${symptomDaySet.size} hari bergejala) serta tanda bahaya yang perlu dipantau di rumah.`,
          `Review the fever episode (peak ${peakTemperatureC.toFixed(1)}°C across ${symptomDaySet.size} day(s)) and warning signs to watch for at home.`,
        ),
      );
    } else if (lowGradeCount > 0 || symptomDaySet.size > 0) {
      const topSyms = Object.entries(symptomCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k, c]) => `${labelSymptom(k, language)} (${c}x)`)
        .join(", ");
      const hasSevere = illnessTimeline.some(
        (e) => e.severity === labelSeverity("severe", language),
      );
      insights.push({
        severity: hasSevere ? "attention" : "watch",
        category: t(language, "Gejala", "Symptoms"),
        title: t(
          language,
          `Gejala tercatat pada ${symptomDaySet.size} hari dalam periode ini`,
          `Symptoms recorded on ${symptomDaySet.size} day(s) in this period`,
        ),
        detail: topSyms
          ? t(
              language,
              `Gejala paling sering: ${topSyms}${peakTemperatureC !== null ? ` · Suhu tertinggi ${peakTemperatureC.toFixed(1)}°C` : ""}.`,
              `Most frequent: ${topSyms}${peakTemperatureC !== null ? ` · Peak temp ${peakTemperatureC.toFixed(1)}°C` : ""}.`,
            )
          : t(
              language,
              `Suhu tertinggi tercatat ${peakTemperatureC?.toFixed(1) ?? "-"}°C.`,
              `Highest recorded temperature: ${peakTemperatureC?.toFixed(1) ?? "-"}°C.`,
            ),
      });
      if (topSyms) {
        discussionTopics.push(
          t(
            language,
            `Diskusikan gejala yang tercatat (${topSyms}) dan apakah memerlukan pemeriksaan lanjut.`,
            `Discuss recorded symptoms (${topSyms}) and whether follow-up care is needed.`,
          ),
        );
      }
    }

    if (activePlans.length > 0) {
      discussionTopics.push(
        t(
          language,
          `Konfirmasi kelanjutan jadwal obat aktif (${activePlans.map((p) => p.name).join(", ")}).`,
          `Confirm continuation or completion of active medication plans (${activePlans.map((p) => p.name).join(", ")}).`,
        ),
      );
    }
  }

  // -- Hydration & Diaper Insights
  if (sections.includes("diaper") && diaperDaysCount > 0) {
    const wetThreshold = ageMonths(childProfile.dateOfBirth, referenceDate) < 12 ? 6 : 4;
    const redColorEvents = diaperFlagEvents.filter((e) =>
      e.reason.includes("Warna") || e.reason.includes("Unusual stool color"),
    );
    if (redColorEvents.length > 0) {
      insights.push({
        severity: "attention",
        category: t(language, "Popok & Eliminasi", "Diapers & Stool"),
        title: t(
          language,
          `Warna feses tidak biasa tercatat (${redColorEvents.length}x)`,
          `Unusual stool color logged (${redColorEvents.length}x)`,
        ),
        detail: t(
          language,
          `Tercatat: ${redColorEvents.map((e) => e.detail).slice(0, 3).join("; ")}. Disarankan untuk ditunjukkan ke dokter.`,
          `Recorded: ${redColorEvents.map((e) => e.detail).slice(0, 3).join("; ")}. Recommended to review directly with the clinician.`,
        ),
      });
      discussionTopics.push(
        t(
          language,
          `Tinjau catatan warna feses yang tidak biasa (${redColorEvents.map((e) => e.detail).slice(0, 2).join(", ")}).`,
          `Review unusual stool color entries (${redColorEvents.map((e) => e.detail).slice(0, 2).join(", ")}).`,
        ),
      );
    }
    if (avgWetPerDay < wetThreshold && diaperDaysCount >= 2) {
      insights.push({
        severity: "attention",
        category: t(language, "Hidrasi", "Hydration"),
        title: t(
          language,
          `Rata-rata popok basah ${avgWetPerDay}/hari (di bawah patokan umum ${wetThreshold}/hari)`,
          `Average wet diapers ${avgWetPerDay}/day (below typical ${wetThreshold}/day benchmark)`,
        ),
        detail: t(
          language,
          `Berdasarkan ${diaperDaysCount} hari yang dicatat. Pastikan semua penggantian popok tercatat dan diskusikan kecukupan cairan dengan dokter.`,
          `Across ${diaperDaysCount} logged day(s). Confirm all diaper changes were logged and review fluid intake with the pediatrician.`,
        ),
      });
      discussionTopics.push(
        t(
          language,
          `Evaluasi status hidrasi (rata-rata popok basah ${avgWetPerDay}/hari pada hari yang dicatat).`,
          `Check hydration adequacy (avg ${avgWetPerDay} wet diapers/day on logged days).`,
        ),
      );
    } else if (avgWetPerDay >= wetThreshold) {
      insights.push({
        severity: "positive",
        category: t(language, "Hidrasi", "Hydration"),
        title: t(
          language,
          `Output popok basah konsisten (${avgWetPerDay}/hari)`,
          `Consistent wet diaper output (${avgWetPerDay}/day)`,
        ),
        detail: t(
          language,
          `Rata-rata ${avgPupPerDay}x BAB/hari dari ${diaperDaysCount} hari catatan${rashCount > 0 ? ` · ${rashCount} catatan ruam popok.` : "."}`,
          `Average ${avgPupPerDay} dirty diaper(s)/day across ${diaperDaysCount} logged day(s)${rashCount > 0 ? ` · ${rashCount} diaper rash note(s).` : "."}`,
        ),
      });
    }
    const wateryCount = diaperConsistencies["cair"] ?? 0;
    const hardCount = diaperConsistencies["keras"] ?? 0;
    if (wateryCount >= 3 || hardCount >= 2 || rashCount >= 2) {
      const notes: string[] = [];
      if (wateryCount >= 3)
        notes.push(t(language, `feses cair ${wateryCount}x`, `watery stool ${wateryCount}x`));
      if (hardCount >= 2)
        notes.push(t(language, `feses keras ${hardCount}x`, `hard stool ${hardCount}x`));
      if (rashCount >= 2)
        notes.push(t(language, `ruam popok ${rashCount}x`, `diaper rash ${rashCount}x`));
      insights.push({
        severity: "watch",
        category: t(language, "Pola BAB & Kulit", "Stool & Skin"),
        title: t(
          language,
          `Perubahan konsistensi BAB / ruam: ${notes.join(", ")}`,
          `Stool consistency / rash noted: ${notes.join(", ")}`,
        ),
        detail: t(
          language,
          "Lihat tabel eliminasi untuk melihat pola harian dan kaitannya dengan makanan atau gejala.",
          "See the Diapers & Elimination section for daily timing and correlation with meals or illness.",
        ),
      });
    }
  }

  // -- Feeding & Allergy Insights
  if (sections.includes("feeding")) {
    if (mpasiReactions.length > 0) {
      insights.push({
        severity: "attention",
        category: t(language, "Reaksi Makanan", "Food Reactions"),
        title: t(
          language,
          `${mpasiReactions.length} catatan reaksi pasca-MPASI dalam periode ini`,
          `${mpasiReactions.length} post-meal reaction(s) logged in this period`,
        ),
        detail: mpasiReactions
          .slice(0, 3)
          .map(
            (r) =>
              `${r.kind}${r.foods.length ? ` (${r.foods.slice(0, 2).join(", ")})` : ""}`,
          )
          .join("; "),
      });
      discussionTopics.push(
        t(
          language,
          `Tinjau kemungkinan reaksi makanan pasca-MPASI (${mpasiReactions.map((r) => r.kind).slice(0, 2).join(", ")}) dan langkah uji ulang yang aman.`,
          `Review post-MPASI food reactions (${mpasiReactions.map((r) => r.kind).slice(0, 2).join(", ")}) and safe re-introduction plan.`,
        ),
      );
    }

    if (feedDaysCount > 0) {
      if (intakeTrendPct !== null && intakeTrendPct <= -15 && bottleEntries.length >= 4) {
        insights.push({
          severity: "watch",
          category: t(language, "Tren Asupan", "Intake Trend"),
          title: t(
            language,
            `Asupan botol harian turun ${Math.abs(intakeTrendPct)}% pada paruh kedua periode`,
            `Daily bottle intake dipped ${Math.abs(intakeTrendPct)}% in the second half of the period`,
          ),
          detail: t(
            language,
            `Rata-rata ${avgDailyBottleMl} ml/hari (${avgDailyFeeds}x menyusu/hari). Periksa apakah bertepatan dengan gejala, tumbuh gigi, atau peningkatan MPASI.`,
            `Average ${avgDailyBottleMl} ml/day (${avgDailyFeeds} feeds/day). Check whether this coincided with illness, teething, or increased solids.`,
          ),
        });
        discussionTopics.push(
          t(
            language,
            `Tanyakan penurunan asupan botol harian (${intakeTrendPct}%) pada paruh kedua periode.`,
            `Discuss the ${intakeTrendPct}% shift in daily bottle intake during the second half of the period.`,
          ),
        );
      } else if (
        milkTarget.targetMl !== null &&
        milkTarget.mode !== "frequency" &&
        bfEntries.length === 0 &&
        bottleEntries.length >= 3
      ) {
        const minRef = milkTarget.rangeMinMl ?? Math.round(milkTarget.targetMl * 0.8);
        const maxRef = milkTarget.rangeMaxMl ?? Math.round(milkTarget.targetMl * 1.2);
        if (avgDailyBottleMl < minRef) {
          insights.push({
            severity: "watch",
            category: t(language, "Asupan Susu", "Milk Intake"),
            title: t(
              language,
              `Rata-rata botol ${avgDailyBottleMl} ml/hari (estimasi referensi ~${milkTarget.targetMl} ml/hari)`,
              `Bottle average ${avgDailyBottleMl} ml/day (estimated reference ~${milkTarget.targetMl} ml/day)`,
            ),
            detail: t(
              language,
              `Rata-rata ${avgDailyFeeds}x minum/hari${leftoverPercent >= 15 ? ` dengan sisa botol ${leftoverPercent}%` : ""}. Referensi bersifat perkiraan umum.`,
              `Averaging ${avgDailyFeeds} feeds/day${leftoverPercent >= 15 ? ` with ${leftoverPercent}% bottle leftover` : ""}. Reference target is a general estimate.`,
            ),
          });
        } else if (avgDailyBottleMl <= maxRef) {
          insights.push({
            severity: "positive",
            category: t(language, "Asupan Susu", "Milk Intake"),
            title: t(
              language,
              `Asupan susu stabil di ${avgDailyBottleMl} ml/hari (${avgDailyFeeds}x/hari)`,
              `Steady milk intake at ${avgDailyBottleMl} ml/day (${avgDailyFeeds} feeds/day)`,
            ),
            detail: t(
              language,
              `Sejalan dengan perkiraan umum (~${milkTarget.targetMl} ml/hari)${medianIntervalMin ? ` · jeda median ${formatMinutesHm(medianIntervalMin, language)}` : ""}.`,
              `Within the general age/weight estimate (~${milkTarget.targetMl} ml/day)${medianIntervalMin ? ` · median interval ${formatMinutesHm(medianIntervalMin, language)}` : ""}.`,
            ),
          });
        }
      } else if (bfEntries.length > 0) {
        insights.push({
          severity: "positive",
          category: t(language, "Menyusui", "Feeding"),
          title: t(
            language,
            `Pola menyusu rutin: ${avgDailyFeeds} sesi/hari${avgDailyBottleMl > 0 ? ` (+ ${avgDailyBottleMl} ml botol/hari)` : ""}`,
            `Regular feeding rhythm: ${avgDailyFeeds} feeds/day${avgDailyBottleMl > 0 ? ` (+ ${avgDailyBottleMl} ml bottle/day)` : ""}`,
          ),
          detail: t(
            language,
            `Total ${bfEntries.length} sesi menyusui langsung (${formatMinutesHm(bfMinutes, language)})${medianIntervalMin ? ` · jeda median ${formatMinutesHm(medianIntervalMin, language)}` : ""}.`,
            `${bfEntries.length} direct breastfeeding session(s) (${formatMinutesHm(bfMinutes, language)} total)${medianIntervalMin ? ` · median gap ${formatMinutesHm(medianIntervalMin, language)}` : ""}.`,
          ),
        });
      }

      const declinedMpasi =
        (mpasiAcceptanceCounts["menolak"] ?? 0) +
        (mpasiAcceptanceCounts["sedikit"] ?? 0);
      if (mpasiEntries.length >= 3 && declinedMpasi / mpasiEntries.length >= 0.4) {
        insights.push({
          severity: "watch",
          category: t(language, "MPASI", "Solids"),
          title: t(
            language,
            `Porsi makan kecil/ditolak pada ${Math.round((declinedMpasi / mpasiEntries.length) * 100)}% sesi MPASI`,
            `Low intake or refusal on ${Math.round((declinedMpasi / mpasiEntries.length) * 100)}% of solid meals`,
          ),
          detail: t(
            language,
            `${declinedMpasi} dari ${mpasiEntries.length} kali makan tercatat "sedikit" atau "menolak". Diskusikan tekstur & jadwal makan.`,
            `${declinedMpasi} of ${mpasiEntries.length} meals logged as "little" or "refused". Consider reviewing texture and meal spacing.`,
          ),
        });
      }
    }
  }

  // -- Sleep Insights
  if (sections.includes("sleep") && sleepDaysCount > 0) {
    const band = parseSleepRangeHours(wakeWindow.typicalSleepHours);
    const avgHrs = avgDailySleepMin / 60;
    const totalQualityLogged =
      sleepQualityCounts.nyenyak +
      sleepQualityCounts.gelisah +
      sleepQualityCounts.sering_bangun;
    const restlessCount =
      sleepQualityCounts.gelisah + sleepQualityCounts.sering_bangun;

    if (band && avgHrs < band[0] - 1.0 && sleepDaysCount >= 2) {
      insights.push({
        severity: "watch",
        category: t(language, "Pola Tidur", "Sleep Pattern"),
        title: t(
          language,
          `Total tidur rata-rata ${formatHoursDecimal(avgDailySleepMin, language)}/24j (kisaran umum usia: ${wakeWindow.typicalSleepHours} jam)`,
          `Average sleep ${formatHoursDecimal(avgDailySleepMin, language)}/24h (typical for age: ${wakeWindow.typicalSleepHours} hrs)`,
        ),
        detail: t(
          language,
          `Tidur malam rata-rata ${formatHoursDecimal(avgNightMinPerDay, language)}, tidur siang ${avgNapsPerDay}x/hari (${formatHoursDecimal(avgNapMinPerDay, language)}).`,
          `Night avg ${formatHoursDecimal(avgNightMinPerDay, language)}, naps ${avgNapsPerDay}/day (${formatHoursDecimal(avgNapMinPerDay, language)}).`,
        ),
      });
    } else if (totalQualityLogged >= 3 && restlessCount / totalQualityLogged >= 0.45) {
      insights.push({
        severity: "watch",
        category: t(language, "Kualitas Tidur", "Sleep Quality"),
        title: t(
          language,
          `${Math.round((restlessCount / totalQualityLogged) * 100)}% sesi tidur tercatat gelisah / sering bangun`,
          `${Math.round((restlessCount / totalQualityLogged) * 100)}% of rated sleep sessions noted as restless / frequent waking`,
        ),
        detail: t(
          language,
          `Rata-rata total tidur ${formatHoursDecimal(avgDailySleepMin, language)}/24j · durasi terpanjang ${formatMinutesHm(longestSleepStretch, language)}.`,
          `Avg total sleep ${formatHoursDecimal(avgDailySleepMin, language)}/24h · longest stretch ${formatMinutesHm(longestSleepStretch, language)}.`,
        ),
      });
    } else {
      insights.push({
        severity: "positive",
        category: t(language, "Pola Tidur", "Sleep Pattern"),
        title: t(
          language,
          `Tidur rata-rata ${formatHoursDecimal(avgDailySleepMin, language)}/24j (kisaran usia ${wakeWindow.typicalSleepHours} jam)`,
          `Sleep averaging ${formatHoursDecimal(avgDailySleepMin, language)}/24h (age band ${wakeWindow.typicalSleepHours} hrs)`,
        ),
        detail: t(
          language,
          `Malam ${formatHoursDecimal(avgNightMinPerDay, language)} · Siang ${avgNapsPerDay}x/hari · Sesi terpanjang ${formatMinutesHm(longestSleepStretch, language)}.`,
          `Night ${formatHoursDecimal(avgNightMinPerDay, language)} · Naps ${avgNapsPerDay}/day · Longest stretch ${formatMinutesHm(longestSleepStretch, language)}.`,
        ),
      });
    }
  }

  // -- Growth Insights
  if (sections.includes("growth") && indicators.length > 0) {
    const outsideBand = indicators.filter((ind) => !ind.inReferenceBand);
    if (outsideBand.length > 0) {
      insights.push({
        severity: "attention",
        category: t(language, "Pertumbuhan WHO", "WHO Growth"),
        title: t(
          language,
          `Indikator di luar rentang referensi -2 hingga +2 SD: ${outsideBand.map((i) => `${i.code} (z ${i.zScore > 0 ? "+" : ""}${i.zScore})`).join(", ")}`,
          `Indicator outside -2 to +2 SD reference band: ${outsideBand.map((i) => `${i.code} (z ${i.zScore > 0 ? "+" : ""}${i.zScore})`).join(", ")}`,
        ),
        detail: t(
          language,
          `Disarankan meninjau kurva tren pertumbuhan menyeluruh dan pemeriksaan antropometri ulang bersama dokter.`,
          `Review the longitudinal growth curve and repeat clinical measurements during this visit.`,
        ),
      });
      discussionTopics.push(
        t(
          language,
          `Tinjau kurva pertumbuhan WHO untuk ${outsideBand.map((i) => i.label).join(", ")} pada pemeriksaan kali ini.`,
          `Review WHO growth trajectory for ${outsideBand.map((i) => i.label).join(", ")} at this visit.`,
        ),
      );
    } else {
      const wfa = indicators.find((i) => i.code === "WFA");
      const velocityText =
        weightVelocityGPerWeek !== null
          ? t(
              language,
              ` · laju BB ${weightVelocityGPerWeek >= 0 ? "+" : ""}${weightVelocityGPerWeek} g/minggu`,
              ` · weight velocity ${weightVelocityGPerWeek >= 0 ? "+" : ""}${weightVelocityGPerWeek} g/week`,
            )
          : "";
      insights.push({
        severity: "positive",
        category: t(language, "Pertumbuhan WHO", "WHO Growth"),
        title: t(
          language,
          `Semua indikator terukur dalam rentang referensi -2 hingga +2 SD`,
          `All measured WHO indicators within -2 to +2 SD reference band`,
        ),
        detail: t(
          language,
          `${wfa ? `BB terbaru ${wfa.valueText} (P${wfa.percentile}, z ${wfa.zScore >= 0 ? "+" : ""}${wfa.zScore})` : "Pengukuran tercatat"}${velocityText}.`,
          `${wfa ? `Latest weight ${wfa.valueText} (P${wfa.percentile}, z ${wfa.zScore >= 0 ? "+" : ""}${wfa.zScore})` : "Measurements on file"}${velocityText}.`,
        ),
      });
    }

    if (
      latestMeasurementDate &&
      calendarDaysBetween(latestMeasurementDate, referenceDate) > 30 &&
      chronoAgeDays < 365
    ) {
      const daysOld = calendarDaysBetween(latestMeasurementDate, referenceDate);
      insights.push({
        severity: "watch",
        category: t(language, "Pengukuran", "Anthropometry"),
        title: t(
          language,
          `Pengukuran terakhir berjarak ${daysOld} hari (${latestMeasurementDate})`,
          `Last measurement was ${daysOld} days ago (${latestMeasurementDate})`,
        ),
        detail: t(
          language,
          "Disarankan menimbang berat, panjang badan, dan lingkar kepala saat kunjungan dokter ini.",
          "Consider updating weight, length, and head circumference during today's checkup.",
        ),
      });
    }
  }

  // -- Vaccines Insights
  if (sections.includes("vaccines") && allVaccines.length > 0) {
    if (vaccineCounts.late > 0) {
      const lateNames = actionableVaccines
        .filter((v) => v.status === "late")
        .slice(0, 3)
        .map((v) => v.label)
        .join(", ");
      insights.push({
        severity: "attention",
        category: t(language, "Imunisasi", "Immunizations"),
        title: t(
          language,
          `${vaccineCounts.late} imunisasi melewati jadwal (catch-up): ${lateNames}`,
          `${vaccineCounts.late} overdue vaccine(s) for catch-up: ${lateNames}`,
        ),
        detail: t(
          language,
          "Konfirmasi jadwal kejar imunisasi yang dapat diberikan pada kunjungan ini.",
          "Confirm catch-up eligibility and whether any can be administered today.",
        ),
      });
      discussionTopics.push(
        t(
          language,
          `Jadwalkan / berikan imunisasi kejar: ${lateNames}.`,
          `Discuss catch-up administration for overdue vaccine(s): ${lateNames}.`,
        ),
      );
    } else if (vaccineCounts.due + vaccineCounts.dueSoon > 0) {
      const dueNames = actionableVaccines
        .slice(0, 3)
        .map((v) => v.label)
        .join(", ");
      insights.push({
        severity: "watch",
        category: t(language, "Imunisasi", "Immunizations"),
        title: t(
          language,
          `${vaccineCounts.due + vaccineCounts.dueSoon} imunisasi jatuh tempo / segera: ${dueNames}`,
          `${vaccineCounts.due + vaccineCounts.dueSoon} vaccine(s) due now or soon: ${dueNames}`,
        ),
        detail: t(
          language,
          `Total ${vaccineCounts.done} dosis sudah tercatat selesai.`,
          `${vaccineCounts.done} dose(s) already recorded as completed.`,
        ),
      });
      discussionTopics.push(
        t(
          language,
          `Konfirmasi pemberian imunisasi yang sedang jatuh tempo: ${dueNames}.`,
          `Confirm administration of currently due vaccine(s): ${dueNames}.`,
        ),
      );
    } else if (vaccineCounts.done > 0) {
      insights.push({
        severity: "positive",
        category: t(language, "Imunisasi", "Immunizations"),
        title: t(
          language,
          `Imunisasi sesuai jadwal (${vaccineCounts.done} dosis tercatat selesai)`,
          `Immunizations up to date (${vaccineCounts.done} completed doses)`,
        ),
        detail:
          upcomingNext60d.length > 0
            ? t(
                language,
                `Jadwal berikutnya: ${upcomingNext60d[0]!.label} (${upcomingNext60d[0]!.dueDate}).`,
                `Next scheduled: ${upcomingNext60d[0]!.label} (${upcomingNext60d[0]!.dueDate}).`,
              )
            : t(
                language,
                "Tidak ada dosis yang terlewat pada jadwal saat ini.",
                "No overdue doses on the active immunization schedule.",
              ),
      });
    }
  }

  // Sort insights by priority: attention -> watch -> positive -> info
  const severityRank: Record<InsightSeverity, number> = {
    attention: 0,
    watch: 1,
    positive: 2,
    info: 3,
  };
  insights.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  // Fallback general discussion topic if none triggered
  if (discussionTopics.length === 0) {
    discussionTopics.push(
      t(
        language,
        "Tinjau kurva pertumbuhan, kecukupan asupan harian, dan tahapan perkembangan sesuai usia.",
        "Review overall growth trajectory, daily feeding/sleep routines, and age-appropriate milestones.",
      ),
    );
  }
  if (childProfile.allergiesNote?.trim() || avoidedFoods.length > 0) {
    const allergyText = [
      childProfile.allergiesNote?.trim() ?? "",
      avoidedFoods.length > 0 ? avoidedFoods.join(", ") : "",
    ]
      .filter(Boolean)
      .join("; ");
    discussionTopics.push(
      t(
        language,
        `Konfirmasi catatan alergi / pantangan makanan: ${allergyText}.`,
        `Verify allergy / avoided food plan: ${allergyText}.`,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // 8. EXECUTIVE KPI CARDS (up to 4 cards on Page 1)
  // -------------------------------------------------------------------------
  const kpis: KpiCard[] = [];

  if (sections.includes("feeding")) {
    const feedStatus: KpiStatus =
      mpasiReactions.length > 0
        ? "attention"
        : intakeTrendPct !== null && intakeTrendPct <= -15
          ? "watch"
          : feedDaysCount > 0
            ? "positive"
            : "neutral";
    const primaryVal =
      avgDailyBottleMl > 0
        ? `${avgDailyBottleMl} ml/d`
        : feedDaysCount > 0
          ? `${avgDailyFeeds} ${t(language, "x/hari", "feeds/d")}`
          : "—";
    const subParts: string[] = [];
    if (avgDailyBottleMl > 0)
      subParts.push(`${avgDailyFeeds} ${t(language, "sesi/hr", "feeds/d")}`);
    if (bfEntries.length > 0)
      subParts.push(`${t(language, "ASI", "BF")} ${bfEntries.length}x`);
    if (mpasiEntries.length > 0)
      subParts.push(`MPASI ${mpasiEntries.length}x`);
    if (subParts.length === 0) {
      subParts.push(
        feedDaysCount === 0
          ? t(language, "Belum ada catatan", "No logs in period")
          : t(language, `${feedDaysCount} hari tercatat`, `${feedDaysCount} logged days`),
      );
    }
    kpis.push({
      id: "feeding",
      label: t(language, "ASUPAN HARIAN", "DAILY FEEDING"),
      value: primaryVal,
      subtext: subParts.slice(0, 2).join(" · "),
      status: feedStatus,
    });
  }

  if (sections.includes("sleep")) {
    const band = parseSleepRangeHours(wakeWindow.typicalSleepHours);
    const avgHrs = avgDailySleepMin / 60;
    const sleepStatus: KpiStatus =
      sleepDaysCount === 0
        ? "neutral"
        : band && avgHrs < band[0] - 1.0
          ? "watch"
          : "positive";
    kpis.push({
      id: "sleep",
      label: t(language, "TIDUR / 24 JAM", "SLEEP / 24H"),
      value:
        sleepDaysCount > 0
          ? formatHoursDecimal(avgDailySleepMin, language)
          : "—",
      subtext:
        sleepDaysCount > 0
          ? t(
              language,
              `Siang ${avgNapsPerDay}x · Usia ${wakeWindow.typicalSleepHours}j`,
              `${avgNapsPerDay} naps/d · Ref ${wakeWindow.typicalSleepHours}h`,
            )
          : t(language, "Belum ada catatan", "No logs in period"),
      status: sleepStatus,
    });
  }

  if (sections.includes("diaper")) {
    const wetThreshold = ageMonths(childProfile.dateOfBirth, referenceDate) < 12 ? 6 : 4;
    const hasRedColor = diaperFlagEvents.some(
      (e) => e.reason.includes("Warna") || e.reason.includes("Unusual stool color"),
    );
    const diaperStatus: KpiStatus =
      diaperDaysCount === 0
        ? "neutral"
        : hasRedColor || (avgWetPerDay < wetThreshold && diaperDaysCount >= 2)
          ? "attention"
          : rashCount >= 2
            ? "watch"
            : "positive";
    kpis.push({
      id: "diaper",
      label: t(language, "POPOK / HIDRASI", "DIAPERS / HYDRATION"),
      value:
        diaperDaysCount > 0
          ? `${avgWetPerDay} ${t(language, "basah/hr", "wet/d")}`
          : "—",
      subtext:
        diaperDaysCount > 0
          ? `${avgPupPerDay} ${t(language, "BAB/hr", "dirty/d")}${rashCount > 0 ? ` · ${rashCount} ${t(language, "ruam", "rash")}` : ""}`
          : t(language, "Belum ada catatan", "No logs in period"),
      status: diaperStatus,
    });
  }

  if (sections.includes("growth")) {
    const wfa = indicators.find((i) => i.code === "WFA");
    const anyOut = indicators.some((i) => !i.inReferenceBand);
    const growthStatus: KpiStatus =
      latestWeightPoint === null
        ? "neutral"
        : anyOut
          ? "attention"
          : "positive";
    kpis.push({
      id: "growth",
      label: t(language, "BERAT TERKINI", "LATEST WEIGHT"),
      value:
        latestWeightPoint?.weightG !== null &&
        latestWeightPoint?.weightG !== undefined
          ? `${(latestWeightPoint.weightG / 1000).toFixed(2)} kg`
          : "—",
      subtext: wfa
        ? `WHO P${wfa.percentile} (z ${wfa.zScore >= 0 ? "+" : ""}${wfa.zScore})${weightVelocityGPerWeek !== null ? ` · ${weightVelocityGPerWeek >= 0 ? "+" : ""}${weightVelocityGPerWeek}g/w` : ""}`
        : latestMeasurementDate
          ? `${latestMeasurementDate}`
          : t(language, "Berat lahir", "Birth baseline"),
      status: growthStatus,
    });
  }

  // If fever/illness occurred and there's room (or replace a neutral card), show Illness KPI!
  if (
    sections.includes("medicine") &&
    (peakTemperatureC !== null || illnessEntries.length > 0 || activePlans.length > 0)
  ) {
    const medCard: KpiCard = {
      id: "medicine",
      label: t(language, "SUHU & OBAT", "FEVER & MEDS"),
      value:
        peakTemperatureC !== null
          ? `${peakTemperatureC.toFixed(1)}°C`
          : `${illnessTimeline.filter((e) => e.type === "medicine").length} ${t(language, "dosis", "doses")}`,
      subtext: t(
        language,
        `${symptomDaySet.size} hr gejala · ${illnessTimeline.filter((e) => e.type === "medicine").length} dosis obat`,
        `${symptomDaySet.size} symptom d · ${illnessTimeline.filter((e) => e.type === "medicine").length} med doses`,
      ),
      status:
        peakTemperatureC !== null && peakTemperatureC >= 38.0
          ? "attention"
          : "watch",
    };
    if (resolvedVisitType === "sick" && (peakTemperatureC !== null || illnessEntries.length > 0)) {
      // On Sick Visits, put Fever & Meds first in the 4-card KPI strip!
      kpis.unshift(medCard);
    } else if (kpis.length < 4) {
      kpis.push(medCard);
    } else if (peakTemperatureC !== null && peakTemperatureC >= 38.0) {
      const neutralIdx = kpis.findIndex((c) => c.status === "neutral");
      if (neutralIdx >= 0) kpis[neutralIdx] = medCard;
    }
  }

  return {
    language,
    visitType,
    resolvedVisitType,
    timezone,
    from,
    to,
    periodDays,
    loggedDays,
    coveragePercent,
    preparedAt,
    preparedBy,
    familyName,
    parentNote: note?.trim() || null,
    sections,
    child: {
      name: childProfile.name,
      nickname: childProfile.nickname,
      sex: childProfile.sex,
      sexLabel:
        childProfile.sex === "male"
          ? t(language, "Laki-laki", "Boy")
          : t(language, "Perempuan", "Girl"),
      dateOfBirth: childProfile.dateOfBirth,
      ageDays: chronoAgeDays,
      ageLabel: formatAgeCompact(childProfile.dateOfBirth, referenceDate, language),
      isPremature,
      gestationalAgeLabel,
      correctedAgeLabel,
      birthWeightG: childProfile.birthWeightG,
      birthLengthMm: childProfile.birthLengthMm,
      birthHeadCircMm: childProfile.birthHeadCircMm,
      feedingMode: childProfile.feedingMode,
      feedingModeLabel,
      allergiesNote: childProfile.allergiesNote?.trim() || null,
      avoidedFoods,
      suspectedFoods,
    },
    kpis: kpis.slice(0, 4),
    insights: insights.slice(0, 8),
    discussionTopics: discussionTopics.slice(0, 5),
    sickVsBaseline,
    foodCorrelations: foodCorrelations.slice(0, 4),
    rhythmDays,
    feeding: {
      hasData: feedingEntries.length > 0 || newFoodsInPeriod.length > 0,
      feedDaysCount,
      totalFeeds,
      avgDailyFeeds,
      bottleSessions: bottleEntries.length,
      bottleConsumedMl,
      bottleOfferedMl,
      leftoverPercent,
      avgDailyBottleMl,
      asipMl,
      formulaMl,
      mixedMl,
      bfSessions: bfEntries.length,
      bfMinutes,
      bfLeftMinutes: Math.round(bfLeftSec / 60),
      bfRightMinutes: Math.round(bfRightSec / 60),
      pumpingSessions: pumpingEntries.length,
      pumpingMl,
      mpasiMeals: mpasiEntries.length,
      mpasiAcceptanceCounts,
      mpasiTextures: [...mpasiTextureSet],
      mpasiReactions,
      newFoodsInPeriod,
      medianIntervalMin,
      avgIntervalMin,
      longestStretchMin,
      intakeTrendPct,
      milkTargetMl: milkTarget.targetMl,
      milkRangeMinMl: milkTarget.rangeMinMl,
      milkRangeMaxMl: milkTarget.rangeMaxMl,
      milkTargetMode: milkTarget.mode,
      daily: dailyFeeding,
      notableNotes: feedingNotableNotes.slice(-8),
    },
    sleep: {
      hasData: sleepEntries.length > 0,
      sleepDaysCount,
      totalSessions: sleepEntries.length,
      totalMinutes: totalSleepMinutes,
      avgDailyMinutes: avgDailySleepMin,
      avgNightMinutesPerDay: avgNightMinPerDay,
      avgNapMinutesPerDay: avgNapMinPerDay,
      avgNapsPerDay,
      avgSessionMinutes: avgSleepSessionMin,
      longestStretchMinutes: longestSleepStretch,
      typicalSleepHours: wakeWindow.typicalSleepHours,
      typicalNapsPerDay: wakeWindow.typicalNapsPerDay,
      qualityCounts: sleepQualityCounts,
      sleepTrendPct,
      daily: dailySleep,
      notableNotes: sleepNotableNotes.slice(-6),
    },
    diaper: {
      hasData: diaperEntries.length > 0,
      diaperDaysCount,
      total: diaperEntries.length,
      wetTotal,
      pupTotal,
      mixedTotal,
      dryTotal,
      avgWetPerDay,
      avgPupPerDay,
      rashCount,
      colors: diaperColors,
      consistencies: diaperConsistencies,
      flagEvents: diaperFlagEvents.slice(0, 12),
      daily: dailyDiaper,
    },
    medicine: {
      hasData: illnessEntries.length > 0 || activePlans.length > 0,
      feverCount,
      lowGradeCount,
      peakTemperatureC,
      peakTemperatureAt,
      symptomDays: symptomDaySet.size,
      symptomCounts,
      totalMedicineDoses: illnessTimeline.filter((e) => e.type === "medicine").length,
      medicineGroups,
      activePlans,
      temperatureReadings,
      medicineDoseMarkers,
      medicineResponses,
      timeline: illnessTimeline,
    },
    growth: {
      hasData: sortedMeasurements.length > 0 || childProfile.birthWeightG > 0,
      inPeriodCount: inPeriodMeasurements.length,
      latestDate: latestMeasurementDate,
      latestWeightG: latestWeightPoint?.weightG ?? null,
      latestLengthMm: latestLengthPoint?.lengthMm ?? null,
      latestHeadCircMm: latestHeadPoint?.headCircMm ?? null,
      weightVelocityGPerWeek,
      weightDeltaFromPriorG,
      weightDeltaDays,
      lengthDeltaFromPriorMm,
      headDeltaFromPriorMm,
      indicators,
      channelDrifts,
      whoCurves,
      trajectory,
      recentMilestones: milestoneSummaries.slice(0, 8),
    },
    vaccines: {
      hasData: allVaccines.length > 0,
      counts: vaccineCounts,
      actionable: actionableVaccines,
      recentlyGiven: recentlyGivenVaccines.slice(0, 8),
      upcomingNext60d: upcomingNext60d.slice(0, 6),
    },
  };
}
