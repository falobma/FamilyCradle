import { UpdateMeSchema, parseOnboardingState } from "@familycradle/shared";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { Router } from "express";
import type { Request, Response } from "express";
import {
  account,
  child,
  family,
  familyMember,
  user,
  userProfile,
} from "../db/schema.js";
import { getSuspendedFamilyMap } from "../account-control.js";
import { isSuperAdminEmail, parseSuperAdminEmails } from "../super-admin.js";
import { sendError } from "./_shared.js";
import type { Database } from "./_shared.js";

const CURRENT_TOS_VERSION = "terms-1/privacy-1";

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

function isValidTimezone(value: string) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function createMeRouter(
  db: Database,
  options: { superAdminEmails?: ReadonlySet<string> } = {},
) {
  const router = Router();
  const superAdminEmails = options.superAdminEmails ?? parseSuperAdminEmails();

  router.get("/me", async (_request: Request, response: Response, next) => {
    try {
      const currentUser = sessionUser(response);
      if (!currentUser) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }

      const [profile, memberships, userRow, credentialAccount, suspendedMap] =
        await Promise.all([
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
          db
            .select({
              email: user.email,
              emailVerified: user.emailVerified,
              tosVersion: user.tosVersion,
              termsAccepted: user.termsAccepted,
              privacyAccepted: user.privacyAccepted,
              adultConfirmed: user.adultConfirmed,
              authorizedCaregiver: user.authorizedCaregiver,
            })
            .from(user)
            .where(eq(user.id, currentUser.id))
            .get(),
          db
            .select({ id: account.id })
            .from(account)
            .where(
              and(
                eq(account.userId, currentUser.id),
                eq(account.providerId, "credential"),
                isNotNull(account.password),
              ),
            )
            .get(),
          getSuspendedFamilyMap(db),
        ]);

      const consentRequired = userRow
        ? !(
            userRow.termsAccepted &&
            userRow.privacyAccepted &&
            userRow.adultConfirmed &&
            userRow.authorizedCaregiver
          )
        : false;

      const isSuperAdmin = Boolean(
        userRow &&
          userRow.emailVerified &&
          userRow.tosVersion !== "deleted" &&
          isSuperAdminEmail(userRow.email, superAdminEmails),
      );

      response.json({
        user: currentUser,
        profile: profile
          ? {
              ...profile,
              onboardingState: parseOnboardingState(profile.onboardingState),
            }
          : null,
        memberships: memberships.map((m) => ({
          ...m,
          suspended: Boolean(suspendedMap.get(m.familyId)?.suspended),
        })),
        consentRequired,
        hasPassword: Boolean(credentialAccount),
        isSuperAdmin,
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
            ...(input.onboardingState !== undefined
              ? {
                  onboardingState: JSON.stringify(
                    parseOnboardingState(input.onboardingState),
                  ),
                }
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

      response.json({
        profile: {
          ...updated,
          onboardingState: parseOnboardingState(updated.onboardingState),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/me/consent",
    async (request: Request, response: Response, next) => {
      try {
        const currentUser = sessionUser(response);
        if (!currentUser) {
          sendError(
            response,
            401,
            "UNAUTHENTICATED",
            "Authentication required.",
          );
          return;
        }
        const body = request.body as Record<string, unknown> | undefined;
        if (
          body?.termsAccepted !== true ||
          body?.privacyAccepted !== true ||
          body?.adultConfirmed !== true ||
          body?.authorizedCaregiver !== true
        ) {
          sendError(
            response,
            400,
            "VALIDATION_ERROR",
            "Terms, privacy, age, and caregiver confirmations are required.",
          );
          return;
        }
        const now = new Date();
        await db.transaction(async (tx) => {
          await tx
            .update(user)
            .set({
              termsAccepted: true,
              privacyAccepted: true,
              adultConfirmed: true,
              authorizedCaregiver: true,
              tosAcceptedAt: now,
              tosVersion: CURRENT_TOS_VERSION,
              updatedAt: now,
            })
            .where(eq(user.id, currentUser.id));
          await tx
            .update(userProfile)
            .set({
              tosAcceptedAt: now.toISOString(),
              tosVersion: CURRENT_TOS_VERSION,
            })
            .where(eq(userProfile.userId, currentUser.id));
        });
        response.json({ ok: true, consentRequired: false });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
