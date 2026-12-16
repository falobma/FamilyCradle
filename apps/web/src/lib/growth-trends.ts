type Measurement = {
  id: string;
  measuredAt: string;
  createdAt: string;
  weightG: number | null;
  lengthMm: number | null;
  headCircMm?: number | null;
  hasPhoto?: boolean;
};

export type GrowthPoint = {
  id: string;
  date: string;
  time: number;
  value: number;
  photoId?: string;
};

export type WeightForLengthPoint = {
  id: string;
  date: string;
  time: number;
  lengthCm: number;
  weightKg: number;
  ageDays: number;
  photoId?: string;
};

export type GrowthTarget = {
  id: string;
  version: number;
  targetDate: string;
  weightMinG: number | null;
  weightMaxG: number | null;
  lengthMinMm: number | null;
  lengthMaxMm: number | null;
};

export type TargetRange = {
  id: string;
  date: string;
  time: number;
  min: number;
  max: number;
};

export function growthChartData(
  points: GrowthPoint[],
  targets: TargetRange[],
  reference: Array<{ time: number; values: readonly [number, number, number] }>,
) {
  const photosByTime = new Map<number, string[]>();
  for (const point of points) {
    if (point.photoId) {
      const photos = photosByTime.get(point.time) ?? [];
      photos.push(point.photoId);
      photosByTime.set(point.time, photos);
    }
  }
  const rows: Array<{
    time: number;
    value: number | null;
    pMinus2: number | null;
    p50: number | null;
    pPlus2: number | null;
    photoIds: string[];
  }> = points.map((point) => ({
    time: point.time,
    value: point.value,
    pMinus2: null,
    p50: null,
    pPlus2: null,
    photoIds: photosByTime.get(point.time) ?? [],
  }));

  for (const row of reference) {
    const existing = rows.find((point) => point.time === row.time);
    if (existing) {
      existing.pMinus2 = row.values[0];
      existing.p50 = row.values[1];
      existing.pPlus2 = row.values[2];
    } else
      rows.push({
        time: row.time,
        value: null,
        pMinus2: row.values[0],
        p50: row.values[1],
        pPlus2: row.values[2],
        photoIds: [],
      });
  }
  for (const target of targets) {
    if (!rows.some((row) => row.time === target.time)) {
      rows.push({
        time: target.time,
        value: null,
        pMinus2: null,
        p50: null,
        pPlus2: null,
        photoIds: [],
      });
    }
  }
  return rows.sort((a, b) => a.time - b.time);
}

export function withNormalBand<
  T extends { pMinus2: number | null; pPlus2: number | null },
>(rows: T[]): Array<T & { normalBand: [number, number] | null }> {
  return rows.map((row) => ({
    ...row,
    normalBand:
      row.pMinus2 !== null && row.pPlus2 !== null
        ? ([row.pMinus2, row.pPlus2] as [number, number])
        : null,
  }));
}

export function growthYDomain(
  rows: Array<{
    value: number | null;
    pMinus2: number | null;
    p50: number | null;
    pPlus2: number | null;
  }>,
  unit: "kg" | "cm" | "kg/m²",
): [number, number] {
  const nums: number[] = [];
  for (const row of rows) {
    for (const candidate of [row.value, row.pMinus2, row.p50, row.pPlus2]) {
      if (typeof candidate === "number" && Number.isFinite(candidate)) {
        nums.push(candidate);
      }
    }
  }
  if (nums.length === 0) {
    return [0, unit === "kg" ? 10 : unit === "kg/m²" ? 22 : 80];
  }
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const pad = Math.max(
    (max - min) * 0.12,
    unit === "kg" ? 0.5 : unit === "kg/m²" ? 1 : 2,
  );
  const lower =
    unit === "kg"
      ? Math.max(0, Math.floor((min - pad) * 2) / 2)
      : unit === "kg/m²"
        ? Math.max(0, Math.floor(min - pad))
        : Math.max(0, Math.floor((min - pad) / 2) * 2);
  const upper =
    unit === "kg"
      ? Math.ceil((max + pad) * 2) / 2
      : unit === "kg/m²"
        ? Math.ceil(max + pad)
        : Math.ceil((max + pad) / 2) * 2;
  return [
    lower,
    upper > lower ? upper : lower + (unit === "kg" ? 1 : unit === "kg/m²" ? 2 : 5),
  ];
}

