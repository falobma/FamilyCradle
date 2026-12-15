import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import {
  auditLog,
  child,
  family,
  familyMember,
  growthMeasurement,
} from "../../db/schema.js";
import { growthChangeConfirmation } from "../../health/rules.js";
import { createUuidV7 } from "../../ids.js";
import type { Database, Transaction } from "../_shared.js";

type Access = {
  profile: typeof child.$inferSelect;
  familyTimezone: string;
};

export const DeleteVersionSchema = z.strictObject({
  version: z.number().int().min(1),
});

export async function getAccess(
  database: Database,
  childId: string,
  userId: string,
): Promise<Access | null> {
  const row = await database
    .select({ profile: child, familyTimezone: family.timezone })
    .from(child)
    .innerJoin(family, eq(family.id, child.familyId))
    .innerJoin(
      familyMember,
      and(
        eq(familyMember.familyId, child.familyId),
        eq(familyMember.userId, userId),
        isNull(familyMember.removedAt),
      ),
    )
    .where(
      and(
        eq(child.id, childId),
        isNull(child.deletedAt),
        isNull(family.deletedAt),
      ),
    )
    .limit(1);
  return row[0] ?? null;
}

export async function addAudit(
  transaction: Transaction,
  familyId: string,
  userId: string,
  entityType: string,
  entityId: string,
  action: "create" | "update" | "delete",
  changes: Record<string, unknown>,
  now: string,
) {
  await transaction.insert(auditLog).values({
    id: createUuidV7(),
    familyId,
    actorUserId: userId,
    entityType,
    entityId,
    action,
    changes: JSON.stringify(changes),
    at: now,
  });
}

export async function checkGrowthConfirmation(
  database: Database,
  familyId: string,
  childId: string,
  measuredAt: string,
  weightG: number | null | undefined,
  excludedId?: string,
) {
  if (weightG === null || weightG === undefined) {
    return { required: false, percentChange: null, days: null };
  }
  const candidates = await database
    .select({
      id: growthMeasurement.id,
      measuredAt: growthMeasurement.measuredAt,
      weightG: growthMeasurement.weightG,
    })
    .from(growthMeasurement)
    .where(
      and(
        eq(growthMeasurement.familyId, familyId),
        eq(growthMeasurement.childId, childId),
        isNull(growthMeasurement.deletedAt),
        lt(growthMeasurement.measuredAt, measuredAt),
        gt(growthMeasurement.weightG, 0),
        ...(excludedId ? [sql`${growthMeasurement.id} != ${excludedId}`] : []),
      ),
    )
    .orderBy(desc(growthMeasurement.measuredAt));
  const previous = candidates[0];
  return growthChangeConfirmation({ measuredAt, weightG }, previous);
}

export function toGrowthRow(
  row: typeof growthMeasurement.$inferSelect,
  names: Map<string, string>,
  previous: { measuredAt: string; weightG: number | null } | null,
) {
  const days = previous
    ? Math.max(
        0,
        Math.round(
          (new Date(`${row.measuredAt}T00:00:00.000Z`).getTime() -
            new Date(`${previous.measuredAt}T00:00:00.000Z`).getTime()) /
            86_400_000,
        ),
      )
    : null;
  return {
    ...row,
    createdByName: names.get(row.createdBy) ?? "Former member",
    updatedByName: names.get(row.updatedBy) ?? "Former member",
    previousWeightDeltaG:
      previous?.weightG !== null &&
      previous?.weightG !== undefined &&
      row.weightG !== null
        ? row.weightG - previous.weightG
        : null,
    daysSincePrevious: days,
    averageWeightDeltaGPerDay:
      days &&
      previous?.weightG !== null &&
      previous?.weightG !== undefined &&
      row.weightG !== null
        ? Math.round((row.weightG - previous.weightG) / days)
        : null,
  };
}
