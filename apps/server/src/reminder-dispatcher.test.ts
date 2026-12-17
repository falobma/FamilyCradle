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
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { and, eq } from "drizzle-orm";
import * as webPush from "web-push";
import { readEnvironment } from "./config.js";
import {
  careSchedule,
  careScheduleCheck,
  child,
  childVaccine,
  family,
  familyMember,
  logEntry,
  medicinePlan,
  notificationLog,
  pushSubscription,
  reminderSetting,
  schema,
  user,
  userProfile,
} from "./db/schema.js";
import { dispatchReminders } from "./reminder-dispatcher.js";

vi.mock("web-push", async (importOriginal) => {
  const actual = await importOriginal<typeof import("web-push")>();
  return {
    ...actual,
    setVapidDetails: vi.fn(actual.setVapidDetails),
    sendNotification: vi.fn().mockResolvedValue({ statusCode: 201 }),
  };
});

const generatedVapidKeys = webPush.generateVAPIDKeys();

const dbPath = join(tmpdir(), `family-reminders-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });

const userId = "019ac600-0000-7000-8000-000000000201";
const familyId = "019ac600-0000-7000-8000-000000000202";
const childId = "019ac600-0000-7000-8000-000000000203";
const deletedChildId = "019ac600-0000-7000-8000-000000000204";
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
  VAPID_PUBLIC_KEY: generatedVapidKeys.publicKey,
  VAPID_PRIVATE_KEY: generatedVapidKeys.privateKey,
  VAPID_SUBJECT: "mailto:support@familycradle.test",
});

const now = new Date("2026-04-10T12:00:00.000Z");
const nowIso = now.toISOString();

beforeAll(async () => {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("./db/migrations", import.meta.url),
    ),
  });
  await db.insert(user).values({
    id: userId,
    name: "Mom",
    email: "reminders@example.com",
    emailVerified: true,
    termsAccepted: true,
    privacyAccepted: true,
    adultConfirmed: true,
    authorizedCaregiver: true,
    tosAcceptedAt: now,
    tosVersion: "test",
  });
  await db.insert(userProfile).values({
    userId,
    displayName: "Mom",
    language: "en",
    timezone: "Asia/Jakarta",
    tosAcceptedAt: nowIso,
    tosVersion: "test",
  });
  await db.insert(family).values({
    id: familyId,
    name: "Reminder Family",
    timezone: "Asia/Jakarta",
    createdBy: userId,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: userId,
  });
  await db.insert(familyMember).values({
    id: "019ac600-0000-7000-8000-000000000205",
    familyId,
    userId,
    role: "mom",
    joinedAt: nowIso,
    createdBy: userId,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: userId,
  });
  await db.insert(child).values([
    {
      id: childId,
      familyId,
      name: "Active Baby",
      sex: "female",
      dateOfBirth: "2026-01-01",
      birthWeightG: 3100,
      createdBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: userId,
    },
    {
      id: deletedChildId,
      familyId,
      name: "Deleted Baby",
      sex: "male",
      dateOfBirth: "2026-01-01",
      birthWeightG: 3100,
      createdBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: userId,
      deletedAt: nowIso,
    },
  ]);
  await db.insert(pushSubscription).values({
    id: "019ac600-0000-7000-8000-000000000206",
    userId,
    endpoint: "https://fcm.googleapis.com/fcm/send/test-sub",
    p256dh: "p256dh-key",
    auth: "auth-key",
    createdAt: nowIso,
    lastUsedAt: nowIso,
  });
});

beforeEach(async () => {
  vi.clearAllMocks();
  await db.delete(notificationLog);
  await db.delete(reminderSetting);
  await db.delete(careScheduleCheck);
  await db.delete(careSchedule);
  await db.delete(logEntry);
  await db.delete(childVaccine);
  await db
    .insert(pushSubscription)
    .values({
      id: "019ac600-0000-7000-8000-000000000206",
      userId,
      endpoint: "https://fcm.googleapis.com/fcm/send/test-sub",
      p256dh: "p256dh-key",
      auth: "auth-key",
      createdAt: nowIso,
      lastUsedAt: nowIso,
    })
    .onConflictDoNothing();
});

afterAll(async () => {
  await client.close();
});

describe("reminder dispatcher", () => {
  it("dispatches pumping reminders despite childId=null, skips deleted children, and excludes skipped vaccines", async () => {
    await db.insert(reminderSetting).values([
      {
        id: "019ac600-0000-7000-8000-000000000210",
        userId,
        familyId,
        childId,
        kind: "pump_interval",
        enabled: true,
        intervalHours: 3,
        updatedAt: nowIso,
      },
      {
        id: "019ac600-0000-7000-8000-000000000211",
        userId,
        familyId,
        childId: deletedChildId,
        kind: "feed_interval",
        enabled: true,
        intervalHours: 3,
        updatedAt: nowIso,
      },
      {
        id: "019ac600-0000-7000-8000-000000000212",
        userId,
        familyId,
        childId,
        kind: "vaccine",
        enabled: true,
        updatedAt: nowIso,
      },
    ]);

    const fourHoursAgo = new Date(now.valueOf() - 4 * 3600_000).toISOString();
    await db.insert(logEntry).values([
      {
        id: "019ac600-0000-7000-8000-000000000220",
        familyId,
        childId: null,
        type: "pumping",
        status: "completed",
        startedAt: fourHoursAgo,
        endedAt: fourHoursAgo,
        amountMl: 110,
        details: JSON.stringify({ sideMode: "combined" }),
        source: "manual",
        createdBy: userId,
        updatedBy: userId,
        createdAt: fourHoursAgo,
        updatedAt: fourHoursAgo,
      },
      {
        id: "019ac600-0000-7000-8000-000000000221",
        familyId,
        childId: deletedChildId,
        type: "bottle",
        status: "completed",
        startedAt: fourHoursAgo,
        endedAt: fourHoursAgo,
        amountMl: 100,
        details: JSON.stringify({ milkType: "formula" }),
        source: "manual",
        createdBy: userId,
        updatedBy: userId,
        createdAt: fourHoursAgo,
        updatedAt: fourHoursAgo,
      },
    ]);

    await db.insert(childVaccine).values({
      id: "019ac600-0000-7000-8000-000000000230",
      familyId,
      childId,
      vaccineCode: "DTP",
      doseLabelId: "DTP 1",
      doseLabelEn: "DTP 1",
      category: "core",
      dueDate: "2026-04-10",
      windowEndDate: "2026-04-20",
      statusOverride: "skipped",
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const result = await dispatchReminders(db, env, now);
    expect(result).toEqual({ status: "ok", sent: 1, skipped: 0 });
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(
      (vi.mocked(webPush.sendNotification).mock.calls[0]?.[1] as string) ??
        "{}",
    ) as { tag?: string };
    expect(payload.tag).toBe(
      `pump_interval:${childId}:019ac600-0000-7000-8000-000000000220`,
    );
    expect(webPush.setVapidDetails).toHaveBeenCalledWith(
      env.VAPID_SUBJECT,
      generatedVapidKeys.publicKey,
      generatedVapidKeys.privateKey,
    );
  });

  it("enforces quiet hours for feed_interval unless ignoreQuietHours is enabled on medicine, redacts hideDetails, deduplicates, and prunes 410 subscriptions", async () => {
    // 12:00Z = 19:00 Asia/Jakarta (quiet hours 18:00-21:00)
    await db.insert(reminderSetting).values([
      {
        id: "019ac600-0000-7000-8000-000000000215",
        userId,
        familyId,
        childId,
        kind: "feed_interval",
        enabled: true,
        intervalHours: 3,
        quietStart: "18:00",
        quietEnd: "21:00",
        ignoreQuietHours: false,
        hideDetails: false,
        updatedAt: nowIso,
      },
      {
        id: "019ac600-0000-7000-8000-000000000216",
        userId,
        familyId,
        childId,
        kind: "medicine",
        enabled: true,
        quietStart: "18:00",
        quietEnd: "21:00",
        ignoreQuietHours: true,
        hideDetails: true,
        updatedAt: nowIso,
      },
    ]);

    const fiveHoursAgo = new Date(now.valueOf() - 5 * 3600_000).toISOString();
    await db.insert(logEntry).values([
      {
        id: "019ac600-0000-7000-8000-000000000225",
        familyId,
        childId,
        type: "bottle",
        status: "completed",
        startedAt: fiveHoursAgo,
        endedAt: fiveHoursAgo,
        amountMl: 90,
        details: JSON.stringify({ milkType: "asip" }),
        source: "manual",
        createdBy: userId,
        updatedBy: userId,
        createdAt: fiveHoursAgo,
        updatedAt: fiveHoursAgo,
      },
      {
        id: "019ac600-0000-7000-8000-000000000226",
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
        createdBy: userId,
        updatedBy: userId,
        createdAt: fiveHoursAgo,
        updatedAt: fiveHoursAgo,
      },
    ]);

    const firstPass = await dispatchReminders(db, env, now);
    expect(firstPass).toEqual({ status: "ok", sent: 1, skipped: 1 });
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
    const medicinePayload = JSON.parse(
      (vi.mocked(webPush.sendNotification).mock.calls[0]?.[1] as string) ??
        "{}",
    ) as { body?: string; tag?: string };
    expect(medicinePayload.tag).toBe(
      "medicine:019ac600-0000-7000-8000-000000000226",
    );
    expect(medicinePayload.body).toBe("You have a new FamilyCradle reminder.");
    expect(medicinePayload.body).not.toContain("Active Baby");

    // Second pass deduplicates the medicine notification via notification_log.
    const secondPass = await dispatchReminders(db, env, now);
    expect(secondPass).toEqual({ status: "ok", sent: 0, skipped: 1 });
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);

    // 410 Gone removes the stale push subscription row and clears notification_log.
    await db
      .delete(notificationLog)
      .where(
        and(
          eq(notificationLog.userId, userId),
          eq(notificationLog.kind, "medicine"),
        ),
      );
    vi.mocked(webPush.sendNotification).mockRejectedValueOnce({
      statusCode: 410,
    });
    const gonePass = await dispatchReminders(db, env, now);
    expect(gonePass).toEqual({ status: "ok", sent: 0, skipped: 1 });
    const remainingSubs = await db
      .select()
      .from(pushSubscription)
      .where(eq(pushSubscription.userId, userId));
    expect(remainingSubs).toHaveLength(0);
    const failedLogs = await db
      .select()
      .from(notificationLog)
      .where(
        and(
          eq(notificationLog.userId, userId),
          eq(notificationLog.kind, "medicine"),
        ),
      );
    expect(failedLogs).toHaveLength(0);
  });

  it("uses shared care_schedule interval (including 2.5h), care_schedule_check, and stops once dailyCount is reached", async () => {
    // now = 2026-04-10T12:00:00Z = 19:00 Asia/Jakarta
    await db.insert(careSchedule).values({
      id: "019ac600-0000-7000-8000-000000000250",
      familyId,
      childId,
      kind: "feeding",
      enabled: true,
      dailyCount: 2,
      intervalMinutes: 150, // 2.5 hours
      startTime: "06:00",
      carryOverOvernight: false,
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await db.insert(reminderSetting).values({
      id: "019ac600-0000-7000-8000-000000000251",
      userId,
      familyId,
      childId,
      kind: "feed_interval",
      enabled: true,
      intervalHours: 4, // overridden by shared 2.5h care_schedule
      updatedAt: nowIso,
    });

    // Slot #1 checked 3 hours ago (16:00 WIB) -> Slot #2 due at 18:30 WIB -> overdue at 19:00 WIB
    const threeHoursAgo = new Date(now.valueOf() - 3 * 3600_000).toISOString();
    await db.insert(careScheduleCheck).values({
      id: "019ac600-0000-7000-8000-000000000252",
      familyId,
      childId,
      kind: "feeding",
      checkedAt: threeHoursAgo,
      createdBy: userId,
      updatedBy: userId,
      createdAt: threeHoursAgo,
      updatedAt: threeHoursAgo,
    });

    const duePass = await dispatchReminders(db, env, now);
    expect(duePass).toEqual({ status: "ok", sent: 1, skipped: 0 });
    const payload = JSON.parse(
      (vi.mocked(webPush.sendNotification).mock.calls[0]?.[1] as string) ??
        "{}",
    ) as { body?: string; tag?: string };
    expect(payload.body).toContain("Feeding #2 is due");
    expect(payload.tag).toContain(":schedule:2026-04-10:2:");

    // Complete slot #2 -> dailyCount (2/2) reached -> no more feeding push reminders today
    await db.insert(careScheduleCheck).values({
      id: "019ac600-0000-7000-8000-000000000253",
      familyId,
      childId,
      kind: "feeding",
      checkedAt: new Date(now.valueOf() - 30 * 60_000).toISOString(),
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const later = new Date(now.valueOf() + 4 * 3600_000);
    const donePass = await dispatchReminders(db, env, later);
    expect(donePass).toEqual({ status: "ok", sent: 0, skipped: 0 });
  });

  it("skips superseded medicine doses and deep-links active medicine reminders to /health/illness", async () => {
    await db.insert(reminderSetting).values({
      id: "019ac600-0000-7000-8000-000000000260",
      userId,
      familyId,
      childId,
      kind: "medicine",
      enabled: true,
      ignoreQuietHours: true,
      hideDetails: false,
      updatedAt: nowIso,
    });

    const fiveHoursAgo = new Date(now.valueOf() - 5 * 3600_000).toISOString();
    const oneHourAgo = new Date(now.valueOf() - 1 * 3600_000).toISOString();
    await db.insert(logEntry).values([
      // Older Paracetamol dose would be due now, but superseded by a newer dose 1h ago.
      {
        id: "019ac600-0000-7000-8000-000000000261",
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
        createdBy: userId,
        updatedBy: userId,
        createdAt: fiveHoursAgo,
        updatedAt: fiveHoursAgo,
      },
      {
        id: "019ac600-0000-7000-8000-000000000262",
        familyId,
        childId,
        type: "medicine",
        status: "completed",
        startedAt: oneHourAgo,
        endedAt: oneHourAgo,
        details: JSON.stringify({
          name: "paracetamol ",
          dose: 2.5,
          unit: "ml",
          nextDoseInHours: 4,
        }),
        source: "manual",
        createdBy: userId,
        updatedBy: userId,
        createdAt: oneHourAgo,
        updatedAt: oneHourAgo,
      },
      // Different medicine IS due right now.
      {
        id: "019ac600-0000-7000-8000-000000000263",
        familyId,
        childId,
        type: "medicine",
        status: "completed",
        startedAt: fiveHoursAgo,
        endedAt: fiveHoursAgo,
        details: JSON.stringify({
          name: "Amoxicillin",
          dose: 5,
          unit: "ml",
          nextDoseInHours: 4,
        }),
        source: "manual",
        createdBy: userId,
        updatedBy: userId,
        createdAt: fiveHoursAgo,
        updatedAt: fiveHoursAgo,
      },
    ]);

    const result = await dispatchReminders(db, env, now);
    expect(result).toEqual({ status: "ok", sent: 1, skipped: 0 });
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(
      (vi.mocked(webPush.sendNotification).mock.calls[0]?.[1] as string) ??
        "{}",
    ) as { body?: string; tag?: string; url?: string };
    expect(payload.tag).toBe(
      "medicine:019ac600-0000-7000-8000-000000000263",
    );
    expect(payload.body).toContain("Amoxicillin");
    expect(payload.url).toBe("/health/illness");
  });

  it("fires fixed-time medicine_plan due and parent overdue reminders and clears once checked off", async () => {
    // now = 2026-04-10T12:00:00Z = 19:00 Asia/Jakarta
    await db.insert(reminderSetting).values({
      id: "019ac600-0000-7000-8000-000000000270",
      userId,
      familyId,
      childId,
      kind: "medicine",
      enabled: true,
      ignoreQuietHours: true,
      hideDetails: false,
      updatedAt: nowIso,
    });
    await db.insert(medicinePlan).values({
      id: "019ac600-0000-7000-8000-000000000271",
      familyId,
      childId,
      name: "Cefixime",
      dose: 3,
      unit: "ml",
      mealTiming: "after_meal",
      scheduleMode: "fixed_times",
      timesOfDay: JSON.stringify(["18:00", "19:00"]),
      startDate: "2026-04-10",
      durationDays: 5,
      status: "active",
      createdBy: userId,
      updatedBy: userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // At 19:00 WIB: 18:00 is overdue (+60m -> parent escalation), 19:00 is due now
    const pass = await dispatchReminders(db, env, now);
    expect(pass).toEqual({ status: "ok", sent: 2, skipped: 0 });
    const payloads = vi
      .mocked(webPush.sendNotification)
      .mock.calls.map((call) => JSON.parse(call[1] as string) as {
        tag?: string;
        body?: string;
        url?: string;
      });
    expect(payloads.some((p) => p.tag?.endsWith(":18:00:overdue"))).toBe(true);
    expect(payloads.some((p) => p.tag?.endsWith(":19:00:due"))).toBe(true);
    expect(payloads.every((p) => p.url === "/today")).toBe(true);
  });
});
