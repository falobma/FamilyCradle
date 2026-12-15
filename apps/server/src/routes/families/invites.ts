import {
  CreateInviteSchema,
  PreviewInviteSchema,
  RedeemInviteSchema,
} from "@familycradle/shared";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Router } from "express";
import {
  family,
  familyInvite,
  familyMember,
  userProfile,
} from "../../db/schema.js";
import { createUuidV7 } from "../../ids.js";
import {
  bumpFamilyRev,
  parseBody,
  routeHandler as route,
  routeParam,
  sendError,
  sessionUserId,
} from "../_shared.js";
import type { Database } from "../_shared.js";
import {
  ACTIVE_INVITE_LIMIT,
  createInviteCode,
  enforceInviteRateLimit,
  FAMILY_LIMIT,
  getMembership,
  hashInviteCode,
  MEMBER_LIMIT,
  validParam,
} from "./helpers.js";

export function registerInviteRoutes(router: Router, database: Database) {
  router.post(
    "/families/:fid/invites",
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
      const body = parseBody(request, response, CreateInviteSchema);
      if (!body) return;
      const access = await getMembership(database, familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      const now = new Date();
      const activeInvites = await database
        .select({ id: familyInvite.id })
        .from(familyInvite)
        .where(
          and(
            eq(familyInvite.familyId, familyId),
            isNull(familyInvite.usedAt),
            isNull(familyInvite.revokedAt),
            gt(familyInvite.expiresAt, now.toISOString()),
          ),
        );
      if (activeInvites.length >= ACTIVE_INVITE_LIMIT) {
        sendError(response, 409, "CONFLICT", "Active invite limit reached.");
        return;
      }
      const code = createInviteCode();
      const id = createUuidV7();
      const createdAt = now.toISOString();
      const expiresAt = new Date(
        now.valueOf() + 72 * 60 * 60 * 1000,
      ).toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        await transaction.insert(familyInvite).values({
          id,
          familyId,
          codeHash: hashInviteCode(code),
          targetRole: body.targetRole,
          createdBy: userId,
          createdAt,
          expiresAt,
        });
        await transaction
          .update(family)
          .set({ rev, updatedAt: createdAt, updatedBy: userId })
          .where(eq(family.id, familyId));
      });
      response.status(201).json({
        id,
        code,
        targetRole: body.targetRole,
        createdAt,
        expiresAt,
      });
    }),
  );

  router.get(
    "/families/:fid/invites",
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
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      const items = await database
        .select({
          id: familyInvite.id,
          targetRole: familyInvite.targetRole,
          createdAt: familyInvite.createdAt,
          expiresAt: familyInvite.expiresAt,
          createdBy: userProfile.displayName,
          usedAt: familyInvite.usedAt,
          revokedAt: familyInvite.revokedAt,
        })
        .from(familyInvite)
        .leftJoin(userProfile, eq(familyInvite.createdBy, userProfile.userId))
        .where(eq(familyInvite.familyId, familyId))
        .orderBy(sql`${familyInvite.createdAt} DESC`);
      response.json({
        items: items.map((item) => ({
          ...item,
          status: item.revokedAt
            ? "revoked"
            : item.usedAt
              ? "used"
              : item.expiresAt <= new Date().toISOString()
                ? "expired"
                : "active",
        })),
      });
    }),
  );

  router.delete(
    "/families/:fid/invites/:iid",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const familyId = routeParam(request, "fid");
      const inviteId = routeParam(request, "iid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(familyId) || !validParam(inviteId)) {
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
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        const [revoked] = await transaction
          .update(familyInvite)
          .set({ revokedAt: now })
          .where(
            and(
              eq(familyInvite.id, inviteId),
              eq(familyInvite.familyId, familyId),
              isNull(familyInvite.usedAt),
              isNull(familyInvite.revokedAt),
            ),
          )
          .returning({ id: familyInvite.id });
        if (revoked) {
          await transaction
            .update(family)
            .set({ rev, updatedAt: now, updatedBy: userId })
            .where(eq(family.id, familyId));
        }
      });
      response.status(204).end();
    }),
  );

  router.post(
    "/invites/preview",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const body = parseBody(request, response, PreviewInviteSchema);
      if (!body) return;
      const ipAddress = request.ip ?? request.socket.remoteAddress ?? "unknown";
      if (
        !(await enforceInviteRateLimit(
          database,
          `user:${userId}`,
          5,
          15 * 60 * 1000,
        )) ||
        !(await enforceInviteRateLimit(
          database,
          `ip:${ipAddress}`,
          20,
          60 * 60 * 1000,
        ))
      ) {
        sendError(response, 429, "RATE_LIMITED", "Too many invite attempts.");
        return;
      }
      const [invite] = await database
        .select({ invite: familyInvite, family })
        .from(familyInvite)
        .innerJoin(family, eq(familyInvite.familyId, family.id))
        .where(
          and(
            eq(familyInvite.codeHash, hashInviteCode(body.code)),
            isNull(familyInvite.usedAt),
            isNull(familyInvite.revokedAt),
            gt(familyInvite.expiresAt, new Date().toISOString()),
            isNull(family.deletedAt),
          ),
        );
      if (!invite) {
        sendError(
          response,
          404,
          "NOT_FOUND",
          "Kode tidak valid atau sudah kedaluwarsa",
        );
        return;
      }
      const [existing] = await database
        .select({ id: familyMember.id, role: familyMember.role })
        .from(familyMember)
        .where(
          and(
            eq(familyMember.familyId, invite.family.id),
            eq(familyMember.userId, userId),
            isNull(familyMember.removedAt),
          ),
        );
      if (
        existing &&
        !(
          existing.role === "caregiver" && invite.invite.targetRole === "parent"
        )
      ) {
        sendError(
          response,
          404,
          "NOT_FOUND",
          "Kode tidak valid atau sudah kedaluwarsa",
        );
        return;
      }
      response.json({
        familyName: invite.family.name,
        targetRole: invite.invite.targetRole,
      });
    }),
  );

  router.post(
    "/invites/redeem",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const body = parseBody(request, response, RedeemInviteSchema);
      if (!body) return;
      const ipAddress = request.ip ?? request.socket.remoteAddress ?? "unknown";
      if (
        !(await enforceInviteRateLimit(
          database,
          `user:${userId}`,
          5,
          15 * 60 * 1000,
        )) ||
        !(await enforceInviteRateLimit(
          database,
          `ip:${ipAddress}`,
          20,
          60 * 60 * 1000,
        ))
      ) {
        sendError(response, 429, "RATE_LIMITED", "Too many invite attempts.");
        return;
      }

      const now = new Date().toISOString();
      try {
        const joined = await database.transaction(async (transaction) => {
          const [match] = await transaction
            .select({ invite: familyInvite, family })
            .from(familyInvite)
            .innerJoin(family, eq(familyInvite.familyId, family.id))
            .where(
              and(
                eq(familyInvite.codeHash, hashInviteCode(body.code)),
                isNull(familyInvite.usedAt),
                isNull(familyInvite.revokedAt),
                gt(familyInvite.expiresAt, now),
                isNull(family.deletedAt),
              ),
            );
          if (!match) return null;

          const currentMemberships = await transaction
            .select({ id: familyMember.id })
            .from(familyMember)
            .innerJoin(family, eq(familyMember.familyId, family.id))
            .where(
              and(
                eq(familyMember.userId, userId),
                isNull(familyMember.removedAt),
                isNull(family.deletedAt),
              ),
            );
          const [existing] = await transaction
            .select({ id: familyMember.id, role: familyMember.role })
            .from(familyMember)
            .where(
              and(
                eq(familyMember.familyId, match.family.id),
                eq(familyMember.userId, userId),
                isNull(familyMember.removedAt),
              ),
            );
          const members = await transaction
            .select({ id: familyMember.id })
            .from(familyMember)
            .where(
              and(
                eq(familyMember.familyId, match.family.id),
                isNull(familyMember.removedAt),
              ),
            );
          const isPromotion =
            existing?.role === "caregiver" &&
            match.invite.targetRole === "parent";
          if (
            (existing && !isPromotion) ||
            (!isPromotion &&
              (currentMemberships.length >= FAMILY_LIMIT ||
                members.length >= MEMBER_LIMIT)) ||
            (match.invite.targetRole === "parent" && !body.role) ||
            (match.invite.targetRole === "caregiver" && body.role)
          ) {
            return null;
          }

          const role =
            match.invite.targetRole === "caregiver"
              ? "caregiver"
              : body.role === "mom" || body.role === "dad"
                ? body.role
                : null;
          if (!role) return null;

          const [used] = await transaction
            .update(familyInvite)
            .set({ usedBy: userId, usedAt: now })
            .where(
              and(
                eq(familyInvite.id, match.invite.id),
                isNull(familyInvite.usedAt),
                isNull(familyInvite.revokedAt),
                gt(familyInvite.expiresAt, now),
              ),
            )
            .returning({ id: familyInvite.id });
          if (!used) return null;

          const rev = await bumpFamilyRev(transaction, match.family.id);
          if (isPromotion && existing) {
            await transaction
              .update(familyMember)
              .set({
                role,
                updatedAt: now,
                updatedBy: userId,
                version: sql`${familyMember.version} + 1`,
                rev,
              })
              .where(eq(familyMember.id, existing.id));
          } else {
            await transaction.insert(familyMember).values({
              id: createUuidV7(),
              familyId: match.family.id,
              userId,
              role,
              joinedAt: now,
              createdBy: userId,
              createdAt: now,
              updatedAt: now,
              updatedBy: userId,
              rev,
            });
          }
          await transaction
            .update(family)
            .set({ rev, updatedAt: now, updatedBy: userId })
            .where(eq(family.id, match.family.id));
          await transaction
            .update(userProfile)
            .set({
              lastActiveFamilyId: match.family.id,
              lastActiveChildId: null,
            })
            .where(eq(userProfile.userId, userId));
          return {
            familyId: match.family.id,
            familyName: match.family.name,
            role,
          };
        });
        if (!joined) {
          sendError(
            response,
            404,
            "NOT_FOUND",
            "Kode tidak valid atau sudah kedaluwarsa",
          );
          return;
        }
        response.status(201).json(joined);
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message.includes("UNIQUE constraint") ||
            error.message.includes("unique constraint"))
        ) {
          sendError(
            response,
            404,
            "NOT_FOUND",
            "Kode tidak valid atau sudah kedaluwarsa",
          );
          return;
        }
        throw error;
      }
    }),
  );
}
