import {
  CreateLogEntrySchema,
  LogEntryDetailsSchemas,
  LogEntryTypeSchema,
  UpdateLogEntrySchema,
  UuidSchema,
} from "@familycradle/shared";
import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  sql,
} from "drizzle-orm";
import type { Router } from "express";
import { z } from "zod";
import {
  auditLog,
  child,
  logEntry,
  mpasiFood,
  userProfile,
} from "../../db/schema.js";
import { familyDate } from "../../health/rules.js";
import { createUuidV5, createUuidV7 } from "../../ids.js";
import {
  bumpFamilyRev as bump,
  routeHandler as handler,
  routeParam as param,
  sendError as err,
  sessionUserId as uid,
} from "../_shared.js";
import type { Database as Db } from "../_shared.js";
import { HttpError, membership, resolveMpasiFoods } from "./helpers.js";

export function registerEntryRoutes(router: Router, db: Db) {
  router.post(
    "/families/:fid/logs/quick-undo",
    handler(async (req, res) => {
      const userId = uid(res);
      const fid = param(req, "fid");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const member = UuidSchema.safeParse(fid).success
        ? await membership(db, fid, userId)
        : null;
      if (!member) return void err(res, 404, "NOT_FOUND", "Family not found.");
      const body = z
        .strictObject({
          ids: z
            .array(UuidSchema)
            .min(1)
            .max(10)
            .refine((ids) => new Set(ids).size === ids.length),
        })
        .safeParse(req.body);
      if (!body.success)
        return void err(res, 400, "VALIDATION_ERROR", "Invalid quick entries.");
      const now = new Date().toISOString();
      try {
        await db.transaction(async (tx) => {
          const rev = await bump(tx, fid);
          const rows = await tx
            .update(logEntry)
            .set({
              deletedAt: now,
              updatedAt: now,
              updatedBy: userId,
              version: sql`${logEntry.version} + 1`,
              rev,
            })
            .where(
              and(
                eq(logEntry.familyId, fid),
                eq(logEntry.createdBy, userId),
                eq(logEntry.source, "quick"),
                eq(logEntry.version, 1),
                isNull(logEntry.deletedAt),
                inArray(logEntry.id, body.data.ids),
              ),
            )
            .returning({ id: logEntry.id });
          if (rows.length !== body.data.ids.length)
            throw new HttpError(
              409,
              "CONFLICT",
              "Quick entries changed. Refresh and try again.",
            );
          for (const row of rows)
            await tx.insert(auditLog).values({
              id: createUuidV7(),
              familyId: fid,
              actorUserId: userId,
              entityType: "log_entry",
              entityId: row.id,
              action: "delete",
              changes: JSON.stringify({ deletedAt: now }),
              at: now,
            });
        });
      } catch (error) {
        if (error instanceof HttpError)
          return void err(res, error.status, error.code, error.message);
        throw error;
      }
      res.status(204).end();
    }),
  );

  router.get(
    "/families/:fid/logs",
    handler(async (req, res) => {
      const userId = uid(res);
      const fid = param(req, "fid");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const member = UuidSchema.safeParse(fid).success
        ? await membership(db, fid, userId)
        : null;
      if (!member) return void err(res, 404, "NOT_FOUND", "Family not found.");
      const rawLimit =
        typeof req.query.limit === "string" ? Number(req.query.limit) : 300;
      const limit = Number.isInteger(rawLimit)
        ? Math.min(500, Math.max(1, rawLimit))
        : 300;
      const before =
        typeof req.query.before === "string" &&
        !Number.isNaN(Date.parse(req.query.before))
          ? req.query.before
          : null;
      const from =
        typeof req.query.from === "string" &&
        !Number.isNaN(Date.parse(req.query.from))
          ? req.query.from
          : null;
      const to =
        typeof req.query.to === "string" &&
        !Number.isNaN(Date.parse(req.query.to))
          ? req.query.to
          : null;
      const childIdFilter =
        typeof req.query.childId === "string" &&
        UuidSchema.safeParse(req.query.childId).success
          ? req.query.childId
          : null;
      const typesFilter =
        typeof req.query.types === "string"
          ? req.query.types
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
              .flatMap((item) => {
                const parsed = LogEntryTypeSchema.safeParse(item);
                return parsed.success ? [parsed.data] : [];
              })
          : [];

      const conditions = [
        eq(logEntry.familyId, fid),
        isNull(logEntry.deletedAt),
      ];
      if (childIdFilter) conditions.push(eq(logEntry.childId, childIdFilter));
      if (typesFilter.length > 0)
        conditions.push(inArray(logEntry.type, typesFilter));
      if (before) conditions.push(lt(logEntry.startedAt, before));
      if (from) conditions.push(gte(logEntry.startedAt, from));
      if (to) conditions.push(lte(logEntry.startedAt, to));

      const fetched = await db
        .select()
        .from(logEntry)
        .where(and(...conditions))
        .orderBy(desc(logEntry.startedAt))
        .limit(limit + 1);
      const hasMore = fetched.length > limit;
      const rows = hasMore ? fetched.slice(0, limit) : fetched;
      const nextBefore = hasMore
        ? (rows[rows.length - 1]?.startedAt ?? null)
        : null;
      const authors = rows.length
        ? await db
            .select({
              userId: userProfile.userId,
              displayName: userProfile.displayName,
            })
            .from(userProfile)
            .where(
              inArray(userProfile.userId, [
                ...new Set([
                  ...rows.map((row) => row.createdBy),
                  ...rows.map((row) => row.updatedBy),
                ]),
              ]),
            )
        : [];
      const authorNames = new Map(
        authors.map((author) => [author.userId, author.displayName]),
      );
      res.json({
        items: rows.map((row) => ({
          ...row,
          createdByDisplayName:
            authorNames.get(row.createdBy) ?? "Former member",
          updatedByDisplayName:
            authorNames.get(row.updatedBy) ?? "Former member",
          details: JSON.parse(row.details),
        })),
        hasMore,
        nextBefore,
      });
    }),
  );

  router.get(
    "/families/:fid/logs/deleted",
    handler(async (req, res) => {
      const userId = uid(res);
      const fid = param(req, "fid");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const member = UuidSchema.safeParse(fid).success
        ? await membership(db, fid, userId)
        : null;
      if (!member) return void err(res, 404, "NOT_FOUND", "Family not found.");
      const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60_000).toISOString();
      const rows = await db
        .select()
        .from(logEntry)
        .where(
          and(
            eq(logEntry.familyId, fid),
            isNotNull(logEntry.deletedAt),
            gt(logEntry.deletedAt, cutoff),
          ),
        )
        .orderBy(desc(logEntry.deletedAt));
      res.json({
        items: rows.map((row) => ({
          ...row,
          details: JSON.parse(row.details),
        })),
      });
    }),
  );

  router.post(
    "/families/:fid/logs",
    handler(async (req, res) => {
      const userId = uid(res);
      const fid = param(req, "fid");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const member = UuidSchema.safeParse(fid).success
        ? await membership(db, fid, userId)
        : null;
      if (!member) return void err(res, 404, "NOT_FOUND", "Family not found.");
      const parsed = CreateLogEntrySchema.safeParse(req.body);
      if (!parsed.success)
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Request validation failed.",
        );
      const input = parsed.data;
      const now = new Date();
      const running =
        !("endedAt" in input && input.endedAt) &&
        ["sleep", "breastfeed", "pumping"].includes(input.type);
      const startedAt = running ? now.toISOString() : input.startedAt;
      const started = new Date(startedAt);
      if (started.valueOf() > now.valueOf() + 5 * 60_000)
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Entry time cannot be more than five minutes in the future.",
        );
      const end = "endedAt" in input ? input.endedAt : undefined;
      if (end && new Date(end).valueOf() < started.valueOf())
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "End time must follow start time.",
        );
      const requestedChildIds: Array<string | null> =
        input.type === "pumping"
          ? [null]
          : "childIds" in input && input.childIds
            ? [...new Set(input.childIds)]
            : [input.childId];
      if (requestedChildIds.length > 1 && !("batchId" in input))
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Multi-child entries require a batch ID.",
        );
      const targets: Array<{ id: string | null; dateOfBirth: string | null }> =
        [];
      for (const childId of requestedChildIds) {
        if (childId === null) {
          targets.push({ id: null, dateOfBirth: null });
          continue;
        }
        const target = await db
          .select({ id: child.id, dateOfBirth: child.dateOfBirth })
          .from(child)
          .where(
            and(
              eq(child.id, childId),
              eq(child.familyId, fid),
              isNull(child.deletedAt),
            ),
          )
          .get();
        if (!target) return void err(res, 404, "NOT_FOUND", "Child not found.");
        if (familyDate(startedAt, member.timezone) < target.dateOfBirth)
          return void err(
            res,
            400,
            "VALIDATION_ERROR",
            "Entry cannot predate the child.",
          );
        targets.push(target);
      }
      if (input.type === "sleep") {
        for (const target of targets) {
          if (!target.id) continue;
          const overlap = await db
            .select({ id: logEntry.id })
            .from(logEntry)
            .where(
              and(
                eq(logEntry.childId, target.id),
                eq(logEntry.type, "sleep"),
                isNull(logEntry.deletedAt),
                lt(logEntry.startedAt, end ?? "9999-12-31T23:59:59.999Z"),
                sql`(${logEntry.status} IN ('running','paused') OR (${logEntry.endedAt} IS NOT NULL AND ${logEntry.endedAt} > ${startedAt}))`,
              ),
            )
            .get();
          if (overlap)
            return void err(
              res,
              409,
              "CONFLICT",
              "Sleep entry overlaps another sleep session.",
            );
        }
      }
      const nowIso = now.toISOString();
      const batchId = "batchId" in input ? (input.batchId ?? null) : null;
      const baseId = input.id;
      const entryIds = targets.map((target, index) =>
        index === 0 || !target.id ? baseId : createUuidV5(baseId, target.id),
      );
      try {
        const result = await db.transaction(async (tx) => {
          const rev = await bump(tx, fid);
          const created: Array<Record<string, unknown>> = [];
          let allergyWatch = false;
          const commonAllergenNames = new Set<string>();
          let diaperDoctorNote = false;
          for (const [index, target] of targets.entries()) {
            const entryId = entryIds[index]!;
            let entryDetails: Record<string, unknown> = input.details;
            if (input.type === "mpasi" && target.id) {
              const foods = await resolveMpasiFoods(
                tx,
                fid,
                target.id,
                input.details.foodIds,
                input.details.foodNames,
                userId,
                nowIso,
                rev,
              );
              if (foods.length === 0)
                throw new HttpError(
                  400,
                  "VALIDATION_ERROR",
                  "Food selection is invalid.",
                );
              const foodIntroducedIds = foods
                .filter((food) => !food.firstIntroducedAt)
                .map((food) => food.id);
              for (const food of foods)
                if (food.isCommonAllergen) commonAllergenNames.add(food.name);
              const cutoff = now.valueOf() - 3 * 24 * 60 * 60_000;
              const recentFoods = await tx
                .select({
                  id: mpasiFood.id,
                  firstIntroducedAt: mpasiFood.firstIntroducedAt,
                })
                .from(mpasiFood)
                .where(eq(mpasiFood.childId, target.id));
              if (
                foodIntroducedIds.length > 0 &&
                recentFoods.some(
                  (food) =>
                    food.firstIntroducedAt &&
                    new Date(food.firstIntroducedAt).valueOf() >= cutoff &&
                    !foods.some((selected) => selected.id === food.id),
                )
              )
                allergyWatch = true;
              if (foodIntroducedIds.length) {
                await tx
                  .update(mpasiFood)
                  .set({
                    firstIntroducedAt: startedAt,
                    updatedAt: nowIso,
                    updatedBy: userId,
                    version: sql`${mpasiFood.version} + 1`,
                    rev,
                  })
                  .where(
                    and(
                      inArray(mpasiFood.id, foodIntroducedIds),
                      isNull(mpasiFood.firstIntroducedAt),
                    ),
                  );
              }
              if (
                input.details.reaction &&
                input.details.reaction.kind !== "none"
              ) {
                const reactionFoodIds =
                  input.details.reaction.foodIds ??
                  foods.map((food) => food.id);
                await tx
                  .update(mpasiFood)
                  .set({
                    reactionStatus: "suspected",
                    updatedAt: nowIso,
                    updatedBy: userId,
                    version: sql`${mpasiFood.version} + 1`,
                    rev,
                  })
                  .where(
                    and(
                      eq(mpasiFood.childId, target.id),
                      inArray(mpasiFood.id, reactionFoodIds),
                    ),
                  );
              }
              entryDetails = {
                ...input.details,
                foodIds: foods.map((food) => food.id),
                newFoodIds: foodIntroducedIds,
              };
            }
            if (input.type === "diaper" && target.dateOfBirth) {
              const ageDays = Math.floor(
                (started.valueOf() -
                  new Date(`${target.dateOfBirth}T00:00:00.000Z`).valueOf()) /
                  86400000,
              );
              if (
                ["merah", "pucat_putih"].includes(input.details.color ?? "") ||
                (input.details.color === "hitam" && ageDays > 4)
              )
                diaperDoctorNote = true;
            }
            const durationSec =
              input.type === "breastfeed" &&
              (("leftSec" in input.details &&
                input.details.leftSec !== undefined) ||
                ("rightSec" in input.details &&
                  input.details.rightSec !== undefined))
                ? (input.details.leftSec ?? 0) + (input.details.rightSec ?? 0)
                : end
                  ? Math.floor(
                      (new Date(end).valueOf() - started.valueOf()) / 1000,
                    )
                  : null;
            if (running && input.type === "breastfeed") {
              entryDetails = {
                ...input.details,
                lastSide: input.details.lastSide ?? "left",
                segments: [
                  { side: input.details.lastSide ?? "left", startedAt },
                ],
              };
            }
            const row = {
              id: entryId,
              familyId: fid,
              childId: target.id,
              type: input.type,
              status: running ? ("running" as const) : ("completed" as const),
              startedAt: startedAt,
              endedAt: end ?? null,
              amountMl: "amountMl" in input ? input.amountMl : null,
              durationSec,
              details: JSON.stringify(entryDetails),
              note: input.note ?? null,
              batchId,
              source: running ? ("timer" as const) : (input.source ?? "manual"),
              createdBy: userId,
              updatedBy: userId,
              version: 1,
              rev,
              createdAt: nowIso,
              updatedAt: nowIso,
            };
            await tx.insert(logEntry).values(row);
            await tx.insert(auditLog).values({
              id: createUuidV7(),
              familyId: fid,
              actorUserId: userId,
              entityType: "log_entry",
              entityId: entryId,
              action: "create",
              changes: JSON.stringify({
                type: input.type,
                startedAt,
                status: row.status,
              }),
              at: nowIso,
            });
            created.push({ ...row, details: entryDetails });
          }
          return {
            items: created,
            allergyWatch,
            commonAllergenNames: [...commonAllergenNames],
            diaperDoctorNote,
          };
        });
        const first = result.items[0]!;
        res.status(201).json({ ...first, ...result });
      } catch (e) {
        if (e instanceof HttpError)
          return void err(res, e.status, e.code, e.message);
        const parts = [String(e)];
        let currentCause: unknown = e instanceof Error ? e.cause : undefined;
        for (let depth = 0; depth < 3 && currentCause; depth += 1) {
          parts.push(String(currentCause));
          currentCause =
            currentCause instanceof Error ? currentCause.cause : undefined;
        }
        const errorMessage = parts.join(" ");
        if (errorMessage.includes("UNIQUE")) {
          const isTimerConflict =
            running ||
            errorMessage.includes("log_entry_one_running_child_timer") ||
            errorMessage.includes("log_entry_one_running_pump_per_user");
          return void err(
            res,
            409,
            "CONFLICT",
            isTimerConflict
              ? "A timer of this type is already running."
              : "A log entry with this ID already exists.",
          );
        }
        throw e;
      }
    }),
  );

  router.patch(
    "/logs/:id",
    handler(async (req, res) => {
      const userId = uid(res);
      const id = param(req, "id");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      if (!UuidSchema.safeParse(id).success)
        return void err(res, 400, "VALIDATION_ERROR", "Invalid entry ID.");
      const body = UpdateLogEntrySchema.safeParse(req.body);
      if (!body.success)
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Request validation failed.",
        );
      const current = await db
        .select()
        .from(logEntry)
        .where(and(eq(logEntry.id, id), isNull(logEntry.deletedAt)))
        .get();
      const member = current
        ? await membership(db, current.familyId, userId)
        : null;
      if (!current || !member)
        return void err(res, 404, "NOT_FOUND", "Entry not found.");
      if (current.version !== body.data.version)
        return void err(
          res,
          409,
          "CONFLICT",
          "Entry changed. Refresh and try again.",
        );
      if (
        body.data.details &&
        !LogEntryDetailsSchemas[current.type].safeParse(body.data.details)
          .success
      )
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Entry details are invalid.",
        );
      const nextStart = body.data.startedAt ?? current.startedAt;
      const nextEnd =
        body.data.endedAt === undefined ? current.endedAt : body.data.endedAt;
      if (
        new Date(nextStart).valueOf() > Date.now() + 5 * 60_000 ||
        (nextEnd && new Date(nextEnd).valueOf() < new Date(nextStart).valueOf())
      )
        return void err(res, 400, "VALIDATION_ERROR", "Entry time is invalid.");
      if (current.childId) {
        const ownedChild = await db
          .select({ dateOfBirth: child.dateOfBirth })
          .from(child)
          .where(
            and(
              eq(child.id, current.childId),
              eq(child.familyId, current.familyId),
            ),
          )
          .get();
        if (
          !ownedChild ||
          familyDate(nextStart, member.timezone) < ownedChild.dateOfBirth
        )
          return void err(
            res,
            400,
            "VALIDATION_ERROR",
            "Entry cannot predate the child.",
          );
      }
      if (current.type === "sleep" && current.childId) {
        const overlap = await db
          .select({ id: logEntry.id })
          .from(logEntry)
          .where(
            and(
              eq(logEntry.childId, current.childId),
              eq(logEntry.type, "sleep"),
              isNull(logEntry.deletedAt),
              sql`${logEntry.id} <> ${id}`,
              lt(logEntry.startedAt, nextEnd ?? "9999-12-31T23:59:59.999Z"),
              sql`(${logEntry.status} IN ('running','paused') OR (${logEntry.endedAt} IS NOT NULL AND ${logEntry.endedAt} > ${nextStart}))`,
            ),
          )
          .get();
        if (overlap)
          return void err(
            res,
            409,
            "CONFLICT",
            "Sleep entry overlaps another sleep session.",
          );
      }
      const now = new Date().toISOString();
      try {
        const result = await db.transaction(async (tx) => {
          const rev = await bump(tx, current.familyId);
          const changes = body.data;
          const nextDetails = (changes.details ??
            JSON.parse(current.details)) as Record<string, unknown>;
          let nextDurationSec = current.durationSec;
          if (
            changes.startedAt !== undefined ||
            changes.endedAt !== undefined ||
            changes.details !== undefined
          ) {
            if (
              current.type === "breastfeed" &&
              !Array.isArray(nextDetails.segments) &&
              (typeof nextDetails.leftSec === "number" ||
                typeof nextDetails.rightSec === "number")
            ) {
              nextDurationSec =
                (typeof nextDetails.leftSec === "number"
                  ? nextDetails.leftSec
                  : 0) +
                (typeof nextDetails.rightSec === "number"
                  ? nextDetails.rightSec
                  : 0);
            } else if (nextEnd && current.status === "completed") {
              const wall = Math.max(
                0,
                Math.floor(
                  (new Date(nextEnd).valueOf() -
                    new Date(nextStart).valueOf()) /
                    1000,
                ),
              );
              const pauses = Array.isArray(nextDetails.pauses)
                ? (nextDetails.pauses as Array<{
                    startedAt: string;
                    endedAt?: string;
                  }>)
                : [];
              const pausedSec = pauses.reduce((sum, pause) => {
                if (!pause.endedAt) return sum;
                return (
                  sum +
                  Math.max(
                    0,
                    Math.floor(
                      (new Date(pause.endedAt).valueOf() -
                        new Date(pause.startedAt).valueOf()) /
                        1000,
                    ),
                  )
                );
              }, 0);
              nextDurationSec = Math.max(0, wall - pausedSec);
            }
          }
          const [updated] = await tx
            .update(logEntry)
            .set({
              ...(changes.startedAt !== undefined
                ? { startedAt: changes.startedAt }
                : {}),
              ...(changes.endedAt !== undefined
                ? { endedAt: changes.endedAt }
                : {}),
              ...(changes.amountMl !== undefined
                ? { amountMl: changes.amountMl }
                : {}),
              ...(changes.details !== undefined
                ? { details: JSON.stringify(changes.details) }
                : {}),
              ...(nextDurationSec !== current.durationSec
                ? { durationSec: nextDurationSec }
                : {}),
              ...(changes.note !== undefined ? { note: changes.note } : {}),
              updatedAt: now,
              updatedBy: userId,
              version: sql`${logEntry.version} + 1`,
              rev,
            })
            .where(
              and(eq(logEntry.id, id), eq(logEntry.version, body.data.version)),
            )
            .returning();
          if (!updated)
            throw new HttpError(
              409,
              "CONFLICT",
              "Entry changed. Refresh and try again.",
            );
          await tx.insert(auditLog).values({
            id: createUuidV7(),
            familyId: current.familyId,
            actorUserId: userId,
            entityType: "log_entry",
            entityId: id,
            action: "update",
            changes: JSON.stringify(changes),
            at: now,
          });
          return updated;
        });
        res.json({ ...result, details: JSON.parse(result.details) });
      } catch (e) {
        if (e instanceof HttpError)
          return void err(res, e.status, e.code, e.message);
        throw e;
      }
    }),
  );

  for (const action of ["delete", "restore"] as const) {
    router[action === "delete" ? "delete" : "post"](
      `/logs/:id/${action === "restore" ? "restore" : ""}`,
      handler(async (req, res) => {
        const userId = uid(res);
        const id = param(req, "id");
        if (!userId)
          return void err(
            res,
            401,
            "UNAUTHENTICATED",
            "Authentication required.",
          );
        const current = await db
          .select()
          .from(logEntry)
          .where(eq(logEntry.id, id))
          .get();
        if (!current)
          return void err(res, 404, "NOT_FOUND", "Entry not found.");
        if (!(await membership(db, current.familyId, userId)))
          return void err(res, 404, "NOT_FOUND", "Entry not found.");
        const nowDate = new Date();
        const now = nowDate.toISOString();
        if (action === "restore") {
          if (!current.deletedAt) {
            return void err(res, 409, "CONFLICT", "Entry is not deleted.");
          }
          if (
            nowDate.valueOf() - Date.parse(current.deletedAt) >
            7 * 24 * 60 * 60 * 1000
          ) {
            return void err(
              res,
              404,
              "NOT_FOUND",
              "Restore window has expired.",
            );
          }
          if (current.type === "sleep" && current.childId) {
            const overlap = await db
              .select({ id: logEntry.id })
              .from(logEntry)
              .where(
                and(
                  eq(logEntry.childId, current.childId),
                  eq(logEntry.type, "sleep"),
                  isNull(logEntry.deletedAt),
                  sql`${logEntry.id} <> ${id}`,
                  lt(
                    logEntry.startedAt,
                    current.endedAt ?? "9999-12-31T23:59:59.999Z",
                  ),
                  sql`(${logEntry.status} IN ('running','paused') OR (${logEntry.endedAt} IS NOT NULL AND ${logEntry.endedAt} > ${current.startedAt}))`,
                ),
              )
              .get();
            if (overlap) {
              return void err(
                res,
                409,
                "CONFLICT",
                "Sleep entry overlaps another sleep session.",
              );
            }
          }
        }
        const deletedAt = action === "delete" ? now : null;
        try {
          await db.transaction(async (tx) => {
            const rev = await bump(tx, current.familyId);
            await tx
              .update(logEntry)
              .set({
                deletedAt,
                updatedAt: now,
                updatedBy: userId,
                version: sql`${logEntry.version} + 1`,
                rev,
              })
              .where(eq(logEntry.id, id));
            await tx.insert(auditLog).values({
              id: createUuidV7(),
              familyId: current.familyId,
              actorUserId: userId,
              entityType: "log_entry",
              entityId: id,
              action,
              changes: JSON.stringify({ deletedAt }),
              at: now,
            });
          });
        } catch (e) {
          const msg =
            e instanceof Error && e.cause
              ? `${e.message} ${String(e.cause)}`
              : String(e);
          if (msg.includes("UNIQUE")) {
            return void err(
              res,
              409,
              "CONFLICT",
              "Cannot restore while another timer of this type is running.",
            );
          }
          throw e;
        }
        if (action === "delete") res.status(204).end();
        else res.json({ id, restored: true });
      }),
    );
  }

  router.delete(
    "/logs/:id/permanent",
    handler(async (req, res) => {
      const userId = uid(res);
      const id = param(req, "id");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      if (!UuidSchema.safeParse(id).success)
        return void err(res, 404, "NOT_FOUND", "Log entry not found.");
      const current = await db
        .select()
        .from(logEntry)
        .where(and(eq(logEntry.id, id), isNotNull(logEntry.deletedAt)))
        .get();
      if (!current || !(await membership(db, current.familyId, userId)))
        return void err(res, 404, "NOT_FOUND", "Log entry not found.");
      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        await bump(tx, current.familyId);
        await tx.delete(logEntry).where(eq(logEntry.id, id));
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: current.familyId,
          actorUserId: userId,
          entityType: "log_entry",
          entityId: id,
          action: "delete",
          changes: JSON.stringify({ permanent: true }),
          at: now,
        });
      });
      res.status(204).end();
    }),
  );

  router.get(
    "/logs/:id/history",
    handler(async (req, res) => {
      const userId = uid(res);
      const id = param(req, "id");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const entry = await db
        .select({ familyId: logEntry.familyId })
        .from(logEntry)
        .where(eq(logEntry.id, id))
        .get();
      if (!entry || !(await membership(db, entry.familyId, userId)))
        return void err(res, 404, "NOT_FOUND", "Entry not found.");
      const history = await db
        .select({
          action: auditLog.action,
          changes: auditLog.changes,
          at: auditLog.at,
          actorUserId: auditLog.actorUserId,
        })
        .from(auditLog)
        .where(
          and(eq(auditLog.entityId, id), eq(auditLog.entityType, "log_entry")),
        )
        .orderBy(desc(auditLog.at));
      const actors = history.length
        ? await db
            .select({
              userId: userProfile.userId,
              displayName: userProfile.displayName,
            })
            .from(userProfile)
            .where(
              inArray(userProfile.userId, [
                ...new Set(history.map((row) => row.actorUserId)),
              ]),
            )
        : [];
      const actorNames = new Map(
        actors.map((actor) => [actor.userId, actor.displayName]),
      );
      res.json({
        items: history.map((x) => ({
          ...x,
          actorDisplayName: actorNames.get(x.actorUserId) ?? "Former member",
          changes: JSON.parse(x.changes),
        })),
      });
    }),
  );

  router.get(
    "/children/:cid/medicines/history",
    handler(async (req, res) => {
      const userId = uid(res);
      const cid = param(req, "cid");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const target = await db
        .select({ familyId: child.familyId })
        .from(child)
        .where(and(eq(child.id, cid), isNull(child.deletedAt)))
        .get();
      if (!target || !(await membership(db, target.familyId, userId)))
        return void err(res, 404, "NOT_FOUND", "Child not found.");
      const name =
        typeof req.query.name === "string" ? req.query.name.trim() : "";
      const from = typeof req.query.from === "string" ? req.query.from : "";
      const to = typeof req.query.to === "string" ? req.query.to : "";
      const rows = await db
        .select()
        .from(logEntry)
        .where(
          and(
            eq(logEntry.childId, cid),
            eq(logEntry.type, "medicine"),
            isNull(logEntry.deletedAt),
            ...(from ? [gt(logEntry.startedAt, `${from}T00:00:00.000Z`)] : []),
            ...(to ? [lt(logEntry.startedAt, `${to}T23:59:59.999Z`)] : []),
          ),
        )
        .orderBy(desc(logEntry.startedAt))
        .limit(300);
      const items = rows
        .map((row) => ({ ...row, details: JSON.parse(row.details) }))
        .filter(
          (row) =>
            !name ||
            String((row.details as { name?: string }).name ?? "")
              .toLowerCase()
              .includes(name.toLowerCase()),
        );
      res.json({ items });
    }),
  );
}
