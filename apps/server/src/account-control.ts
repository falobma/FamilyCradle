import { eq } from "drizzle-orm";
import type { RequestHandler } from "express";
import { isMissingTableError } from "./ai-cost.js";
import {
  child,
  familyAccountControl,
  user,
  userAccountControl,
} from "./db/schema.js";
import type { Database } from "./routes/_shared.js";

export type UserDisableState = {
  disabled: boolean;
  reason: string | null;
  disabledAt: string | null;
};

export type FamilySuspendState = {
  suspended: boolean;
  reason: string | null;
  suspendedAt: string | null;
};

export async function isUserAccountDisabled(
  db: Database,
  userId: string,
): Promise<UserDisableState> {
  try {
    const row = await db
      .select({
        disabled: userAccountControl.disabled,
        reason: userAccountControl.reason,
        disabledAt: userAccountControl.disabledAt,
      })
      .from(userAccountControl)
      .where(eq(userAccountControl.userId, userId))
      .get();
    if (!row || !row.disabled) {
      return { disabled: false, reason: null, disabledAt: null };
    }
    return {
      disabled: true,
      reason: row.reason ?? null,
      disabledAt: row.disabledAt ?? null,
    };
  } catch (error) {
    if (isMissingTableError(error, "user_account_control")) {
      return { disabled: false, reason: null, disabledAt: null };
    }
    throw error;
  }
}

export async function isUserEmailDisabled(
  db: Database,
  rawEmail: string,
): Promise<UserDisableState> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) {
    return { disabled: false, reason: null, disabledAt: null };
  }
  try {
    const row = await db
      .select({
        disabled: userAccountControl.disabled,
        reason: userAccountControl.reason,
        disabledAt: userAccountControl.disabledAt,
      })
      .from(user)
      .innerJoin(userAccountControl, eq(userAccountControl.userId, user.id))
      .where(eq(user.email, email))
      .get();
    if (!row || !row.disabled) {
      return { disabled: false, reason: null, disabledAt: null };
    }
    return {
      disabled: true,
      reason: row.reason ?? null,
      disabledAt: row.disabledAt ?? null,
    };
  } catch (error) {
    if (isMissingTableError(error, "user_account_control")) {
      return { disabled: false, reason: null, disabledAt: null };
    }
    throw error;
  }
}

export async function isFamilySuspended(
  db: Database,
  familyId: string,
): Promise<FamilySuspendState> {
  try {
    const row = await db
      .select({
        suspended: familyAccountControl.suspended,
        reason: familyAccountControl.reason,
        suspendedAt: familyAccountControl.suspendedAt,
      })
      .from(familyAccountControl)
      .where(eq(familyAccountControl.familyId, familyId))
      .get();
    if (!row || !row.suspended) {
      return { suspended: false, reason: null, suspendedAt: null };
    }
    return {
      suspended: true,
      reason: row.reason ?? null,
      suspendedAt: row.suspendedAt ?? null,
    };
  } catch (error) {
    if (isMissingTableError(error, "family_account_control")) {
      return { suspended: false, reason: null, suspendedAt: null };
    }
    throw error;
  }
}

export async function getDisabledUserIds(db: Database): Promise<Set<string>> {
  try {
    const rows = await db
      .select({ userId: userAccountControl.userId })
      .from(userAccountControl)
      .where(eq(userAccountControl.disabled, true));
    return new Set(rows.map((r) => r.userId));
  } catch (error) {
    if (isMissingTableError(error, "user_account_control")) {
      return new Set();
    }
    throw error;
  }
}

export async function getSuspendedFamilyIds(
  db: Database,
): Promise<Set<string>> {
  try {
    const rows = await db
      .select({ familyId: familyAccountControl.familyId })
      .from(familyAccountControl)
      .where(eq(familyAccountControl.suspended, true));
    return new Set(rows.map((r) => r.familyId));
  } catch (error) {
    if (isMissingTableError(error, "family_account_control")) {
      return new Set();
    }
    throw error;
  }
}

export async function getSuspendedFamilyMap(
  db: Database,
): Promise<Map<string, FamilySuspendState>> {
  const map = new Map<string, FamilySuspendState>();
  try {
    const rows = await db
      .select({
        familyId: familyAccountControl.familyId,
        suspended: familyAccountControl.suspended,
        reason: familyAccountControl.reason,
        suspendedAt: familyAccountControl.suspendedAt,
      })
      .from(familyAccountControl)
      .where(eq(familyAccountControl.suspended, true));
    for (const row of rows) {
      map.set(row.familyId, {
        suspended: true,
        reason: row.reason ?? null,
        suspendedAt: row.suspendedAt ?? null,
      });
    }
    return map;
  } catch (error) {
    if (isMissingTableError(error, "family_account_control")) {
      return map;
    }
    throw error;
  }
}

const FAMILY_PATH_REGEX = /^\/families\/([^/]+)(?:\/|$)/;
const CHILD_PATH_REGEX = /^\/children\/([^/]+)(?:\/|$)/;

/**
 * Centrally blocks access to suspended family workspaces across all
 * `/api/families/:fid/*` and `/api/children/:cid/*` routes while still
 * allowing `GET /api/families` (list), `/api/me`, `/api/admin/*`, and `/api/support*`.
 */
export function enforceActiveFamilyMiddleware(db: Database): RequestHandler {
  return async (request, response, next) => {
    try {
      const path = request.path;
      if (
        path.startsWith("/admin") ||
        path === "/me" ||
        path.startsWith("/support") ||
        path === "/families" ||
        path === "/families/"
      ) {
        next();
        return;
      }

      let targetFamilyId: string | null = null;

      const familyMatch = FAMILY_PATH_REGEX.exec(path);
      if (familyMatch?.[1] && familyMatch[1] !== "join") {
        targetFamilyId = familyMatch[1];
      } else {
        const childMatch = CHILD_PATH_REGEX.exec(path);
        if (childMatch?.[1]) {
          const childRow = await db
            .select({ familyId: child.familyId })
            .from(child)
            .where(eq(child.id, childMatch[1]))
            .get();
          if (childRow) {
            targetFamilyId = childRow.familyId;
          }
        } else if (
          request.body &&
          typeof request.body === "object" &&
          "familyId" in request.body &&
          typeof (request.body as { familyId?: unknown }).familyId === "string"
        ) {
          targetFamilyId = (request.body as { familyId: string }).familyId;
        }
      }

      if (targetFamilyId) {
        const status = await isFamilySuspended(db, targetFamilyId);
        if (status.suspended) {
          response.status(403).json({
            error: {
              code: "FAMILY_SUSPENDED",
              message:
                "This family workspace has been suspended. Please contact support.",
            },
          });
          return;
        }
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
