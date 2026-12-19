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
import { eq } from "drizzle-orm";
import { createApp } from "../app.js";
import {
  enforceActiveFamilyMiddleware,
  isUserAccountDisabled,
} from "../account-control.js";
import {
  reserveDailyQuotaOrBonus,
  resolveFamilyAiLimits,
} from "../ai-cost.js";
import {
  aiInsight,
  aiUsage,
  aiUsageEvent,
  child,
  curhatEntry,
  family,
  familyMember,
  familyRevCounter,
  growthMeasurement,
  logEntry,
  medicinePlan,
  pushSubscription,
  schema,
  session,
  user,
} from "../db/schema.js";
import { createAdminRouter, getSystemBanner } from "./admin.js";
import { createFamilyRouter } from "./families.js";
import { createMeRouter } from "./me.js";
import { createSupportRouter, getPublicSupportConfig } from "./support.js";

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
apiRouter.use(enforceActiveFamilyMiddleware(db));
apiRouter.use(createFamilyRouter(db));
apiRouter.use(createMeRouter(db));
apiRouter.use(createSupportRouter(db, { now: () => fixedNow }));
apiRouter.use(createAdminRouter(db, { now: () => fixedNow }));

const app = createApp({
  appOrigin: "http://localhost:5173",
  apiAuthMiddleware: async (req, res, next) => {
    req.headers.origin ??= "http://localhost:5173";
    const id = req.header("x-test-user");
    const email = req.header("x-test-email") ?? "parent@example.com";
    if (id) {
      const disabledState = await isUserAccountDisabled(db, id);
      if (disabledState.disabled) {
        res.status(403).json({
          error: {
            code: "ACCOUNT_DISABLED",
            message: "This account has been disabled.",
          },
        });
        return;
      }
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
  getSupportConfig: () => getPublicSupportConfig(db),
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

  it("supports timed AI expiry, non-expiring bonus credits, daily/weekly resets, zero limits, and global AI policy", async () => {
    const defaults = { onDemandLimit: 50, globalLimit: 200, weeklyLimit: 10 };

    // 1. Zero-limit blocks the very first daily call (fixes reserveQuota bug)
    const zeroSave = await request(app)
      .put(`/api/admin/families/${familyAId}/ai-override`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({
        aiPaused: false,
        dailyOnDemandLimit: 0,
        dailyGlobalLimit: 0,
        weeklyInsightLimit: 0,
      });
    expect(zeroSave.status).toBe(200);

    const zeroReserve = await reserveDailyQuotaOrBonus(
      db,
      familyAId,
      "2026-12-18",
      0,
      0,
      0,
    );
    expect(zeroReserve).toEqual({ allowed: false, usedBonus: false });

    // 2. Non-expiring bonus credits unlock calls past zero/daily cap and decrement atomically
    const addBonus = await request(app)
      .post(`/api/admin/families/${familyAId}/ai-usage`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ deltaBonusCredits: 2 });
    expect(addBonus.status).toBe(200);
    expect(addBonus.body.bonusCredits).toBe(2);

    const bonusReserve1 = await reserveDailyQuotaOrBonus(
      db,
      familyAId,
      "2026-12-18",
      0,
      0,
      2,
    );
    expect(bonusReserve1).toEqual({ allowed: true, usedBonus: true });

    const limitsAfterBurn = await resolveFamilyAiLimits(
      db,
      familyAId,
      defaults,
      fixedNow,
    );
    expect(limitsAfterBurn.bonusCredits).toBe(1);

    // 3. Timed AI expiry: active before aiExpiresAt, disabled on expiry when onExpiry=disable_ai
    const futureExpiry = "2026-12-25T23:59:59.000Z";
    const savePass = await request(app)
      .put(`/api/admin/families/${familyAId}/ai-override`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({
        aiPaused: false,
        dailyOnDemandLimit: 250,
        weeklyInsightLimit: 50,
        aiExpiresAt: futureExpiry,
        onExpiry: "disable_ai",
        note: "30d QRIS Pass",
      });
    expect(savePass.status).toBe(200);

    const activePass = await resolveFamilyAiLimits(
      db,
      familyAId,
      defaults,
      fixedNow,
    );
    expect(activePass.aiPaused).toBe(false);
    expect(activePass.onDemandLimit).toBe(250);
    // Auto-floored global limit >= onDemandLimit even when dailyGlobalLimit left null!
    expect(activePass.globalLimit).toBe(250);
    expect(activePass.weeklyLimit).toBe(50);

    const afterExpiry = await resolveFamilyAiLimits(
      db,
      familyAId,
      defaults,
      new Date("2026-12-26T00:00:01.000Z"),
    );
    expect(afterExpiry.aiPaused).toBe(true);
    expect(afterExpiry.pauseReason).toBe("expired");

    // 4. Reset today's counter + non-destructive weekly insight reset
    await db
      .insert(aiUsage)
      .values({
        familyId: familyAId,
        usageDate: "2026-12-18",
        onDemandCalls: 12,
        totalCalls: 12,
      })
      .onConflictDoUpdate({
        target: [aiUsage.familyId, aiUsage.usageDate],
        set: { onDemandCalls: 12, totalCalls: 12 },
      });

    const resetUsage = await request(app)
      .post(`/api/admin/families/${familyAId}/ai-usage`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ resetTodayCounters: true, resetWeeklyInsights: true });
    expect(resetUsage.status).toBe(200);
    expect(resetUsage.body.resetTodayCounters).toBe(true);
    expect(resetUsage.body.weeklyResetAt).toBe(fixedNow.toISOString());

    const overviewReset = await request(app)
      .get("/api/admin/overview?range=30d")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");
    const famAReset = overviewReset.body.families.find(
      (f: { id: string }) => f.id === familyAId,
    );
    expect(famAReset.aiQuotaToday.onDemandCalls).toBe(0);
    expect(famAReset.aiInsightsThisWeek.used).toBe(0);

    // 5. Global AI Policy: disable free tier for families without override
    const globalPolicyRes = await request(app)
      .put("/api/admin/ai-config")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({
        defaultFreeAiEnabled: false,
        weeklyInsightLimit: 3,
      });
    expect(globalPolicyRes.status).toBe(200);

    const famBLimits = await resolveFamilyAiLimits(
      db,
      familyBId,
      defaults,
      fixedNow,
    );
    expect(famBLimits.aiPaused).toBe(true);
    expect(famBLimits.pauseReason).toBe("free_tier_disabled");
    expect(famBLimits.weeklyLimit).toBe(3);

    // Parent GET /api/families/:fid surfaces aiAccess.enabled = false
    const famBDetail = await request(app)
      .get(`/api/families/${familyBId}`)
      .set("x-test-user", parentBId)
      .set("x-test-email", "ayah.b@example.com");
    expect(famBDetail.status).toBe(200);
    expect(famBDetail.body.aiAccess).toEqual({
      enabled: false,
      reason: "free_tier_disabled",
      expiresAt: null,
    });

    // Restore free tier default and clean override
    await request(app)
      .put("/api/admin/ai-config")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ defaultFreeAiEnabled: true });
    await request(app)
      .delete(`/api/admin/families/${familyAId}/ai-override`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");
  });

  it("supports QRIS support config and signed-in supporter notes inbox", async () => {
    const samplePngDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const saveQris = await request(app)
      .put("/api/admin/support-config")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({
        enabled: true,
        merchantName: "FamilyCradle Official",
        nmid: "ID1020260000123",
        qrisImageData: samplePngDataUrl,
        noteEn: "Thanks for keeping FamilyCradle free!",
      });
    expect(saveQris.status).toBe(200);

    const publicSupport = await request(app).get("/api/support-config");
    expect(publicSupport.status).toBe(200);
    expect(publicSupport.body.support).toMatchObject({
      enabled: true,
      merchantName: "FamilyCradle Official",
      nmid: "ID1020260000123",
      qrisImageData: samplePngDataUrl,
    });

    const createNote = await request(app)
      .post("/api/support/notes")
      .set("x-test-user", parentAId)
      .set("x-test-email", "bunda.a@example.com")
      .send({
        senderName: "Keluarga A",
        amountIdr: 50000,
        message: "Thank you for helping our 3 AM feeds!",
        familyId: familyAId,
        screenshotData: samplePngDataUrl,
      });
    expect(createNote.status).toBe(201);
    expect(createNote.body.note.hasScreenshot).toBe(true);
    const noteId = createNote.body.note.id as string;

    const overviewWithNote = await request(app)
      .get("/api/admin/overview?range=30d")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");
    expect(overviewWithNote.body.kpis.unreadSupporterNotes).toBe(1);
    expect(overviewWithNote.body.supporterNotes[0]).toMatchObject({
      id: noteId,
      familyId: familyAId,
      amountIdr: 50000,
      screenshotData: samplePngDataUrl,
      status: "unread",
    });

    const ack = await request(app)
      .patch(`/api/admin/supporter-notes/${noteId}`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ status: "acknowledged", adminNote: "Granted 30d pass" });
    expect(ack.status).toBe(200);

    // Disabling support feature altogether turns off public config and blocks POST /api/support/notes
    const disableSupport = await request(app)
      .put("/api/admin/support-config")
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({
        enabled: false,
        merchantName: "FamilyCradle Official",
      });
    expect(disableSupport.status).toBe(200);
    expect(disableSupport.body.support.enabled).toBe(false);

    const blockedNote = await request(app)
      .post("/api/support/notes")
      .set("x-test-user", parentAId)
      .set("x-test-email", "bunda.a@example.com")
      .send({
        senderName: "Keluarga A",
        message: "Should be blocked while disabled",
      });
    expect(blockedNote.status).toBe(403);
    expect(blockedNote.body.error.code).toBe("SUPPORT_DISABLED");
  });

  it("disables/re-enables user accounts, suspends/unsuspends families, and deletes accounts with medicinePlan FKs safely", async () => {
    // Seed session + push subscription for parentB
    await db.insert(session).values({
      id: "sess-parent-b",
      token: "tok-parent-b",
      userId: parentBId,
      expiresAt: new Date("2026-12-25T00:00:00.000Z"),
      createdAt: fixedNow,
      updatedAt: fixedNow,
    });
    await db.insert(pushSubscription).values({
      id: "push-parent-b",
      userId: parentBId,
      endpoint: "https://fcm.googleapis.com/fcm/send/test-b",
      p256dh: "k1",
      auth: "a1",
      createdAt: recentIso,
      lastUsedAt: recentIso,
    });

    // Cannot disable own super-admin account
    const selfDisable = await request(app)
      .put(`/api/admin/users/${superAdminId}/status`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ disabled: true, reason: "oops" });
    expect(selfDisable.status).toBe(409);

    // Disable parentB: revokes session, disables push, blocks /api/me immediately
    const disableRes = await request(app)
      .put(`/api/admin/users/${parentBId}/status`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ disabled: true, reason: "Abuse check" });
    expect(disableRes.status).toBe(200);

    const remainingSessions = await db
      .select()
      .from(session)
      .where(eq(session.userId, parentBId));
    expect(remainingSessions).toHaveLength(0);

    const pushRow = await db
      .select()
      .from(pushSubscription)
      .where(eq(pushSubscription.id, "push-parent-b"))
      .get();
    expect(pushRow?.disabledAt).not.toBeNull();

    const blockedMe = await request(app)
      .get("/api/me")
      .set("x-test-user", parentBId)
      .set("x-test-email", "ayah.b@example.com");
    expect(blockedMe.status).toBe(403);
    expect(blockedMe.body.error.code).toBe("ACCOUNT_DISABLED");

    // Re-enable parentB
    const enableRes = await request(app)
      .put(`/api/admin/users/${parentBId}/status`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ disabled: false });
    expect(enableRes.status).toBe(200);

    const allowedMe = await request(app)
      .get("/api/me")
      .set("x-test-user", parentBId)
      .set("x-test-email", "ayah.b@example.com");
    expect(allowedMe.status).toBe(200);

    // Suspend Family A -> blocks /api/families/:fid while GET /api/families still flags suspended: true
    const suspendFam = await request(app)
      .put(`/api/admin/families/${familyAId}/status`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ suspended: true, reason: "Temporary hold" });
    expect(suspendFam.status).toBe(200);

    const famList = await request(app)
      .get("/api/families")
      .set("x-test-user", parentAId)
      .set("x-test-email", "bunda.a@example.com");
    expect(famList.status).toBe(200);
    expect(famList.body.items[0]).toMatchObject({
      id: familyAId,
      suspended: true,
      suspendedReason: "Temporary hold",
    });

    const blockedFamilyDetail = await request(app)
      .get(`/api/families/${familyAId}`)
      .set("x-test-user", parentAId)
      .set("x-test-email", "bunda.a@example.com");
    expect(blockedFamilyDetail.status).toBe(403);
    expect(blockedFamilyDetail.body.error.code).toBe("FAMILY_SUSPENDED");

    // Unsuspend Family A
    await request(app)
      .put(`/api/admin/families/${familyAId}/status`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com")
      .send({ suspended: false });

    // Seed a medicinePlan created by parentB + familyRevCounter so deletion exercises the medicinePlan FK fix!
    await db
      .insert(familyRevCounter)
      .values({ familyId: familyBId, rev: 1 })
      .onConflictDoNothing();
    await db.insert(medicinePlan).values({
      id: "019ac700-0000-7000-8000-000000000999",
      familyId: familyBId,
      childId: childB1Id,
      name: "Paracetamol",
      dose: 2.5,
      unit: "ml",
      scheduleMode: "interval",
      intervalHours: 6,
      startDate: "2026-12-18",
      status: "active",
      createdBy: parentBId,
      updatedBy: parentBId,
      createdAt: recentIso,
      updatedAt: recentIso,
    });

    // Deleting sole parent with block returns 409 SOLE_PARENT
    const blockDelete = await request(app)
      .delete(`/api/admin/users/${parentBId}?soleFamilyMode=block`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");
    expect(blockDelete.status).toBe(409);
    expect(blockDelete.body.error.code).toBe("SOLE_PARENT");

    // Deleting sole parent with soft_delete succeeds cleanly with ZERO medicinePlan FK crash!
    const deleteUserRes = await request(app)
      .delete(`/api/admin/users/${parentBId}?soleFamilyMode=soft_delete`)
      .set("x-test-user", superAdminId)
      .set("x-test-email", "falobma36@gmail.com");
    expect(deleteUserRes.status).toBe(200);
    expect(deleteUserRes.body.ok).toBe(true);

    const deletedUserRow = await db
      .select()
      .from(user)
      .where(eq(user.id, parentBId))
      .get();
    expect(deletedUserRow).toBeUndefined();
  });
});
