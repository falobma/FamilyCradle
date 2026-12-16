import {
  ChildProfileSchema,
  MAX_CHILD_PHOTO_BYTES,
  ReorderChildrenSchema,
  UpdateChildProfileSchema,
  UploadChildPhotoSchema,
} from "@familycradle/shared";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Router } from "express";
import { auditLog, child, childPhoto, family } from "../../db/schema.js";
import { ensureHealthDefinitions } from "../../health/definitions.js";
import { createChildHealthRecords } from "../../health/schedule.js";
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
  CHILD_LIMIT,
  getMembership,
  SOFT_DELETE_MS,
  validParam,
} from "./helpers.js";

export function registerChildrenRoutes(router: Router, database: Database) {
  router.post(
    "/families/:fid/children",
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
      const body = parseBody(request, response, ChildProfileSchema);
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
      const currentChildren = await database
        .select({ id: child.id })
        .from(child)
        .where(and(eq(child.familyId, familyId), isNull(child.deletedAt)));
      if (currentChildren.length >= CHILD_LIMIT) {
        sendError(response, 409, "CONFLICT", "Child limit reached.");
        return;
      }
      await ensureHealthDefinitions(database);
      const now = new Date().toISOString();
      const id = createUuidV7();
      const created = await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        const [row] = await transaction
          .insert(child)
          .values({
            ...body,
            id,
            familyId,
            createdBy: userId,
            createdAt: now,
            updatedAt: now,
            updatedBy: userId,
            rev,
          })
          .returning();
        if (!row) throw new Error("Child could not be created.");
        await createChildHealthRecords(transaction, row, userId, now, rev);
        return row;
      });
      response.status(201).json(created);
    }),
  );

  router.patch(
    "/children/:cid",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = routeParam(request, "cid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(childId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const body = parseBody(request, response, UpdateChildProfileSchema);
      if (!body) return;
      const [current] = await database
        .select()
        .from(child)
        .where(and(eq(child.id, childId), isNull(child.deletedAt)));
      if (!current) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const access = await getMembership(database, current.familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      if (body.version !== current.version) {
        sendError(response, 409, "CONFLICT", "Child has changed.", {
          current,
        });
        return;
      }
      const { version, ...changes } = body;
      const validatedProfile = ChildProfileSchema.safeParse({
        name: changes.name ?? current.name,
        nickname:
          changes.nickname !== undefined ? changes.nickname : current.nickname,
        sex: changes.sex ?? current.sex,
        dateOfBirth: changes.dateOfBirth ?? current.dateOfBirth,
        timeOfBirth:
          changes.timeOfBirth !== undefined
            ? changes.timeOfBirth
            : current.timeOfBirth,
        gestationalAgeWeeks:
          changes.gestationalAgeWeeks !== undefined
            ? changes.gestationalAgeWeeks
            : current.gestationalAgeWeeks,
        gestationalAgeDays:
          changes.gestationalAgeDays !== undefined
            ? changes.gestationalAgeDays
            : current.gestationalAgeDays,
        birthWeightG: changes.birthWeightG ?? current.birthWeightG,
        birthLengthMm:
          changes.birthLengthMm !== undefined
            ? changes.birthLengthMm
            : current.birthLengthMm,
        birthHeadCircMm:
          changes.birthHeadCircMm !== undefined
            ? changes.birthHeadCircMm
            : current.birthHeadCircMm,
        feedingMode: changes.feedingMode ?? current.feedingMode,
        milkTargetMode: changes.milkTargetMode ?? current.milkTargetMode,
        milkTargetManualMl:
          changes.milkTargetManualMl !== undefined
            ? changes.milkTargetManualMl
            : current.milkTargetManualMl,
        allergiesNote:
          changes.allergiesNote !== undefined
            ? changes.allergiesNote
            : current.allergiesNote,
        avatar: changes.avatar ?? current.avatar,
        color: changes.color ?? current.color,
        sortOrder: changes.sortOrder ?? current.sortOrder,
      });
      if (!validatedProfile.success) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Request validation failed.",
          {
            issues: validatedProfile.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
          },
        );
        return;
      }
      const now = new Date().toISOString();
      const updated = await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, current.familyId);
        const [row] = await transaction
          .update(child)
          .set({
            ...changes,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${child.version} + 1`,
            rev,
          })
          .where(
            and(
              eq(child.id, childId),
              eq(child.version, version),
              isNull(child.deletedAt),
            ),
          )
          .returning();
        return row;
      });
      if (!updated) {
        sendError(response, 409, "CONFLICT", "Child has changed.", {
          current,
        });
        return;
      }
      response.json(updated);
    }),
  );

  router.patch(
    "/families/:fid/children/order",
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
      const body = parseBody(request, response, ReorderChildrenSchema);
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
      const activeChildren = await database
        .select({ id: child.id })
        .from(child)
        .where(and(eq(child.familyId, familyId), isNull(child.deletedAt)));
      if (
        activeChildren.length !== body.childIds.length ||
        new Set(body.childIds).size !== body.childIds.length ||
        !activeChildren.every((item) => body.childIds.includes(item.id))
      ) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Child order is incomplete.",
        );
        return;
      }
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        for (const [sortOrder, id] of body.childIds.entries()) {
          await transaction
            .update(child)
            .set({
              sortOrder,
              updatedAt: now,
              updatedBy: userId,
              version: sql`${child.version} + 1`,
              rev,
            })
            .where(and(eq(child.id, id), eq(child.familyId, familyId)));
        }
      });
      response.status(204).end();
    }),
  );

  router.delete(
    "/children/:cid",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = routeParam(request, "cid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(childId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const [current] = await database
        .select()
        .from(child)
        .where(and(eq(child.id, childId), isNull(child.deletedAt)));
      if (!current) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const access = await getMembership(database, current.familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      const now = new Date();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, current.familyId);
        await transaction
          .update(child)
          .set({
            deletedAt: now.toISOString(),
            purgeAfter: new Date(now.valueOf() + SOFT_DELETE_MS).toISOString(),
            updatedAt: now.toISOString(),
            updatedBy: userId,
            version: sql`${child.version} + 1`,
            rev,
          })
          .where(eq(child.id, childId));
        await transaction
          .update(family)
          .set({
            defaultChildId: null,
            updatedAt: now.toISOString(),
            updatedBy: userId,
            version: sql`${family.version} + 1`,
            rev,
          })
          .where(
            and(
              eq(family.id, current.familyId),
              eq(family.defaultChildId, childId),
            ),
          );
      });
      response.status(204).end();
    }),
  );

  router.post(
    "/children/:cid/restore",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = routeParam(request, "cid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(childId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const [current] = await database
        .select()
        .from(child)
        .where(and(eq(child.id, childId), sql`${child.deletedAt} IS NOT NULL`));
      if (!current) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const access = await getMembership(database, current.familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      if (
        !current.purgeAfter ||
        current.purgeAfter <= new Date().toISOString()
      ) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const activeChildren = await database
        .select({ id: child.id })
        .from(child)
        .where(
          and(eq(child.familyId, current.familyId), isNull(child.deletedAt)),
        );
      if (activeChildren.length >= CHILD_LIMIT) {
        sendError(response, 409, "CONFLICT", "Child limit reached.");
        return;
      }
      const now = new Date().toISOString();
      const restored = await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, current.familyId);
        const [row] = await transaction
          .update(child)
          .set({
            deletedAt: null,
            purgeAfter: null,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${child.version} + 1`,
            rev,
          })
          .where(and(eq(child.id, childId), isNotNull(child.deletedAt)))
          .returning();
        return row;
      });
      if (!restored) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      response.json(restored);
    }),
  );

  router.delete(
    "/children/:cid/permanent",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = routeParam(request, "cid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(childId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const [current] = await database
        .select()
        .from(child)
        .where(and(eq(child.id, childId), isNotNull(child.deletedAt)));
      if (!current) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const access = await getMembership(database, current.familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, current.familyId);
        await transaction
          .update(family)
          .set({
            defaultChildId: null,
            updatedAt: now,
            updatedBy: userId,
            rev,
          })
          .where(
            and(
              eq(family.id, current.familyId),
              eq(family.defaultChildId, childId),
            ),
          );
        await transaction
          .delete(child)
          .where(and(eq(child.id, childId), isNotNull(child.deletedAt)));
        await transaction.insert(auditLog).values({
          id: createUuidV7(),
          familyId: current.familyId,
          actorUserId: userId,
          entityType: "child",
          entityId: childId,
          action: "delete",
          changes: JSON.stringify({ permanent: true }),
          at: now,
        });
      });
      response.status(204).end();
    }),
  );

  router.get(
    "/children/:cid/photo",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = routeParam(request, "cid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(childId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const [current] = await database
        .select({ id: child.id, familyId: child.familyId })
        .from(child)
        .where(and(eq(child.id, childId), isNull(child.deletedAt)));
      if (!current) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const access = await getMembership(database, current.familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const [photo] = await database
        .select({ data: childPhoto.data, updatedAt: childPhoto.updatedAt })
        .from(childPhoto)
        .where(eq(childPhoto.childId, childId));
      if (!photo) {
        sendError(response, 404, "NOT_FOUND", "Child photo not found.");
        return;
      }
      response.json({ photoBase64: photo.data, updatedAt: photo.updatedAt });
    }),
  );

  router.put(
    "/children/:cid/photo",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = routeParam(request, "cid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(childId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const body = parseBody(request, response, UploadChildPhotoSchema);
      if (!body) return;
      const bytes = Buffer.from(body.photoBase64, "base64");
      const isJpeg =
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff;
      const isWebp =
        bytes.length >= 12 &&
        bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
        bytes.subarray(8, 12).toString("ascii") === "WEBP";
      if (bytes.length > MAX_CHILD_PHOTO_BYTES) {
        sendError(
          response,
          413,
          "TOO_LARGE",
          "Child photo exceeds size limit.",
        );
        return;
      }
      if (!isJpeg && !isWebp) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Child photo must be a JPEG or WebP image.",
        );
        return;
      }
      const [current] = await database
        .select()
        .from(child)
        .where(and(eq(child.id, childId), isNull(child.deletedAt)));
      if (!current) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const access = await getMembership(database, current.familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, current.familyId);
        await transaction
          .insert(childPhoto)
          .values({ childId, data: body.photoBase64, updatedAt: now })
          .onConflictDoUpdate({
            target: childPhoto.childId,
            set: { data: body.photoBase64, updatedAt: now },
          });
        await transaction
          .update(child)
          .set({
            avatar: "photo",
            updatedAt: now,
            updatedBy: userId,
            version: current.version + 1,
            rev,
          })
          .where(eq(child.id, childId));
      });
      response.json({ hasPhoto: true, updatedAt: now });
    }),
  );

  router.delete(
    "/children/:cid/photo",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = routeParam(request, "cid");
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      if (!validParam(childId)) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const [current] = await database
        .select()
        .from(child)
        .where(and(eq(child.id, childId), isNull(child.deletedAt)));
      if (!current) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const access = await getMembership(database, current.familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, current.familyId);
        await transaction
          .delete(childPhoto)
          .where(eq(childPhoto.childId, childId));
        if (current.avatar === "photo") {
          await transaction
            .update(child)
            .set({
              avatar: "initials",
              updatedAt: now,
              updatedBy: userId,
              version: current.version + 1,
              rev,
            })
            .where(eq(child.id, childId));
        }
      });
      response.status(204).end();
    }),
  );
}
