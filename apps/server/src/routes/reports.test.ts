import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import pino from "pino";
import request from "supertest";
import { createApp } from "../app.js";
import {
  apiRateLimit,
  child,
  family,
  familyMember,
  logEntry,
  schema,
  user,
  userProfile,
} from "../db/schema.js";
import { createReportRouter } from "./reports.js";

const userId = "019ac600-0000-7000-8000-000000000401";
const outsiderId = "019ac600-0000-7000-8000-000000000402";
const familyId = "019ac600-0000-7000-8000-000000000403";
const childId = "019ac600-0000-7000-8000-000000000404";
const now = new Date().toISOString();
const today = now.slice(0, 10);
const dbPath = join(tmpdir(), `family-reports-${randomUUID()}.db`);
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
  apiRouter: createReportRouter(db),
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
      email: "report-parent@example.com",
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
      email: "report-outsider@example.com",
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
    { userId, displayName: "Bunda", tosAcceptedAt: now, tosVersion: "test" },
    {
      userId: outsiderId,
      displayName: "Outsider",
      tosAcceptedAt: now,
      tosVersion: "test",
    },
  ]);
  await db.insert(family).values({
    id: familyId,
    name: "Report Family",
    timezone: "Asia/Jakarta",
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
    updatedBy: userId,
  });
  await db.insert(familyMember).values({
    id: "019ac600-0000-7000-8000-000000000405",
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
    name: "Baby Report",
    sex: "female",
    dateOfBirth: "2025-01-01",
    birthWeightG: 3200,
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
    updatedBy: userId,
  });
  await db.insert(logEntry).values({
    id: "019ac600-0000-7000-8000-000000000406",
    familyId,
    childId,
    type: "bottle",
    status: "completed",
    startedAt: now,
    endedAt: now,
    amountMl: 120,
    details: JSON.stringify({ milkType: "asip" }),
    source: "manual",
    createdBy: userId,
    updatedBy: userId,
    createdAt: now,
    updatedAt: now,
  });
});

beforeEach(async () => {
  await db.delete(apiRateLimit);
});

afterAll(async () => {
  await client.close();
});

describe("doctor PDF report route", () => {
  it("generates a PDF for family members and blocks non-members", async () => {
    const outsider = await request(app)
      .post(`/api/children/${childId}/report.pdf`)
      .set("x-test-user", outsiderId)
      .send({ from: today, to: today, language: "id" });
    expect(outsider.status).toBe(404);

    const res = await request(app)
      .post(`/api/children/${childId}/report.pdf`)
      .set("x-test-user", userId)
      .send({
        from: today,
        to: today,
        language: "en",
        note: "Check feeding pattern",
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/pdf");
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(
      Buffer.isBuffer(res.body) ? res.body.subarray(0, 4).toString() : "",
    ).toBe("%PDF");

    // Also verify section filtering, visitType, and Indonesian localization work cleanly
    const subsetRes = await request(app)
      .post(`/api/children/${childId}/report.pdf`)
      .set("x-test-user", userId)
      .send({
        from: today,
        to: today,
        language: "id",
        visitType: "routine",
        sections: ["feeding", "growth"],
      });
    expect(subsetRes.status).toBe(200);
    expect(
      Buffer.isBuffer(subsetRes.body)
        ? subsetRes.body.subarray(0, 4).toString()
        : "",
    ).toBe("%PDF");
  });

  it("enforces the 10 PDFs per family per day cap", async () => {
    for (let i = 0; i < 10; i += 1) {
      const ok = await request(app)
        .post(`/api/children/${childId}/report.pdf`)
        .set("x-test-user", userId)
        .send({ from: today, to: today });
      expect(ok.status).toBe(200);
    }
    const capped = await request(app)
      .post(`/api/children/${childId}/report.pdf`)
      .set("x-test-user", userId)
      .send({ from: today, to: today });
    expect(capped.status).toBe(429);
    expect(capped.body.error.code).toBe("RATE_LIMITED");
  });
});
