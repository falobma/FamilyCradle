import {
  CreateMedicinePlanSchema,
  UpdateMedicinePlanSchema,
  UuidSchema,
} from "@familycradle/shared";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import {
  auditLog,
  child,
  family,
  familyMember,
  medicinePlan,
  userProfile,
} from "../db/schema.js";
import { createUuidV7 } from "../ids.js";
import {
  bumpFamilyRev as bump,
  routeHandler as handler,
  routeParam as param,
  sendError as err,
  sessionUserId as uid,
} from "./_shared.js";
import type { Database as Db } from "./_shared.js";

function parseTimesOfDay(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").sort()
      : [];
  } catch {
    return [];
  }
}

function serializePlan(
  row: typeof medicinePlan.$inferSelect,
  createdByDisplayName?: string | null,
) {
  return {
    id: row.id,
    familyId: row.familyId,
    childId: row.childId,
    name: row.name,
    dose: row.dose,
    unit: row.unit,
    route: row.route,
    concentration: row.concentration,
    mealTiming: row.mealTiming,
    scheduleMode: row.scheduleMode,
    timesOfDay: parseTimesOfDay(row.timesOfDay),
    intervalHours: row.intervalHours,
    maxDosesPer24h: row.maxDosesPer24h,
    startDate: row.startDate,
    durationDays: row.durationDays,
    instructions: row.instructions,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdByDisplayName: createdByDisplayName ?? undefined,
  };
}

async function getMembership(db: Db, familyId: string, userId: string) {
  return db
    .select({ role: familyMember.role })
    .from(familyMember)
    .innerJoin(family, eq(family.id, familyMember.familyId))
    .where(
      and(
        eq(familyMember.familyId, familyId),
        eq(familyMember.userId, userId),
        isNull(familyMember.removedAt),
        isNull(family.deletedAt),
      ),
    )
    .get();
}

