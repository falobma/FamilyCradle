import { and, eq, isNull, sql } from "drizzle-orm";
import type { createDatabase } from "./db/client.js";
import {
  aiInsight,
  aiUsageEvent,
  auditLog,
  careSchedule,
  careScheduleCheck,
  child,
  childMilestone,
  childVaccine,
  childVaccineOption,
  curhatDailySummary,
  curhatEntry,
  family,
  familyAiOverride,
  familyInvite,
  familyMember,
  familyRevCounter,
  growthMeasurement,
  growthTarget,
  logEntry,
  medicinePlan,
  mpasiFood,
  pushSubscription,
  session,
  supporterNote,
  systemAiConfig,
  systemBanner,
  systemSupportConfig,
  user,
  userAccountControl,
  userProfile,
  familyAccountControl,
} from "./db/schema.js";
import { isMissingTableError } from "./ai-cost.js";
import { createUuidV7 } from "./ids.js";

type Database = ReturnType<typeof createDatabase>["db"];

/** Replace identifying references before Better Auth removes the account. */
export async function anonymizeAccountReferences(db: Database, userId: string) {
  const tombstoneId = createUuidV7();
  const now = new Date();
  const timestamp = now.toISOString();

  await db.transaction(async (tx) => {
    const memberships = await tx
      .select({ member: familyMember, family })
      .from(familyMember)
      .innerJoin(family, eq(family.id, familyMember.familyId))
      .where(
        and(
          eq(familyMember.userId, userId),
          isNull(familyMember.removedAt),
          isNull(family.deletedAt),
        ),
      );

    for (const { member, family: memberFamily } of memberships) {
      if (member.role === "mom" || member.role === "dad") {
        const otherParents = await tx
          .select({ id: familyMember.id })
          .from(familyMember)
          .where(
            and(
              eq(familyMember.familyId, member.familyId),
              isNull(familyMember.removedAt),
              sql`${familyMember.role} IN ('mom', 'dad')`,
              sql`${familyMember.userId} <> ${userId}`,
            ),
          );
        if (otherParents.length === 0) {
          throw new Error(
            `Delete family ${memberFamily.name} before deleting this account; it has no other parent.`,
          );
        }
      }
    }

    await tx.insert(user).values({
      id: tombstoneId,
      name: "Former member",
      email: `former-member+${tombstoneId}@invalid.familycradle.local`,
      emailVerified: false,
      image: null,
      createdAt: now,
      updatedAt: now,
      termsAccepted: false,
      privacyAccepted: false,
      adultConfirmed: false,
      authorizedCaregiver: false,
      tosAcceptedAt: now,
      tosVersion: "deleted",
    });
    await tx.insert(userProfile).values({
      userId: tombstoneId,
      displayName: "Former member",
      language: "id",
      timezone: "Asia/Jakarta",
      nightMode: "auto",
      nightStart: "19:00",
      nightEnd: "06:00",
      lastActiveFamilyId: null,
      lastActiveChildId: null,
      tosAcceptedAt: timestamp,
      tosVersion: "deleted",
    });

    for (const { member } of memberships) {
      const [counter] = await tx
        .update(familyRevCounter)
        .set({ rev: sql`${familyRevCounter.rev} + 1` })
        .where(eq(familyRevCounter.familyId, member.familyId))
        .returning({ rev: familyRevCounter.rev });
      if (!counter) throw new Error("Missing family revision counter.");
      await tx
        .update(familyMember)
        .set({
          userId: tombstoneId,
          removedAt: timestamp,
          removedBy: tombstoneId,
          createdBy: tombstoneId,
          updatedBy: tombstoneId,
          updatedAt: timestamp,
          version: sql`${familyMember.version} + 1`,
          rev: counter.rev,
        })
        .where(eq(familyMember.id, member.id));
      await tx
        .update(family)
        .set({ rev: counter.rev, updatedAt: timestamp })
        .where(eq(family.id, member.familyId));
    }

    await tx
      .update(family)
      .set({
        createdBy: sql`CASE WHEN ${family.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${family.createdBy} END`,
        updatedBy: sql`CASE WHEN ${family.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${family.updatedBy} END`,
        aiConsentBy: sql`CASE WHEN ${family.aiConsentBy} = ${userId} THEN ${tombstoneId} ELSE ${family.aiConsentBy} END`,
      })
      .where(
        sql`${family.createdBy} = ${userId} OR ${family.updatedBy} = ${userId} OR ${family.aiConsentBy} = ${userId}`,
      );
    await tx
      .update(logEntry)
      .set({
        createdBy: sql`CASE WHEN ${logEntry.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${logEntry.createdBy} END`,
        updatedBy: sql`CASE WHEN ${logEntry.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${logEntry.updatedBy} END`,
      })
      .where(
        sql`${logEntry.createdBy} = ${userId} OR ${logEntry.updatedBy} = ${userId}`,
      );
    await tx
      .update(auditLog)
      .set({ actorUserId: tombstoneId })
      .where(eq(auditLog.actorUserId, userId));
    await tx
      .update(mpasiFood)
      .set({
        createdBy: sql`CASE WHEN ${mpasiFood.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${mpasiFood.createdBy} END`,
        updatedBy: sql`CASE WHEN ${mpasiFood.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${mpasiFood.updatedBy} END`,
      })
      .where(
        sql`${mpasiFood.createdBy} = ${userId} OR ${mpasiFood.updatedBy} = ${userId}`,
      );
    await tx
      .update(familyMember)
      .set({
        userId: sql`CASE WHEN ${familyMember.userId} = ${userId} THEN ${tombstoneId} ELSE ${familyMember.userId} END`,
        removedAt: sql`CASE WHEN ${familyMember.userId} = ${userId} AND ${familyMember.removedAt} IS NULL THEN ${timestamp} ELSE ${familyMember.removedAt} END`,
        removedBy: sql`CASE WHEN ${familyMember.removedBy} = ${userId} THEN ${tombstoneId} ELSE ${familyMember.removedBy} END`,
        createdBy: sql`CASE WHEN ${familyMember.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${familyMember.createdBy} END`,
        updatedBy: sql`CASE WHEN ${familyMember.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${familyMember.updatedBy} END`,
      })
      .where(
        sql`${familyMember.userId} = ${userId} OR ${familyMember.removedBy} = ${userId} OR ${familyMember.createdBy} = ${userId} OR ${familyMember.updatedBy} = ${userId}`,
      );
    await tx
      .update(familyInvite)
      .set({
        createdBy: sql`CASE WHEN ${familyInvite.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${familyInvite.createdBy} END`,
        usedBy: sql`CASE WHEN ${familyInvite.usedBy} = ${userId} THEN ${tombstoneId} ELSE ${familyInvite.usedBy} END`,
      })
      .where(
        sql`${familyInvite.createdBy} = ${userId} OR ${familyInvite.usedBy} = ${userId}`,
      );
    await tx
      .update(child)
      .set({
        createdBy: sql`CASE WHEN ${child.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${child.createdBy} END`,
        updatedBy: sql`CASE WHEN ${child.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${child.updatedBy} END`,
      })
      .where(
        sql`${child.createdBy} = ${userId} OR ${child.updatedBy} = ${userId}`,
      );
    await tx
      .update(growthMeasurement)
      .set({
        createdBy: sql`CASE WHEN ${growthMeasurement.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${growthMeasurement.createdBy} END`,
        updatedBy: sql`CASE WHEN ${growthMeasurement.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${growthMeasurement.updatedBy} END`,
      })
      .where(
        sql`${growthMeasurement.createdBy} = ${userId} OR ${growthMeasurement.updatedBy} = ${userId}`,
      );
    await tx
      .update(growthTarget)
      .set({
        createdBy: sql`CASE WHEN ${growthTarget.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${growthTarget.createdBy} END`,
        updatedBy: sql`CASE WHEN ${growthTarget.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${growthTarget.updatedBy} END`,
      })
      .where(
        sql`${growthTarget.createdBy} = ${userId} OR ${growthTarget.updatedBy} = ${userId}`,
      );
    await tx
      .update(aiInsight)
      .set({
        createdBy: sql`CASE WHEN ${aiInsight.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${aiInsight.createdBy} END`,
        feedbackBy: sql`CASE WHEN ${aiInsight.feedbackBy} = ${userId} THEN ${tombstoneId} ELSE ${aiInsight.feedbackBy} END`,
      })
      .where(
        sql`${aiInsight.createdBy} = ${userId} OR ${aiInsight.feedbackBy} = ${userId}`,
      );
    await tx
      .update(childVaccine)
      .set({
        createdBy: sql`CASE WHEN ${childVaccine.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${childVaccine.createdBy} END`,
        updatedBy: sql`CASE WHEN ${childVaccine.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${childVaccine.updatedBy} END`,
      })
      .where(
        sql`${childVaccine.createdBy} = ${userId} OR ${childVaccine.updatedBy} = ${userId}`,
      );
    await tx
      .update(childVaccineOption)
      .set({ updatedBy: tombstoneId })
      .where(eq(childVaccineOption.updatedBy, userId));
    await tx
      .update(childMilestone)
      .set({
        createdBy: sql`CASE WHEN ${childMilestone.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${childMilestone.createdBy} END`,
        updatedBy: sql`CASE WHEN ${childMilestone.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${childMilestone.updatedBy} END`,
      })
      .where(
        sql`${childMilestone.createdBy} = ${userId} OR ${childMilestone.updatedBy} = ${userId}`,
      );
    await tx
      .update(careSchedule)
      .set({
        createdBy: sql`CASE WHEN ${careSchedule.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${careSchedule.createdBy} END`,
        updatedBy: sql`CASE WHEN ${careSchedule.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${careSchedule.updatedBy} END`,
      })
      .where(
        sql`${careSchedule.createdBy} = ${userId} OR ${careSchedule.updatedBy} = ${userId}`,
      );
    await tx
      .update(careScheduleCheck)
      .set({
        createdBy: sql`CASE WHEN ${careScheduleCheck.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${careScheduleCheck.createdBy} END`,
        updatedBy: sql`CASE WHEN ${careScheduleCheck.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${careScheduleCheck.updatedBy} END`,
      })
      .where(
        sql`${careScheduleCheck.createdBy} = ${userId} OR ${careScheduleCheck.updatedBy} = ${userId}`,
      );
    await tx
      .update(curhatEntry)
      .set({ createdBy: tombstoneId })
      .where(eq(curhatEntry.createdBy, userId));
    await tx
      .update(curhatDailySummary)
      .set({ createdBy: tombstoneId })
      .where(eq(curhatDailySummary.createdBy, userId));
    await tx
      .update(medicinePlan)
      .set({
        createdBy: sql`CASE WHEN ${medicinePlan.createdBy} = ${userId} THEN ${tombstoneId} ELSE ${medicinePlan.createdBy} END`,
        updatedBy: sql`CASE WHEN ${medicinePlan.updatedBy} = ${userId} THEN ${tombstoneId} ELSE ${medicinePlan.updatedBy} END`,
      })
      .where(
        sql`${medicinePlan.createdBy} = ${userId} OR ${medicinePlan.updatedBy} = ${userId}`,
      );
    await tx
      .update(aiUsageEvent)
      .set({ userId: null })
      .where(eq(aiUsageEvent.userId, userId));
    await tx
      .update(familyAiOverride)
      .set({ updatedBy: null })
      .where(eq(familyAiOverride.updatedBy, userId));
    await tx
      .update(systemBanner)
      .set({ updatedBy: null })
      .where(eq(systemBanner.updatedBy, userId));
    await tx
      .update(userAccountControl)
      .set({ disabledBy: null })
      .where(eq(userAccountControl.disabledBy, userId))
      .catch((error: unknown) => {
        if (!isMissingTableError(error, "user_account_control")) throw error;
      });
    await tx
      .update(familyAccountControl)
      .set({ suspendedBy: null })
      .where(eq(familyAccountControl.suspendedBy, userId))
      .catch((error: unknown) => {
        if (!isMissingTableError(error, "family_account_control")) throw error;
      });
    await tx
      .update(systemAiConfig)
      .set({ updatedBy: null })
      .where(eq(systemAiConfig.updatedBy, userId))
      .catch((error: unknown) => {
        if (!isMissingTableError(error, "system_ai_config")) throw error;
      });
    await tx
      .update(systemSupportConfig)
      .set({ updatedBy: null })
      .where(eq(systemSupportConfig.updatedBy, userId))
      .catch((error: unknown) => {
        if (!isMissingTableError(error, "system_support_config")) throw error;
      });
    await tx
      .update(supporterNote)
      .set({
        userId: sql`CASE WHEN ${supporterNote.userId} = ${userId} THEN NULL ELSE ${supporterNote.userId} END`,
        acknowledgedBy: sql`CASE WHEN ${supporterNote.acknowledgedBy} = ${userId} THEN NULL ELSE ${supporterNote.acknowledgedBy} END`,
      })
      .where(
        sql`${supporterNote.userId} = ${userId} OR ${supporterNote.acknowledgedBy} = ${userId}`,
      )
      .catch((error: unknown) => {
        if (!isMissingTableError(error, "supporter_note")) throw error;
      });
  });
}

