import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { Router } from "express";
import pino from "pino";
import request from "supertest";
import { createApp } from "../app.js";
import {
  aiUsage,
  child,
  childPhoto,
  curhatAudio,
  curhatDailySummary,
  curhatEntry,
  family,
  familyAiOverride,
  familyMember,
  familyRevCounter,
  growthMeasurement,
  logEntry,
  schema,
  user,
  userProfile,
} from "../db/schema.js";
import { createCurhatRouter } from "./curhat.js";
import { createFamilyRouter } from "./families.js";
import { createInsightsRouter } from "./insights.js";

const userId = "019ac600-0000-7000-8000-000000000181";
const caregiverId = "019ac600-0000-7000-8000-000000000185";
const familyId = "019ac600-0000-7000-8000-000000000182";
const childId = "019ac600-0000-7000-8000-000000000183";
const currentTime = new Date("2026-12-16T12:00:00.000Z");
const nowIso = currentTime.toISOString();
const dbPath = join(tmpdir(), `family-curhat-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });
let curhatProviderCalls = 0;
let lastCurhatPrompt: { system: string; userPrompt: string } | null = null;

const apiRouter = Router();
apiRouter.use(createFamilyRouter(db));
apiRouter.use(
  createCurhatRouter(db, {
    model: "test-model",
    now: () => currentTime,
    provider: async ({ system, userPrompt, jsonSchema }) => {
      curhatProviderCalls += 1;
      lastCurhatPrompt = { system, userPrompt };
      if (jsonSchema) {
        return JSON.stringify({
          headline: "Hari ceria bersama Zoya",
          mood: "ceria",
          story: "Zoya menyusu lahap dan tidur nyenyak hari ini.",
          highlights: ["4x menyusu langsung", "Tidur siang pulas"],
        });
      }
      return {
        text: "Hebat banget Bunda! Semangat terus merawat Zoya hari ini.",
        usage: {
          model: "test-model",
          inputTokens: 480,
          outputTokens: 75,
          thinkingTokens: 40,
          totalTokens: 595,
          costUsd: 0.000264,
          estimatedCostIdr: 4.36,
        },
      };
    },
  }),
);
apiRouter.use(
  createInsightsRouter(db, {
    model: "test-model",
    now: () => currentTime,
    generate: async () => ({
      text: JSON.stringify({
        headline: "Pola menyusu Zoya terlihat teratur",
        highlights: [
          {
            title: "Volume botol",
            detail: "Tercatat 2 sesi botol dengan total 110 ml.",
            metricRef: "feeding",
          },
        ],
        suggestions: [
          {
            title: "Pertahankan ritme",
            detail: "Catat sisa susu agar tren porsi makin akurat.",
          },
        ],
        askYourDoctor: [],
        missingData: [],
      }),
      finishReason: "stop",
      usage: { prompt: 100, completion: 50, total: 150 },
    }),
  }),
);

const app = createApp({
  appOrigin: "http://localhost:5173",
  apiAuthMiddleware: (req, res, next) => {
    req.headers.origin ??= "http://localhost:5173";
    if (req.header("x-test-user"))
      res.locals.session = { user: { id: req.header("x-test-user") } };
    next();
  },
  apiRouter,
  checkDatabase: async () => undefined,
  logger: pino({ level: "silent" }),
});

describe("Curhat ke AI, child photo, and milk AI insight", () => {
  beforeAll(async () => {
    await client.execute("PRAGMA foreign_keys = ON");
    const migrationsFolder = fileURLToPath(
      new URL("../db/migrations", import.meta.url),
    );
    await migrate(db, { migrationsFolder });
    await db.insert(user).values([
      {
        id: userId,
        name: "Bunda Zoya",
        email: "bunda@example.com",
        emailVerified: true,
        termsAccepted: true,
        privacyAccepted: true,
        adultConfirmed: true,
        authorizedCaregiver: true,
        tosAcceptedAt: currentTime,
        tosVersion: "test",
        createdAt: currentTime,
        updatedAt: currentTime,
      },
      {
        id: caregiverId,
        name: "Pengasuh Zoya",
        email: "pengasuh@example.com",
        emailVerified: true,
        termsAccepted: true,
        privacyAccepted: true,
        adultConfirmed: true,
        authorizedCaregiver: true,
        tosAcceptedAt: currentTime,
        tosVersion: "test",
        createdAt: currentTime,
        updatedAt: currentTime,
      },
    ]);
    await db.insert(userProfile).values([
      {
        userId,
        displayName: "Bunda Zoya",
        language: "id",
        timezone: "Asia/Jakarta",
        tosAcceptedAt: nowIso,
        tosVersion: "2026-01",
      },
      {
        userId: caregiverId,
        displayName: "Pengasuh Zoya",
        language: "id",
        timezone: "Asia/Jakarta",
        tosAcceptedAt: nowIso,
        tosVersion: "2026-01",
      },
    ]);
    await db.insert(family).values({
      id: familyId,
      name: "Keluarga Zoya",
      timezone: "Asia/Jakarta",
      aiConsent: true,
      createdAt: nowIso,
      createdBy: userId,
      updatedAt: nowIso,
      updatedBy: userId,
    });
    await db.insert(familyRevCounter).values({ familyId, currentRev: 1 });
    await db.insert(familyMember).values([
      {
        id: "019ac600-0000-7000-8000-000000000184",
        familyId,
        userId,
        role: "mom",
        joinedAt: nowIso,
        createdAt: nowIso,
        createdBy: userId,
        updatedAt: nowIso,
        updatedBy: userId,
      },
      {
        id: "019ac600-0000-7000-8000-000000000186",
        familyId,
        userId: caregiverId,
        role: "caregiver",
        joinedAt: nowIso,
        createdAt: nowIso,
        createdBy: userId,
        updatedAt: nowIso,
        updatedBy: userId,
      },
    ]);
    await db.insert(child).values({
      id: childId,
      familyId,
      name: "Zoya",
      sex: "female",
      dateOfBirth: "2026-12-12",
      birthWeightG: 3100,
      feedingMode: "mixed",
      createdAt: nowIso,
      createdBy: userId,
      updatedAt: nowIso,
      updatedBy: userId,
    });
  });

  beforeEach(async () => {
    curhatProviderCalls = 0;
    lastCurhatPrompt = null;
    await db.delete(aiUsage);
    await db.delete(familyAiOverride);
    await db.delete(curhatAudio);
    await db.delete(curhatEntry);
    await db.delete(curhatDailySummary);
    await db.delete(childPhoto);
    await db.delete(growthMeasurement);
    await db.delete(logEntry);
  });

  afterAll(() => {
    client.close();
  });

  it("saves voice curhat with audio, returns AI reply, plays back audio, summarizes, and deletes cleanly", async () => {
    // Valid WebM/EBML magic header (1A 45 DF A3)
    const validWebmAudio = Buffer.from([
      0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01,
    ]).toString("base64");
    const postRes = await request(app)
      .post(`/api/children/${childId}/curhat`)
      .set("x-test-user", userId)
      .send({
        entryDate: "2026-12-16",
        inputMode: "voice",
        content: "Hari ini Zoya ceria banget dan menyusu lahap!",
        audioBase64: validWebmAudio,
        mimeType: "audio/webm;codecs=opus",
        durationSec: 18,
        language: "id",
      });

    expect(postRes.status).toBe(201);
    expect(postRes.body.userEntry.hasAudio).toBe(true);
    expect(postRes.body.userEntry.durationSec).toBe(18);
    expect(postRes.body.assistantEntry?.content).toContain("Hebat banget");

    const audioRes = await request(app)
      .get(`/api/curhat/entries/${postRes.body.userEntry.id}/audio`)
      .set("x-test-user", userId);
    expect(audioRes.status).toBe(200);
    expect(audioRes.body.audioBase64).toBe(validWebmAudio);

    const sumRes = await request(app)
      .post(`/api/children/${childId}/curhat/summarize`)
      .set("x-test-user", userId)
      .send({ date: "2026-12-16", language: "id" });
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.dailySummary.headline).toBe("Hari ceria bersama Zoya");
    expect(sumRes.body.dailySummary.highlights).toHaveLength(2);

    const listSums = await request(app)
      .get(`/api/children/${childId}/curhat/summaries`)
      .set("x-test-user", userId);
    expect(listSums.status).toBe(200);
    expect(listSums.body.items).toHaveLength(1);

    const delRes = await request(app)
      .delete(`/api/curhat/entries/${postRes.body.userEntry.id}`)
      .set("x-test-user", userId);
    expect(delRes.status).toBe(204);

    const audioAfterDel = await request(app)
      .get(`/api/curhat/entries/${postRes.body.userEntry.id}/audio`)
      .set("x-test-user", userId);
    expect(audioAfterDel.status).toBe(404);
  });

  it("rejects non-audio bytes and disallowed MIME types on voice uploads", async () => {
    const forgedHtml = Buffer.from("<script>alert(1)</script>").toString(
      "base64",
    );
    const badMagicRes = await request(app)
      .post(`/api/children/${childId}/curhat`)
      .set("x-test-user", userId)
      .send({
        entryDate: "2026-12-16",
        inputMode: "voice",
        content: "Test forged payload",
        audioBase64: forgedHtml,
        mimeType: "audio/webm",
        language: "id",
      });
    expect(badMagicRes.status).toBe(400);
    expect(badMagicRes.body.error.code).toBe("VALIDATION_ERROR");

    const badMimeRes = await request(app)
      .post(`/api/children/${childId}/curhat`)
      .set("x-test-user", userId)
      .send({
        entryDate: "2026-12-16",
        inputMode: "voice",
        content: "Test unsupported mime",
        audioBase64: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]).toString("base64"),
        mimeType: "audio/x-executable",
        language: "id",
      });
    expect(badMimeRes.status).toBe(400);
    expect(badMimeRes.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("enforces daily AI quota cap on curhat reply and falls back to local summary", async () => {
    await db.insert(aiUsage).values({
      familyId,
      usageDate: "2026-12-16",
      onDemandCalls: 50,
      totalCalls: 50,
    });

    const postRes = await request(app)
      .post(`/api/children/${childId}/curhat`)
      .set("x-test-user", userId)
      .send({
        entryDate: "2026-12-16",
        inputMode: "text",
        content: "Zoya baru tidur nyenyak setelah menyusu.",
        language: "id",
      });
    expect(postRes.status).toBe(201);
    expect(postRes.body.userEntry.content).toContain("tidur nyenyak");
    expect(postRes.body.assistantEntry).toBeNull();
    expect(curhatProviderCalls).toBe(0);

    const sumRes = await request(app)
      .post(`/api/children/${childId}/curhat/summarize`)
      .set("x-test-user", userId)
      .send({ date: "2026-12-16", language: "id" });
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.dailySummary.headline).toBe(
      "Cerita hari ini bersama Zoya",
    );
    expect(curhatProviderCalls).toBe(0);
  });

  it("prevents caregivers from deleting another member's curhat entry while allowing their own", async () => {
    const parentEntry = await request(app)
      .post(`/api/children/${childId}/curhat`)
      .set("x-test-user", userId)
      .send({
        entryDate: "2026-12-16",
        inputMode: "text",
        content: "Catatan pribadi bunda hari ini.",
        language: "id",
      });
    expect(parentEntry.status).toBe(201);

    const forbiddenDel = await request(app)
      .delete(`/api/curhat/entries/${parentEntry.body.userEntry.id}`)
      .set("x-test-user", caregiverId);
    expect(forbiddenDel.status).toBe(403);
    expect(forbiddenDel.body.error.code).toBe("FORBIDDEN");

    const caregiverEntry = await request(app)
      .post(`/api/children/${childId}/curhat`)
      .set("x-test-user", caregiverId)
      .send({
        entryDate: "2026-12-16",
        inputMode: "text",
        content: "Catatan pengasuh siang ini.",
        language: "id",
      });
    expect(caregiverEntry.status).toBe(201);

    const ownDel = await request(app)
      .delete(`/api/curhat/entries/${caregiverEntry.body.userEntry.id}`)
      .set("x-test-user", caregiverId);
    expect(ownDel.status).toBe(204);
  });

  it("uploads, fetches, and deletes child avatar photo", async () => {
    // Minimal valid JPEG magic bytes (FF D8 FF ...)
    const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString(
      "base64",
    );
    const putRes = await request(app)
      .put(`/api/children/${childId}/photo`)
      .set("x-test-user", userId)
      .send({ photoBase64: fakeJpeg });
    expect(putRes.status).toBe(200);
    expect(putRes.body.hasPhoto).toBe(true);

    const getRes = await request(app)
      .get(`/api/children/${childId}/photo`)
      .set("x-test-user", userId);
    expect(getRes.status).toBe(200);
    expect(getRes.body.photoBase64).toBe(fakeJpeg);

    const delRes = await request(app)
      .delete(`/api/children/${childId}/photo`)
      .set("x-test-user", userId);
    expect(delRes.status).toBe(204);
  });

  it("generates milk_suggestion AI insight with feeding metrics", async () => {
    await db.insert(logEntry).values([
      {
        id: "019ac600-0000-7000-8000-000000000201",
        familyId,
        childId,
        type: "bottle",
        status: "completed",
        startedAt: "2026-12-16T03:00:00.000Z",
        amountMl: 60,
        details: JSON.stringify({ milkType: "asip", leftoverMl: 10 }),
        createdBy: userId,
        createdAt: nowIso,
        updatedBy: userId,
        updatedAt: nowIso,
      },
      {
        id: "019ac600-0000-7000-8000-000000000202",
        familyId,
        childId,
        type: "bottle",
        status: "completed",
        startedAt: "2026-12-16T06:00:00.000Z",
        amountMl: 60,
        details: JSON.stringify({ milkType: "formula", formulaBrand: "S26" }),
        createdBy: userId,
        createdAt: nowIso,
        updatedBy: userId,
        updatedAt: nowIso,
      },
    ]);

    const res = await request(app)
      .post(`/api/children/${childId}/insights`)
      .set("x-test-user", userId)
      .send({ kind: "milk_suggestion", language: "id" });

    expect(res.status).toBe(200);
    expect(res.body.kind).toBe("milk_suggestion");
    expect(res.body.content.headline).toContain("Zoya");
  });

  it("includes infant age, latest growth weight, feeding mode, local time, and routine details in AI Companion prompt", async () => {
    await db.insert(growthMeasurement).values({
      id: "019ac600-0000-7000-8000-000000000301",
      familyId,
      childId,
      measuredAt: "2026-12-15",
      weightG: 3450,
      lengthMm: 505,
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await db.insert(logEntry).values([
      {
        id: "019ac600-0000-7000-8000-000000000302",
        familyId,
        childId,
        type: "bottle",
        status: "completed",
        startedAt: "2026-12-16T03:00:00.000Z",
        amountMl: 60,
        details: JSON.stringify({ milkType: "asip", leftoverMl: 10 }),
        createdBy: userId,
        createdAt: nowIso,
        updatedBy: userId,
        updatedAt: nowIso,
      },
      {
        id: "019ac600-0000-7000-8000-000000000303",
        familyId,
        childId,
        type: "bottle",
        status: "completed",
        startedAt: "2026-12-15T06:00:00.000Z",
        amountMl: 70,
        details: JSON.stringify({ milkType: "formula" }),
        createdBy: userId,
        createdAt: nowIso,
        updatedBy: userId,
        updatedAt: nowIso,
      },
    ]);

    const res = await request(app)
      .post(`/api/children/${childId}/curhat`)
      .set("x-test-user", userId)
      .send({
        entryDate: "2026-12-16",
        inputMode: "text",
        content: "how much does Zoya need based on her age?",
        language: "en",
      });

    expect(res.status).toBe(201);
    expect(lastCurhatPrompt).not.toBeNull();
    expect(lastCurhatPrompt?.userPrompt).toContain("4 days old (born 2026-12-12)");
    expect(lastCurhatPrompt?.userPrompt).toContain("Sex: female");
    expect(lastCurhatPrompt?.userPrompt).toContain("Feeding mode: mixed");
    expect(lastCurhatPrompt?.userPrompt).toContain("3.45 kg (3450 g");
    expect(lastCurhatPrompt?.userPrompt).toContain("50.5 cm");
    expect(lastCurhatPrompt?.userPrompt).toContain("50ml ASIP/breastmilk");
    expect(lastCurhatPrompt?.userPrompt).toContain("Prior 7-day baseline (1 logged day): avg 70ml bottle/day");
    expect(lastCurhatPrompt?.userPrompt).toContain("19:00 (Asia/Jakarta)");
    expect(lastCurhatPrompt?.system).toContain("NEVER ask the parent for the baby's age, weight, or feeding mode");
    expect(res.body.assistantEntry?.aiUsage).toEqual({
      model: "test-model",
      inputTokens: 480,
      outputTokens: 75,
      thinkingTokens: 40,
      totalTokens: 595,
      costUsd: 0.000264,
      estimatedCostIdr: 4.36,
    });

    const listRes = await request(app)
      .get(`/api/children/${childId}/curhat?date=2026-12-16`)
      .set("x-test-user", userId);
    expect(listRes.status).toBe(200);
    expect(listRes.body.hasAnyEntry).toBe(true);
    const savedAssistant = (
      listRes.body.entries as Array<{ role: string; aiUsage?: unknown }>
    ).find((e) => e.role === "assistant");
    expect(savedAssistant?.aiUsage).toEqual(res.body.assistantEntry?.aiUsage);

    // Even when querying a different day with no entries, hasAnyEntry remains true
    const otherDayRes = await request(app)
      .get(`/api/children/${childId}/curhat?date=2026-12-17`)
      .set("x-test-user", userId);
    expect(otherDayRes.status).toBe(200);
    expect(otherDayRes.body.entries).toEqual([]);
    expect(otherDayRes.body.hasAnyEntry).toBe(true);
  });

  it("sends an automatic expired-AI reply in curhat and blocks AI summary when AI access has expired", async () => {
    await db.insert(familyAiOverride).values({
      familyId,
      aiPaused: false,
      aiExpiresAt: "2026-12-15T23:59:59.999Z",
      onExpiry: "pause",
      bonusCredits: 10,
      updatedBy: userId,
      updatedAt: nowIso,
    });

    const postRes = await request(app)
      .post(`/api/children/${childId}/curhat`)
      .set("x-test-user", userId)
      .send({
        entryDate: "2026-12-16",
        inputMode: "text",
        content: "Hi",
        language: "en",
      });

    expect(postRes.status).toBe(201);
    expect(postRes.body.userEntry.content).toBe("Hi");
    expect(postRes.body.assistantEntry?.role).toBe("assistant");
    expect(postRes.body.assistantEntry?.content).toContain(
      "Your AI capabilities expired on 2026-12-15. Please contact the admin at Falobma36@gmail.com",
    );
    expect(postRes.body.assistantEntry?.aiUsage).toBeNull();
    expect(curhatProviderCalls).toBe(0);

    const sumRes = await request(app)
      .post(`/api/children/${childId}/curhat/summarize`)
      .set("x-test-user", userId)
      .send({ date: "2026-12-16", language: "en" });
    expect(sumRes.status).toBe(403);
    expect(sumRes.body.error.code).toBe("AI_PAUSED");
    expect(sumRes.body.error.message).toContain(
      "Please contact the admin at Falobma36@gmail.com",
    );
    expect(curhatProviderCalls).toBe(0);
  });
});
