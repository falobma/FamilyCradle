import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { family, familyMember, mpasiFood } from "../../db/schema.js";
import { createUuidV7 } from "../../ids.js";
import type { Database, Transaction } from "../_shared.js";

export const TimerActionSchema = z.strictObject({
  action: z.enum(["pause", "resume", "switch"]),
  at: z.iso.datetime({ offset: true }).optional(),
});

export async function membership(db: Database, fid: string, userId: string) {
  return db
    .select({ role: familyMember.role, timezone: family.timezone })
    .from(familyMember)
    .innerJoin(family, eq(family.id, familyMember.familyId))
    .where(
      and(
        eq(familyMember.familyId, fid),
        eq(familyMember.userId, userId),
        isNull(familyMember.removedAt),
        isNull(family.deletedAt),
      ),
    )
    .get();
}

export function lastOpenIndex(items: Array<{ endedAt?: string }>) {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (!items[index]!.endedAt) return index;
  }
  return -1;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const allergens = new Set([
  "egg",
  "telur",
  "peanut",
  "kacang tanah",
  "cow's milk",
  "susu sapi",
  "dairy",
  "milk",
  "susu",
  "fish",
  "ikan",
  "shrimp",
  "udang",
  "shellfish",
  "kerang",
  "wheat",
  "gandum",
  "soy",
  "kedelai",
  "sesame",
  "wijen",
  "almond",
  "mete",
  "cashew",
  "kenari",
  "walnut",
  "tree nut",
]);

export async function resolveMpasiFoods(
  tx: Transaction,
  familyId: string,
  childId: string,
  foodIds: string[],
  foodNames: string[] | undefined,
  userId: string,
  nowIso: string,
  rev: number,
) {
  const ids = new Set(foodIds);
  for (const rawName of foodNames ?? []) {
    const name = rawName.toLowerCase();
    const existing = await tx
      .select({ id: mpasiFood.id })
      .from(mpasiFood)
      .where(and(eq(mpasiFood.childId, childId), eq(mpasiFood.name, name)))
      .get();
    if (existing) {
      ids.add(existing.id);
      continue;
    }
    await tx
      .insert(mpasiFood)
      .values({
        id: createUuidV7(),
        familyId,
        childId,
        name,
        foodGroup: "other",
        isCommonAllergen: allergens.has(name),
        createdBy: userId,
        createdAt: nowIso,
        updatedAt: nowIso,
        updatedBy: userId,
        rev,
      })
      .onConflictDoNothing();
    const created = await tx
      .select({ id: mpasiFood.id })
      .from(mpasiFood)
      .where(and(eq(mpasiFood.childId, childId), eq(mpasiFood.name, name)))
      .get();
    if (created) ids.add(created.id);
  }
  if (ids.size === 0) return [];
  return tx
    .select()
    .from(mpasiFood)
    .where(
      and(eq(mpasiFood.childId, childId), inArray(mpasiFood.id, [...ids])),
    );
}
