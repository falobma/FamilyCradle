import { UpdateMeSchema } from "@familycradle/shared";
import { and, eq, isNull } from "drizzle-orm";
import { Router } from "express";
import type { Request, Response } from "express";
import type { createDatabase } from "../db/client.js";
import {
  child,
  family,
  familyMember,
  user,
  userProfile,
} from "../db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];

function sessionUser(response: Response) {
  const session = response.locals.session as
    { user?: { id?: unknown; name?: unknown; email?: unknown } } | undefined;
  const id = typeof session?.user?.id === "string" ? session.user.id : null;
  if (!id) return null;
  return {
    id,
    name: typeof session?.user?.name === "string" ? session.user.name : "",
    email: typeof session?.user?.email === "string" ? session.user.email : "",
  };
}

function sendError(
  response: Response,
  status: number,
  code: string,
  message: string,
) {
  response.status(status).json({ error: { code, message } });
}

function isValidTimezone(value: string) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function createMeRouter(db: Database) {
  const router = Router();

  router.get("/me", async (_request: Request, response: Response, next) => {
    try {
      const currentUser = sessionUser(response);
      if (!currentUser) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }

      const [profile, memberships] = await Promise.all([
        db
          .select()
          .from(userProfile)
          .where(eq(userProfile.userId, currentUser.id))
          .get(),
        db
          .select({
            familyId: family.id,
            familyName: family.name,
            role: familyMember.role,
          })
          .from(familyMember)
          .innerJoin(family, eq(family.id, familyMember.familyId))
          .where(
            and(
              eq(familyMember.userId, currentUser.id),
              isNull(familyMember.removedAt),
              isNull(family.deletedAt),
            ),
          ),
      ]);

      response.json({
        user: currentUser,
        profile: profile ?? null,
        memberships,
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/me", async (request: Request, response: Response, next) => {
    try {
      const currentUser = sessionUser(response);
      if (!currentUser) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const parsed = UpdateMeSchema.safeParse(request.body);
      if (!parsed.success) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid profile update.");
        return;
      }
      const input = parsed.data;
      if (input.timezone && !isValidTimezone(input.timezone)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid timezone.");
        return;
      }

      if (input.lastActiveFamilyId) {
        const member = await db
          .select({ id: familyMember.id })
          .from(familyMember)
          .innerJoin(family, eq(family.id, familyMember.familyId))
          .where(
            and(
              eq(familyMember.familyId, input.lastActiveFamilyId),
              eq(familyMember.userId, currentUser.id),
              isNull(familyMember.removedAt),
              isNull(family.deletedAt),
            ),
          )
          .get();
        if (!member) {
          sendError(response, 404, "NOT_FOUND", "Family not found.");
          return;
        }
      }

      if (input.lastActiveChildId) {
        const ownedChild = await db
          .select({ id: child.id, familyId: child.familyId })
          .from(child)
          .innerJoin(family, eq(family.id, child.familyId))
          .innerJoin(
            familyMember,
            and(
              eq(familyMember.familyId, child.familyId),
              eq(familyMember.userId, currentUser.id),
              isNull(familyMember.removedAt),
            ),
          )
          .where(
            and(
              eq(child.id, input.lastActiveChildId),
              isNull(child.deletedAt),
              isNull(family.deletedAt),
            ),
          )
          .get();
        if (!ownedChild) {
          sendError(response, 404, "NOT_FOUND", "Child not found.");
          return;
        }
      }

      const updated = await db.transaction(async (tx) => {
        if (input.displayName !== undefined) {
          await tx
            .update(user)
            .set({ name: input.displayName, updatedAt: new Date() })
            .where(eq(user.id, currentUser.id));
        }
        const [profile] = await tx
          .update(userProfile)
          .set({
            ...(input.displayName !== undefined
              ? { displayName: input.displayName }
              : {}),
            ...(input.language !== undefined
              ? { language: input.language }
              : {}),
            ...(input.timezone !== undefined
              ? { timezone: input.timezone }
              : {}),
            ...(input.nightMode !== undefined
              ? { nightMode: input.nightMode }
              : {}),
            ...(input.nightStart !== undefined
              ? { nightStart: input.nightStart }
              : {}),
            ...(input.nightEnd !== undefined
              ? { nightEnd: input.nightEnd }
              : {}),
            ...(input.lastActiveFamilyId !== undefined
              ? { lastActiveFamilyId: input.lastActiveFamilyId }
              : {}),
            ...(input.lastActiveChildId !== undefined
              ? { lastActiveChildId: input.lastActiveChildId }
              : {}),
          })
          .where(eq(userProfile.userId, currentUser.id))
          .returning();
        return profile;
      });

      if (!updated) {
        sendError(response, 404, "NOT_FOUND", "Profile not found.");
        return;
      }

      response.json({ profile: updated });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