const SOFT_DELETE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type AdminDeleteSoleFamilyMode = "block" | "soft_delete" | "hard_delete";

export async function findSoleParentFamilies(
  db: Database,
  userId: string,
): Promise<Array<{ id: string; name: string }>> {
  const memberships = await db
    .select({ member: familyMember, family })
    .from(familyMember)
    .innerJoin(family, eq(family.id, familyMember.familyId))
    .where(
      and(
        eq(familyMember.userId, userId),
        isNull(familyMember.removedAt),
        isNull(family.deletedAt),
      ),
    );
  const soleFamilies: Array<{ id: string; name: string }> = [];
  for (const { member, family: memberFamily } of memberships) {
    if (member.role !== "mom" && member.role !== "dad") continue;
    const otherParents = await db
      .select({ id: familyMember.id })
      .from(familyMember)
      .where(
        and(
          eq(familyMember.familyId, member.familyId),
          isNull(familyMember.removedAt),
          sql`${familyMember.role} IN ('mom', 'dad')`,
          sql`${familyMember.userId} <> ${userId}`,
        ),
      );
    if (otherParents.length === 0) {
      soleFamilies.push({ id: memberFamily.id, name: memberFamily.name });
    }
  }
  return soleFamilies;
}

export async function adminDeleteUserAccount(
  db: Database,
  targetUserId: string,
  options: {
    soleFamilyMode?: AdminDeleteSoleFamilyMode;
    now?: Date;
  } = {},
): Promise<
  | {
      ok: true;
      affectedSoleFamilies: Array<{ id: string; name: string }>;
      soleFamilyMode: AdminDeleteSoleFamilyMode;
    }
  | {
      ok: false;
      code: "SOLE_PARENT";
      soleParentFamilies: Array<{ id: string; name: string }>;
    }
