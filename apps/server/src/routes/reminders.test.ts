import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import pino from "pino";
import request from "supertest";
import { createApp } from "../app.js";
import { readEnvironment } from "../config.js";
import {
  child,
  family,
  familyMember,
  schema,
  user,
  userProfile,
} from "../db/schema.js";
import { createReminderRouter } from "./reminders.js";

const userId = "019ac600-0000-7000-8000-000000000501";
const outsiderId = "019ac600-0000-7000-8000-000000000502";
const familyId = "019ac600-0000-7000-8000-000000000503";
const childId = "019ac600-0000-7000-8000-000000000504";
const now = new Date().toISOString();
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
  VAPID_PUBLIC_KEY:
    "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8",
  VAPID_PRIVATE_KEY: "test-private-key",
  VAPID_SUBJECT: "mailto:support@familycradle.test",
});
const dbPath = join(tmpdir(), `family-reminders-route-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });
const app = createApp({
  appOrigin: "http://localhost:5173",
  apiAuthMiddleware: (req, res, next) => {
    req.headers.origin ??= "http://localhost:5173";
    if (req.header("x-test-user"))
      res.locals.session = { user: { id: req.header("x-test-user") } };
    next();
  },
  apiRouter: createReminderRouter(db, env),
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
      id: userId,
      name: "Parent",
      email: "rem-parent@example.com",
      emailVerified: true,
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: new Date(),
      tosVersion: "test",
    },
    {
      id: outsiderId,
      name: "Outsider",
      email: "rem-outsider@example.com",
      emailVerified: true,
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: new Date(),
      tosVersion: "test",
    },
  ]);
  await db.insert(userProfile).values([
    { userId, displayName: "Parent", tosAcceptedAt: now, tosVersion: "test" },
    {
      userId: outsiderId,
      displayName: "Outsider",
      tosAcceptedAt: now,
      tosVersion: "test",
    },
  ]);
  await db.insert(family).values({
    id: familyId,
    name: "Reminder Family",
    timezone: "Asia/Jakarta",
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
    updatedBy: userId,
  });
  await db.insert(familyMember).values({
    id: "019ac600-0000-7000-8000-000000000505",
    familyId,
    userId,
    role: "mom",
    joinedAt: now,
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
    updatedBy: userId,
  });
  await db.insert(child).values({
    id: childId,
    familyId,
    name: "Baby",
    sex: "female",
    dateOfBirth: "2026-01-01",
    birthWeightG: 3000,
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
    updatedBy: userId,
  });
});

afterAll(async () => {
  await client.close();
});

describe("reminder and push subscription routes", () => {
  it("loads defaults, saves settings atomically, and enforces family membership", async () => {
    const denied = await request(app)
      .get(`/api/reminders?familyId=${familyId}`)
      .set("x-test-user", outsiderId);
    expect(denied.status).toBe(404);

    const initial = await request(app)
      .get(`/api/reminders?familyId=${familyId}`)
      .set("x-test-user", userId);
    expect(initial.status).toBe(200);
    expect(initial.body.vapidPublicKey).toBe(env.VAPID_PUBLIC_KEY);
    expect(initial.body.settings).toHaveLength(5);

    const saved = await request(app)
      .put("/api/reminders")
      .set("x-test-user", userId)
      .send({
        familyId,
        settings: [
          {
            childId,
            kind: "feed_interval",
            enabled: true,
            intervalHours: 4,
            quietStart: "22:00",
            quietEnd: "06:00",
            ignoreQuietHours: true,
            hideDetails: true,
          },
        ],
      });
    expect(saved.status).toBe(204);

    const after = await request(app)
      .get(`/api/reminders?familyId=${familyId}`)
      .set("x-test-user", userId);
    const feedSetting = after.body.settings.find(
      (s: { kind: string }) => s.kind === "feed_interval",
    );
    expect(feedSetting).toMatchObject({
      enabled: true,
      intervalHours: 4,
      quietStart: "22:00",
      quietEnd: "06:00",
      ignoreQuietHours: true,
      hideDetails: true,
    });
  });

  it("validates push endpoints (including Edge WNS, rejecting arbitrary hosts/ports) and subscribes/unsubscribes", async () => {
    const badHost = await request(app)
      .post("/api/push/subscriptions")
      .set("x-test-user", userId)
      .send({
        endpoint: "https://evil.example.com/push",
        keys: { p256dh: "A".repeat(30), auth: "B".repeat(16) },
      });
    expect(badHost.status).toBe(400);

    const badPort = await request(app)
      .post("/api/push/subscriptions")
      .set("x-test-user", userId)
      .send({
        endpoint: "https://fcm.googleapis.com:8443/fcm/send/abc",
        keys: { p256dh: "A".repeat(30), auth: "B".repeat(16) },
      });
    expect(badPort.status).toBe(400);

    const edgeSub = await request(app)
      .post("/api/push/subscriptions")
      .set("x-test-user", userId)
      .send({
        endpoint: "https://wns2-sg2p.notify.windows.com/w/?token=123",
        expirationTime: null,
        keys: { p256dh: "A".repeat(30), auth: "B".repeat(16) },
      });
    expect(edgeSub.status).toBe(201);

    const unsub = await request(app)
      .delete("/api/push/subscriptions")
      .set("x-test-user", userId)
      .send({
        endpoint: "https://wns2-sg2p.notify.windows.com/w/?token=123",
      });
    expect(unsub.status).toBe(204);
  });
});
