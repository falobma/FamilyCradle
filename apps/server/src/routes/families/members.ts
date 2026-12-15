import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Router } from "express";
import { familyMember, userProfile } from "../../db/schema.js";
import {
  bumpFamilyRev,
  parseBody,
  routeHandler as route,
  routeParam,
  sendError,
  sessionUserId,
} from "../_shared.js";
import type { Database } from "../_shared.js";
import { getMembership, MemberRoleSchema, validParam } from "./helpers.js";

export function registerMemberRoutes(router: Router, database: Database) {
  router.post(
    "/families/:fid/leave",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const familyId = routeParam(request, "fid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(familyId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid family ID.");
        return;
      }
      const access = await getMembership(database, familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      const parentCount = await database
        .select({ id: familyMember.id })
        .from(familyMember)
        .where(
          and(
            eq(familyMember.familyId, familyId),
            isNull(familyMember.removedAt),
            inArray(familyMember.role, ["mom", "dad"]),
          ),
        );
      if (access.member.role !== "caregiver" && parentCount.length <= 1) {
        sendError(response, 409, "CONFLICT", "The last parent cannot leave.");
        return;
      }

      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        await transaction
          .update(familyMember)
          .set({
            removedAt: now,
            removedBy: userId,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${familyMember.version} + 1`,
            rev,
          })
          .where(eq(familyMember.id, access.member.id));
        await transaction
          .update(userProfile)
          .set({ lastActiveFamilyId: null, lastActiveChildId: null })
          .where(
            and(
              eq(userProfile.userId, userId),
              eq(userProfile.lastActiveFamilyId, familyId),
            ),
          );
      });
      response.status(204).end();
    }),
  );

  router.delete(
    "/families/:fid/members/:mid",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const familyId = routeParam(request, "fid");
      const memberId = routeParam(request, "mid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(familyId) || !validParam(memberId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid resource ID.");
        return;
      }
      const access = await getMembership(database, familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      const [target] = await database
        .select()
        .from(familyMember)
        .where(
          and(
            eq(familyMember.id, memberId),
            eq(familyMember.familyId, familyId),
            isNull(familyMember.removedAt),
          ),
        );
      if (!target || target.role !== "caregiver") {
        sendError(response, 404, "NOT_FOUND", "Member not found.");
        return;
      }

      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        await transaction
          .update(familyMember)
          .set({
            removedAt: now,
            removedBy: userId,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${familyMember.version} + 1`,
            rev,
          })
          .where(eq(familyMember.id, memberId));
        await transaction
          .update(userProfile)
          .set({ lastActiveFamilyId: null, lastActiveChildId: null })
          .where(
            and(
              eq(userProfile.userId, target.userId),
              eq(userProfile.lastActiveFamilyId, familyId),
            ),
          );
      });
      response.status(204).end();
    }),
  );

  router.patch(
    "/families/:fid/members/me",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const familyId = routeParam(request, "fid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(familyId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid family ID.");
        return;
      }
      const body = parseBody(request, response, MemberRoleSchema);
      if (!body) return;
      const access = await getMembership(database, familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(
          response,
          403,
          "FORBIDDEN",
          "A caregiver cannot become a parent.",
        );
        return;
      }
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        await transaction
          .update(familyMember)
          .set({
            role: body.role,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${familyMember.version} + 1`,
            rev,
          })
          .where(eq(familyMember.id, access.member.id));
      });
      response.json({ role: body.role });
    }),
  );
}
