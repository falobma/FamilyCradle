import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import pino from "pino";
import request from "supertest";
import { createApp } from "../app.js";
import {
  aiInsight,
  aiUsage,
  child,
  family,
  familyMember,
  familyRevCounter,
  growthMeasurement,
  logEntry,
  schema,
  user,
  userProfile,
} from "../db/schema.js";
import { createInsightsRouter } from "./insights.js";
import { callOpenRouter } from "./insights/provider.js";

const userId = "019ac600-0000-7000-8000-000000000081";
const familyId = "019ac600-0000-7000-8000-000000000082";
const childId = "019ac600-0000-7000-8000-000000000083";
const currentTime = new Date("2026-03-16T12:00:00.000Z");
const nowIso = currentTime.toISOString();
const dbPath = join(tmpdir(), `family-insights-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });
const prompts: string[] = [];
let finishReason: string | undefined;
let providerError: Error | null = null;
let generatedModel: string | undefined;
let generatedUsage = {
  prompt: 1200,
  completion: 300,
  thinking: 180,
  total: 1500,
};
let generatedText = JSON.stringify({
  headline: "A gentle journal pattern is visible",
  highlights: [
    {
      title: "Feeding records",
      detail: "The journal contains bottle and breastfeeding records.",
      metricRef: "feeding",
    },
  ],
  suggestions: [],
  askYourDoctor: [],
});
const app = createApp({
  appOrigin: "http://localhost:5173",
  apiAuthMiddleware: (req, res, next) => {
    req.headers.origin ??= "http://localhost:5173";
    if (req.header("x-test-user"))
      res.locals.session = { user: { id: req.header("x-test-user") } };
    next();
  },
  apiRouter: createInsightsRouter(db, {
    model: "openai/gpt-6-luna",
    generate: async (prompt) => {
      prompts.push(prompt);
      if (providerError) throw providerError;
      return {
        text: generatedText,
        finishReason,
        ...(generatedModel ? { model: generatedModel } : {}),
        usage: generatedUsage,
      };
    },
    now: () => currentTime,
  }),
  checkDatabase: async () => undefined,
  logger: pino({ level: "silent" }),
});

beforeAll(async () => {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("../db/migrations", import.meta.url),
    ),
  });
  await db.insert(user).values({
    id: userId,
    name: "Sensitive Parent Name",
    email: "private-parent@example.com",
    emailVerified: true,
    termsAccepted: true,
    privacyAccepted: true,
    adultConfirmed: true,
    authorizedCaregiver: true,
    tosAcceptedAt: currentTime,
    tosVersion: "test",
  });
  await db.insert(userProfile).values({
    userId,
    displayName: "Sensitive Display Name",
    language: "en",
    tosAcceptedAt: nowIso,
    tosVersion: "test",
  });
  await db.insert(family).values({
    id: familyId,
    name: "Private Family Name",
    timezone: "Asia/Jakarta",
    createdBy: userId,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: userId,
    aiConsent: false,
  });
  await db.insert(familyMember).values({
    id: "019ac600-0000-7000-8000-000000000084",
    familyId,
    userId,
    role: "mom",
    joinedAt: nowIso,
    createdBy: userId,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: userId,
  });
  await db.insert(familyRevCounter).values({ familyId, rev: 0 });
  await db.insert(child).values({
    id: childId,
    familyId,
    name: "Private Child Name",
    sex: "female",
    dateOfBirth: "2025-01-01",
    birthWeightG: 3000,
    feedingMode: "mixed",
    createdBy: userId,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: userId,
  });
  await db.insert(logEntry).values(
    [
      ["2026-03-09T02:00:00.000Z", "bottle"],
      ["2026-03-11T02:00:00.000Z", "breastfeed"],
      ["2026-03-15T02:00:00.000Z", "bottle"],
    ].map(([startedAt, type], index) => ({
      id: `019ac600-0000-7000-8000-${(85 + index).toString().padStart(12, "0")}`,
      familyId,
      childId,
      type: type as "bottle" | "breastfeed",
      status: "completed" as const,
      startedAt: startedAt!,
      endedAt: new Date(Date.parse(startedAt!) + 600_000).toISOString(),
      amountMl: type === "bottle" ? 120 : null,
      durationSec: type === "breastfeed" ? 600 : null,
      details: JSON.stringify(
        type === "bottle"
          ? { milkType: "asip", privateNote: "private-note-secret" }
          : { lastSide: "left" },
      ),
      note: "free-text-note-secret",
      source: "manual" as const,
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    })),
  );
  await db.insert(logEntry).values({
    id: "019ac600-0000-7000-8000-000000000090",
    familyId,
    childId: null,
    type: "pumping",
    status: "completed",
    startedAt: "2026-03-12T02:00:00.000Z",
    endedAt: "2026-03-12T02:20:00.000Z",
    amountMl: 100,
    durationSec: 1200,
    details: "{}",
    source: "manual",
    createdBy: userId,
    updatedBy: userId,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  await db.insert(growthMeasurement).values([
    {
      id: "019ac600-0000-7000-8000-000000000091",
      familyId,
      childId,
      measuredAt: "2026-03-03",
      weightG: 7400,
      lengthMm: 675,
      note: "private-growth-note",
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "019ac600-0000-7000-8000-000000000088",
      familyId,
      childId,
      measuredAt: "2026-03-09",
      weightG: 7500,
      lengthMm: 680,
      note: "private-growth-note",
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "019ac600-0000-7000-8000-000000000089",
      familyId,
      childId,
      measuredAt: "2026-03-15",
      weightG: 7600,
      lengthMm: 685,
      note: "private-growth-note",
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ]);
});

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  prompts.length = 0;
  finishReason = "stop";
  providerError = null;
  generatedModel = undefined;
  generatedUsage = {
    prompt: 1200,
    completion: 300,
    thinking: 180,
    total: 1500,
  };
  generatedText = JSON.stringify({
    headline: "A gentle journal pattern is visible",
    highlights: [
      {
        title: "Feeding records",
        detail: "The journal contains bottle and breastfeeding records.",
        metricRef: "feeding",
      },
    ],
    suggestions: [],
    askYourDoctor: [],
  });
  await db.delete(aiUsage).where(eq(aiUsage.familyId, familyId));
  await db.delete(aiInsight).where(eq(aiInsight.familyId, familyId));
  await db
    .update(family)
    .set({ aiConsent: true })
    .where(eq(family.id, familyId));
});

function asParent() {
  return { "x-test-user": userId };
}

describe("AI insight endpoints", () => {
  it("returns a deterministic previous-week summary without requiring consent", async () => {
    await db
      .update(family)
      .set({ aiConsent: false })
      .where(eq(family.id, familyId));
    const response = await request(app)
      .get(`/api/children/${childId}/insights`)
      .set(asParent());

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.consentEnabled).toBe(false);
    expect(response.body.week).toMatchObject({
      start: "2026-03-09",
      end: "2026-03-15",
      daysWithLogs: 3,
      feeding: {
        bottleSessions: 2,
        bottleMl: 240,
        breastfeedingSessions: 1,
        pumpingSessions: 1,
        pumpingMl: 100,
      },
      growth: { measurementCount: 2, weightChangeG: 100 },
    });
    expect(response.body.populationComparison).toMatchObject({
      status: "observational_not_clinical",
      source:
        "Pulungan et al. (2018), Indonesian National Synthetic Growth Charts",
      sex: "female",
    });
    expect(JSON.stringify(response.body)).not.toContain("Private Child Name");
  });

  it("requires consent before invoking the AI provider", async () => {
    await db
      .update(family)
      .set({ aiConsent: false })
      .where(eq(family.id, familyId));
    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("AI_CONSENT_REQUIRED");
    expect(prompts).toHaveLength(0);
  });

  it("sends only structured data, caches successful outputs, and accepts feedback", async () => {
    await db
      .update(family)
      .set({ aiConsent: true })
      .where(eq(family.id, familyId));
    const first = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(first.body.content.headline).toBe(
      "A gentle journal pattern is visible",
    );
    expect(first.body.model).toBe("openai/gpt-6-luna");
    expect(first.body.tokenUsage).toEqual({
      prompt: 1200,
      completion: 300,
      thinking: 180,
      total: 1500,
    });
    expect(first.body.weeklyQuota).toEqual({
      used: 1,
      limit: 10,
      remaining: 9,
      resetsAt: "2026-03-22T17:00:00.000Z",
    });
    expect(prompts).toHaveLength(1);
    for (const privateValue of [
      "Private Child Name",
      "Sensitive Parent Name",
      "private-parent@example.com",
      "free-text-note-secret",
      "private-note-secret",
      "private-growth-note",
      userId,
      childId,
    ])
      expect(prompts[0]).not.toContain(privateValue);
    expect(prompts[0]).toContain('"weightG":7500');
    expect(prompts[0]).toContain('"weightG":7400');
    expect(prompts[0]).toContain('"ageDays"');
    const created = await db
      .select({ rev: aiInsight.rev })
      .from(aiInsight)
      .where(eq(aiInsight.id, first.body.id))
      .get();
    expect(created?.rev).toBe(1);

    const cached = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });
    expect(cached.status).toBe(200);
    expect(cached.body.cached).toBe(true);
    expect(prompts).toHaveLength(1);

    const feedback = await request(app)
      .post(`/api/insights/${first.body.id}/feedback`)
      .set(asParent())
      .send({ feedback: "helpful" });
    expect(feedback.status).toBe(200);
    expect(feedback.body.feedback).toBe("helpful");
    const saved = await db
      .select({ feedback: aiInsight.feedback, rev: aiInsight.rev })
      .from(aiInsight)
      .where(eq(aiInsight.id, first.body.id))
      .get();
    expect(saved?.feedback).toBe("helpful");
    expect(saved?.rev).toBe(2);
  });

  it("returns an unsaved safe fallback when generated numbers are unsupported", async () => {
    generatedText = JSON.stringify({
      headline: "A journal pattern is visible over 999 days",
      highlights: [],
      suggestions: [],
      askYourDoctor: [],
    });
    await db
      .update(logEntry)
      .set({ amountMl: 121 })
      .where(eq(logEntry.startedAt, "2026-03-15T02:00:00.000Z"));

    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "mpasi_suggestion" });

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.fallback).toBe(true);
    expect(response.body.rejectionReason).toBe("unsupported_number");
    expect(response.body.rejectionDetail).toBe("999");
    expect(response.body.id).toBeUndefined();
    const stored = await db.select().from(aiInsight);
    expect(stored).toHaveLength(0);
  });

  it("allows supported feeding volumes in pattern suggestions", async () => {
    finishReason = "stop";
    generatedText = JSON.stringify({
      headline: "The feeding records show a steady amount",
      highlights: [
        {
          title: "Bottle volume",
          detail: "The recorded bottle amount is 120 ml.",
          metricRef: "feeding",
        },
      ],
      suggestions: [],
      askYourDoctor: [],
    });
    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(response.status).toBe(200);
    expect(
      response.body.rejectionReason,
      JSON.stringify(response.body),
    ).toBeUndefined();
  });

  it("reports an empty provider response without storing it", async () => {
    generatedText = "";
    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(response.status).toBe(200);
    expect(response.body.fallback).toBe(true);
    expect(response.body.rejectionReason).toBe("empty_response");
    expect(response.body.id).toBeUndefined();
    expect(await db.select().from(aiInsight)).toHaveLength(0);
  });

  it("does not save a response stopped by the provider even if the JSON is valid", async () => {
    finishReason = "MAX_TOKENS";
    generatedText = JSON.stringify({
      headline: "Incomplete",
      highlights: [],
      suggestions: [],
      askYourDoctor: [],
    });
    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(response.status).toBe(200);
    expect(response.body.rejectionReason).toBe("truncated_response");
    expect(response.body.id).toBeUndefined();
    expect(await db.select().from(aiInsight)).toHaveLength(0);
  });

  it("accepts an OpenRouter stop finish reason", async () => {
    finishReason = "stop";
    generatedText = JSON.stringify({
      headline: "A gentle journal pattern is visible",
      highlights: [],
      suggestions: [
        {
          title: "Review the journal rhythm",
          detail: "Use the recorded feeding entries as the current pattern.",
        },
      ],
      askYourDoctor: [],
    });
    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(response.status).toBe(200);
    expect(response.body.fallback).toBeUndefined();
    expect(response.body.content.headline).toBe(
      "A gentle journal pattern is visible",
    );
  });

  it("generates a partial pattern with missing data disclosed", async () => {
    await db.delete(logEntry).where(eq(logEntry.type, "sleep"));
    await db
      .delete(growthMeasurement)
      .where(eq(growthMeasurement.childId, childId));
    generatedText = JSON.stringify({
      headline: "Available feeding data can still be summarized",
      highlights: [],
      suggestions: [],
      askYourDoctor: [],
      missingData: [
        "No sleep records.",
        "No recorded growth measurements in the 14-day window.",
      ],
    });

    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(response.status).toBe(200);
    expect(response.body.fallback).toBeUndefined();
    expect(response.body.content.missingData).toEqual([
      "No sleep records.",
      "No recorded growth measurements in the 14-day window.",
    ]);
  });

  it("allows pattern responses to use a non-clinical derived number", async () => {
    finishReason = "stop";
    generatedText = JSON.stringify({
      headline: "A 14-day pattern is visible",
      highlights: [
        {
          title: "Recent trend",
          detail: "The journal shows a daily rhythm of 1.88.",
          metricRef: "pattern",
        },
      ],
      suggestions: [],
      askYourDoctor: [],
      missingData: ["No sleep records."],
    });

    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(response.status).toBe(200);
    expect(response.body.fallback).toBeUndefined();
  });

  it("computes premature correctedAgeDays without multiplying by 7 twice and subtracts bottle leftoverMl", async () => {
    const premChildId = "019ac600-0000-7000-8000-000000000095";
    await db.insert(child).values({
      id: premChildId,
      familyId,
      name: "Premature Baby",
      sex: "male",
      dateOfBirth: "2025-12-01",
      gestationalAgeWeeks: 34,
      gestationalAgeDays: 0,
      birthWeightG: 2100,
      feedingMode: "formula",
      createdBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: userId,
    });
    await db.insert(logEntry).values({
      id: "019ac600-0000-7000-8000-000000000096",
      familyId,
      childId: premChildId,
      type: "bottle",
      status: "completed",
      startedAt: "2026-03-14T02:00:00.000Z",
      endedAt: "2026-03-14T02:15:00.000Z",
      amountMl: 120,
      details: JSON.stringify({ milkType: "formula", leftoverMl: 25 }),
      source: "manual",
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const response = await request(app)
      .post(`/api/children/${premChildId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(prompts).toHaveLength(1);
    const payloadMatch = /Structured input:\n(.+)$/s.exec(prompts[0]!);
    const sentInput = JSON.parse(payloadMatch![1]!) as {
      child: { ageDays: number; correctedAgeDays: number };
      data: { feeding: { bottleMl: number } };
    };
    expect(sentInput.child.ageDays).toBe(105);
    expect(sentInput.child.correctedAgeDays).toBe(63);
    expect(sentInput.data.feeding.bottleMl).toBe(95);
  });

  it("does not falsely reject Indonesian MPASI words like berikan or pastikan for ikan", async () => {
    generatedText = JSON.stringify({
      headline: "Ide MPASI harian untuk keluarga",
      highlights: [],
      suggestions: [
        {
          title: "Bubur ayam lembut",
          detail: "Berikan bubur nasi tim ayam dan pastikan teksturnya lembut.",
        },
      ],
      askYourDoctor: [],
    });
    const response = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "mpasi_suggestion", language: "id" });

    expect(response.status).toBe(200);
    expect(response.body.fallback).toBeUndefined();
    expect(response.body.rejectionReason).toBeUndefined();
  });

  it("enforces a weekly limit of 10 successful insights per family and excludes failed or prior-week generations", async () => {
    const seededContent = JSON.stringify({
      headline: "Seeded insight",
      highlights: [],
      suggestions: [],
      askYourDoctor: [],
      missingData: [],
    });

    // Previous week insight (Sunday 2026-03-15 10:00 UTC = 17:00 Asia/Jakarta) should NOT count toward current week.
    await db.insert(aiInsight).values({
      id: "019ac600-0000-7000-8000-000000000100",
      familyId,
      childId,
      kind: "pattern",
      periodStart: "2026-03-01T17:00:00.000Z",
      periodEnd: "2026-03-15T10:00:00.000Z",
      language: "en",
      content: seededContent,
      model: "openai/gpt-6-luna",
      promptVersion: "2026-11-29-v1",
      inputHash: "prev-week-hash",
      promptTokens: 500,
      completionTokens: 100,
      thinkingTokens: 40,
      totalTokens: 600,
      createdBy: userId,
      createdAt: "2026-03-15T10:00:00.000Z",
      rev: 1,
    });

    // Seed 9 successful insights in the current week (Monday 2026-03-16 in Asia/Jakarta starts 2026-03-15T17:00:00.000Z).
    for (let index = 0; index < 9; index += 1) {
      await db.insert(aiInsight).values({
        id: `019ac600-0000-7000-8000-00000000011${index}`,
        familyId,
        childId,
        kind: "pattern",
        periodStart: "2026-03-02T17:00:00.000Z",
        periodEnd: `2026-03-16T0${index}:00:00.000Z`,
        language: "en",
        content: seededContent,
        model: "openai/gpt-6-luna",
        promptVersion: "2026-11-29-v1",
        inputHash: `seeded-hash-${index}`,
        promptTokens: 800,
        completionTokens: 200,
        thinkingTokens: 75,
        totalTokens: 1000,
        createdBy: userId,
        createdAt: `2026-03-16T0${index}:00:00.000Z`,
        rev: index + 2,
      });
    }

    const beforeGet = await request(app)
      .get(`/api/children/${childId}/insights`)
      .set(asParent());
    expect(beforeGet.status).toBe(200);
    expect(beforeGet.body.weeklyQuota).toEqual({
      used: 9,
      limit: 10,
      remaining: 1,
      resetsAt: "2026-03-22T17:00:00.000Z",
    });
    expect(beforeGet.body.insights[0].model).toBe("openai/gpt-6-luna");
    expect(beforeGet.body.insights[0].tokenUsage).toEqual({
      prompt: 800,
      completion: 200,
      thinking: 75,
      total: 1000,
    });

    // 1) A provider error does NOT consume the remaining weekly slot.
    providerError = new Error("Upstream failure");
    const failedProvider = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "sleep_suggestion" });
    expect(failedProvider.status).toBe(502);
    providerError = null;

    // 2) A rejected fallback response does NOT consume the remaining weekly slot.
    generatedText = "not valid json";
    const fallbackRes = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "sleep_suggestion" });
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.fallback).toBe(true);
    expect(fallbackRes.body.model).toBe("openai/gpt-6-luna");
    expect(fallbackRes.body.tokenUsage).toEqual({
      prompt: 1200,
      completion: 300,
      thinking: 180,
      total: 1500,
    });
    expect(fallbackRes.body.weeklyQuota).toEqual({
      used: 9,
      limit: 10,
      remaining: 1,
      resetsAt: "2026-03-22T17:00:00.000Z",
    });

    // 3) The 10th successful generation succeeds and brings quota to 10/10.
    generatedModel = "google/gemini-2.5-pro";
    generatedUsage = {
      prompt: 1400,
      completion: 420,
      thinking: 260,
      total: 1820,
    };
    generatedText = JSON.stringify({
      headline: "Sleep routine looks steady",
      highlights: [],
      suggestions: [],
      askYourDoctor: [],
    });
    const tenth = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "sleep_suggestion" });
    expect(tenth.status, JSON.stringify(tenth.body)).toBe(200);
    expect(tenth.body.model).toBe("google/gemini-2.5-pro");
    expect(tenth.body.tokenUsage).toEqual({
      prompt: 1400,
      completion: 420,
      thinking: 260,
      total: 1820,
    });
    expect(tenth.body.weeklyQuota).toEqual({
      used: 10,
      limit: 10,
      remaining: 0,
      resetsAt: "2026-03-22T17:00:00.000Z",
    });

    // 4) Requesting the same cached insight still returns 200 without invoking provider.
    const promptsBeforeCache = prompts.length;
    const cachedHit = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "sleep_suggestion" });
    expect(cachedHit.status).toBe(200);
    expect(cachedHit.body.cached).toBe(true);
    expect(cachedHit.body.model).toBe("google/gemini-2.5-pro");
    expect(cachedHit.body.tokenUsage.thinking).toBe(260);
    expect(prompts).toHaveLength(promptsBeforeCache);

    // 5) An 11th new generation is blocked with 429 AI_WEEKLY_LIMIT_EXCEEDED without calling provider.
    const eleventh = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set(asParent())
      .send({ kind: "pattern" });
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error.code).toBe("AI_WEEKLY_LIMIT_EXCEEDED");
    expect(prompts).toHaveLength(promptsBeforeCache);
  });

  it("extracts thinking tokens and resolved model from OpenRouter responses", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "openai/gpt-6-luna-2026",
          choices: [
            {
              message: { content: '{"headline":"ok"}' },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 950,
            completion_tokens: 410,
            total_tokens: 1360,
            completion_tokens_details: {
              reasoning_tokens: 215,
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    try {
      const result = await callOpenRouter(
        "test-key",
        "openai/gpt-6-luna",
        "hello",
      );
      expect(result.model).toBe("openai/gpt-6-luna-2026");
      expect(result.usage).toEqual({
        prompt: 950,
        completion: 410,
        thinking: 215,
        total: 1360,
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
