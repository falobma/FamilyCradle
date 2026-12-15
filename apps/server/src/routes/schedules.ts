import {
  CreateCareScheduleCheckSchema,
  UpdateCareScheduleCheckSchema,
  UpsertCareSchedulesSchema,
  UuidSchema,
} from "@familycradle/shared";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { Router } from "express";
import type { Request, Response } from "express";
import type { createDatabase } from "../db/client.js";
import {
  auditLog,
  careSchedule,
  careScheduleCheck,
  child,
  family,
  familyMember,
  familyRevCounter,
  userProfile,
} from "../db/schema.js";
import { createUuidV7 } from "../ids.js";

type Db = ReturnType<typeof createDatabase>["db"];
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const CLOCK_SKEW_MS = 5 * 60_000;

function uid(res: Response) {
  const session = res.locals.session as { user?: { id?: string } } | undefined;
  return typeof session?.user?.id === "string" ? session.user.id : null;
}

function err(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}

function param(req: Request, key: string) {
  return req.params[key] ?? "";
}

function handler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: (e?: unknown) => void) =>
    void fn(req, res).catch(next);
}

async function getMembership(db: Db, familyId: string, userId: string) {
  return db
    .select({ role: familyMember.role, timezone: family.timezone })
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

async function bumpRev(tx: Tx, familyId: string) {
  const [counter] = await tx
    .update(familyRevCounter)
    .set({ rev: sql`${familyRevCounter.rev} + 1` })
    .where(eq(familyRevCounter.familyId, familyId))
    .returning({ rev: familyRevCounter.rev });
  if (!counter) throw new Error("Missing family revision counter.");
  return counter.rev;
}

function isFutureBeyondSkew(iso: string, nowMs: number) {
  const parsed = Date.parse(iso);
  return !Number.isFinite(parsed) || parsed > nowMs + CLOCK_SKEW_MS;
}

function isBeforeChildDob(iso: string, dob: string) {
  const checkedMs = Date.parse(iso);
  // Allow full-day timezone tolerance around DOB (UTC-12 to UTC+14).
  const dobStartMs = Date.parse(`${dob}T00:00:00.000Z`) - 14 * 3600_000;
  return Number.isFinite(dobStartMs) && checkedMs < dobStartMs;
}

async function loadSchedulesPayload(db: Db, familyId: string) {
  const [children, savedSchedules, checks] = await Promise.all([
    db
      .select({ id: child.id, name: child.name, sortOrder: child.sortOrder })
      .from(child)
      .where(and(eq(child.familyId, familyId), isNull(child.deletedAt)))
      .orderBy(child.sortOrder, child.createdAt),
    db
      .select()
      .from(careSchedule)
      .where(eq(careSchedule.familyId, familyId)),
    db
      .select({
        check: careScheduleCheck,
        createdByDisplayName: userProfile.displayName,
      })
      .from(careScheduleCheck)
      .leftJoin(userProfile, eq(userProfile.userId, careScheduleCheck.createdBy))
      .where(
        and(
          eq(careScheduleCheck.familyId, familyId),
          isNull(careScheduleCheck.deletedAt),
        ),
      )
      .orderBy(desc(careScheduleCheck.checkedAt))
      .limit(500),
  ]);

  const feedingSchedules = children.map((profile) => {
    const row = savedSchedules.find(
      (item) => item.kind === "feeding" && item.childId === profile.id,
    );
    return {
      id: row?.id ?? null,
      childId: profile.id,
      childName: profile.name,
      kind: "feeding" as const,
      enabled: row?.enabled ?? false,
      dailyCount: row?.dailyCount ?? 8,
      intervalMinutes: row?.intervalMinutes ?? 180,
      startTime: row?.startTime ?? "06:00",
      carryOverOvernight: row?.carryOverOvernight ?? false,
      version: row?.version ?? 0,
    };
  });

  const pumpingRow = savedSchedules.find(
    (item) => item.kind === "pumping" && item.childId === null,
  );
  const pumpingSchedule = {
    id: pumpingRow?.id ?? null,
    childId: null,
    childName: null,
    kind: "pumping" as const,
    enabled: pumpingRow?.enabled ?? false,
    dailyCount: pumpingRow?.dailyCount ?? 6,
    intervalMinutes: pumpingRow?.intervalMinutes ?? 180,
    startTime: pumpingRow?.startTime ?? "06:00",
    carryOverOvernight: pumpingRow?.carryOverOvernight ?? false,
    version: pumpingRow?.version ?? 0,
  };

  return {
    schedules: [...feedingSchedules, pumpingSchedule],
    checks: checks.map(({ check, createdByDisplayName }) => ({
      id: check.id,
      familyId: check.familyId,
      childId: check.childId,
      kind: check.kind,
      checkedAt: check.checkedAt,
      note: check.note,
      createdBy: check.createdBy,
      createdByDisplayName: createdByDisplayName ?? "Former member",
      version: check.version,
    })),
  };
}

export function createScheduleRouter(db: Db) {
  const router = Router();

  router.get(
    "/families/:fid/schedules",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId)
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      const familyId = param(req, "fid");
      if (!UuidSchema.safeParse(familyId).success)
        return void err(res, 404, "NOT_FOUND", "Family not found.");
      const member = await getMembership(db, familyId, userId);
      if (!member)
        return void err(res, 404, "NOT_FOUND", "Family not found.");

      const payload = await loadSchedulesPayload(db, familyId);
      res.json(payload);
    }),
  );

  router.put(
    "/families/:fid/schedules",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId)
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      const familyId = param(req, "fid");
      if (!UuidSchema.safeParse(familyId).success)
        return void err(res, 404, "NOT_FOUND", "Family not found.");
      const member = await getMembership(db, familyId, userId);
      if (!member)
        return void err(res, 404, "NOT_FOUND", "Family not found.");
      if (member.role !== "mom" && member.role !== "dad")
        return void err(
          res,
          403,
          "FORBIDDEN",
          "Only parents can update care schedules.",
        );

      const parsed = UpsertCareSchedulesSchema.safeParse(req.body);
      if (!parsed.success) {
        const detail = parsed.error.issues
          .map((issue) => {
            const path = issue.path.length ? `${issue.path.join(".")}: ` : "";
            return `${path}${issue.message}`;
          })
          .join("; ");
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          detail
            ? `Invalid care schedule settings (${detail}).`
            : "Invalid care schedule settings.",
        );
      }

      const childIds = [
        ...new Set(
          parsed.data.schedules
            .map((item) => item.childId)
            .filter((id): id is string => id !== null),
        ),
      ];
      if (childIds.length > 0) {
        const foundChildren = await db
          .select({ id: child.id })
          .from(child)
          .where(
            and(
              eq(child.familyId, familyId),
              isNull(child.deletedAt),
              inArray(child.id, childIds),
            ),
          );
        if (foundChildren.length !== childIds.length)
          return void err(res, 404, "NOT_FOUND", "Child not found.");
      }

      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        const rev = await bumpRev(tx, familyId);
        for (const item of parsed.data.schedules) {
          const existing = await tx
            .select()
            .from(careSchedule)
            .where(
              item.kind === "feeding"
                ? and(
                    eq(careSchedule.familyId, familyId),
                    eq(careSchedule.kind, "feeding"),
                    eq(careSchedule.childId, item.childId!),
                  )
                : and(
                    eq(careSchedule.familyId, familyId),
                    eq(careSchedule.kind, "pumping"),
                    isNull(careSchedule.childId),
                  ),
            )
            .get();

          if (existing) {
            await tx
              .update(careSchedule)
              .set({
                enabled: item.enabled,
                dailyCount: item.dailyCount,
                intervalMinutes: item.intervalMinutes,
                startTime: item.startTime,
                carryOverOvernight: item.carryOverOvernight,
                updatedBy: userId,
                updatedAt: now,
                version: existing.version + 1,
                rev,
              })
              .where(eq(careSchedule.id, existing.id));
            await tx.insert(auditLog).values({
              id: createUuidV7(),
              familyId,
              actorUserId: userId,
              entityType: "care_schedule",
              entityId: existing.id,
              action: "update",
              changes: JSON.stringify({
                enabled: item.enabled,
                dailyCount: item.dailyCount,
                intervalMinutes: item.intervalMinutes,
                startTime: item.startTime,
                carryOverOvernight: item.carryOverOvernight,
              }),
              at: now,
            });
          } else {
            const id = createUuidV7();
            await tx.insert(careSchedule).values({
              id,
              familyId,
              childId: item.childId,
              kind: item.kind,
              enabled: item.enabled,
              dailyCount: item.dailyCount,
              intervalMinutes: item.intervalMinutes,
              startTime: item.startTime,
              carryOverOvernight: item.carryOverOvernight,
              createdBy: userId,
              updatedBy: userId,
              version: 1,
              rev,
              createdAt: now,
              updatedAt: now,
            });
            await tx.insert(auditLog).values({
              id: createUuidV7(),
              familyId,
              actorUserId: userId,
              entityType: "care_schedule",
              entityId: id,
              action: "create",
              changes: JSON.stringify({
                kind: item.kind,
                enabled: item.enabled,
                dailyCount: item.dailyCount,
                intervalMinutes: item.intervalMinutes,
                startTime: item.startTime,
                carryOverOvernight: item.carryOverOvernight,
              }),
              at: now,
            });
          }
        }
      });

      const payload = await loadSchedulesPayload(db, familyId);
      res.json(payload);
    }),
  );

  router.post(
    "/families/:fid/schedule-checks",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId)
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      const familyId = param(req, "fid");
      if (!UuidSchema.safeParse(familyId).success)
        return void err(res, 404, "NOT_FOUND", "Family not found.");
      const member = await getMembership(db, familyId, userId);
      if (!member)
        return void err(res, 404, "NOT_FOUND", "Family not found.");

      const parsed = CreateCareScheduleCheckSchema.safeParse(req.body);
      if (!parsed.success)
        return void err(res, 400, "VALIDATION_ERROR", "Invalid schedule check.");

      const nowMs = Date.now();
      if (isFutureBeyondSkew(parsed.data.checkedAt, nowMs))
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Check time cannot be in the future.",
        );

      if (parsed.data.kind === "feeding") {
        const childRow = await db
          .select({ id: child.id, dateOfBirth: child.dateOfBirth })
          .from(child)
          .where(
            and(
              eq(child.id, parsed.data.childId!),
              eq(child.familyId, familyId),
              isNull(child.deletedAt),
            ),
          )
          .get();
        if (!childRow)
          return void err(res, 404, "NOT_FOUND", "Child not found.");
        if (isBeforeChildDob(parsed.data.checkedAt, childRow.dateOfBirth))
          return void err(
            res,
            400,
            "VALIDATION_ERROR",
            "Check time cannot be before the child's date of birth.",
          );
      }

      const existing = await db
        .select()
        .from(careScheduleCheck)
        .where(
          and(
            eq(careScheduleCheck.id, parsed.data.id),
            eq(careScheduleCheck.familyId, familyId),
          ),
        )
        .get();
      if (existing) {
        res.status(200).json({ item: existing });
        return;
      }

      const now = new Date(nowMs).toISOString();
      const created = await db.transaction(async (tx) => {
        const rev = await bumpRev(tx, familyId);
        const row = {
          id: parsed.data.id,
          familyId,
          childId: parsed.data.kind === "feeding" ? parsed.data.childId! : null,
          kind: parsed.data.kind,
          checkedAt: parsed.data.checkedAt,
          note: parsed.data.note ?? null,
          createdBy: userId,
          updatedBy: userId,
          version: 1,
          rev,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        await tx.insert(careScheduleCheck).values(row);
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId,
          actorUserId: userId,
          entityType: "care_schedule_check",
          entityId: row.id,
          action: "create",
          changes: JSON.stringify({
            kind: row.kind,
            checkedAt: row.checkedAt,
          }),
          at: now,
        });
        return row;
      });

      res.status(201).json({ item: created });
    }),
  );

  router.patch(
    "/schedule-checks/:id",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId)
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      const id = param(req, "id");
      if (!UuidSchema.safeParse(id).success)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");
      const existing = await db
        .select()
        .from(careScheduleCheck)
        .where(
          and(
            eq(careScheduleCheck.id, id),
            isNull(careScheduleCheck.deletedAt),
          ),
        )
        .get();
      if (!existing)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");
      const member = await getMembership(db, existing.familyId, userId);
      if (!member)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");

      const parsed = UpdateCareScheduleCheckSchema.safeParse(req.body);
      if (!parsed.success)
        return void err(res, 400, "VALIDATION_ERROR", "Invalid schedule check.");
      if (parsed.data.version !== existing.version)
        return void err(
          res,
          409,
          "CONFLICT",
          "Schedule check has been updated by someone else.",
        );

      const nowMs = Date.now();
      if (isFutureBeyondSkew(parsed.data.checkedAt, nowMs))
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Check time cannot be in the future.",
        );

      if (existing.childId) {
        const childRow = await db
          .select({ dateOfBirth: child.dateOfBirth })
          .from(child)
          .where(eq(child.id, existing.childId))
          .get();
        if (
          childRow &&
          isBeforeChildDob(parsed.data.checkedAt, childRow.dateOfBirth)
        )
          return void err(
            res,
            400,
            "VALIDATION_ERROR",
            "Check time cannot be before the child's date of birth.",
          );
      }

      const now = new Date(nowMs).toISOString();
      const updated = await db.transaction(async (tx) => {
        const rev = await bumpRev(tx, existing.familyId);
        const nextNote =
          parsed.data.note !== undefined ? parsed.data.note : existing.note;
        const [row] = await tx
          .update(careScheduleCheck)
          .set({
            checkedAt: parsed.data.checkedAt,
            note: nextNote,
            updatedBy: userId,
            updatedAt: now,
            version: existing.version + 1,
            rev,
          })
          .where(eq(careScheduleCheck.id, existing.id))
          .returning();
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: existing.familyId,
          actorUserId: userId,
          entityType: "care_schedule_check",
          entityId: existing.id,
          action: "update",
          changes: JSON.stringify({ checkedAt: parsed.data.checkedAt }),
          at: now,
        });
        return row!;
      });

      res.json({ item: updated });
    }),
  );

  router.delete(
    "/schedule-checks/:id",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId)
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      const id = param(req, "id");
      if (!UuidSchema.safeParse(id).success)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");
      const existing = await db
        .select()
        .from(careScheduleCheck)
        .where(
          and(
            eq(careScheduleCheck.id, id),
            isNull(careScheduleCheck.deletedAt),
          ),
        )
        .get();
      if (!existing)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");
      const member = await getMembership(db, existing.familyId, userId);
      if (!member)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");

      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        const rev = await bumpRev(tx, existing.familyId);
        await tx
          .update(careScheduleCheck)
          .set({
            deletedAt: now,
            updatedBy: userId,
            updatedAt: now,
            version: existing.version + 1,
            rev,
          })
          .where(eq(careScheduleCheck.id, existing.id));
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: existing.familyId,
          actorUserId: userId,
          entityType: "care_schedule_check",
          entityId: existing.id,
          action: "delete",
          changes: JSON.stringify({ deletedAt: now }),
          at: now,
        });
      });

      res.status(204).end();
    }),
  );

  router.post(
    "/schedule-checks/:id/restore",
    handler(async (req, res) => {
      const userId = uid(res);
      if (!userId)
        return void err(res, 401, "UNAUTHENTICATED", "Authentication required.");
      const id = param(req, "id");
      if (!UuidSchema.safeParse(id).success)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");
      const existing = await db
        .select()
        .from(careScheduleCheck)
        .where(eq(careScheduleCheck.id, id))
        .get();
      if (!existing)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");
      const member = await getMembership(db, existing.familyId, userId);
      if (!member)
        return void err(res, 404, "NOT_FOUND", "Schedule check not found.");

      const now = new Date().toISOString();
      const restored = await db.transaction(async (tx) => {
        const rev = await bumpRev(tx, existing.familyId);
        const [row] = await tx
          .update(careScheduleCheck)
          .set({
            deletedAt: null,
            updatedBy: userId,
            updatedAt: now,
            version: existing.version + 1,
            rev,
          })
          .where(eq(careScheduleCheck.id, existing.id))
          .returning();
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: existing.familyId,
          actorUserId: userId,
          entityType: "care_schedule_check",
          entityId: existing.id,
          action: "restore",
          changes: JSON.stringify({ deletedAt: null }),
          at: now,
        });
        return row!;
      });

      res.json({ item: restored });
    }),
  );

  return router;
}
