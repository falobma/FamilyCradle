import { createHash, randomBytes } from "node:crypto";
import {
  QUICK_LOG_ACTIONS,
  QuickLogActionSchema,
  UuidSchema,
} from "@familycradle/shared";
import type { QuickLogAction } from "@familycradle/shared";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { family, familyMember, inviteRateLimit } from "../../db/schema.js";
import type { Database } from "../_shared.js";

const INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const FAMILY_LIMIT = 5;
export const MEMBER_LIMIT = 10;
export const CHILD_LIMIT = 10;
export const ACTIVE_INVITE_LIMIT = 5;
export const SOFT_DELETE_MS = 7 * 24 * 60 * 60 * 1000;
const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;

export const MemberRoleSchema = z.strictObject({
  role: z.enum(["mom", "dad"]),
});
export const ConfirmFamilyNameSchema = z.strictObject({
  confirmName: z.string().trim().min(1).max(60),
});
export const AiConsentSchema = z.strictObject({ enabled: z.boolean() });

export function validParam(value: string) {
  return UuidSchema.safeParse(value).success;
}

export function parseQuickBottleMl(value: string): number[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      Array.isArray(parsed) &&
      parsed.every((item) => typeof item === "number")
    ) {
      return parsed;
    }
  } catch {
    // fall through to the default
  }
  return [60, 90, 120, 150];
}

export function parseQuickLogActions(
  value: string | null | undefined,
): QuickLogAction[] {
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (item): item is QuickLogAction =>
            QuickLogActionSchema.safeParse(item).success,
        );
        return [...new Set(valid)];
      }
    } catch {
      // fall through to default
    }
  }
  return [...QUICK_LOG_ACTIONS];
}

export async function getMembership(
  database: Database,
  familyId: string,
  userId: string,
  allowDeletedFamily = false,
) {
  return database
    .select({ member: familyMember, family })
    .from(familyMember)
    .innerJoin(family, eq(familyMember.familyId, family.id))
    .where(
      and(
        eq(familyMember.familyId, familyId),
        eq(familyMember.userId, userId),
        isNull(familyMember.removedAt),
        ...(allowDeletedFamily ? [] : [isNull(family.deletedAt)]),
      ),
    )
    .get();
}

function normalizeInviteCode(code: string) {
  return code.replaceAll("-", "").toUpperCase();
}

export function hashInviteCode(code: string) {
  return createHash("sha256").update(normalizeInviteCode(code)).digest("hex");
}

export function createInviteCode() {
  let code = "";
  while (code.length < 8) {
    for (const byte of randomBytes(16)) {
      if (byte < 248) {
        code += INVITE_ALPHABET[byte % INVITE_ALPHABET.length];
        if (code.length === 8) break;
      }
    }
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export async function enforceInviteRateLimit(
  database: Database,
  key: string,
  limit: number,
  windowMs: number,
) {
  const now = Date.now();
  const resetBefore = now - windowMs;
  await database
    .delete(inviteRateLimit)
    .where(lte(inviteRateLimit.windowStartedAt, now - RATE_LIMIT_RETENTION_MS));
  const [result] = await database
    .insert(inviteRateLimit)
    .values({
      key: createHash("sha256").update(key).digest("hex"),
      count: 1,
      windowStartedAt: now,
    })
    .onConflictDoUpdate({
      target: inviteRateLimit.key,
      set: {
        count: sql`CASE WHEN ${inviteRateLimit.windowStartedAt} <= ${resetBefore} THEN 1 ELSE ${inviteRateLimit.count} + 1 END`,
        windowStartedAt: sql`CASE WHEN ${inviteRateLimit.windowStartedAt} <= ${resetBefore} THEN ${now} ELSE ${inviteRateLimit.windowStartedAt} END`,
      },
    })
    .returning({ count: inviteRateLimit.count });

  if (!result || result.count > limit) {
    return false;
  }
  return true;
}
