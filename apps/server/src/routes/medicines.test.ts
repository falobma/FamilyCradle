import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import pino from "pino";
import request from "supertest";
import { computeMedicinePlanDay } from "@familycradle/shared";
import { createApp } from "../app.js";
import {
  child,
  family,
  familyMember,
  familyRevCounter,
  schema,
  user,
  userProfile,
} from "../db/schema.js";
import { createMedicinePlanRouter } from "./medicines.js";
import { createSyncRouter } from "./sync.js";

const parentId = "019ac800-0000-7000-8000-000000000101";
const caregiverId = "019ac800-0000-7000-8000-000000000102";
const familyId = "019ac800-0000-7000-8000-000000000104";
const childId = "019ac800-0000-7000-8000-000000000105";
const nowIso = new Date().toISOString();

const dbPath = join(tmpdir(), `family-medicines-route-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });
const apiRouter = Router();
apiRouter.use(createMedicinePlanRouter(db));
apiRouter.use(createSyncRouter(db));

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

describe("medicine plan routes & sync", () => {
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
        email: "mom@example.com",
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
        email: "suster@example.com",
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
      name: "Keluarga Kala",
      timezone: "Asia/Jakarta",
      createdBy: parentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: parentId,
    });
    await db.insert(familyRevCounter).values({ familyId, rev: 1 });
    await db.insert(familyMember).values([
      {
        id: "019ac800-0000-7000-8000-000000000111",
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
        id: "019ac800-0000-7000-8000-000000000112",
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
      name: "Kala",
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

  it("lets parents create, update, sync, and delete plans while caregivers can read only", async () => {
    const caregiverDenied = await request(app)
      .post(`/api/families/${familyId}/medicine-plans`)
      .set("x-test-user", caregiverId)
      .send({
        childId,
        name: "Amoxicillin",
        dose: 5,
        unit: "ml",
        scheduleMode: "fixed_times",
        timesOfDay: ["07:00", "15:00", "23:00"],
        startDate: "2026-04-10",
        durationDays: 5,
      });
    expect(caregiverDenied.status).toBe(403);

    const created = await request(app)
      .post(`/api/families/${familyId}/medicine-plans`)
      .set("x-test-user", parentId)
      .send({
        childId,
        name: "Amoxicillin",
        dose: 5,
        unit: "ml",
        route: "oral",
        concentration: "125mg/5ml",
        mealTiming: "after_meal",
        scheduleMode: "fixed_times",
        timesOfDay: ["15:00", "07:00", "23:00"],
        startDate: "2026-04-10",
        durationDays: 5,
        instructions: "Kocok dahulu",
      });
    expect(created.status).toBe(201);
    expect(created.body.timesOfDay).toEqual(["07:00", "15:00", "23:00"]);
    expect(created.body.mealTiming).toBe("after_meal");
    expect(created.body.status).toBe("active");

    // Caregiver can read active plans
    const listRes = await request(app)
      .get(`/api/families/${familyId}/medicine-plans?childId=${childId}`)
      .set("x-test-user", caregiverId);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(1);
    expect(listRes.body.items[0].name).toBe("Amoxicillin");

    // Sync includes medicine_plan table
    const syncRes = await request(app)
      .get(`/api/families/${familyId}/sync?since=0`)
      .set("x-test-user", parentId);
    expect(syncRes.status).toBe(200);
    expect(
      (syncRes.body.items as Array<{ table: string }>).some(
        (item) => item.table === "medicine_plan",
      ),
    ).toBe(true);

    // Optimistic version conflict returns 409
    const conflict = await request(app)
      .patch(`/api/medicine-plans/${created.body.id}`)
      .set("x-test-user", parentId)
      .send({ version: 99, status: "paused" });
    expect(conflict.status).toBe(409);

    // Pause plan -> hidden from active list unless includeInactive=1
    const paused = await request(app)
      .patch(`/api/medicine-plans/${created.body.id}`)
      .set("x-test-user", parentId)
      .send({ version: 1, status: "paused" });
    expect(paused.status).toBe(200);
    expect(paused.body.status).toBe("paused");
    expect(paused.body.version).toBe(2);

    const activeOnly = await request(app)
      .get(`/api/families/${familyId}/medicine-plans`)
      .set("x-test-user", parentId);
    expect(activeOnly.body.items).toHaveLength(0);

    const withInactive = await request(app)
      .get(`/api/families/${familyId}/medicine-plans?includeInactive=1`)
      .set("x-test-user", parentId);
    expect(withInactive.body.items).toHaveLength(1);

    // Delete plan
    const deleted = await request(app)
      .delete(`/api/medicine-plans/${created.body.id}`)
      .set("x-test-user", parentId)
      .send({ version: 2 });
    expect(deleted.status).toBe(200);
    expect(deleted.body.deleted).toBe(true);
  });

  it("computes fixed-time slots and matches both slotTime and manual logs", () => {
    const plan = {
      id: "plan-1",
      familyId,
      childId,
      name: "Amoxicillin",
      dose: 5,
      unit: "ml" as const,
      route: "oral" as const,
      concentration: "125mg/5ml",
      mealTiming: "after_meal" as const,
      scheduleMode: "fixed_times" as const,
      timesOfDay: ["07:00", "15:00", "23:00"],
      intervalHours: null,
      maxDosesPer24h: 3,
      startDate: "2026-04-09",
      durationDays: 5,
      instructions: null,
      status: "active" as const,
      version: 1,
    };

    // 2026-04-10 15:40 WIB = 2026-04-10T08:40:00Z
    const nowMs = Date.parse("2026-04-10T08:40:00.000Z");
    const state = computeMedicinePlanDay({
      plan,
      dayDate: "2026-04-10",
      familyTimezone: "Asia/Jakarta",
      logs: [
        {
          id: "log-1",
          childId,
          startedAt: "2026-04-10T00:10:00.000Z", // 07:10 WIB manual log (no slotTime)
          name: "amoxicillin ",
          createdByDisplayName: "Mom",
        },
      ],
      nowMs,
    });

    expect(state.dayNumber).toBe(2);
    expect(state.totalCourseDoses).toBe(15);
    expect(state.completedTodayCount).toBe(1);
    expect(state.slots[0]?.status).toBe("done");
    expect(state.slots[0]?.matchedLog?.id).toBe("log-1");
    expect(state.slots[1]?.status).toBe("overdue"); // 15:00 slot, now 15:40 WIB
    expect(state.slots[2]?.status).toBe("upcoming"); // 23:00 slot
  });
});
