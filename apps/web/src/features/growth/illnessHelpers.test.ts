import { describe, expect, it } from "vitest";
import type { Entry } from "../timeline/journalHelpers";
import type { TimelineVaccineItem } from "./VaccineTimeline";
import {
  buildAgeAwareSafetyNotices,
  buildDoctorSummaryText,
  buildFeverChartData,
  classifyTemperature,
  computeFeverSummary,
  computeHydrationSummary,
  extractMedicineDoses,
  extractTempReadings,
  findRecentVaccines,
  groupActiveMedicines,
} from "./illnessHelpers";

const NOW_ISO = "2026-04-10T12:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);
const H = 3600_000;

function makeEntry(overrides: Partial<Entry> & { type: Entry["type"] }): Entry {
  return {
    id: overrides.id ?? "entry-1",
    childId: overrides.childId ?? "child-1",
    type: overrides.type,
    status: overrides.status ?? "completed",
    startedAt: overrides.startedAt ?? NOW_ISO,
    endedAt: overrides.endedAt ?? NOW_ISO,
    durationSec: overrides.durationSec ?? null,
    amountMl: overrides.amountMl ?? null,
    note: overrides.note ?? null,
    details: overrides.details ?? {},
    version: overrides.version ?? 1,
    createdBy: overrides.createdBy ?? "user-1",
    updatedBy: overrides.updatedBy ?? "user-1",
    createdByDisplayName: overrides.createdByDisplayName ?? "Mom",
  };
}

