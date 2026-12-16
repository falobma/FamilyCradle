import {
  CreateCustomVaccineSchema,
  SetVaccineOptionsSchema,
  UpdateVaccineSchema,
  UuidSchema,
} from "@familycradle/shared";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Router } from "express";
import {
  childVaccine,
  childVaccineOption,
  vaccineDefinition,
} from "../../db/schema.js";
import {
  addOffset,
  familyDate,
  vaccineDefinitionsForOptions,
  vaccineStatus,
} from "../../health/rules.js";
import { ensureExistingChildHealthRecords } from "../../health/schedule.js";
import { createUuidV7 } from "../../ids.js";
import {
  bumpFamilyRev as bumpRevision,
  parseBody,
  routeHandler as handler,
  routeParam,
  sendError,
  sessionUserId,
} from "../_shared.js";
import type { Database } from "../_shared.js";
import { addAudit, DeleteVersionSchema, getAccess } from "./helpers.js";

export function registerVaccineRoutes(router: Router, database: Database) {
  router.get(
    "/children/:cid/vaccines",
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
      const [rows, options] = await Promise.all([
        database
          .select({
            vaccine: childVaccine,
            definition: vaccineDefinition,
          })
          .from(childVaccine)
          .leftJoin(
            vaccineDefinition,
            eq(childVaccine.definitionId, vaccineDefinition.id),
          )
          .where(
            and(
              eq(childVaccine.familyId, access.profile.familyId),
              eq(childVaccine.childId, cid),
              isNull(childVaccine.deletedAt),
            ),
          )
          .orderBy(childVaccine.dueDate),
        database
          .select()
          .from(childVaccineOption)
          .where(eq(childVaccineOption.childId, cid)),
      ]);
      const today = familyDate(new Date().toISOString(), access.familyTimezone);
      const items = rows.map(({ vaccine, definition }) => ({
        ...vaccine,
        status: vaccineStatus(vaccine, today),
        dueOffset: definition?.dueOffset ?? null,
        windowEndOffset: definition?.windowEndOffset ?? null,
        notesId: definition?.notesId ?? null,
        notesEn: definition?.notesEn ?? null,
        comboHintId: definition?.comboHintId ?? null,
        comboHintEn: definition?.comboHintEn ?? null,
      }));
      const active = items.filter(
        (item) => item.category !== "optional_endemic",
      );
      const optional = items.filter(
        (item) => item.category === "optional_endemic",
      );
      response.json({
        items,
        options: Object.fromEntries(
          options.map((option) => [option.optionGroup, option.optionValue]),
        ),
        counts: {
          done: active.filter((item) => item.status === "done").length,
          total: active.length,
          late: items.filter(
            (item) =>
              item.status === "late" &&
              (item.category !== "optional_endemic" || item.followOptional),
          ).length,
          optional: optional.length,
        },
        disclaimer:
          "Jadwal berdasarkan rekomendasi IDAI 2024. Ikuti jadwal dari dokter anak Anda.",
        sourceReviewRequired: true,
      });
    }),
  );

  router.post(
    "/children/:cid/vaccines",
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
      const body = parseBody(request, response, CreateCustomVaccineSchema);
      if (!body) return;
      const now = new Date().toISOString();
      const id = createUuidV7();
      const [created] = await database.transaction(async (transaction) => {
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const [row] = await transaction
          .insert(childVaccine)
          .values({
            id,
            familyId: access.profile.familyId,
            childId: cid,
            vaccineCode: "CUSTOM",
            customName: body.name,
            doseLabelId: body.doseLabel,
            doseLabelEn: body.doseLabel,
            category: "custom",
            dueDate: body.dueDate,
            windowEndDate: body.windowEndDate,
            note: body.note,
            isCustom: true,
            createdBy: userId,
            updatedBy: userId,
            createdAt: now,
            updatedAt: now,
            rev,
          })
          .returning();
        if (!row) throw new Error("Custom vaccine was not created.");
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "child_vaccine",
          id,
          "create",
          body,
          now,
        );
        return [row];
      });
      response.status(201).json(created);
    }),
  );

  router.patch(
    "/children/:cid/vaccines/:vid",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const cid = routeParam(request, "cid");
      const vid = routeParam(request, "vid");
      if (
        !UuidSchema.safeParse(cid).success ||
        !UuidSchema.safeParse(vid).success
      ) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid resource ID.");
        return;
      }
      const access = await getAccess(database, cid, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const body = parseBody(request, response, UpdateVaccineSchema);
      if (!body) return;
      const [existing] = await database
        .select()
        .from(childVaccine)
        .where(
          and(
            eq(childVaccine.id, vid),
            eq(childVaccine.familyId, access.profile.familyId),
            eq(childVaccine.childId, cid),
            isNull(childVaccine.deletedAt),
          ),
        )
        .limit(1);
      if (!existing) {
        sendError(response, 404, "NOT_FOUND", "Vaccine not found.");
        return;
      }
      if (existing.version !== body.version) {
        sendError(response, 409, "CONFLICT", "Vaccine record changed.", {
          current: existing,
        });
        return;
      }
      if (
        body.action === "mark_done" &&
        body.givenDate &&
        (body.givenDate < access.profile.dateOfBirth ||
          body.givenDate >
            familyDate(new Date().toISOString(), access.familyTimezone))
      ) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Vaccination date must be between birth and today.",
        );
        return;
      }
      if (
        body.action === "follow_optional" &&
        existing.category !== "optional_endemic"
      ) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Only optional vaccines can be followed or unfollowed.",
        );
        return;
      }
      const today = familyDate(new Date().toISOString(), access.familyTimezone);
      const now = new Date().toISOString();
      const changes: Record<string, unknown> = {};
      if (body.action === "mark_done") {
        Object.assign(changes, {
          givenDate: body.givenDate ?? today,
          givenPlace: body.givenPlace ?? null,
          batchNumber: body.batchNumber ?? null,
          note: body.note ?? existing.note,
          statusOverride: null,
        });
      } else if (body.action === "undo_done") {
        Object.assign(changes, {
          givenDate: null,
          givenPlace: null,
          batchNumber: null,
        });
      } else if (body.action === "skip") {
        Object.assign(changes, {
          statusOverride: "skipped",
          givenDate: null,
          givenPlace: null,
          batchNumber: null,
        });
      } else if (body.action === "undo_skip") {
        Object.assign(changes, { statusOverride: null });
      } else if (body.action === "reschedule") {
        Object.assign(changes, {
          dueDate: body.dueDate,
          windowEndDate: body.windowEndDate,
        });
      } else {
        Object.assign(changes, { followOptional: body.followOptional });
      }
      const [updated] = await database.transaction(async (transaction) => {
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const [row] = await transaction
          .update(childVaccine)
          .set({
            ...changes,
            updatedBy: userId,
            updatedAt: now,
            version: sql`${childVaccine.version} + 1`,
            rev,
          })
          .where(
            and(
              eq(childVaccine.id, vid),
              eq(childVaccine.familyId, access.profile.familyId),
              eq(childVaccine.version, body.version),
              isNull(childVaccine.deletedAt),
            ),
          )
          .returning();
        if (!row) throw new Error("Vaccine update lost a race.");
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "child_vaccine",
          vid,
          "update",
          { action: body.action, ...changes },
          now,
        );
        return [row];
      });
      response.json(updated);
    }),
  );

  router.delete(
    "/children/:cid/vaccines/:vid",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const cid = routeParam(request, "cid");
      const vid = routeParam(request, "vid");
      if (
        !UuidSchema.safeParse(cid).success ||
        !UuidSchema.safeParse(vid).success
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
        .from(childVaccine)
        .where(
          and(
            eq(childVaccine.id, vid),
            eq(childVaccine.familyId, access.profile.familyId),
            eq(childVaccine.childId, cid),
            isNull(childVaccine.deletedAt),
          ),
        )
        .limit(1);
      if (!existing || !existing.isCustom) {
        sendError(response, 404, "NOT_FOUND", "Custom vaccine not found.");
        return;
      }
      if (existing.version !== body.version) {
        sendError(response, 409, "CONFLICT", "Vaccine record changed.", {
          current: existing,
        });
        return;
      }
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const [removed] = await transaction
          .update(childVaccine)
          .set({
            deletedAt: now,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${childVaccine.version} + 1`,
            rev,
          })
          .where(
            and(
              eq(childVaccine.id, vid),
              eq(childVaccine.familyId, access.profile.familyId),
              eq(childVaccine.version, body.version),
              isNull(childVaccine.deletedAt),
            ),
          )
          .returning();
        if (!removed) throw new Error("Custom vaccine delete lost a race.");
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "child_vaccine",
          vid,
          "delete",
          { deletedAt: now },
          now,
        );
      });
      response.status(204).end();
    }),
  );

  router.put(
    "/children/:cid/vaccine-options",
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
      const body = parseBody(request, response, SetVaccineOptionsSchema);
      if (!body) return;
      await ensureExistingChildHealthRecords(
        database,
        cid,
        userId,
        new Date().toISOString(),
      );
      const allGroupDefinitions = await database
        .select()
        .from(vaccineDefinition)
        .where(
          and(
            eq(vaccineDefinition.scheduleVersion, "IDAI-2024"),
            eq(vaccineDefinition.optionGroup, body.group),
          ),
        );
      const selectedDefinitions = vaccineDefinitionsForOptions(
        allGroupDefinitions,
        { [body.group]: body.value },
      );
      const now = new Date().toISOString();
      const [option] = await database.transaction(async (transaction) => {
        const rev = await bumpRevision(transaction, access.profile.familyId);
        const definitionIds = allGroupDefinitions.map(({ id }) => id);
        if (definitionIds.length > 0) {
          await transaction
            .update(childVaccine)
            .set({
              deletedAt: now,
              updatedAt: now,
              updatedBy: userId,
              version: sql`${childVaccine.version} + 1`,
              rev,
            })
            .where(
              and(
                eq(childVaccine.familyId, access.profile.familyId),
                eq(childVaccine.childId, cid),
                inArray(childVaccine.definitionId, definitionIds),
                isNull(childVaccine.givenDate),
                isNull(childVaccine.deletedAt),
              ),
            );
        }
        const [current] = await transaction
          .select()
          .from(childVaccineOption)
          .where(
            and(
              eq(childVaccineOption.childId, cid),
              eq(childVaccineOption.optionGroup, body.group),
            ),
          )
          .limit(1);
        const [savedOption] = current
          ? await transaction
              .update(childVaccineOption)
              .set({
                optionValue: body.value,
                updatedBy: userId,
                updatedAt: now,
              })
              .where(
                and(
                  eq(childVaccineOption.childId, cid),
                  eq(childVaccineOption.optionGroup, body.group),
                ),
              )
              .returning()
          : await transaction
              .insert(childVaccineOption)
              .values({
                childId: cid,
                optionGroup: body.group,
                optionValue: body.value,
                updatedBy: userId,
                updatedAt: now,
              })
              .returning();
        if (!savedOption) throw new Error("Vaccine option was not saved.");
        if (selectedDefinitions.length > 0) {
          const selectedDefinitionIds = selectedDefinitions.map(({ id }) => id);
          const existingRows = await transaction
            .select()
            .from(childVaccine)
            .where(
              and(
                eq(childVaccine.childId, cid),
                inArray(childVaccine.definitionId, selectedDefinitionIds),
              ),
            );
          const existingByDef = new Map(
            existingRows
              .filter((row) => row.definitionId !== null)
              .map((row) => [row.definitionId!, row]),
          );
          const toInsert: Array<typeof childVaccine.$inferInsert> = [];
          for (const definition of selectedDefinitions) {
            const existing = existingByDef.get(definition.id);
            const dueDate = addOffset(
              access.profile.dateOfBirth,
              definition.dueOffset,
            );
            const windowEndDate = addOffset(
              access.profile.dateOfBirth,
              definition.windowEndOffset,
            );
            if (existing) {
              if (existing.deletedAt === null && existing.givenDate !== null) {
                continue;
              }
              await transaction
                .update(childVaccine)
                .set({
                  deletedAt: null,
                  statusOverride: null,
                  dueDate,
                  windowEndDate,
                  updatedAt: now,
                  updatedBy: userId,
                  version: sql`${childVaccine.version} + 1`,
                  rev,
                })
                .where(eq(childVaccine.id, existing.id));
            } else {
              toInsert.push({
                id: createUuidV7(),
                familyId: access.profile.familyId,
                childId: cid,
                definitionId: definition.id,
                vaccineCode: definition.vaccineCode,
                doseLabelId: definition.doseLabelId,
                doseLabelEn: definition.doseLabelEn,
                category: definition.category,
                dueDate,
                windowEndDate,
                createdBy: userId,
                updatedBy: userId,
                createdAt: now,
                updatedAt: now,
                rev,
              });
            }
          }
          if (toInsert.length > 0) {
            await transaction.insert(childVaccine).values(toInsert);
          }
        }
        await addAudit(
          transaction,
          access.profile.familyId,
          userId,
          "child_vaccine_option",
          cid,
          "update",
          { group: body.group, value: body.value },
          now,
        );
        return [savedOption];
      });
      response.json(option);
    }),
  );
}