export function createMedicinePlanRouter(db: Db) {
  const router = Router();

  router.get(
    "/families/:fid/medicine-plans",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId) {
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      }
      const familyId = param(req, "fid");
      if (!UuidSchema.safeParse(familyId).success) {
        return void err(res, 404, "NOT_FOUND", "Family not found.");
      }
      const member = await getMembership(db, familyId, userId);
      if (!member) {
        return void err(res, 404, "NOT_FOUND", "Family not found.");
      }

      const childIdFilter =
        typeof req.query.childId === "string" &&
        UuidSchema.safeParse(req.query.childId).success
          ? req.query.childId
          : null;
      const includeInactive = req.query.includeInactive === "1";

      const conditions = [
        eq(medicinePlan.familyId, familyId),
        isNull(medicinePlan.deletedAt),
      ];
      if (childIdFilter) {
        conditions.push(eq(medicinePlan.childId, childIdFilter));
      }
      if (!includeInactive) {
        conditions.push(eq(medicinePlan.status, "active"));
      }

      const rows = await db
        .select({
          plan: medicinePlan,
          createdByDisplayName: userProfile.displayName,
        })
        .from(medicinePlan)
        .leftJoin(userProfile, eq(userProfile.userId, medicinePlan.createdBy))
        .where(and(...conditions))
        .orderBy(desc(medicinePlan.updatedAt))
        .limit(100);

      res.json({
        items: rows.map((row) =>
          serializePlan(row.plan, row.createdByDisplayName),
        ),
      });
    }),
  );

  router.post(
    "/families/:fid/medicine-plans",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId) {
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      }
      const familyId = param(req, "fid");
      if (!UuidSchema.safeParse(familyId).success) {
        return void err(res, 404, "NOT_FOUND", "Family not found.");
      }
      const member = await getMembership(db, familyId, userId);
      if (!member) {
        return void err(res, 404, "NOT_FOUND", "Family not found.");
      }
      if (member.role !== "mom" && member.role !== "dad") {
        return void err(
          res,
          403,
          "FORBIDDEN",
          "Only parents can manage medicine plans.",
        );
      }

      const parsed = CreateMedicinePlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Invalid medicine plan.",
        );
      }

      const targetChild = await db
        .select({ id: child.id })
        .from(child)
        .where(
          and(
            eq(child.id, parsed.data.childId),
            eq(child.familyId, familyId),
            isNull(child.deletedAt),
          ),
        )
        .get();
      if (!targetChild) {
        return void err(res, 404, "NOT_FOUND", "Child not found.");
      }

      const now = new Date().toISOString();
      const id = parsed.data.id ?? createUuidV7();
      const sortedTimes =
        parsed.data.scheduleMode === "fixed_times"
          ? [...parsed.data.timesOfDay].sort()
          : [];

      const created = await db.transaction(async (tx) => {
        const rev = await bump(tx, familyId);
        const [inserted] = await tx
          .insert(medicinePlan)
          .values({
            id,
            familyId,
            childId: parsed.data.childId,
            name: parsed.data.name,
            dose: parsed.data.dose,
            unit: parsed.data.unit,
            route: parsed.data.route ?? null,
            concentration: parsed.data.concentration || null,
            mealTiming: parsed.data.mealTiming,
            scheduleMode: parsed.data.scheduleMode,
            timesOfDay: JSON.stringify(sortedTimes),
            intervalHours:
              parsed.data.scheduleMode === "interval"
                ? (parsed.data.intervalHours ?? 4)
                : null,
            maxDosesPer24h: parsed.data.maxDosesPer24h ?? null,
            startDate: parsed.data.startDate,
            durationDays: parsed.data.durationDays ?? null,
            instructions: parsed.data.instructions || null,
            status: "active",
            createdBy: userId,
            updatedBy: userId,
            createdAt: now,
            updatedAt: now,
            version: 1,
            rev,
          })
          .returning();
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId,
          actorUserId: userId,
          entityType: "medicine_plan",
          entityId: id,
          action: "create",
          changes: JSON.stringify(parsed.data),
          at: now,
        });
        return inserted!;
      });

      const author = await db
        .select({ displayName: userProfile.displayName })
        .from(userProfile)
        .where(eq(userProfile.userId, userId))
        .get();

      res.status(201).json(serializePlan(created, author?.displayName));
    }),
  );

  router.patch(
    "/medicine-plans/:id",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId) {
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      }
      const planId = param(req, "id");
      if (!UuidSchema.safeParse(planId).success) {
        return void err(res, 404, "NOT_FOUND", "Medicine plan not found.");
      }

      const existing = await db
        .select()
        .from(medicinePlan)
        .where(and(eq(medicinePlan.id, planId), isNull(medicinePlan.deletedAt)))
        .get();
      if (!existing) {
        return void err(res, 404, "NOT_FOUND", "Medicine plan not found.");
      }

      const member = await getMembership(db, existing.familyId, userId);
      if (!member) {
        return void err(res, 404, "NOT_FOUND", "Medicine plan not found.");
      }
      if (member.role !== "mom" && member.role !== "dad") {
        return void err(
          res,
          403,
          "FORBIDDEN",
          "Only parents can manage medicine plans.",
        );
      }

      const parsed = UpdateMedicinePlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Invalid medicine plan update.",
        );
      }
      if (parsed.data.version !== existing.version) {
        return void err(
          res,
          409,
          "CONFLICT",
          "Medicine plan was updated by another member. Refresh and try again.",
        );
      }

      const nextMode = parsed.data.scheduleMode ?? existing.scheduleMode;
      const nextTimes =
        nextMode === "fixed_times"
          ? [...(parsed.data.timesOfDay ?? parseTimesOfDay(existing.timesOfDay))].sort()
          : [];
      const nextInterval =
        nextMode === "interval"
          ? (parsed.data.intervalHours ?? existing.intervalHours)
          : null;

      if (nextMode === "fixed_times" && nextTimes.length === 0) {
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Fixed-time mode requires at least one scheduled time.",
        );
      }
      if (nextMode === "interval" && !nextInterval) {
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Interval mode requires intervalHours.",
        );
      }

      const now = new Date().toISOString();
      const updated = await db.transaction(async (tx) => {
        const rev = await bump(tx, existing.familyId);
        const [row] = await tx
          .update(medicinePlan)
          .set({
            name: parsed.data.name ?? existing.name,
            dose: parsed.data.dose ?? existing.dose,
            unit: parsed.data.unit ?? existing.unit,
            route:
              parsed.data.route !== undefined
                ? parsed.data.route
                : existing.route,
            concentration:
              parsed.data.concentration !== undefined
                ? parsed.data.concentration || null
                : existing.concentration,
            mealTiming: parsed.data.mealTiming ?? existing.mealTiming,
            scheduleMode: nextMode,
            timesOfDay: JSON.stringify(nextTimes),
            intervalHours: nextInterval,
            maxDosesPer24h:
              parsed.data.maxDosesPer24h !== undefined
                ? parsed.data.maxDosesPer24h
                : existing.maxDosesPer24h,
            startDate: parsed.data.startDate ?? existing.startDate,
            durationDays:
              parsed.data.durationDays !== undefined
                ? parsed.data.durationDays
                : existing.durationDays,
            instructions:
              parsed.data.instructions !== undefined
                ? parsed.data.instructions || null
                : existing.instructions,
            status: parsed.data.status ?? existing.status,
            updatedBy: userId,
            updatedAt: now,
            version: existing.version + 1,
            rev,
          })
          .where(
            and(
              eq(medicinePlan.id, planId),
              eq(medicinePlan.version, parsed.data.version),
              isNull(medicinePlan.deletedAt),
            ),
          )
          .returning();
        if (!row) return null;
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: existing.familyId,
          actorUserId: userId,
          entityType: "medicine_plan",
          entityId: planId,
          action: "update",
          changes: JSON.stringify(parsed.data),
          at: now,
        });
        return row;
      });

      if (!updated) {
        return void err(
          res,
          409,
          "CONFLICT",
          "Medicine plan was updated by another member. Refresh and try again.",
        );
      }

      const author = await db
        .select({ displayName: userProfile.displayName })
        .from(userProfile)
        .where(eq(userProfile.userId, updated.createdBy))
        .get();

      res.json(serializePlan(updated, author?.displayName));
    }),
  );

  router.delete(
    "/medicine-plans/:id",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId) {
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      }
      const planId = param(req, "id");
      if (!UuidSchema.safeParse(planId).success) {
        return void err(res, 404, "NOT_FOUND", "Medicine plan not found.");
      }

      const existing = await db
        .select()
        .from(medicinePlan)
        .where(and(eq(medicinePlan.id, planId), isNull(medicinePlan.deletedAt)))
        .get();
      if (!existing) {
        return void err(res, 404, "NOT_FOUND", "Medicine plan not found.");
      }

      const member = await getMembership(db, existing.familyId, userId);
      if (!member) {
        return void err(res, 404, "NOT_FOUND", "Medicine plan not found.");
      }
      if (member.role !== "mom" && member.role !== "dad") {
        return void err(
          res,
          403,
          "FORBIDDEN",
          "Only parents can manage medicine plans.",
        );
      }

      const body = z
        .strictObject({ version: z.number().int().min(1) })
        .safeParse(req.body);
      if (!body.success) {
        return void err(res, 400, "VALIDATION_ERROR", "Version is required.");
      }
      if (body.data.version !== existing.version) {
        return void err(
          res,
          409,
          "CONFLICT",
          "Medicine plan was updated by another member. Refresh and try again.",
        );
      }

      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        const rev = await bump(tx, existing.familyId);
        await tx
          .update(medicinePlan)
          .set({
            deletedAt: now,
            updatedAt: now,
            updatedBy: userId,
            version: existing.version + 1,
            rev,
          })
          .where(eq(medicinePlan.id, planId));
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: existing.familyId,
          actorUserId: userId,
          entityType: "medicine_plan",
          entityId: planId,
          action: "delete",
          changes: JSON.stringify({ deletedAt: now }),
          at: now,
        });
      });

      res.json({ deleted: true });
    }),
  );

  return router;
}
