import { describe, expect, it } from "vitest";
import {
  analyzeGrowthSeries,
  compareTarget,
  growthChartData,
  growthChartDomain,
  growthSeries,
  growthYDomain,
  measurementAge,
  percentileFromZ,
  targetRanges,
  withNormalBand,
  zScoreAtPoint,
} from "./growth-trends";
import {
  indonesianReference,
  weightForLengthReference,
} from "./indonesian-growth-reference";

describe("growthSeries", () => {
  it("starts at the first user measurement and extends 60 days after the latest", () => {
    const domain = growthChartDomain([
      {
        id: "birth",
        date: "2026-01-01",
        time: Date.UTC(2026, 0, 1),
        value: 49,
      },
      {
        id: "first",
        date: "2026-08-11",
        time: Date.UTC(2026, 7, 11),
        value: 68,
      },
      {
        id: "latest",
        date: "2026-10-11",
        time: Date.UTC(2026, 9, 11),
        value: 72,
      },
    ]);
    expect(domain).not.toBeNull();
    expect(domain!.minTime).toBe(Date.UTC(2026, 7, 11));
    expect(domain!.maxTime).toBe(Date.UTC(2026, 9, 11) + 60 * 86_400_000);
  });

  it("calculates chronological age at each date, including month ends and leap days", () => {
    const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
    expect(measurementAge("2024-01-31", time("2024-01-31"))).toEqual({
      months: 0,
      days: 0,
    });
    expect(measurementAge("2024-01-31", time("2024-02-29"))).toEqual({
      months: 1,
      days: 0,
    });
    expect(measurementAge("2024-01-31", time("2024-03-30"))).toEqual({
      months: 1,
      days: 30,
    });
    expect(measurementAge("2024-02-29", time("2025-02-28"))).toEqual({
      months: 12,
      days: 0,
    });
    expect(measurementAge("2024-02-29", time("2024-02-28"))).toBeNull();
  });

  it("orders observations by date and creation time, including birth", () => {
    const result = growthSeries(
      "2026-01-01",
      { weightG: 3000, lengthMm: 490 },
      [
        {
          id: "c",
          measuredAt: "2026-02-01",
          createdAt: "2",
          weightG: 4100,
          lengthMm: null,
        },
        {
          id: "a",
          measuredAt: "2026-01-01",
          createdAt: "1",
          weightG: 3100,
          lengthMm: 500,
        },
        {
          id: "b",
          measuredAt: "2026-02-01",
          createdAt: "1",
          weightG: 4000,
          lengthMm: 550,
        },
      ],
    );
    expect(result.weight.map(({ id, value }) => [id, value])).toEqual([
      ["birth", 3],
      ["a", 3.1],
      ["b", 4],
      ["c", 4.1],
    ]);
    expect(result.length.map(({ id, value }) => [id, value])).toEqual([
      ["birth", 49],
      ["a", 50],
      ["b", 55],
    ]);
    expect(result.weight[0]?.time).toBe(Date.UTC(2026, 0, 1));
  });

  describe("Indonesian reference points", () => {
    it("keeps the P50 reference at shared dates without inventing intermediate values", () => {
      const points = [
        { id: "birth", date: "2026-01-01", time: 0, value: 3 },
        {
          id: "same-day",
          date: "2026-01-01",
          time: 0,
          value: 3.1,
          photoId: "same-day",
        },
        {
          id: "later",
          date: "2026-02-01",
          time: 1,
          value: 4,
          photoId: "later",
        },
      ];
      const reference = [
        { time: 0, values: [2, 3.4, 4] as const },
        { time: 2, values: [5, 6, 7] as const },
      ];
      const targets = [
        { id: "shared", date: "2026-01-01", time: 0, min: 2, max: 4 },
        { id: "separate", date: "2026-02-02", time: 1.5, min: 3, max: 5 },
      ];
      expect(growthChartData(points, targets, reference)).toEqual([
        {
          time: 0,
          value: 3,
          pMinus2: 2,
          p50: 3.4,
          pPlus2: 4,
          photoIds: ["same-day"],
        },
        {
          time: 0,
          value: 3.1,
          pMinus2: null,
          p50: null,
          pPlus2: null,
          photoIds: ["same-day"],
        },
        {
          time: 1,
          value: 4,
          pMinus2: null,
          p50: null,
          pPlus2: null,
          photoIds: ["later"],
        },
        {
          time: 1.5,
          value: null,
          pMinus2: null,
          p50: null,
          pPlus2: null,
          photoIds: [],
        },
        { time: 2, value: null, pMinus2: 5, p50: 6, pPlus2: 7, photoIds: [] },
      ]);
    });

    it("uses the child's sex and the requested metric without inventing intermediate ages", () => {
      const boys = indonesianReference("male", "2024-02-29", "weight");
      const girls = indonesianReference("female", "2024-02-29", "height");
      expect(boys[0]?.values).toEqual([2.5, 3.3, 4.4]);
      expect(girls[1]?.values).toEqual([46.6, 50.3, 54.1]);
      expect(boys[0]?.time).toBe(Date.UTC(2024, 1, 29));
      expect(boys[1]!.time - boys[0]!.time).toBe(7 * 86_400_000);
      expect(boys.at(-1)!.ageYears).toBeCloseTo(5, 3);
    });
  });

  describe("clinician targets", () => {
    const targets = [
      {
        id: "target",
        version: 1,
        targetDate: "2026-02-01",
        weightMinG: 4000,
        weightMaxG: 5000,
        lengthMinMm: null,
        lengthMaxMm: null,
      },
    ];
    const points = [
      { id: "earlier", date: "2026-01-31", time: 0, value: 4.5 },
      { id: "first", date: "2026-02-01", time: 1, value: 4.5 },
      { id: "latest", date: "2026-02-01", time: 1, value: 3.8 },
    ];

    it("uses the last measurement on the target date and reports distance to the nearest bound", () => {
      const [range] = targetRanges(targets, "weight");
      expect(range).toBeDefined();
      expect(compareTarget(range!, points)).toMatchObject({
        status: "below",
        difference: expect.closeTo(0.2),
        measurement: { id: "latest" },
      });
      expect(
        compareTarget(range!, [{ ...points[2]!, value: 5.2 }]),
      ).toMatchObject({ status: "above", difference: expect.closeTo(0.2) });
      expect(
        compareTarget(range!, [{ ...points[2]!, value: 4 }]),
      ).toMatchObject({ status: "within", difference: 0 });
      expect(compareTarget(range!, [points[0]!])).toBeNull();
      expect(targetRanges(targets, "length")).toEqual([]);
    });
  });

  it("does not invent missing length or weight observations", () => {
    const result = growthSeries(
      "2026-01-01",
      { weightG: 3200, lengthMm: null },
      [
        {
          id: "x",
          measuredAt: "2026-01-02",
          createdAt: "1",
          weightG: null,
          lengthMm: 510,
        },
      ],
    );
    expect(result.weight.map((point) => point.id)).toEqual(["birth"]);
    expect(result.length.map((point) => point.id)).toEqual(["x"]);
  });

  it("zooms Y-axis domain cleanly around visible values and builds normalBand tuples", () => {
    const rows = withNormalBand([
      { time: 1, value: 65, pMinus2: 61, p50: 66, pPlus2: 71 },
      { time: 2, value: 67, pMinus2: null, p50: null, pPlus2: null },
    ]);
    expect(rows[0]?.normalBand).toEqual([61, 71]);
    expect(rows[1]?.normalBand).toBeNull();

    const cmDomain = growthYDomain(rows, "cm");
    expect(cmDomain[0]).toBeGreaterThan(50);
    expect(cmDomain[0]).toBeLessThan(61);
    expect(cmDomain[1]).toBeGreaterThan(71);

    const kgDomain = growthYDomain(
      [{ value: 3.2, pMinus2: 2.5, p50: 3.3, pPlus2: 4.4 }],
      "kg",
    );
    expect(kgDomain[0]).toBeGreaterThanOrEqual(0);
    expect(kgDomain[0]).toBeLessThan(2.5);
    expect(kgDomain[1]).toBeGreaterThan(4.4);

    expect(growthYDomain([], "kg")).toEqual([0, 10]);
    expect(growthYDomain([], "cm")).toEqual([0, 80]);
  });

  it("builds head circumference series in cm and loads WHO HCFA reference points", () => {
    const result = growthSeries(
      "2026-01-01",
      { weightG: 3200, lengthMm: 500, headCircMm: 345 },
      [
        {
          id: "h1",
          measuredAt: "2026-02-01",
          createdAt: "1",
          weightG: 4100,
          lengthMm: 540,
          headCircMm: 372,
        },
        {
          id: "h2",
          measuredAt: "2026-03-01",
          createdAt: "1",
          weightG: 4900,
          lengthMm: 580,
          headCircMm: null,
        },
      ],
    );
    expect(result.head.map(({ id, value }) => [id, value])).toEqual([
      ["birth", 34.5],
      ["h1", 37.2],
    ]);

    const boysRef = indonesianReference("male", "2026-01-01", "head");
    const girlsRef = indonesianReference("female", "2026-01-01", "head");
    expect(boysRef.length).toBeGreaterThan(60);
    expect(girlsRef.length).toBeGreaterThan(60);
    expect(boysRef[0]?.values).toEqual([31.9, 34.5, 37]);
    expect(girlsRef[0]?.values).toEqual([31.5, 33.9, 36.2]);
  });

  it("computes interpolated z-scores, percentiles, and growth velocity", () => {
    expect(Math.round(percentileFromZ(0))).toBe(50);
    expect(Math.round(percentileFromZ(1.96))).toBe(98);
    expect(Math.round(percentileFromZ(-1.96))).toBe(2);

    const ref = indonesianReference("female", "2026-01-01", "weight");
    const points = [
      {
        id: "birth",
        date: "2026-01-01",
        time: Date.UTC(2026, 0, 1),
        value: 3.2322,
      },
      {
        id: "m1",
        date: "2026-01-31",
        time: Date.UTC(2026, 0, 31),
        value: 4.1322,
      },
    ];
    const z0 = zScoreAtPoint(3.2322, Date.UTC(2026, 0, 1), ref);
    expect(z0).not.toBeNull();
    expect(Math.abs(z0!)).toBeLessThan(0.02);

    const analyzed = analyzeGrowthSeries(points, ref);
    expect(analyzed).toHaveLength(2);
    expect(Math.round(analyzed[0]!.percentile!)).toBe(50);
    expect(analyzed[1]!.daysSincePrev).toBe(30);
    expect(Math.round(analyzed[1]!.velocityPerDay! * 1000)).toBe(30);
    expect(analyzed[1]!.percentileShift).not.toBeNull();
  });

  it("computes BMI and Weight-for-Length series and loads WHO WFL/WFH & BFA references", () => {
    const result = growthSeries(
      "2026-01-01",
      { weightG: 3200, lengthMm: 500, headCircMm: 345 },
      [
        {
          id: "m1",
          measuredAt: "2026-02-01",
          createdAt: "1",
          weightG: 4500,
          lengthMm: 550,
        },
        {
          id: "m2",
          measuredAt: "2026-03-01",
          createdAt: "1",
          weightG: 5000,
          lengthMm: null,
        },
      ],
    );
    expect(result.bmi.map(({ id, value }) => [id, value])).toEqual([
      ["birth", 12.8],
      ["m1", 14.88],
    ]);
    expect(result.weightForLength).toHaveLength(2);
    expect(result.weightForLength[0]?.lengthCm).toBe(50);
    expect(result.weightForLength[0]?.weightKg).toBe(3.2);

    const wflBoys = weightForLengthReference("male", "recumbent_length");
    const wfhGirls = weightForLengthReference("female", "standing_height");
    const bfaBoys = indonesianReference("male", "2026-01-01", "bmi");
    expect(wflBoys).toHaveLength(131);
    expect(wfhGirls).toHaveLength(111);
    expect(bfaBoys.length).toBeGreaterThan(60);
    expect(wflBoys[0]?.lengthCm).toBe(45);
    expect(wfhGirls[0]?.lengthCm).toBe(65);
    expect(bfaBoys[0]?.values).toEqual([11.1, 13.4, 16.3]);
  });
});
