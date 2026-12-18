import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { Router } from "express";
import pino from "pino";
import request from "supertest";
import { createApp } from "../app.js";
import {
  aiInsight,
  aiUsage,
  aiUsageEvent,
  child,
  curhatEntry,
  family,
  familyMember,
  growthMeasurement,
  logEntry,
  schema,
  user,
} from "../db/schema.js";
import { createAdminRouter, getSystemBanner } from "./admin.js";
import { createMeRouter } from "./me.js";

const superAdminId = "019ac700-0000-7000-8000-000000000801";
const parentAId = "019ac700-0000-7000-8000-000000000802";
const parentBId = "019ac700-0000-7000-8000-000000000803";
const deletedUserId = "019ac700-0000-7000-8000-000000000804";

const familyAId = "019ac700-0000-7000-8000-000000000811";
const familyBId = "019ac700-0000-7000-8000-000000000812";
const deletedFamilyId = "019ac700-0000-7000-8000-000000000813";

const childA1Id = "019ac700-0000-7000-8000-000000000821";
const childA2Id = "019ac700-0000-7000-8000-000000000822";
const childB1Id = "019ac700-0000-7000-8000-000000000823";

const fixedNow = new Date("2026-12-18T10:00:00.000Z");
const recentIso = "2026-12-17T12:00:00.000Z";
const oldIso = "2026-10-01T12:00:00.000Z";