describe("illnessHelpers", () => {
  it("classifies temperatures into normal, elevated, and fever", () => {
    expect(classifyTemperature(36.8)).toBe("normal");
    expect(classifyTemperature(37.4)).toBe("normal");
    expect(classifyTemperature(37.5)).toBe("elevated");
    expect(classifyTemperature(37.9)).toBe("elevated");
    expect(classifyTemperature(38.0)).toBe("fever");
    expect(classifyTemperature(39.4)).toBe("fever");
  });

  it("extracts temperatures from both symptom and medicine entries", () => {
    const entries: Entry[] = [
      makeEntry({
        id: "s1",
        type: "symptom",
        startedAt: new Date(NOW_MS - 3 * H).toISOString(),
        details: {
          temperatureC: 38.9,
          measurementSite: "armpit",
          symptoms: ["fever", "cough"],
        },
      }),
      makeEntry({
        id: "m1",
        type: "medicine",
        startedAt: new Date(NOW_MS - 1 * H).toISOString(),
        details: {
          name: "Paracetamol",
          dose: 2.5,
          unit: "ml",
          temperatureC: 37.6,
          symptoms: ["fussy"],
        },
      }),
    ];

    const readings = extractTempReadings(entries);
    expect(readings).toHaveLength(2);
    expect(readings[0]?.id).toBe("m1");
    expect(readings[0]?.temperatureC).toBe(37.6);
    expect(readings[1]?.id).toBe("s1");
    expect(readings[1]?.measurementSite).toBe("armpit");

    const summary = computeFeverSummary(entries, NOW_MS);
    expect(summary.latestReading?.temperatureC).toBe(37.6);
    expect(summary.deltaC).toBe(-1.3);
    expect(summary.deltaHours).toBe(2);
    expect(summary.status).toBe("elevated");
    expect(summary.feverEpisodeActive).toBe(true);
    expect(summary.peakTempC).toBe(38.9);
    expect(summary.activeSymptoms).toEqual(["fussy", "fever", "cough"]);
  });

  it("computes fever-free duration once fever subsides for > 24h", () => {
    const entries: Entry[] = [
      makeEntry({
        id: "s-old",
        type: "symptom",
        startedAt: new Date(NOW_MS - 30 * H).toISOString(),
        details: { temperatureC: 38.7, symptoms: ["fever"] },
      }),
      makeEntry({
        id: "s-now",
        type: "symptom",
        startedAt: new Date(NOW_MS - 2 * H).toISOString(),
        details: { temperatureC: 36.9, symptoms: [] },
      }),
    ];

    const summary = computeFeverSummary(entries, NOW_MS);
    expect(summary.feverEpisodeActive).toBe(false);
    expect(summary.feverFreeHours).toBe(30);
    expect(summary.status).toBe("normal");
  });

  it("groups medicines, flags high 24h count, locks too-early doses, and respects dismissed schedules", () => {
    const entries: Entry[] = [
      makeEntry({
        id: "m-4",
        type: "medicine",
        startedAt: new Date(NOW_MS - 1 * H).toISOString(),
        createdByDisplayName: "Dad",
        details: {
          name: "Paracetamol",
          dose: 2.5,
          unit: "ml",
          nextDoseInHours: 4,
        },
      }),
      makeEntry({
        id: "m-3",
        type: "medicine",
        startedAt: new Date(NOW_MS - 6 * H).toISOString(),
        details: { name: "paracetamol ", dose: 2.5, unit: "ml" },
      }),
      makeEntry({
        id: "m-2",
        type: "medicine",
        startedAt: new Date(NOW_MS - 12 * H).toISOString(),
        details: { name: "Paracetamol", dose: 2.5, unit: "ml" },
      }),
      makeEntry({
        id: "m-1",
        type: "medicine",
        startedAt: new Date(NOW_MS - 18 * H).toISOString(),
        details: { name: "Paracetamol", dose: 2.5, unit: "ml" },
      }),
      makeEntry({
        id: "m-due",
        type: "medicine",
        startedAt: new Date(NOW_MS - 9 * H).toISOString(),
        createdByDisplayName: "Mom",
        details: {
          name: "Amoxicillin",
          dose: 5,
          unit: "ml",
          nextDoseInHours: 8,
        },
      }),
    ];

    const groups = groupActiveMedicines(entries, NOW_MS);
    expect(groups).toHaveLength(2);
    // Overdue Amoxicillin sorted first
    expect(groups[0]?.displayName).toBe("Amoxicillin");
    expect(groups[0]?.isOverdue).toBe(true);
    expect(groups[0]?.isTooEarly).toBe(false);

    // Paracetamol has 4 doses in 24h and is still 3h early
    expect(groups[1]?.displayName).toBe("Paracetamol");
    expect(groups[1]?.dosesLast24h).toBe(4);
    expect(groups[1]?.high24hCaution).toBe(true);
    expect(groups[1]?.isTooEarly).toBe(true);
    expect(groups[1]?.latestDose.createdByDisplayName).toBe("Dad");

    // Dismissing Amoxicillin clears its countdown
    const dismissedGroups = groupActiveMedicines(
      entries,
      NOW_MS,
      new Set(["m-due"]),
    );
    const amox = dismissedGroups.find((g) => g.displayName === "Amoxicillin");
    expect(amox?.dismissed).toBe(true);
    expect(amox?.nextDoseAtMs).toBeNull();
    expect(amox?.isOverdue).toBe(false);
  });

  it("computes hydration and wet-diaper baseline warnings", () => {
    const entries: Entry[] = [
      // Prior 2 days: 6 wet diapers/day baseline
      ...Array.from({ length: 6 }, (_, i) =>
        makeEntry({
          id: `d-p1-${i}`,
          type: "diaper",
          startedAt: new Date(NOW_MS - (30 + i) * H).toISOString(),
          details: { kind: "wet" },
        }),
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        makeEntry({
          id: `d-p2-${i}`,
          type: "diaper",
          startedAt: new Date(NOW_MS - (54 + i) * H).toISOString(),
          details: { kind: "mixed" },
        }),
      ),
      // Last 24h: only 2 wet diapers + 300 ml bottle
      makeEntry({
        id: "d-now-1",
        type: "diaper",
        startedAt: new Date(NOW_MS - 3 * H).toISOString(),
        details: { kind: "wet" },
      }),
      makeEntry({
        id: "d-now-2",
        type: "diaper",
        startedAt: new Date(NOW_MS - 10 * H).toISOString(),
        details: { kind: "mixed" },
      }),
      makeEntry({
        id: "b-1",
        type: "bottle",
        startedAt: new Date(NOW_MS - 4 * H).toISOString(),
        amountMl: 300,
        details: { milkType: "asip" },
      }),
    ];

    const hydration = computeHydrationSummary(entries, NOW_MS, 600);
    expect(hydration.wetDiapers24h).toBe(2);
    expect(hydration.poopDiapers24h).toBe(1);
    expect(hydration.baselineDailyWetDiapers).toBe(6);
    expect(hydration.lowWetDiaperWarning).toBe(true);
    expect(hydration.intakeMl24h).toBe(300);
    expect(hydration.intakePercentOfTarget).toBe(50);
  });

  it("detects post-vaccine fever windows (72h general and 5-14d MMR)", () => {
    const baseVaccine = {
      definitionId: "def",
      customName: null,
      category: "core" as const,
      dueDate: "2026-04-01",
      windowEndDate: "2026-04-30",
      givenPlace: null,
      batchNumber: null,
      note: null,
      statusOverride: null,
      followOptional: false,
      isCustom: false,
      version: 1,
      status: "done" as const,
      notesId: null,
      notesEn: null,
      comboHintId: null,
      comboHintEn: null,
    };
    const vaccines: TimelineVaccineItem[] = [
      {
        ...baseVaccine,
        id: "v1",
        vaccineCode: "DTP",
        doseLabelId: "DTP 1",
        doseLabelEn: "DTP 1",
        givenDate: "2026-04-09",
      },
      {
        ...baseVaccine,
        id: "v2",
        vaccineCode: "MR",
        doseLabelId: "MR / Campak",
        doseLabelEn: "MR / Measles",
        givenDate: "2026-04-01",
      },
      {
        ...baseVaccine,
        id: "v3",
        vaccineCode: "BCG",
        doseLabelId: "BCG",
        doseLabelEn: "BCG",
        givenDate: "2026-03-20",
      },
    ];

    const matches = findRecentVaccines(vaccines, "2026-04-10", "en");
    expect(matches).toHaveLength(2);
    expect(matches[0]?.id).toBe("v1");
    expect(matches[0]?.windowKind).toBe("recent_72h");
    expect(matches[1]?.id).toBe("v2");
    expect(matches[1]?.windowKind).toBe("mmr_window");
  });

  it("interpolates medicine-only marker position on the fever chart", () => {
    const entries: Entry[] = [
      makeEntry({
        id: "s1",
        type: "symptom",
        startedAt: new Date(NOW_MS - 4 * H).toISOString(),
        details: { temperatureC: 39.0, symptoms: ["fever"] },
      }),
      makeEntry({
        id: "m1",
        type: "medicine",
        startedAt: new Date(NOW_MS - 2 * H).toISOString(),
        details: { name: "Paracetamol", dose: 2.5, unit: "ml" },
      }),
      makeEntry({
        id: "s2",
        type: "symptom",
        startedAt: new Date(NOW_MS - 0 * H).toISOString(),
        details: { temperatureC: 37.4, symptoms: [] },
      }),
    ];

    const points = buildFeverChartData(entries, "24h", NOW_MS);
    expect(points).toHaveLength(3);
    expect(points[1]?.kind).toBe("medicine");
    expect(points[1]?.temperatureC).toBeNull();
    expect(points[1]?.medicineMarkerTemp).toBe(38.2);
  });

  it("flags urgent newborn fever guidance and generates a structured doctor summary", () => {
    const entries: Entry[] = [
      makeEntry({
        id: "s1",
        type: "symptom",
        startedAt: new Date(NOW_MS - 2 * H).toISOString(),
        details: { temperatureC: 38.4, symptoms: ["fever", "fussy"] },
      }),
      makeEntry({
        id: "m1",
        type: "medicine",
        startedAt: new Date(NOW_MS - 1 * H).toISOString(),
        createdByDisplayName: "Mom",
        details: { name: "Paracetamol", dose: 1.5, unit: "ml" },
      }),
    ];
    const feverSummary = computeFeverSummary(entries, NOW_MS);
    const hydration = computeHydrationSummary(entries, NOW_MS, 600);
    const notices = buildAgeAwareSafetyNotices({
      ageDays: 45,
      feverSummary,
      hydration,
    });
    expect(notices[0]?.id).toBe("infant-under-3m");
    expect(notices[0]?.level).toBe("urgent");

    const text = buildDoctorSummaryText({
      childName: "Kala",
      ageLabel: "1 mo 15d",
      weightG: 4800,
      weightMeasuredAt: "2026-04-05",
      weightIsStale: false,
      feverSummary,
      hydration,
      recentVaccines: [],
      recentMedicines: extractMedicineDoses(entries),
      symptomLabels: (key) => key,
      formatDateTime: (iso) => iso.slice(0, 16),
      reportUrl: "https://app.example/health/report",
      language: "en",
    });
    expect(text).toContain("Kala");
    expect(text).toContain("4.80 kg");
    expect(text).toContain("38.4°C");
    expect(text).toContain("Paracetamol 1.5 ml");
    expect(text).toContain("https://app.example/health/report");
  });
});
