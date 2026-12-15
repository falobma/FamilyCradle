import {
  CreateGrowthMeasurementSchema,
  CreateGrowthTargetSchema,
  MAX_GROWTH_PHOTO_BYTES,
  UpdateGrowthMeasurementSchema,
  UuidSchema,
} from "@familycradle/shared";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Router } from "express";
import {
  growthMeasurement,
  growthPhoto,
  growthTarget,
  userProfile,
} from "../../db/schema.js";
import { familyDate } from "../../health/rules.js";
import {
  bumpFamilyRev as bumpRevision,
  parseBody,
  routeHandler as handler,
  routeParam,
  sendError,
  sessionUserId,
} from "../_shared.js";
import type { Database } from "../_shared.js";
import {
  addAudit,
  checkGrowthConfirmation,
  DeleteVersionSchema,
  getAccess,
  toGrowthRow,
} from "./helpers.js";

export function registerGrowthRoutes(router: Router, database: Database) {
  router.get(
    "/children/:cid/growth",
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
      const measurements = await database
        .select()
        .from(growthMeasurement)
        .where(
          and(
            eq(growthMeasurement.familyId, access.profile.familyId),
            eq(growthMeasurement.childId, cid),
            isNull(growthMeasurement.deletedAt),
          ),
        )
        .orderBy(growthMeasurement.measuredAt);
      const targets = await database
        .select()
        .from(growthTarget)
        .where(
          and(
            eq(growthTarget.familyId, access.profile.familyId),
            eq(growthTarget.childId, cid),
            isNull(growthTarget.deletedAt),
          ),
        )
        .orderBy(growthTarget.targetDate);
      const userIds = [
        ...new Set(
          measurements.flatMap((row) => [row.createdBy, row.updatedBy]),
        ),
      ];
      const profiles = userIds.length
        ? await database
            .select({
              userId: userProfile.userId,
              displayName: userProfile.displayName,
            })
            .from(userProfile)
            .where(inArray(userProfile.userId, userIds))
        : [];
      const names = new Map(
        profiles.map((profile) => [profile.userId, profile.displayName]),
      );
      const items = measurements.map((row, index) => {
        let previous = measurements
          .slice(0, index)
          .reverse()
          .find((candidate) => candidate.weightG !== null);
        if (!previous && row.weightG !== null && access.profile.birthWeightG) {
          previous = {
            measuredAt: access.profile.dateOfBirth,
            weightG: access.profile.birthWeightG,
          } as (typeof measurements)[number];
        }
        return toGrowthRow(
          row,
          names,
          previous
            ? {
                measuredAt: previous.measuredAt,
                weightG: previous.weightG,
              }
            : null,
        );
      });
      response.json({
        birthPoint: {
          measuredAt: access.profile.dateOfBirth,
          weightG: access.profile.birthWeightG,
          lengthMm: access.profile.birthLengthMm,
          headCircMm: access.profile.birthHeadCircMm,
        },
        items,
        targets,
      });
    }),
  );

  router.post(
    "/children/:cid/growth-targets",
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
      const body = parseBody(request, response, CreateGrowthTargetSchema);
      if (!body) return;
      if (body.targetDate < access.profile.dateOfBirth) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Target date must be on or after the child's birth date.",
        );
        return;
      }
      const now = new Date().toISOString();
      const created = await database.transaction(async (transaction) => {
        const [inserted] = await transaction
          .insert(growthTarget)
          .values({
            ...body,
            familyId: access.profile.familyId,
            childId: cid,
            createdBy: userId,
            updatedBy: userId,
            createdAt: now,
            updatedAt: now,
            rev: 0,
          })
          .onConflictDoNothing()
          .returning();
        if (!inserted) return null;
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const [row] = await transaction
          .update(growthTarget)
          .set({ rev })
          .where(eq(growthTarget.id, inserted.id))
          .returning();
        if (!row) throw new Error("Growth target was not created.");
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "growth_target",
          row.id,
          "create",
          body,
          now,
        );
        return row;
      });
      if (!created) {
        sendError(
          response,
          409,
          "CONFLICT",
          "A target already exists for this date. Remove it before adding a replacement.",
        );
        return;
      }
      response.status(201).json(created);
    }),
  );

  router.delete(
    "/children/:cid/growth-targets/:tid",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const cid = routeParam(request, "cid");
      const tid = routeParam(request, "tid");
      if (
        !UuidSchema.safeParse(cid).success ||
        !UuidSchema.safeParse(tid).success
      ) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid resource ID.");
        return;
      }
      const access = await getAccess(database, cid, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const body = parseBody(request, response, DeleteVersionSchema);
      if (!body) return;
      const now = new Date().toISOString();
      const removed = await database.transaction(async (transaction) => {
        const [row] = await transaction
          .update(growthTarget)
          .set({
            deletedAt: now,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${growthTarget.version} + 1`,
          })
          .where(
            and(
              eq(growthTarget.id, tid),
              eq(growthTarget.familyId, access.profile.familyId),
              eq(growthTarget.childId, cid),
              eq(growthTarget.version, body.version),
              isNull(growthTarget.deletedAt),
            ),
          )
          .returning();
        if (!row) return false;
        const rev = await bumpRevision(transaction, access.profile.familyId);
        await transaction
          .update(growthTarget)
          .set({ rev })
          .where(eq(growthTarget.id, tid));
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "growth_target",
          tid,
          "delete",
          { deletedAt: now },
          now,
        );
        return true;
      });
      if (!removed) {
        sendError(
          response,
          409,
          "CONFLICT",
          "Target not found or changed. Refresh and try again.",
        );
        return;
      }
      response.status(204).end();
    }),
  );

  router.post(
    "/children/:cid/growth",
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
      const body = parseBody(request, response, CreateGrowthMeasurementSchema);
      if (!body) return;
      if (
        body.measuredAt >
          familyDate(new Date().toISOString(), access.familyTimezone) ||
        body.measuredAt < access.profile.dateOfBirth
      ) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Measurement date must be on or after the child's birth date and not in the future.",
        );
        return;
      }
      const confirmation = await checkGrowthConfirmation(
        database,
        access.profile.familyId,
        cid,
        body.measuredAt,
        body.weightG,
      );
      if (confirmation.required && !body.confirmLargeChange) {
        sendError(
          response,
          409,
          "CONFIRM_REQUIRED",
          "Confirm the weight change before saving.",
          confirmation,
        );
        return;
      }
      const { photo, ...values } = body;
      delete values.confirmLargeChange;
      if (photo !== undefined) {
        const bytes = Buffer.from(photo, "base64");
        if (
          bytes.length < 4 ||
          bytes.length > MAX_GROWTH_PHOTO_BYTES ||
          bytes.toString("base64") !== photo ||
          bytes[0] !== 0xff ||
          bytes[1] !== 0xd8 ||
          bytes[2] !== 0xff ||
          bytes.at(-2) !== 0xff ||
          bytes.at(-1) !== 0xd9
        ) {
          sendError(response, 400, "VALIDATION_ERROR", "Invalid JPEG photo.");
          return;
        }
      }
      const now = new Date().toISOString();
      const [created] = await database.transaction(async (transaction) => {
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const [row] = await transaction
          .insert(growthMeasurement)
          .values({
            ...values,
            id: body.id,
            familyId: access.profile.familyId,
            childId: cid,
            createdBy: userId,
            updatedBy: userId,
            createdAt: now,
            updatedAt: now,
            rev,
            hasPhoto: photo !== undefined,
          })
          .returning();
        if (!row) throw new Error("Growth measurement was not created.");
        if (photo !== undefined) {
          await transaction.insert(growthPhoto).values({
            measurementId: row.id,
            data: photo,
          });
        }
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "growth_measurement",
          row.id,
          "create",
          values,
          now,
        );
        return [row];
      });
      response.status(201).json(created);
    }),
  );

  router.get(
    "/children/:cid/growth/:mid/photo",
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
      const [photo] = await database
        .select({ data: growthPhoto.data })
        .from(growthPhoto)
        .innerJoin(
          growthMeasurement,
          eq(growthPhoto.measurementId, growthMeasurement.id),
        )
        .where(
          and(
            eq(growthMeasurement.id, mid),
            eq(growthMeasurement.childId, cid),
            eq(growthMeasurement.familyId, access.profile.familyId),
            isNull(growthMeasurement.deletedAt),
          ),
        )
        .limit(1);
      if (!photo) {
        sendError(response, 404, "NOT_FOUND", "Photo not found.");
        return;
      }
      response.set("Cache-Control", "private, no-store");
      response.type("image/jpeg").send(Buffer.from(photo.data, "base64"));
    }),
  );

  router.patch(
    "/children/:cid/growth/:mid",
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
      const body = parseBody(request, response, UpdateGrowthMeasurementSchema);
      if (!body) return;
      if (
        body.measuredAt >
          familyDate(new Date().toISOString(), access.familyTimezone) ||
        body.measuredAt < access.profile.dateOfBirth
      ) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Measurement date must be on or after the child's birth date and not in the future.",
        );
        return;
      }
      const [existing] = await database
        .select()
        .from(growthMeasurement)
        .where(
          and(
            eq(growthMeasurement.id, mid),
            eq(growthMeasurement.familyId, access.profile.familyId),
            eq(growthMeasurement.childId, cid),
            isNull(growthMeasurement.deletedAt),
          ),
        )
        .limit(1);
      if (!existing) {
        sendError(response, 404, "NOT_FOUND", "Growth measurement not found.");
        return;
      }
      if (existing.version !== body.version) {
        sendError(response, 409, "CONFLICT", "Growth measurement changed.", {
          current: existing,
        });
        return;
      }
      const confirmation = await checkGrowthConfirmation(
        database,
        access.profile.familyId,
        cid,
        body.measuredAt,
        body.weightG,
        mid,
      );
      if (confirmation.required && !body.confirmLargeChange) {
        sendError(
          response,
          409,
          "CONFIRM_REQUIRED",
          "Confirm the weight change before saving.",
          confirmation,
        );
        return;
      }
      const now = new Date().toISOString();
      const { version, ...values } = body;
      delete values.confirmLargeChange;
      const [updated] = await database.transaction(async (transaction) => {
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const [row] = await transaction
          .update(growthMeasurement)
          .set({
            ...values,
            updatedBy: userId,
            updatedAt: now,
            version: sql`${growthMeasurement.version} + 1`,
            rev,
          })
          .where(
            and(
              eq(growthMeasurement.id, mid),
              eq(growthMeasurement.familyId, access.profile.familyId),
              eq(growthMeasurement.childId, cid),
              eq(growthMeasurement.version, version),
              isNull(growthMeasurement.deletedAt),
            ),
          )
          .returning();
        if (!row) throw new Error("Growth measurement update lost a race.");
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "growth_measurement",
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

  router.delete(
    "/children/:cid/growth/:mid",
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
      const body = parseBody(request, response, DeleteVersionSchema);
      if (!body) return;
      const [existing] = await database
        .select()
        .from(growthMeasurement)
        .where(
          and(
            eq(growthMeasurement.id, mid),
            eq(growthMeasurement.familyId, access.profile.familyId),
            eq(growthMeasurement.childId, cid),
            isNull(growthMeasurement.deletedAt),
          ),
        )
        .limit(1);
      if (!existing) {
        sendError(response, 404, "NOT_FOUND", "Growth measurement not found.");
        return;
      }
      if (existing.version !== body.version) {
        sendError(response, 409, "CONFLICT", "Growth measurement changed.", {
          current: existing,
        });
        return;
      }
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const [removed] = await transaction
          .update(growthMeasurement)
          .set({
            deletedAt: now,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${growthMeasurement.version} + 1`,
            rev,
            hasPhoto: false,
          })
          .where(
            and(
              eq(growthMeasurement.id, mid),
              eq(growthMeasurement.familyId, access.profile.familyId),
              eq(growthMeasurement.version, body.version),
              isNull(growthMeasurement.deletedAt),
            ),
          )
          .returning();
        if (!removed) throw new Error("Growth measurement delete lost a race.");
        await transaction
          .delete(growthPhoto)
          .where(eq(growthPhoto.measurementId, mid));
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "growth_measurement",
          mid,
          "delete",
          { deletedAt: now },
          now,
        );
      });
      response.status(204).end();
    }),
  );
}
