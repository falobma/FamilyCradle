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
import {
  computeCareSchedulePlan,
  localDateTimeToUtcMs,
  previewScheduleTimes,
} from "@familycradle/shared";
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
import { createScheduleRouter } from "./schedules.js";
import { createSyncRouter } from "./sync.js";

const parentId = "019ac700-0000-7000-8000-000000000101";
const caregiverId = "019ac700-0000-7000-8000-000000000102";
const outsiderId = "019ac700-0000-7000-8000-000000000103";
const familyId = "019ac700-0000-7000-8000-000000000104";
const childId = "019ac700-0000-7000-8000-000000000105";
const nowIso = new Date().toISOString();

const dbPath = join(tmpdir(), `family-schedules-route-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });
const apiRouter = Router();
apiRouter.use(createScheduleRouter(db));
apiRouter.use(createSyncRouter(db));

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

function clockInTz(utcMs: number, tz: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(utcMs));
}

beforeAll(async () => {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("../db/migrations", import.meta.url),
    ),
  });
  await db.insert(user).values([
    {
      id: parentId,
      name: "Bunda",
      email: "sched-mom@example.com",
      emailVerified: true,
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: new Date(),
      tosVersion: "test",
    },
    {
      id: caregiverId,
      name: "Mbak",
      email: "sched-caregiver@example.com",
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
      email: "sched-outsider@example.com",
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
    {
      userId: parentId,
      displayName: "Bunda",
      language: "id",
      timezone: "Asia/Jakarta",
      tosAcceptedAt: nowIso,
      tosVersion: "test",
    },
    {
      userId: caregiverId,
      displayName: "Mbak",
      language: "id",
      timezone: "Asia/Jakarta",
      tosAcceptedAt: nowIso,
      tosVersion: "test",
    },
    {
      userId: outsiderId,
      displayName: "Outsider",
      language: "en",
      timezone: "Asia/Jakarta",
      tosAcceptedAt: nowIso,
      tosVersion: "test",
    },
  ]);
  await db.insert(family).values({
    id: familyId,
    name: "Schedule Family",
    timezone: "Asia/Jakarta",
    createdBy: parentId,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: parentId,
  });
  await db.insert(familyRevCounter).values({ familyId, rev: 1 });
  await db.insert(familyMember).values([
    {
      id: "019ac700-0000-7000-8000-000000000106",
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
      id: "019ac700-0000-7000-8000-000000000107",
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
    dateOfBirth: "2025-01-01",
    birthWeightG: 3200,
    createdBy: parentId,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: parentId,
  });
});

afterAll(async () => {
  await client.close();
});

describe("cascading schedule engine", () => {
  it("cascades remaining slots from the latest actual time and supports 30-min intervals, overnight carry-over, and extras", () => {
    const tz = "Asia/Jakarta";
    const day = "2026-06-15";
    const rule = {
      dailyCount: 6,
      intervalMinutes: 180,
      startTime: "06:00",
      carryOverOvernight: false,
    };

    const initial = computeCareSchedulePlan({
      config: rule,
      dayDate: day,
      familyTimezone: tz,
      todayEvents: [],
      nowMs: localDateTimeToUtcMs(day, "05:30", tz),
    });
    expect(initial.slots.map((s) => clockInTz(s.timeMs, tz))).toEqual([
      "06:00",
      "09:00",
      "12:00",
      "15:00",
      "18:00",
      "21:00",
    ]);

    const afterFirst = computeCareSchedulePlan({
      config: rule,
      dayDate: day,
      familyTimezone: tz,
      todayEvents: [
        {
          id: "e1",
          source: "check",
          actualAt: new Date(
            localDateTimeToUtcMs(day, "06:25", tz),
          ).toISOString(),
        },
      ],
      nowMs: localDateTimeToUtcMs(day, "08:00", tz),
    });
    expect(afterFirst.slots.map((s) => clockInTz(s.timeMs, tz))).toEqual([
      "06:25",
      "09:25",
      "12:25",
      "15:25",
      "18:25",
      "21:25",
    ]);
    expect(afterFirst.slots[0]?.status).toBe("done");
    expect(afterFirst.slots[1]?.status).toBe("next");

    // Second feed happens early at 09:00 -> remaining shift back to 12:00..21:00
    const afterSecond = computeCareSchedulePlan({
      config: rule,
      dayDate: day,
      familyTimezone: tz,
      todayEvents: [
        {
          id: "e1",
          source: "check",
          actualAt: new Date(
            localDateTimeToUtcMs(day, "06:25", tz),
          ).toISOString(),
        },
        {
          id: "e2",
          source: "log",
          actualAt: new Date(
            localDateTimeToUtcMs(day, "09:00", tz),
          ).toISOString(),
        },
      ],
      nowMs: localDateTimeToUtcMs(day, "12:15", tz),
    });
    expect(afterSecond.slots.map((s) => clockInTz(s.timeMs, tz))).toEqual([
      "06:25",
      "09:00",
      "12:00",
      "15:00",
      "18:00",
      "21:00",
    ]);
    expect(afterSecond.slots[2]?.status).toBe("overdue");

    // 2.5h interval + overnight carry-over (23:30 yesterday + 2.5h -> 02:00 today)
    const overnight = computeCareSchedulePlan({
      config: {
        dailyCount: 4,
        intervalMinutes: 150,
        startTime: "06:00",
        carryOverOvernight: true,
      },
      dayDate: day,
      familyTimezone: tz,
      todayEvents: [],
      previousDayLastEventAt: new Date(
        localDateTimeToUtcMs("2026-06-14", "23:30", tz),
      ).toISOString(),
      nowMs: localDateTimeToUtcMs(day, "01:00", tz),
    });
    expect(overnight.anchoredFromOvernight).toBe(true);
    expect(overnight.slots.map((s) => clockInTz(s.timeMs, tz))).toEqual([
      "02:00",
      "04:30",
      "07:00",
      "09:30",
    ]);

    // Preview rolls past midnight cleanly
    const preview = previewScheduleTimes({
      dailyCount: 3,
      intervalMinutes: 180,
      startTime: "20:00",
    });
    expect(preview).toEqual([
      { time: "20:00", nextDay: false },
      { time: "23:00", nextDay: false },
      { time: "02:00", nextDay: true },
    ]);
  });
});

describe("care schedules API routes", () => {
  it("enforces roles, saves separate feeding and pumping configs, manages checks with concurrency, and syncs via family rev", async () => {
    const initial = await request(app)
      .get(`/api/families/${familyId}/schedules`)
      .set("x-test-user", parentId);
    expect(initial.status).toBe(200);
    expect(initial.body.schedules).toHaveLength(2);
    expect(initial.body.schedules[0]).toMatchObject({
      kind: "feeding",
      childId,
      enabled: false,
      dailyCount: 8,
      intervalMinutes: 180,
    });
    expect(initial.body.schedules[1]).toMatchObject({
      kind: "pumping",
      childId: null,
      enabled: false,
      dailyCount: 6,
      intervalMinutes: 180,
    });

    // Outsider gets 404
    const outsiderRes = await request(app)
      .get(`/api/families/${familyId}/schedules`)
      .set("x-test-user", outsiderId);
    expect(outsiderRes.status).toBe(404);

    // Caregiver cannot update schedule configuration (403)
    const caregiverPut = await request(app)
      .put(`/api/families/${familyId}/schedules`)
      .set("x-test-user", caregiverId)
      .send({
        schedules: [
          {
            childId,
            kind: "feeding",
            enabled: true,
            dailyCount: 6,
            intervalMinutes: 180,
            startTime: "06:00",
            carryOverOvernight: false,
          },
        ],
      });
    expect(caregiverPut.status).toBe(403);

    // Parent saves separate feeding (6x every 3h) and pumping (5x every 2.5h)
    const saved = await request(app)
      .put(`/api/families/${familyId}/schedules`)
      .set("x-test-user", parentId)
      .send({
        schedules: [
          {
            childId,
            kind: "feeding",
            enabled: true,
            dailyCount: 6,
            intervalMinutes: 180,
            startTime: "06:00",
            carryOverOvernight: true,
          },
          {
            childId: null,
            kind: "pumping",
            enabled: true,
            dailyCount: 5,
            intervalMinutes: 150,
            startTime: "07:00",
            carryOverOvernight: false,
          },
        ],
      });
    expect(saved.status).toBe(200);
    expect(saved.body.schedules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "feeding",
          childId,
          enabled: true,
          dailyCount: 6,
          intervalMinutes: 180,
          carryOverOvernight: true,
        }),
        expect.objectContaining({
          kind: "pumping",
          childId: null,
          enabled: true,
          dailyCount: 5,
          intervalMinutes: 150,
          startTime: "07:00",
        }),
      ]),
    );

    // Caregiver CAN check off a slot with actual time
    const checkId = "019ac700-0000-7000-8000-000000000201";
    const actualIso = new Date(Date.now() - 10 * 60_000).toISOString();
    const createdCheck = await request(app)
      .post(`/api/families/${familyId}/schedule-checks`)
      .set("x-test-user", caregiverId)
      .send({
        id: checkId,
        childId,
        kind: "feeding",
        checkedAt: actualIso,
      });
    expect(createdCheck.status).toBe(201);
    expect(createdCheck.body.item.version).toBe(1);

    // Rejects future timestamp beyond 5-minute clock skew
    const futureCheck = await request(app)
      .post(`/api/families/${familyId}/schedule-checks`)
      .set("x-test-user", parentId)
      .send({
        id: "019ac700-0000-7000-8000-000000000202",
        kind: "pumping",
        checkedAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
      });
    expect(futureCheck.status).toBe(400);

    // Update check time succeeds and bumps version
    const updatedIso = new Date(Date.now() - 5 * 60_000).toISOString();
    const patched = await request(app)
      .patch(`/api/schedule-checks/${checkId}`)
      .set("x-test-user", parentId)
      .send({ version: 1, checkedAt: updatedIso });
    expect(patched.status).toBe(200);
    expect(patched.body.item.version).toBe(2);

    // Stale version returns 409
    const stale = await request(app)
      .patch(`/api/schedule-checks/${checkId}`)
      .set("x-test-user", caregiverId)
      .send({ version: 1, checkedAt: actualIso });
    expect(stale.status).toBe(409);

    // Sync includes both care_schedule and care_schedule_check
    const synced = await request(app)
      .get(`/api/families/${familyId}/sync?since=1`)
      .set("x-test-user", caregiverId);
    expect(synced.status).toBe(200);
    const tables = synced.body.items.map(
      (item: { table: string }) => item.table,
    );
    expect(tables).toContain("care_schedule");
    expect(tables).toContain("care_schedule_check");

    // Delete + restore work cleanly
    const deleted = await request(app)
      .delete(`/api/schedule-checks/${checkId}`)
      .set("x-test-user", caregiverId);
    expect(deleted.status).toBe(204);

    const restored = await request(app)
      .post(`/api/schedule-checks/${checkId}/restore`)
      .set("x-test-user", parentId)
      .send({});
    expect(restored.status).toBe(200);
    expect(restored.body.item.deletedAt).toBeNull();
  });
});