const dbPath = join(tmpdir(), `family-admin-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });

const apiRouter = Router();
apiRouter.use(createMeRouter(db));
apiRouter.use(createAdminRouter(db, { now: () => fixedNow }));

const app = createApp({
  appOrigin: "http://localhost:5173",
  apiAuthMiddleware: (req, res, next) => {
    req.headers.origin ??= "http://localhost:5173";
    const id = req.header("x-test-user");
    const email = req.header("x-test-email") ?? "parent@example.com";
    if (id) {
      res.locals.session = {
        user: {
          id,
          name: "Test User",
          email,
        },
      };
    }
    next();
  },
  apiRouter,
  getAnnouncementBanner: () => getSystemBanner(db),
  checkDatabase: async () => undefined,
  logger: pino({ level: "silent" }),
});

beforeAll(async () => {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("../db/migrations", import.meta.url),
    ),
  });

  await db.insert(user).values([
    {
      id: superAdminId,
      name: "Super Admin",
      email: "falobma36@gmail.com",
      emailVerified: true,
      createdAt: new Date(oldIso),
      updatedAt: new Date(oldIso),
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: new Date(oldIso),
      tosVersion: "terms-1/privacy-1",
    },
    {
      id: parentAId,
      name: "Bunda A",
      email: "bunda.a@example.com",
      emailVerified: true,
      createdAt: new Date(recentIso),
      updatedAt: new Date(recentIso),
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: new Date(recentIso),
      tosVersion: "terms-1/privacy-1",
    },
    {
      id: parentBId,
      name: "Ayah B",
      email: "ayah.b@example.com",
      emailVerified: false,
      createdAt: new Date(oldIso),
      updatedAt: new Date(oldIso),
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: new Date(oldIso),
      tosVersion: "terms-1/privacy-1",
    },
    {
      id: deletedUserId,
      name: "Former member",
      email: `former-member+${deletedUserId}@invalid.familycradle.local`,
      emailVerified: false,
      createdAt: new Date(oldIso),
      updatedAt: new Date(oldIso),
      termsAccepted: false,
      privacyAccepted: false,
      adultConfirmed: false,
      authorizedCaregiver: false,
      tosAcceptedAt: new Date(oldIso),
      tosVersion: "deleted",
    },
  ]);

  await db.insert(family).values([
    {
      id: familyAId,
      name: "Keluarga A",
      timezone: "Asia/Jakarta",
      aiConsent: true,
      createdBy: parentAId,
      createdAt: recentIso,
      updatedAt: recentIso,
      updatedBy: parentAId,
    },
    {
      id: familyBId,
      name: "Keluarga B",
      timezone: "Asia/Makassar",
      aiConsent: false,
      createdBy: parentBId,
      createdAt: oldIso,
      updatedAt: oldIso,
      updatedBy: parentBId,
    },
    {
      id: deletedFamilyId,
      name: "Archived Family",
      timezone: "Asia/Jakarta",
      aiConsent: false,
      createdBy: parentBId,
      createdAt: oldIso,
      updatedAt: oldIso,
      updatedBy: parentBId,
      deletedAt: recentIso,
    },
  ]);

  await db.insert(familyMember).values([
    {
      id: "019ac700-0000-7000-8000-000000000831",
      familyId: familyAId,
      userId: parentAId,
      role: "mom",
      joinedAt: recentIso,
      createdBy: parentAId,
      createdAt: recentIso,
      updatedAt: recentIso,
      updatedBy: parentAId,
    },
    {
      id: "019ac700-0000-7000-8000-000000000832",
      familyId: familyBId,
      userId: parentBId,
      role: "dad",
      joinedAt: oldIso,
      createdBy: parentBId,
      createdAt: oldIso,
      updatedAt: oldIso,
      updatedBy: parentBId,
    },
  ]);

  await db.insert(child).values([
    {
      id: childA1Id,
      familyId: familyAId,
      name: "Arka",
      sex: "male",
      dateOfBirth: "2026-06-01",
      birthWeightG: 3200,
      createdBy: parentAId,
      createdAt: recentIso,
      updatedAt: recentIso,
      updatedBy: parentAId,
    },
    {
      id: childA2Id,
      familyId: familyAId,
      name: "Nayla",
      sex: "female",
      dateOfBirth: "2024-02-01",
      birthWeightG: 3000,
      createdBy: parentAId,
      createdAt: recentIso,
      updatedAt: recentIso,
      updatedBy: parentAId,
    },
    {
      id: childB1Id,
      familyId: familyBId,
      name: "Bima",
      sex: "male",
      dateOfBirth: "2026-01-15",
      birthWeightG: 3100,
      createdBy: parentBId,
      createdAt: oldIso,
      updatedAt: oldIso,
      updatedBy: parentBId,
    },
  ]);

  await db.insert(logEntry).values([
    {
      id: "019ac700-0000-7000-8000-000000000841",
      familyId: familyAId,
      childId: childA1Id,
      type: "bottle",
      status: "completed",
      startedAt: recentIso,
      amountMl: 120,
      details: "{}",
      createdBy: parentAId,
      updatedBy: parentAId,
      createdAt: recentIso,
      updatedAt: recentIso,
    },
    {
      id: "019ac700-0000-7000-8000-000000000842",
      familyId: familyAId,
      childId: childA1Id,
      type: "sleep",
      status: "completed",
      startedAt: recentIso,
      durationSec: 3600,
      details: "{}",
      createdBy: parentAId,
      updatedBy: parentAId,
      createdAt: recentIso,
      updatedAt: recentIso,
    },
    {
      id: "019ac700-0000-7000-8000-000000000843",
      familyId: familyBId,
      childId: childB1Id,
      type: "diaper",
      status: "completed",
      startedAt: oldIso,
      details: "{}",
      createdBy: parentBId,
      updatedBy: parentBId,
      createdAt: oldIso,
      updatedAt: oldIso,
    },
    {
      id: "019ac700-0000-7000-8000-000000000844",
      familyId: familyAId,
      childId: childA1Id,
      type: "bottle",
      status: "completed",
      startedAt: recentIso,
      details: "{}",
      createdBy: parentAId,
      updatedBy: parentAId,
      createdAt: recentIso,
      updatedAt: recentIso,
      deletedAt: recentIso,
    },
  ]);

  await db.insert(growthMeasurement).values({
    id: "019ac700-0000-7000-8000-000000000851",
    familyId: familyAId,
    childId: childA1Id,
    measuredAt: "2026-12-10",
    weightG: 7200,
    createdBy: parentAId,
    updatedBy: parentAId,
    createdAt: recentIso,
    updatedAt: recentIso,
  });

  // 1) Recorded AI usage event linked to an aiInsight (must NOT double count)
  const linkedInsightId = "019ac700-0000-7000-8000-000000000861";
  await db.insert(aiInsight).values([
    {
      id: linkedInsightId,
      familyId: familyAId,
      childId: childA1Id,
      kind: "pattern",
      periodStart: oldIso,
      periodEnd: recentIso,
      language: "id",
      content: "{}",
      model: "openai/gpt-6-luna",
      promptVersion: "v1",
      inputHash: "h1",
      promptTokens: 2000,
      completionTokens: 500,
      thinkingTokens: 0,
      totalTokens: 2500,
      createdBy: parentAId,
      createdAt: recentIso,
    },
    // 2) Legacy insight without ai_usage_event row (should be estimated & included)
    {
      id: "019ac700-0000-7000-8000-000000000862",
      familyId: familyBId,
      childId: childB1Id,
      kind: "sleep_suggestion",
      periodStart: oldIso,
      periodEnd: oldIso,
      language: "en",
      content: "{}",
      model: "openai/gpt-6-luna",
      promptVersion: "v1",
      inputHash: "h2",
      promptTokens: 4000,
      completionTokens: 1000,
      thinkingTokens: 0,
      totalTokens: 5000,
      createdBy: parentBId,
      createdAt: oldIso,
    },
  ]);

  await db.insert(aiUsageEvent).values({
    id: "019ac700-0000-7000-8000-000000000871",
    familyId: familyAId,
    childId: childA1Id,
    userId: parentAId,
    feature: "insight",
    sourceId: linkedInsightId,
    model: "openai/gpt-6-luna",
    promptTokens: 2000,
    completionTokens: 500,
    thinkingTokens: 0,
    totalTokens: 2500,
    costUsd: 0.0045,
    costSource: "exact",
    createdAt: recentIso,
  });

  // 3) Legacy curhat reply with aiUsageJson
  await db.insert(curhatEntry).values({
    id: "019ac700-0000-7000-8000-000000000881",
    familyId: familyAId,
    childId: childA1Id,
    createdBy: parentAId,
    entryDate: "2026-12-17",
    role: "assistant",
    inputMode: "text",
    content: "Semangat ya Bunda!",
    aiUsageJson: JSON.stringify({
      model: "openai/gpt-6-luna",
      inputTokens: 1000,
      outputTokens: 300,
      thinkingTokens: 0,
      totalTokens: 1300,
      costUsd: 0.002,
      costSource: "exact",
    }),
    createdAt: recentIso,
  });

  await db.insert(aiUsage).values({
    familyId: familyAId,
    usageDate: "2026-12-17",
    onDemandCalls: 2,
    totalCalls: 2,
  });
});

afterAll(async () => {
  await client.close();
});

describe("Super Admin API & authorization", () => {
  it("exposes isSuperAdmin flag accurately on GET /api/me", async () => {
    const adminMe = await request(app)
      .get("/api/me")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");
    expect(adminMe.status).toBe(200);
    expect(adminMe.body.isSuperAdmin).toBe(true);

    const parentMe = await request(app)
      .get("/api/me")
      .set("x-test-user", parentAId)
      .set("x-test-email", "bunda.a@example.com");
    expect(parentMe.status).toBe(200);
    expect(parentMe.body.isSuperAdmin).toBe(false);
  });

  it("blocks unauthenticated and non-super-admin users from /api/admin/overview", async () => {
    const unauth = await request(app).get("/api/admin/overview");
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .get("/api/admin/overview")
      .set("x-test-user", parentAId)
      .set("x-test-email", "bunda.a@example.com");
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe("FORBIDDEN");
  });

  it("returns accurate platform KPIs, log totals, and per-family AI costs for falobma36@gmail.com", async () => {
    const res = await request(app)
      .get("/api/admin/overview?range=30d")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.superAdminEmail).toBe("falobma36@gmail.com");

    // High-level KPIs (excluding tombstone user & soft-deleted family/log)
    expect(res.body.kpis.totalUsers).toBe(3);
    expect(res.body.kpis.deletedUsers).toBe(1);
    expect(res.body.kpis.verifiedUsers).toBe(2);
    expect(res.body.kpis.totalFamilies).toBe(2);
    expect(res.body.kpis.deletedFamilies).toBe(1);
    expect(res.body.kpis.familiesWithAiConsent).toBe(1);
    expect(res.body.kpis.totalChildren).toBe(3);
    expect(res.body.kpis.totalLogs).toBe(3);
    expect(res.body.kpis.logsInRange).toBe(2);
    expect(res.body.kpis.healthRecords.growthMeasurements).toBe(1);

    // AI totals: 3 calls total (no double-counting of linkedInsightId!)
    // Family A: 0.0045 (exact insight) + 0.002 (exact curhat_reply) = 0.0065
    // Family B: legacy insight estimated = (4000*0.25 + 1000*1.25)/1_000_000 = 0.00225
    expect(res.body.kpis.ai.totalCalls).toBe(3);
    expect(res.body.kpis.ai.rangeCalls).toBe(2);
    expect(res.body.kpis.ai.exactCostCalls).toBe(2);
    expect(res.body.kpis.ai.estimatedCostCalls).toBe(1);
    expect(res.body.kpis.ai.totalCostUsd).toBeCloseTo(0.00875, 6);
    expect(res.body.kpis.ai.rangeCostUsd).toBeCloseTo(0.0065, 6);

    // Per-family breakdown sorted by highest AI cost
    expect(res.body.families).toHaveLength(2);
    const famA = res.body.families[0];
    expect(famA.name).toBe("Keluarga A");
    expect(famA.childCount).toBe(2);
    expect(famA.totalLogs).toBe(2);
    expect(famA.aiCallsAllTime).toBe(2);
    expect(famA.aiCostUsdAllTime).toBeCloseTo(0.0065, 6);
    expect(famA.aiBreakdown).toEqual({
      insight: 1,
      curhatReply: 1,
      curhatSummary: 0,
    });

    const famB = res.body.families[1];
    expect(famB.name).toBe("Keluarga B");
    expect(famB.aiCallsAllTime).toBe(1);
    expect(famB.aiCostUsdAllTime).toBeCloseTo(0.00225, 6);
    expect(famB.aiCostUsdInRange).toBe(0);

    // Expanded analytics sections
    expect(res.body.activationFunnel[0]).toMatchObject({
      key: "signed_up",
      count: 3,
    });
    expect(res.body.retention.quietFamilies).toHaveLength(1);
    expect(res.body.retention.quietFamilies[0].name).toBe("Keluarga B");
    expect(res.body.collaboration.soloFamilies).toBe(2);
    expect(res.body.operations.pendingPurges.families).toHaveLength(1);
    expect(res.body.operations.pendingPurges.families[0].name).toBe(
      "Archived Family",
    );
    expect(res.body.aiFeedback.totals.totalInsights).toBe(2);
  });

  it("supports per-family AI quota overrides and global announcement banner controls", async () => {
    const forbiddenOverride = await request(app)
      .put(`/api/admin/families/${familyAId}/ai-override`)
      .set("x-test-user", parentAId)
      .set("x-test-email", "bunda.a@example.com")
      .send({ aiPaused: true });
    expect(forbiddenOverride.status).toBe(403);

    const saveOverride = await request(app)
      .put(`/api/admin/families/${familyAId}/ai-override`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({
        aiPaused: true,
        weeklyInsightLimit: 25,
        dailyOnDemandLimit: 80,
        note: "Beta family",
      });
    expect(saveOverride.status).toBe(200);
    expect(saveOverride.body.override.aiPaused).toBe(true);
    expect(saveOverride.body.override.weeklyInsightLimit).toBe(25);

    const overviewAfter = await request(app)
      .get("/api/admin/overview?range=30d")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");
    const famA = overviewAfter.body.families.find(
      (f: { id: string }) => f.id === familyAId,
    );
    expect(famA.aiOverride.aiPaused).toBe(true);
    expect(famA.aiInsightsThisWeek.limit).toBe(25);
    expect(famA.aiQuotaToday.dailyOnDemandLimit).toBe(80);

    const resetOverride = await request(app)
      .delete(`/api/admin/families/${familyAId}/ai-override`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");
    expect(resetOverride.status).toBe(200);

    // Banner validation rejects javascript: URLs
    const badBanner = await request(app)
      .put("/api/admin/banner")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({
        enabled: true,
        tone: "info",
        title: "Bad link",
        message: "test",
        linkUrl: "javascript:alert(1)",
        dismissible: true,
      });
    expect(badBanner.status).toBe(400);

    // Valid banner publishes to public /api/announcement
    const saveBanner = await request(app)
      .put("/api/admin/banner")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({
        enabled: true,
        tone: "release",
        title: "New Curhat AI",
        message: "Try nightly voice reflections today.",
        linkLabel: "Open Curhat",
        linkUrl: "/curhat",
        dismissible: true,
      });
    expect(saveBanner.status).toBe(200);

    const publicAnnouncement = await request(app).get("/api/announcement");
    expect(publicAnnouncement.status).toBe(200);
    expect(publicAnnouncement.body.banner).toMatchObject({
      enabled: true,
      tone: "release",
      title: "New Curhat AI",
      linkUrl: "/curhat",
    });
  });
});