> {
  const soleFamilyMode = options.soleFamilyMode ?? "block";
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const purgeAfterIso = new Date(
    now.getTime() + SOFT_DELETE_WINDOW_MS,
  ).toISOString();

  const soleParentFamilies = await findSoleParentFamilies(db, targetUserId);
  if (soleParentFamilies.length > 0 && soleFamilyMode === "block") {
    return {
      ok: false,
      code: "SOLE_PARENT",
      soleParentFamilies,
    };
  }

  await db.run(sql`PRAGMA foreign_keys = ON`);

  if (soleParentFamilies.length > 0) {
    await db.transaction(async (tx) => {
      for (const fam of soleParentFamilies) {
        if (soleFamilyMode === "hard_delete") {
          await tx.delete(family).where(eq(family.id, fam.id));
        } else {
          await tx
            .update(family)
            .set({
              deletedAt: nowIso,
              purgeAfter: purgeAfterIso,
              updatedAt: nowIso,
            })
            .where(eq(family.id, fam.id));
        }
      }
    });
  }

  await anonymizeAccountReferences(db, targetUserId);

  await db.transaction(async (tx) => {
    await tx.delete(session).where(eq(session.userId, targetUserId));
    await tx
      .delete(pushSubscription)
      .where(eq(pushSubscription.userId, targetUserId));
    await tx.delete(user).where(eq(user.id, targetUserId));
  });

  return {
    ok: true,
    affectedSoleFamilies: soleParentFamilies,
    soleFamilyMode,
  };
}
