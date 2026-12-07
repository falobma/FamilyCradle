import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { anonymizeAccountReferences } from "./account-deletion.js";
import {
  child,
  family,
  familyMember,
  familyRevCounter,
  logEntry,
  schema,
  user,
  userProfile,
} from "./db/schema.js";

const dbPath = join(tmpdir(), `family-account-del-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });

const soleParentId = "019ac600-0000-7000-8000-000000000601";
const leavingParentId = "019ac600-0000-7000-8000-000000000602";
const otherParentId = "019ac600-0000-7000-8000-000000000603";
const soloFamilyId = "019ac600-0000-7000-8000-000000000604";
const sharedFamilyId = "019ac600-0000-7000-8000-000000000605";
const deletedFamilyId = "019ac600-0000-7000-8000-000000000606";
const sharedChildId = "019ac600-0000-7000-8000-000000000607";
const now = new Date("2026-05-01T00:00:00.000Z");
const nowIso = now.toISOString();

beforeAll(async () => {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("./db/migrations", import.meta.url),
    ),
  });
  await db.insert(user).values([
    {
      id: soleParentId,
      name: "Sole Parent",
      email: "sole@example.com",
      emailVerified: true,
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: now,
      tosVersion: "test",
    },
    {
      id: leavingParentId,
      name: "Leaving Parent",
      email: "leaving@example.com",
      emailVerified: true,
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: now,
      tosVersion: "test",
    },
    {
      id: otherParentId,
      name: "Other Parent",
      email: "other@example.com",
      emailVerified: true,
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
      tosAcceptedAt: now,
      tosVersion: "test",
    },
  ]);
  await db.insert(userProfile).values([
    {
      userId: soleParentId,
      displayName: "Sole",
      tosAcceptedAt: nowIso,
      tosVersion: "test",
    },
    {
      userId: leavingParentId,
      displayName: "Leaving",
      tosAcceptedAt: nowIso,
      tosVersion: "test",
    },
    {
      userId: otherParentId,
      displayName: "Other",
      tosAcceptedAt: nowIso,
      tosVersion: "test",
    },
  ]);
  await db.insert(family).values([
    {
      id: soloFamilyId,
      name: "Solo Family",
      timezone: "Asia/Jakarta",
      createdBy: soleParentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: soleParentId,
    },
    {
      id: sharedFamilyId,
      name: "Shared Family",
      timezone: "Asia/Jakarta",
      createdBy: leavingParentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: leavingParentId,
    },
    {
      id: deletedFamilyId,
      name: "Soft Deleted Family",
      timezone: "Asia/Jakarta",
      createdBy: leavingParentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: leavingParentId,
      deletedAt: nowIso,
    },
  ]);
  await db.insert(familyRevCounter).values([
    { familyId: soloFamilyId, rev: 1 },
    { familyId: sharedFamilyId, rev: 1 },
    { familyId: deletedFamilyId, rev: 1 },
  ]);
  await db.insert(familyMember).values([
    {
      id: "019ac600-0000-7000-8000-000000000610",
      familyId: soloFamilyId,
      userId: soleParentId,
      role: "mom",
      joinedAt: nowIso,
      createdBy: soleParentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: soleParentId,
    },
    {
      id: "019ac600-0000-7000-8000-000000000611",
      familyId: sharedFamilyId,
      userId: leavingParentId,
      role: "mom",
      joinedAt: nowIso,
      createdBy: leavingParentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: leavingParentId,
    },
    {
      id: "019ac600-0000-7000-8000-000000000612",
      familyId: sharedFamilyId,
      userId: otherParentId,
      role: "dad",
      joinedAt: nowIso,
      createdBy: otherParentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: otherParentId,
    },
    {
      id: "019ac600-0000-7000-8000-000000000613",
      familyId: deletedFamilyId,
      userId: leavingParentId,
      role: "mom",
      joinedAt: nowIso,
      createdBy: otherParentId,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: otherParentId,
    },
  ]);
  await db.insert(child).values({
    id: sharedChildId,
    familyId: sharedFamilyId,
    name: "Baby",
    sex: "female",
    dateOfBirth: "2026-01-01",
    birthWeightG: 3000,
    createdBy: leavingParentId,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: leavingParentId,
  });
  await db.insert(logEntry).values({
    id: "019ac600-0000-7000-8000-000000000620",
    familyId: sharedFamilyId,
    childId: sharedChildId,
    type: "diaper",
    status: "completed",
    startedAt: nowIso,
    endedAt: nowIso,
    details: JSON.stringify({ kind: "wet" }),
    source: "manual",
    createdBy: leavingParentId,
    updatedBy: leavingParentId,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
});

afterAll(async () => {
  await client.close();
});

describe("anonymizeAccountReferences", () => {
  it("refuses deletion when the user is the sole parent of an active family", async () => {
    await expect(anonymizeAccountReferences(db, soleParentId)).rejects.toThrow(
      /has no other parent/,
    );
  });

  it("anonymizes active, soft-deleted family memberships, and logs to a Former member tombstone", async () => {
    await anonymizeAccountReferences(db, leavingParentId);

    const deletedMemberships = await db
      .select()
      .from(familyMember)
      .where(eq(familyMember.userId, leavingParentId));
    expect(deletedMemberships).toHaveLength(0);

    const log = await db
      .select()
      .from(logEntry)
      .where(eq(logEntry.id, "019ac600-0000-7000-8000-000000000620"))
      .get();
    expect(log?.createdBy).not.toBe(leavingParentId);

    const tombstoneProfile = await db
      .select()
      .from(userProfile)
      .where(eq(userProfile.userId, log!.createdBy))
      .get();
    expect(tombstoneProfile?.displayName).toBe("Former member");
  });
});
