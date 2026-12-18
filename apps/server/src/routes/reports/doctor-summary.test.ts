import { describe, expect, it } from "vitest";
import { buildDoctorSummaryData } from "./doctor-summary-analytics.js";
import type { DoctorSummaryInput } from "./doctor-summary-analytics.js";
import { renderDoctorSummaryPdf, safePdfText } from "./doctor-summary-pdf.js";

function makeBaseInput(
  overrides: Partial<DoctorSummaryInput> = {},
): DoctorSummaryInput {
  const baseChild: DoctorSummaryInput["childProfile"] = {
    id: "019ac600-0000-7000-8000-000000000101",
    familyId: "019ac600-0000-7000-8000-000000000100",
    name: "Maya Putri",
    nickname: "Maya",
    sex: "female",
    dateOfBirth: "2026-06-10",
    timeOfBirth: "08:30",
    gestationalAgeWeeks: 39,
    gestationalAgeDays: 2,
    birthWeightG: 3150,
    birthLengthMm: 495,
    birthHeadCircMm: 340,
    feedingMode: "mixed",
    milkTargetMode: "auto",
    milkTargetManualMl: null,
    allergiesNote: "Mild cow milk sensitivity suspected",
    avatar: "initials",
    color: "sage",
    sortOrder: 0,
    createdBy: "u1",
    createdAt: "2026-06-10T01:00:00.000Z",
    updatedAt: "2026-12-16T01:00:00.000Z",
    updatedBy: "u1",
    version: 1,
    rev: 1,
    deletedAt: null,
    purgeAfter: null,
  };

  return {
    childProfile: baseChild,
    familyName: "Keluarga Maya",
    timezone: "Asia/Jakarta",
    from: "2026-12-10",
    to: "2026-12-16",
    language: "en",
    note: "Had a 2-day fever starting Dec 14; eating slightly less since then.",
    sections: ["feeding", "sleep", "diaper", "medicine", "growth", "vaccines"],
    preparedAt: "2026-12-16T10:00:00.000Z",
    preparedBy: "Bunda",
    entries: [],
    allGrowthMeasurements: [],
    allVaccines: [],
    foods: [],
    medicinePlans: [],
    recentMilestones: [],
    ...overrides,
  };
}

function makeLog(
  id: string,
  type: DoctorSummaryInput["entries"][number]["type"],
  startedAt: string,
  details: Record<string, unknown>,
  extra: Partial<DoctorSummaryInput["entries"][number]> = {},
): DoctorSummaryInput["entries"][number] {
  return {
    id,
    familyId: "019ac600-0000-7000-8000-000000000100",
    childId: "019ac600-0000-7000-8000-000000000101",
    type,
    status: "completed",
    startedAt,
    endedAt: extra.endedAt ?? startedAt,
    durationSec: extra.durationSec ?? null,
    amountMl: extra.amountMl ?? null,
    details: JSON.stringify(details),
    note: extra.note ?? null,
    batchId: null,
    source: "manual",
    createdBy: "u1",
    updatedBy: "u1",
    createdAt: startedAt,
    updatedAt: startedAt,
    version: 1,
    rev: 1,
    deletedAt: null,
  };
}