export function measurementAge(birthDate: string, time: number) {
  const date = new Date(time).toISOString().slice(0, 10);
  if (date < birthDate) return null;
  const months = ageMonths(birthDate, date);
  const monthDate = addOffset(birthDate, `P${months}M`);
  const days =
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${monthDate}T00:00:00Z`)) /
    86_400_000;
  return { months, days };
}

export function targetRanges(
  targets: GrowthTarget[],
  metric: "weight" | "length",
): TargetRange[] {
  return targets.flatMap((target) => {
    const min = metric === "weight" ? target.weightMinG : target.lengthMinMm;
    const max = metric === "weight" ? target.weightMaxG : target.lengthMaxMm;
    if (min === null || max === null) return [];
    const divisor = metric === "weight" ? 1000 : 10;
    return [
      {
        id: target.id,
        date: target.targetDate,
        time: Date.parse(`${target.targetDate}T00:00:00Z`),
        min: min / divisor,
        max: max / divisor,
      },
    ];
  });
}

const CHART_FUTURE_CONTEXT_DAYS = 60;
const CHART_FUTURE_CONTEXT_MS = CHART_FUTURE_CONTEXT_DAYS * 86_400_000;

export function growthChartDomain(points: GrowthPoint[]): {
  minTime: number;
  maxTime: number;
} | null {
  const recordedPoints = points.filter((point) => point.id !== "birth");
  if (recordedPoints.length === 0) return null;
  const pointTimes = recordedPoints.map((point) => point.time);
  const minTime = Math.min(...pointTimes);
  const maxTime = Math.max(...pointTimes);
  return {
    minTime,
    maxTime: maxTime + CHART_FUTURE_CONTEXT_MS,
  };
}

export function compareTarget(target: TargetRange, points: GrowthPoint[]) {
  const measurement = points.findLast((point) => point.date === target.date);
  if (!measurement) return null;
  if (measurement.value < target.min)
    return {
      status: "below" as const,
      difference: target.min - measurement.value,
      measurement,
    };
  if (measurement.value > target.max)
    return {
      status: "above" as const,
      difference: measurement.value - target.max,
      measurement,
    };
  return { status: "within" as const, difference: 0, measurement };
}

export function growthSeries(
  birthDate: string,
  birth: {
    weightG: number;
    lengthMm: number | null;
    headCircMm?: number | null;
  },
  measurements: Measurement[],
): {
  weight: GrowthPoint[];
  length: GrowthPoint[];
  head: GrowthPoint[];
  bmi: GrowthPoint[];
  weightForLength: WeightForLengthPoint[];
} {
  const birthTime = Date.parse(`${birthDate}T00:00:00Z`);
  const rows = [
    {
      id: "birth",
      measuredAt: birthDate,
      createdAt: "",
      weightG: birth.weightG,
      lengthMm: birth.lengthMm,
      headCircMm: birth.headCircMm ?? null,
    },
    ...measurements,
  ].sort(
    (a, b) =>
      a.measuredAt.localeCompare(b.measuredAt) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
  const series = (
    field: "weightG" | "lengthMm" | "headCircMm",
    divisor: number,
  ) =>
    rows.flatMap((row) => {
      const value = row[field];
      return value === null || value === undefined
        ? []
        : [
            {
              id: row.id,
              date: row.measuredAt,
              time: Date.parse(`${row.measuredAt}T00:00:00Z`),
              value: value / divisor,
              ...("hasPhoto" in row && row.hasPhoto ? { photoId: row.id } : {}),
            },
          ];
    });
  const bmi: GrowthPoint[] = rows.flatMap((row) => {
    if (
      row.weightG === null ||
      row.lengthMm === null ||
      row.weightG <= 0 ||
      row.lengthMm <= 0
    ) {
      return [];
    }
    const weightKg = row.weightG / 1000;
    const heightM = row.lengthMm / 1000;
    const value = Math.round((weightKg / (heightM * heightM)) * 100) / 100;
    return [
      {
        id: row.id,
        date: row.measuredAt,
        time: Date.parse(`${row.measuredAt}T00:00:00Z`),
        value,
        ...("hasPhoto" in row && row.hasPhoto ? { photoId: row.id } : {}),
      },
    ];
  });
  const weightForLength: WeightForLengthPoint[] = rows.flatMap((row) => {
    if (
      row.weightG === null ||
      row.lengthMm === null ||
      row.weightG <= 0 ||
      row.lengthMm <= 0
    ) {
      return [];
    }
    const time = Date.parse(`${row.measuredAt}T00:00:00Z`);
    return [
      {
        id: row.id,
        date: row.measuredAt,
        time,
        lengthCm: row.lengthMm / 10,
        weightKg: row.weightG / 1000,
        ageDays: Math.max(0, (time - birthTime) / 86_400_000),
        ...("hasPhoto" in row && row.hasPhoto ? { photoId: row.id } : {}),
      },
    ];
  });
  return {
    weight: series("weightG", 1000),
    length: series("lengthMm", 10),
    head: series("headCircMm", 10),
    bmi,
    weightForLength,
  };
}

export function wflChartData(
  points: WeightForLengthPoint[],
  reference: Array<{
    lengthCm: number;
    values: readonly [number, number, number];
  }>,
) {
  const rows: Array<{
    lengthCm: number;
    value: number | null;
    date: string | null;
    time: number | null;
    pMinus2: number | null;
    p50: number | null;
    pPlus2: number | null;
  }> = points.map((point) => ({
    lengthCm: point.lengthCm,
    value: point.weightKg,
    date: point.date,
    time: point.time,
    pMinus2: null,
    p50: null,
    pPlus2: null,
  }));

  for (const ref of reference) {
    const existing = rows.find(
      (row) => Math.abs(row.lengthCm - ref.lengthCm) < 0.05,
    );
    if (existing) {
      existing.pMinus2 = ref.values[0];
      existing.p50 = ref.values[1];
      existing.pPlus2 = ref.values[2];
    } else {
      rows.push({
        lengthCm: ref.lengthCm,
        value: null,
        date: null,
        time: null,
        pMinus2: ref.values[0],
        p50: ref.values[1],
        pPlus2: ref.values[2],
      });
    }
  }
  return rows.sort((a, b) => a.lengthCm - b.lengthCm);
}

export type ReferencePoint = {
  time: number;
  values: readonly [number, number, number];
  lms?: { l: number; m: number; s: number } | null;
  sd?: number | null;
};

export function percentileFromZ(z: number): number {
  if (!Number.isFinite(z)) return 50;
  if (z === 0) return 50;
  const x = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * x);
  const tail =
    (Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return Math.min(99.9, Math.max(0.1, (z < 0 ? tail : 1 - tail) * 100));
}

export function zScoreAtPoint(
  value: number,
  time: number,
  reference: ReferencePoint[],
): number | null {
  if (!Number.isFinite(value) || value <= 0 || reference.length === 0) {
    return null;
  }
  const sorted = [...reference].sort((a, b) => a.time - b.time);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  if (
    time < first.time - 30 * 86_400_000 ||
    time > last.time + 30 * 86_400_000
  ) {
    return null;
  }
  let low = first;
  let high = last;
  for (let i = 0; i < sorted.length; i += 1) {
    const row = sorted[i]!;
    if (row.time <= time) low = row;
    if (row.time >= time) {
      high = row;
      break;
    }
  }
  const span = high.time - low.time;
  const weight =
    span > 0 ? Math.min(1, Math.max(0, (time - low.time) / span)) : 0;

  if (low.lms && high.lms) {
    const l = low.lms.l + (high.lms.l - low.lms.l) * weight;
    const m = low.lms.m + (high.lms.m - low.lms.m) * weight;
    const s = low.lms.s + (high.lms.s - low.lms.s) * weight;
    if (m <= 0 || s <= 0) return null;
    const z =
      l === 0
        ? Math.log(value / m) / s
        : Math.expm1(l * Math.log(value / m)) / (l * s);
    return Number.isFinite(z) ? z : null;
  }
  if (low.sd && low.sd > 0) {
    const median = low.values[1] + (high.values[1] - low.values[1]) * weight;
    const sd = high.sd ? low.sd + (high.sd - low.sd) * weight : low.sd;
    const z = (value - median) / sd;
    return Number.isFinite(z) ? z : null;
  }
  return null;
}

export type GrowthPointAnalysis = {
  id: string;
  date: string;
  time: number;
  value: number;
  zScore: number | null;
  percentile: number | null;
  daysSincePrev: number | null;
  deltaFromPrev: number | null;
  velocityPerDay: number | null;
  velocityPerMonth: number | null;
  percentileShift: number | null;
};

const DAYS_PER_MONTH = 30.4375;

export function analyzeGrowthSeries(
  points: GrowthPoint[],
  reference: ReferencePoint[],
): GrowthPointAnalysis[] {
  const ordered = [...points].sort((a, b) => a.time - b.time);
  const analyzed: GrowthPointAnalysis[] = [];
  for (let i = 0; i < ordered.length; i += 1) {
    const point = ordered[i]!;
    const prev = i > 0 ? analyzed[i - 1]! : null;
    const zScore = zScoreAtPoint(point.value, point.time, reference);
    const percentile = zScore !== null ? percentileFromZ(zScore) : null;
    const daysSincePrev =
      prev !== null ? Math.round((point.time - prev.time) / 86_400_000) : null;
    const deltaFromPrev = prev !== null ? point.value - prev.value : null;
    const velocityPerDay =
      deltaFromPrev !== null && daysSincePrev !== null && daysSincePrev > 0
        ? deltaFromPrev / daysSincePrev
        : null;
    const velocityPerMonth =
      velocityPerDay !== null ? velocityPerDay * DAYS_PER_MONTH : null;
    const percentileShift =
      percentile !== null && prev?.percentile != null
        ? percentile - prev.percentile
        : null;
    analyzed.push({
      id: point.id,
      date: point.date,
      time: point.time,
      value: point.value,
      zScore,
      percentile,
      daysSincePrev,
      deltaFromPrev,
      velocityPerDay,
      velocityPerMonth,
      percentileShift,
    });
  }
  return analyzed;
}
import { addOffset, ageMonths } from "@familycradle/shared";
