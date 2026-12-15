import { UpdateMilestoneSchema, UuidSchema } from "@familycradle/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Router } from "express";
import { childMilestone, milestoneDefinition } from "../../db/schema.js";
import { correctedAgeMonths, familyDate } from "../../health/rules.js";
import { ensureExistingChildHealthRecords } from "../../health/schedule.js";
import {
  bumpFamilyRev as bumpRevision,
  parseBody,
  routeHandler as handler,
  routeParam,
  sendError,
  sessionUserId,
} from "../_shared.js";
import type { Database } from "../_shared.js";
import { addAudit, getAccess } from "./helpers.js";

export function registerMilestoneRoutes(router: Router, database: Database) {
  router.get(
    "/children/:cid/milestones",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const cid = routeParam(request, "cid");
      if (!UuidSchema.safeParse(cid).success) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const access = await getAccess(database, cid, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      await ensureExistingChildHealthRecords(
        database,
        cid,
        userId,
        new Date().toISOString(),
      );
      const rows = await database
        .select({ milestone: childMilestone, definition: milestoneDefinition })
        .from(childMilestone)
        .innerJoin(
          milestoneDefinition,
          eq(childMilestone.definitionId, milestoneDefinition.id),
        )
        .where(
          and(
            eq(childMilestone.familyId, access.profile.familyId),
            eq(childMilestone.childId, cid),
            isNull(childMilestone.deletedAt),
          ),
        )
        .orderBy(
          milestoneDefinition.ageMonths,
          milestoneDefinition.domain,
          milestoneDefinition.sortOrder,
        );
      const today = familyDate(new Date().toISOString(), access.familyTimezone);
      const age = correctedAgeMonths(access.profile, today);
      const checkpoints = [2, 4, 6, 9, 12, 15, 18, 24];
      const prior = checkpoints.filter((checkpoint) => checkpoint <= age);
      const currentCheckpoint = prior.at(-1) ?? checkpoints[0]!;
      const previousCheckpoint =
        prior.length > 1 ? prior[prior.length - 2]! : null;
      response.json({
        ageMonths: age,
        isPremature: (access.profile.gestationalAgeWeeks ?? 40) < 37,
        currentCheckpoint,
        previousCheckpoint,
        items: rows.map(({ milestone, definition }) => ({
          ...milestone,
          ageMonths: definition.ageMonths,
          domain: definition.domain,
          textId: definition.textId,
          textEn: definition.textEn,
          source: definition.source,
          sourceUrl: definition.sourceUrl,
        })),
        skillLossInfo:
          "Jika anak kehilangan kemampuan yang sebelumnya sudah dimiliki, bicarakan dengan dokter.",
        sourceReviewRequired: true,
      });
    }),
  );

  router.patch(
    "/children/:cid/milestones/:mid",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const cid = routeParam(request, "cid");
      const mid = routeParam(request, "mid");
      if (
        !UuidSchema.safeParse(cid).success ||
        !UuidSchema.safeParse(mid).success
      ) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid resource ID.");
        return;
      }
      const access = await getAccess(database, cid, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const body = parseBody(request, response, UpdateMilestoneSchema);
      if (!body) return;
      if (
        body.achievedOn &&
        (body.achievedOn < access.profile.dateOfBirth ||
          body.achievedOn >
            familyDate(new Date().toISOString(), access.familyTimezone))
      ) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Achievement date must be between birth and today.",
        );
        return;
      }
      const [existing] = await database
        .select()
        .from(childMilestone)
        .where(
          and(
            eq(childMilestone.id, mid),
            eq(childMilestone.familyId, access.profile.familyId),
            eq(childMilestone.childId, cid),
            isNull(childMilestone.deletedAt),
          ),
        )
        .limit(1);
      if (!existing) {
        sendError(response, 404, "NOT_FOUND", "Milestone not found.");
        return;
      }
      if (existing.version !== body.version) {
        sendError(response, 409, "CONFLICT", "Milestone record changed.", {
          current: existing,
        });
        return;
      }
      const now = new Date().toISOString();
      const { version, ...values } = body;
      const [updated] = await database.transaction(async (transaction) => {
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const [row] = await transaction
          .update(childMilestone)
          .set({
            ...values,
            achievedOn: body.achieved ? (body.achievedOn ?? null) : null,
            updatedBy: userId,
            updatedAt: now,
            version: sql`${childMilestone.version} + 1`,
            rev,
          })
          .where(
            and(
              eq(childMilestone.id, mid),
              eq(childMilestone.familyId, access.profile.familyId),
              eq(childMilestone.version, version),
              isNull(childMilestone.deletedAt),
            ),
          )
          .returning();
        if (!row) throw new Error("Milestone update lost a race.");
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "child_milestone",
          mid,
          "update",
          values,
          now,
        );
        return [row];
      });
      response.json(updated);
    }),
  );
}