describe("doctor summary analytics & PDF renderer", () => {
  it("computes WHO growth z-scores, clinical insights, and discussion topics without diagnostic language", () => {
    const entries = [
      // Bottle feeds across 6 days showing an intake dip in the second half
      makeLog("b1", "bottle", "2026-12-11T01:00:00.000Z", { milkType: "asip" }, { amountMl: 180 }),
      makeLog("b2", "bottle", "2026-12-11T05:00:00.000Z", { milkType: "formula" }, { amountMl: 180 }),
      makeLog("b3", "bottle", "2026-12-12T01:00:00.000Z", { milkType: "asip" }, { amountMl: 180 }),
      makeLog("b4", "bottle", "2026-12-12T05:00:00.000Z", { milkType: "formula" }, { amountMl: 180 }),
      makeLog("b5", "bottle", "2026-12-14T01:00:00.000Z", { milkType: "asip", leftoverMl: 40 }, { amountMl: 140 }),
      makeLog("b6", "bottle", "2026-12-15T01:00:00.000Z", { milkType: "asip", leftoverMl: 40 }, { amountMl: 140 }),
      // Sleep
      makeLog("s1", "sleep", "2026-12-11T13:00:00.000Z", { category: "night", quality: "nyenyak" }, { durationSec: 9 * 3600 }),
      makeLog("s2", "sleep", "2026-12-12T03:00:00.000Z", { category: "nap", quality: "nyenyak" }, { durationSec: 2 * 3600 }),
      makeLog("s3", "sleep", "2026-12-14T13:00:00.000Z", { category: "night", quality: "sering_bangun" }, { durationSec: 7 * 3600 }),
      // Diaper with low wet count + red-flag pale stool
      makeLog("d1", "diaper", "2026-12-11T02:00:00.000Z", { kind: "wet" }),
      makeLog("d2", "diaper", "2026-12-12T02:00:00.000Z", { kind: "mixed", color: "pucat_putih", consistency: "cair", rash: true }),
      // Fever + medicine
      makeLog("sym1", "symptom", "2026-12-14T08:00:00.000Z", { temperatureC: 38.7, measurementSite: "ear", symptoms: ["fever", "cough"], severity: "moderate" }, { note: "Warm forehead before nap" }),
      makeLog("med1", "medicine", "2026-12-14T08:30:00.000Z", { name: "Tempra Drops", dose: 0.8, unit: "ml", route: "oral", temperatureC: 38.7, reason: "Fever" }),
      makeLog("sym2", "symptom", "2026-12-15T03:00:00.000Z", { temperatureC: 37.6, measurementSite: "ear", symptoms: ["cough"], severity: "mild" }),
    ];

    const growth: DoctorSummaryInput["allGrowthMeasurements"] = [
      {
        id: "g1",
        familyId: "019ac600-0000-7000-8000-000000000100",
        childId: "019ac600-0000-7000-8000-000000000101",
        measuredAt: "2026-11-16",
        weightG: 6900,
        lengthMm: 645,
        headCircMm: 418,
        place: "clinic_doctor",
        note: "5m checkup",
        createdBy: "u1",
        updatedBy: "u1",
        version: 1,
        rev: 1,
        createdAt: "2026-11-16T02:00:00.000Z",
        updatedAt: "2026-11-16T02:00:00.000Z",
        deletedAt: null,
      },
      {
        id: "g2",
        familyId: "019ac600-0000-7000-8000-000000000100",
        childId: "019ac600-0000-7000-8000-000000000101",
        measuredAt: "2026-12-16",
        weightG: 7450,
        lengthMm: 662,
        headCircMm: 426,
        place: "clinic_doctor",
        note: null,
        createdBy: "u1",
        updatedBy: "u1",
        version: 1,
        rev: 1,
        createdAt: "2026-12-16T02:00:00.000Z",
        updatedAt: "2026-12-16T02:00:00.000Z",
        deletedAt: null,
      },
    ];

    const vaccines: DoctorSummaryInput["allVaccines"] = [
      {
        id: "v1",
        familyId: "019ac600-0000-7000-8000-000000000100",
        childId: "019ac600-0000-7000-8000-000000000101",
        definitionId: null,
        vaccineCode: "PCV-2",
        customName: null,
        doseLabelId: "PCV dosis 2",
        doseLabelEn: "PCV dose 2",
        category: "core",
        dueDate: "2026-10-10",
        windowEndDate: "2026-11-10",
        givenDate: null,
        givenPlace: null,
        batchNumber: null,
        note: null,
        statusOverride: null,
        isCustom: false,
        followOptional: false,
        createdBy: "u1",
        updatedBy: "u1",
        version: 1,
        rev: 1,
        createdAt: "2026-06-10T00:00:00.000Z",
        updatedAt: "2026-06-10T00:00:00.000Z",
        deletedAt: null,
      },
      {
        id: "v2",
        familyId: "019ac600-0000-7000-8000-000000000100",
        childId: "019ac600-0000-7000-8000-000000000101",
        definitionId: null,
        vaccineCode: "DTP-3",
        customName: null,
        doseLabelId: "DTP-Hib-HepB 3",
        doseLabelEn: "DTP-Hib-HepB 3",
        category: "core",
        dueDate: "2026-12-10",
        windowEndDate: "2026-12-30",
        givenDate: "2026-12-12",
        givenPlace: "RS Bunda",
        batchNumber: "B-2026-99",
        note: null,
        statusOverride: null,
        isCustom: false,
        followOptional: false,
        createdBy: "u1",
        updatedBy: "u1",
        version: 1,
        rev: 1,
        createdAt: "2026-06-10T00:00:00.000Z",
        updatedAt: "2026-12-12T00:00:00.000Z",
        deletedAt: null,
      },
    ];

    const summary = buildDoctorSummaryData(
      makeBaseInput({
        entries,
        allGrowthMeasurements: growth,
        allVaccines: vaccines,
      }),
    );

    // WHO indicators computed accurately for 6m female
    expect(summary.growth.indicators.map((i) => i.code)).toEqual([
      "WFA",
      "LHFA",
      "HCFA",
      "WFLH",
    ]);
    const wfa = summary.growth.indicators.find((i) => i.code === "WFA")!;
    expect(wfa.inReferenceBand).toBe(true);
    expect(wfa.zScore).toBeGreaterThan(-1);
    expect(wfa.zScore).toBeLessThan(1.5);
    expect(summary.growth.weightVelocityGPerWeek).toBeGreaterThan(100);

    // Clinical insights prioritize attention flags (fever, pale stool, low wet diapers, overdue vaccine)
    expect(summary.insights[0]?.severity).toBe("attention");
    expect(summary.insights.some((i) => i.title.includes("38.7"))).toBe(true);
    expect(summary.insights.some((i) => i.title.includes("Unusual stool color"))).toBe(true);
    expect(summary.insights.some((i) => i.title.includes("overdue vaccine"))).toBe(true);
    expect(summary.feeding.intakeTrendPct).toBeLessThan(-15);
    expect(summary.discussionTopics.length).toBeGreaterThanOrEqual(3);

    // Non-diagnostic safety check
    const allGeneratedText = [
      ...summary.insights.flatMap((i) => [i.title, i.detail]),
      ...summary.discussionTopics,
    ].join(" ");
    expect(allGeneratedText).not.toMatch(
      /\b(stunting|obesity|obesitas|underweight|wasted|diagnosed|didiagnosis)\b/i,
    );
  });

  it("supports Indonesian output and preterm corrected age", () => {
    const summary = buildDoctorSummaryData(
      makeBaseInput({
        language: "id",
        childProfile: {
          ...makeBaseInput().childProfile,
          gestationalAgeWeeks: 34,
          gestationalAgeDays: 3,
        },
      }),
    );
    expect(summary.child.isPremature).toBe(true);
    expect(summary.child.correctedAgeLabel).toBeTruthy();
    expect(summary.child.sexLabel).toBe("Perempuan");
  });

  it("renders a valid multi-section PDF buffer via PDFKit", async () => {
    const { default: PDFDocument } = await import("pdfkit");
    const doc = new PDFDocument({ size: "A4", margin: 42, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));

    const summary = buildDoctorSummaryData(makeBaseInput());
    renderDoctorSummaryPdf(doc, summary);
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
    });
    doc.end();
    const pdf = await done;
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2000);
  });

  it("normalizes non-WinAnsi symbols safely for PDFKit Helvetica", () => {
    expect(safePdfText("Temp ≥ 38.0°C → check ✓")).toBe(
      "Temp >= 38.0°C -> check OK",
    );
  });

  it("computes cross-domain sick-vs-baseline, medication response, WHO channel drift, food correlations, and 24h rhythm", () => {
    const entries = [
      // Baseline days Dec 10-12 (600 ml/d, 10h sleep, 6 wet diapers)
      makeLog("b10", "bottle", "2026-12-10T02:00:00.000Z", { milkType: "asip" }, { amountMl: 600 }),
      makeLog("b11", "bottle", "2026-12-11T02:00:00.000Z", { milkType: "asip" }, { amountMl: 600 }),
      makeLog("b12", "bottle", "2026-12-12T02:00:00.000Z", { milkType: "asip" }, { amountMl: 600 }),
      makeLog("s10", "sleep", "2026-12-10T14:00:00.000Z", { category: "night" }, { durationSec: 10 * 3600 }),
      makeLog("s11", "sleep", "2026-12-11T14:00:00.000Z", { category: "night" }, { durationSec: 10 * 3600 }),
      makeLog("s12", "sleep", "2026-12-12T14:00:00.000Z", { category: "night" }, { durationSec: 10 * 3600 }),
      // Sick day Dec 14 (360 ml/d = -40%, fever 38.8 -> med -> 37.4 after 3h)
      makeLog("b14", "bottle", "2026-12-14T02:00:00.000Z", { milkType: "asip" }, { amountMl: 360 }),
      makeLog("s14", "sleep", "2026-12-14T14:00:00.000Z", { category: "night" }, { durationSec: 7.5 * 3600 }),
      makeLog("sym14a", "symptom", "2026-12-14T04:00:00.000Z", { temperatureC: 38.8, symptoms: ["fever"] }),
      makeLog("med14", "medicine", "2026-12-14T04:15:00.000Z", { name: "Sanmol Drops", dose: 0.8, unit: "ml", route: "oral", temperatureC: 38.8 }),
      makeLog("sym14b", "symptom", "2026-12-14T07:15:00.000Z", { temperatureC: 37.4, symptoms: ["fever"] }),
      // Watery diaper within 48h of new food introduced Dec 13
      makeLog("d14", "diaper", "2026-12-14T06:00:00.000Z", { kind: "mixed", consistency: "cair", color: "hijau" }),
    ];

    // Measurements showing > 0.67 SD downward WFA channel crossing
    const growth: DoctorSummaryInput["allGrowthMeasurements"] = [
      {
        id: "g1",
        familyId: "019ac600-0000-7000-8000-000000000100",
        childId: "019ac600-0000-7000-8000-000000000101",
        measuredAt: "2026-11-10",
        weightG: 7900,
        lengthMm: 650,
        headCircMm: 420,
        place: "clinic_doctor",
        note: null,
        createdBy: "u1",
        updatedBy: "u1",
        version: 1,
        rev: 1,
        createdAt: "2026-11-10T00:00:00.000Z",
        updatedAt: "2026-11-10T00:00:00.000Z",
        deletedAt: null,
      },
      {
        id: "g2",
        familyId: "019ac600-0000-7000-8000-000000000100",
        childId: "019ac600-0000-7000-8000-000000000101",
        measuredAt: "2026-12-15",
        weightG: 7200,
        lengthMm: 662,
        headCircMm: 426,
        place: "clinic_doctor",
        note: null,
        createdBy: "u1",
        updatedBy: "u1",
        version: 1,
        rev: 1,
        createdAt: "2026-12-15T00:00:00.000Z",
        updatedAt: "2026-12-15T00:00:00.000Z",
        deletedAt: null,
      },
    ];

    const foods: DoctorSummaryInput["foods"] = [
      {
        id: "f1",
        familyId: "019ac600-0000-7000-8000-000000000100",
        childId: "019ac600-0000-7000-8000-000000000101",
        name: "Egg yolk",
        foodGroup: "protein_animal",
        isCommonAllergen: true,
        firstIntroducedAt: "2026-12-13",
        reactionStatus: "suspected",
        createdBy: "u1",
        createdAt: "2026-12-13T00:00:00.000Z",
        updatedAt: "2026-12-13T00:00:00.000Z",
        updatedBy: "u1",
        version: 1,
        rev: 1,
        deletedAt: null,
      },
    ];

    const summary = buildDoctorSummaryData(
      makeBaseInput({
        visitType: "auto",
        entries,
        allGrowthMeasurements: growth,
        foods,
      }),
    );

    expect(summary.resolvedVisitType).toBe("sick");
    expect(summary.kpis[0]?.id).toBe("medicine");
    expect(summary.sickVsBaseline?.bottleDeltaPct).toBe(-40);
    expect(summary.medicine.medicineResponses.length).toBe(1);
    expect(summary.medicine.medicineResponses[0]?.deltaC).toBeCloseTo(-1.4, 1);
    expect(summary.medicine.medicineDoseMarkers.length).toBe(1);
    expect(summary.growth.channelDrifts.some((d) => d.code === "WFA")).toBe(true);
    expect(summary.growth.whoCurves.weight?.points.length).toBe(3);
    expect(summary.growth.whoCurves.length?.points.length).toBe(3);
    expect(summary.foodCorrelations.some((c) => c.foodName === "Egg yolk")).toBe(true);
    expect(summary.rhythmDays.length).toBeGreaterThanOrEqual(4);
    // Sleep crossing local midnight splits across days cleanly
    expect(summary.rhythmDays.some((d) => d.sleepSpans.some((s) => s.startMin === 0))).toBe(true);
  });
});
