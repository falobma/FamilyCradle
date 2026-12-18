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
import {
  family,
  familyMember,
  schema,
  user,
  userProfile,
} from "../db/schema.js";
import { createMeRouter } from "./me.js";

const userId = "019ac600-0000-7000-8000-000000000701";
const familyId = "019ac600-0000-7000-8000-000000000702";
const now = new Date().toISOString();
const dbPath = join(tmpdir(), `family-me-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });
const app = createApp({
  appOrigin: "http://localhost:5173",
  apiAuthMiddleware: (req, res, next) => {
    req.headers.origin ??= "http://localhost:5173";
    if (req.header("x-test-user"))
      res.locals.session = {
        user: {
          id: req.header("x-test-user"),
          name: "Parent",
          email: "me@example.com",
        },
      };
    next();
  },
  apiRouter: createMeRouter(db),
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
    name: "Parent",
    email: "me@example.com",
    emailVerified: true,
    termsAccepted: true,
    privacyAccepted: true,
    adultConfirmed: true,
    authorizedCaregiver: true,
    tosAcceptedAt: new Date(),
    tosVersion: "test",
  });
  await db.insert(userProfile).values({
    userId,
    displayName: "Parent",
    tosAcceptedAt: now,
    tosVersion: "test",
  });
  await db.insert(family).values({
    id: familyId,
    name: "Me Family",
    timezone: "Asia/Jakarta",
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
    updatedBy: userId,
  });
  await db.insert(familyMember).values({
    id: "019ac600-0000-7000-8000-000000000703",
    familyId,
    userId,
    role: "mom",
    joinedAt: now,
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
    updatedBy: userId,
  });
});

afterAll(async () => {
  await client.close();
});

describe("/api/me", () => {
  it("returns profile and memberships and updates user preferences", async () => {
    const getRes = await request(app).get("/api/me").set("x-test-user", userId);
    expect(getRes.status).toBe(200);
    expect(getRes.body.profile.displayName).toBe("Parent");
    expect(getRes.body.memberships).toHaveLength(1);

    const badTz = await request(app)
      .patch("/api/me")
      .set("x-test-user", userId)
      .send({ timezone: "Invalid/Zone" });
    expect(badTz.status).toBe(400);

    const patchRes = await request(app)
      .patch("/api/me")
      .set("x-test-user", userId)
      .send({
        displayName: "Bunda Ayu",
        language: "mixed",
        nightMode: "auto",
        nightStart: "20:00",
        nightEnd: "05:30",
        lastActiveFamilyId: familyId,
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.profile).toMatchObject({
      displayName: "Bunda Ayu",
      language: "mixed",
      nightMode: "auto",
      nightStart: "20:00",
      nightEnd: "05:30",
      lastActiveFamilyId: familyId,
    });
  });

  it("reports consentRequired for OAuth users and records legal consent via POST /api/me/consent", async () => {
    const oauthUserId = "019ac600-0000-7000-8000-000000000799";
    await db.insert(user).values({
      id: oauthUserId,
      name: "Google Parent",
      email: "google-parent@gmail.com",
      emailVerified: true,
      termsAccepted: false,
      privacyAccepted: false,
      adultConfirmed: false,
      authorizedCaregiver: false,
      tosAcceptedAt: new Date(),
      tosVersion: "terms-1/privacy-1",
    });
    await db.insert(userProfile).values({
      userId: oauthUserId,
      displayName: "Google Parent",
      tosAcceptedAt: now,
      tosVersion: "terms-1/privacy-1",
    });

    const beforeRes = await request(app)
      .get("/api/me")
      .set("x-test-user", oauthUserId);
    expect(beforeRes.status).toBe(200);
    expect(beforeRes.body.consentRequired).toBe(true);
    expect(beforeRes.body.hasPassword).toBe(false);

    const badConsent = await request(app)
      .post("/api/me/consent")
      .set("x-test-user", oauthUserId)
      .send({
        termsAccepted: true,
        privacyAccepted: false,
        adultConfirmed: true,
        authorizedCaregiver: true,
      });
    expect(badConsent.status).toBe(400);

    const okConsent = await request(app)
      .post("/api/me/consent")
      .set("x-test-user", oauthUserId)
      .send({
        termsAccepted: true,
        privacyAccepted: true,
        adultConfirmed: true,
        authorizedCaregiver: true,
      });
    expect(okConsent.status).toBe(200);
    expect(okConsent.body).toEqual({ ok: true, consentRequired: false });

    const afterRes = await request(app)
      .get("/api/me")
      .set("x-test-user", oauthUserId);
    expect(afterRes.status).toBe(200);
    expect(afterRes.body.consentRequired).toBe(false);
  });
});
