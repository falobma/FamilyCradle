import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import pino from "pino";
import request from "supertest";
import { TRACKABLE_MODULES } from "@familycradle/shared";
import { createApp } from "../app.js";
import { readEnvironment } from "../config.js";
import {
  child,
  family,
  familyMember,
  familyRevCounter,
  logEntry,
  pushSubscription,
  reminderSetting,
  schema,
  user,
  userProfile,
} from "../db/schema.js";
import { dispatchReminders } from "../reminder-dispatcher.js";
import { createFamilyRouter } from "./families.js";

vi.mock("web-push", () => ({
  default: {
    setVapidDetails: vi.fn(),
    sendNotification: vi.fn().mockResolvedValue({}),
  },
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn().mockResolvedValue({}),
}));

const parentId = "019ac900-0000-7000-8000-000000000101";
const caregiverId = "019ac900-0000-7000-8000-000000000102";
const familyId = "019ac900-0000-7000-8000-000000000104";
const childId = "019ac900-0000-7000-8000-000000000105";
const nowIso = new Date().toISOString();

const dbPath = join(tmpdir(), `family-modules-route-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });
const apiRouter = Router();
apiRouter.use(createFamilyRouter(db));

const app = createApp({
  appOrigin: "http://localhost:5173",
  apiAuthMiddleware: (req, res, next) => {
    req.headers.origin ??= "http://localhost:5173";
    if (req.header("x-test-user")) {
      res.locals.session = { user: { id: req.header("x-test-user") } };
    }
    next();
  },
  apiRouter,
  checkDatabase: async () => undefined,
  logger: pino({ level: "silent" }),
});

describe("family enabledModules", () => {
  beforeAll(async () => {
    await migrate(db, {
      migrationsFolder: fileURLToPath(
        new URL("../db/migrations", import.meta.url),
      ),
    });
    await db.insert(user).values([
      {
        id: parentId,
        name: "Mom",
        email: "mom-mod@example.com",
        emailVerified: true,
        termsAccepted: true,
        privacyAccepted: true,
        adultConfirmed: true,
        authorizedCaregiver: true,
        tosAcceptedAt: new Date(),
        tosVersion: "1",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: caregiverId,
        name: "Suster",
        email: "suster-mod@example.com",
        emailVerified: true,
        termsAccepted: true,
        privacyAccepted: true,
        adultConfirmed: true,
        authorizedCaregiver: true,
        tosAcceptedAt: new Date(),
        tosVersion: "1",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    await db.insert(userProfile).values([
      {
        userId: parentId,
        displayName: "Mom",
        tosAcceptedAt: nowIso,
        tosVersion: "1",
      },
      {
        userId: caregiverId,
        displayName: "Suster",
        tosAcceptedAt: nowIso,
        tosVersion: "1",
      },
    ]);
    await db.insert(family).values({
      id: familyId,
      name: "Keluarga Fokus",
      timezone: "Asia/Jakarta",
      createdBy: parentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: parentId,
    });
    await db.insert(familyRevCounter).values({ familyId, rev: 1 });
    await db.insert(familyMember).values([
      {
        id: "019ac900-0000-7000-8000-000000000111",
        familyId,
        userId: parentId,
        role: "mom",
        joinedAt: nowIso,
        createdBy: parentId,
        createdAt: nowIso,
        updatedAt: nowIso,
        updatedBy: parentId,
      },
      {
        id: "019ac900-0000-7000-8000-000000000112",
        familyId,
        userId: caregiverId,
        role: "caregiver",
        joinedAt: nowIso,
        createdBy: parentId,
        createdAt: nowIso,
        updatedAt: nowIso,
        updatedBy: parentId,
      },
    ]);
    await db.insert(child).values({
      id: childId,
      familyId,
      name: "Zoya",
      sex: "female",
      dateOfBirth: "2026-01-01",
      birthWeightG: 3100,
      createdBy: parentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: parentId,
    });
  });

  afterAll(() => {
    client.close();
  });

  it("defaults all modules active, restricts updates to parents, guards active timers, and skips reminders for disabled modules", async () => {
    const initial = await request(app)
      .get(`/api/families/${familyId}`)
      .set("x-test-user", parentId);
    expect(initial.status).toBe(200);
    expect(initial.body.enabledModules).toEqual([...TRACKABLE_MODULES]);

    // Caregiver cannot modify enabledModules
    const caregiverBlocked = await request(app)
      .patch(`/api/families/${familyId}`)
      .set("x-test-user", caregiverId)
      .send({ enabledModules: ["breastfeed", "pumping"] });
    expect(caregiverBlocked.status).toBe(403);

    // Insert a running sleep timer
    const timerId = "019ac900-0000-7000-8000-000000000150";
    await db.insert(logEntry).values({
      id: timerId,
      familyId,
      childId,
      type: "sleep",
      status: "running",
      startedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      details: JSON.stringify({ category: "nap" }),
      source: "manual",
      createdBy: parentId,
      updatedBy: parentId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Disabling sleep while a sleep timer runs returns 409 ACTIVE_TIMERS
    const conflict = await request(app)
      .patch(`/api/families/${familyId}`)
      .set("x-test-user", parentId)
      .send({ enabledModules: ["breastfeed", "pumping"] });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("ACTIVE_TIMERS");

    // Retrying with stopRunningTimers: true stops the timer and saves
    const saved = await request(app)
      .patch(`/api/families/${familyId}`)
      .set("x-test-user", parentId)
      .send({
        enabledModules: ["breastfeed", "pumping"],
        stopRunningTimers: true,
      });
    expect(saved.status).toBe(200);
    expect(saved.body.enabledModules).toEqual(["breastfeed", "pumping"]);

    const timerRow = await db
      .select()
      .from(logEntry)
      .where(eq(logEntry.id, timerId))
      .get();
    expect(timerRow?.status).toBe("completed");
    expect(timerRow?.endedAt).toBeTruthy();

    // Reminder dispatcher skips disabled medicine reminders when illness is OFF
    await db.insert(pushSubscription).values({
      id: "019ac900-0000-7000-8000-000000000160",
      userId: parentId,
      endpoint: "https://fcm.googleapis.com/fcm/send/mod-test",
      p256dh: "p256dh",
      auth: "auth",
      createdAt: nowIso,
      lastUsedAt: nowIso,
    });
    await db.insert(reminderSetting).values({
      id: "019ac900-0000-7000-8000-000000000161",
      userId: parentId,
      familyId,
      childId,
      kind: "medicine",
      enabled: true,
      ignoreQuietHours: true,
      hideDetails: false,
      updatedAt: nowIso,
    });
    const fiveHoursAgo = new Date(Date.now() - 5 * 3600_000).toISOString();
    await db.insert(logEntry).values({
      id: "019ac900-0000-7000-8000-000000000162",
      familyId,
      childId,
      type: "medicine",
      status: "completed",
      startedAt: fiveHoursAgo,
      endedAt: fiveHoursAgo,
      details: JSON.stringify({
        name: "Paracetamol",
        dose: 2.5,
        unit: "ml",
        nextDoseInHours: 4,
      }),
      source: "manual",
      createdBy: parentId,
      updatedBy: parentId,
      createdAt: fiveHoursAgo,
      updatedAt: fiveHoursAgo,
    });

    const env = readEnvironment({
      APP_URL: "http://localhost:5173",
      BETTER_AUTH_URL: "http://localhost:5173",
      BETTER_AUTH_SECRET: "a-development-secret-that-is-at-least-32-bytes",
      TURSO_DATABASE_URL: "libsql://familycradle-dev-example.turso.io",
      TURSO_AUTH_TOKEN: "development-token",
      SMTP_USER: "familycradle.sender@example.com",
      SMTP_APP_PASSWORD: "development-app-password",
      INTERNAL_JOB_AUDIENCE: "https://example.com/internal/jobs",
      INTERNAL_JOB_SA_EMAIL:
        "familycradle-scheduler@example-project.iam.gserviceaccount.com",
      VAPID_PUBLIC_KEY: "test-pub",
      VAPID_PRIVATE_KEY: "test-priv",
      VAPID_SUBJECT: "mailto:test@example.com",
    });
    const reminderResult = await dispatchReminders(db, env, new Date());
    expect(reminderResult).toEqual({ status: "ok", sent: 0, skipped: 1 });
  });
});
