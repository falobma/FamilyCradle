import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import {
  child,
  curhatAudio,
  curhatDailySummary,
  curhatEntry,
  family,
  familyMember,
  familyRevCounter,
  logEntry,
  schema,
  user,
  userProfile,
} from "./db/schema.js";
import { purgeExpiredData } from "./purge.js";

const dbPath = join(tmpdir(), `family-purge-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });

const userId = "019ac600-0000-7000-8000-000000000301";
const expiredFamilyId = "019ac600-0000-7000-8000-000000000302";
const expiredChildId = "019ac600-0000-7000-8000-000000000303";
const now = new Date("2026-04-20T00:00:00.000Z");
const pastIso = "2026-04-01T00:00:00.000Z";

beforeAll(async () => {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("./db/migrations", import.meta.url),
    ),
  });
  await db.insert(user).values({
    id: userId,
    name: "Parent",
    email: "purge@example.com",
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
    displayName: "Parent",
    tosAcceptedAt: pastIso,
    tosVersion: "test",
  });
  await db.insert(family).values({
    id: expiredFamilyId,
    name: "Expired Family",
    timezone: "Asia/Jakarta",
    createdBy: userId,
    createdAt: pastIso,
    updatedAt: pastIso,
    updatedBy: userId,
    deletedAt: pastIso,
    purgeAfter: "2026-04-08T00:00:00.000Z",
  });
  await db
    .insert(familyRevCounter)
    .values({ familyId: expiredFamilyId, rev: 1 });
  await db.insert(familyMember).values({
    id: "019ac600-0000-7000-8000-000000000304",
    familyId: expiredFamilyId,
    userId,
    role: "mom",
    joinedAt: pastIso,
    createdBy: userId,
    createdAt: pastIso,
    updatedAt: pastIso,
    updatedBy: userId,
  });
  await db.insert(child).values({
    id: expiredChildId,
    familyId: expiredFamilyId,
    name: "Expired Baby",
    sex: "female",
    dateOfBirth: "2026-01-01",
    birthWeightG: 3000,
    createdBy: userId,
    createdAt: pastIso,
    updatedAt: pastIso,
    updatedBy: userId,
  });
  await db.insert(logEntry).values({
    id: "019ac600-0000-7000-8000-000000000305",
    familyId: expiredFamilyId,
    childId: expiredChildId,
    type: "diaper",
    status: "completed",
    startedAt: pastIso,
    endedAt: pastIso,
    details: JSON.stringify({ kind: "wet" }),
    source: "manual",
    createdBy: userId,
    updatedBy: userId,
    createdAt: pastIso,
    updatedAt: pastIso,
  });
});

afterAll(async () => {
  await client.close();
});

describe("purgeExpiredData", () => {
  it("enforces PRAGMA foreign_keys = ON and cascades expired family deletion to children and logs", async () => {
    const result = await purgeExpiredData(db, now);
    expect(result.purgedFamilies).toBe(1);
    expect(
      await db.select().from(family).where(eq(family.id, expiredFamilyId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(child).where(eq(child.id, expiredChildId)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(logEntry)
        .where(eq(logEntry.familyId, expiredFamilyId)),
    ).toHaveLength(0);
  });

  it("purges expired soft-deleted curhat entries and cascades audio while retaining recent soft-deletes", async () => {
    const activeFamilyId = "019ac600-0000-7000-8000-000000000310";
    const activeChildId = "019ac600-0000-7000-8000-000000000311";
    const expiredCurhatId = "019ac600-0000-7000-8000-000000000312";
    const recentCurhatId = "019ac600-0000-7000-8000-000000000313";
    const recentDeletedIso = "2026-04-19T00:00:00.000Z";

    await db.insert(family).values({
      id: activeFamilyId,
      name: "Active Family",
      timezone: "Asia/Jakarta",
      createdBy: userId,
      createdAt: pastIso,
      updatedAt: pastIso,
      updatedBy: userId,
    });
    await db
      .insert(familyRevCounter)
      .values({ familyId: activeFamilyId, rev: 1 });
    await db.insert(child).values({
      id: activeChildId,
      familyId: activeFamilyId,
      name: "Active Baby",
      sex: "female",
      dateOfBirth: "2026-01-01",
      birthWeightG: 3100,
      createdBy: userId,
      createdAt: pastIso,
      updatedAt: pastIso,
      updatedBy: userId,
    });
    await db.insert(curhatEntry).values([
      {
        id: expiredCurhatId,
        familyId: activeFamilyId,
        childId: activeChildId,
        createdBy: userId,
        entryDate: "2026-04-01",
        role: "user",
        inputMode: "voice",
        content: "Old deleted note",
        hasAudio: true,
        createdAt: pastIso,
        deletedAt: pastIso,
        rev: 1,
      },
      {
        id: recentCurhatId,
        familyId: activeFamilyId,
        childId: activeChildId,
        createdBy: userId,
        entryDate: "2026-04-19",
        role: "user",
        inputMode: "text",
        content: "Recent deleted note",
        hasAudio: false,
        createdAt: recentDeletedIso,
        deletedAt: recentDeletedIso,
        rev: 2,
      },
    ]);
    await db.insert(curhatAudio).values({
      entryId: expiredCurhatId,
      mimeType: "audio/webm",
      data: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]).toString("base64"),
    });

    const result = await purgeExpiredData(db, now);
    expect(result.purgedCurhatEntries).toBe(1);
    expect(
      await db
        .select()
        .from(curhatEntry)
        .where(eq(curhatEntry.id, expiredCurhatId)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(curhatAudio)
        .where(eq(curhatAudio.entryId, expiredCurhatId)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(curhatEntry)
        .where(eq(curhatEntry.id, recentCurhatId)),
    ).toHaveLength(1);
  });

  it("enforces 7-day retention on active curhat entries and daily summaries", async () => {
    const activeFamilyId = "019ac600-0000-7000-8000-000000000310";
    const activeChildId = "019ac600-0000-7000-8000-000000000311";
    const oldEntryId = "019ac600-0000-7000-8000-000000000320";
    const freshEntryId = "019ac600-0000-7000-8000-000000000321";

    await db.insert(curhatEntry).values([
      {
        id: oldEntryId,
        familyId: activeFamilyId,
        childId: activeChildId,
        createdBy: userId,
        entryDate: "2026-04-10",
        role: "user",
        inputMode: "text",
        content: "10 days old note",
        hasAudio: false,
        createdAt: "2026-04-10T10:00:00.000Z",
        rev: 3,
      },
      {
        id: freshEntryId,
        familyId: activeFamilyId,
        childId: activeChildId,
        createdBy: userId,
        entryDate: "2026-04-18",
        role: "user",
        inputMode: "text",
        content: "2 days old note",
        hasAudio: false,
        createdAt: "2026-04-18T10:00:00.000Z",
        rev: 4,
      },
    ]);
    await db.insert(curhatDailySummary).values([
      {
        id: "019ac600-0000-7000-8000-000000000322",
        familyId: activeFamilyId,
        childId: activeChildId,
        summaryDate: "2026-04-10",
        headline: "Old summary",
        story: "Old story",
        mood: "hangat",
        highlights: "[]",
        model: "test",
        createdBy: userId,
        createdAt: "2026-04-10T20:00:00.000Z",
        updatedAt: "2026-04-10T20:00:00.000Z",
        rev: 5,
      },
      {
        id: "019ac600-0000-7000-8000-000000000323",
        familyId: activeFamilyId,
        childId: activeChildId,
        summaryDate: "2026-04-18",
        headline: "Fresh summary",
        story: "Fresh story",
        mood: "ceria",
        highlights: "[]",
        model: "test",
        createdBy: userId,
        createdAt: "2026-04-18T20:00:00.000Z",
        updatedAt: "2026-04-18T20:00:00.000Z",
        rev: 6,
      },
    ]);

    const result = await purgeExpiredData(db, now);
    expect(result.purgedCurhatEntries).toBe(1);
    expect(result.purgedCurhatSummaries).toBe(1);
    expect(
      await db.select().from(curhatEntry).where(eq(curhatEntry.id, oldEntryId)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(curhatEntry)
        .where(eq(curhatEntry.id, freshEntryId)),
    ).toHaveLength(1);
  });
});
