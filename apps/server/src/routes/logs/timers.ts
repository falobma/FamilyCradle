import {
  StopTimerSchema,
  timerLimitsMs,
  UuidSchema,
} from "@familycradle/shared";
import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { Router } from "express";
import { auditLog, logEntry } from "../../db/schema.js";
import { createUuidV7 } from "../../ids.js";
import {
  bumpFamilyRev as bump,
  routeHandler as handler,
  routeParam as param,
  sendError as err,
  sessionUserId as uid,
} from "../_shared.js";
import type { Database as Db } from "../_shared.js";
import { lastOpenIndex, membership, TimerActionSchema } from "./helpers.js";

export function registerTimerRoutes(router: Router, db: Db) {
  router.post(
    "/families/:fid/timers/expire",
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

      const now = new Date();
      const overdue = await db
        .select()
        .from(logEntry)
        .where(
          and(
            eq(logEntry.familyId, fid),
            isNull(logEntry.deletedAt),
            inArray(logEntry.status, ["running", "paused"]),
            or(
              ...Object.entries(timerLimitsMs).map(([type, limit]) =>
                and(
                  eq(logEntry.type, type as keyof typeof timerLimitsMs),
                  lte(
                    logEntry.startedAt,
                    new Date(now.valueOf() - limit).toISOString(),
                  ),
                ),
              ),
            ),
          ),
        );
      let stopped = 0;
      for (const current of overdue) {
        if (!(current.type in timerLimitsMs)) continue;
        const limit = timerLimitsMs[current.type as keyof typeof timerLimitsMs];
        const endedAt = new Date(
          Date.parse(current.startedAt) + limit,
        ).toISOString();
        const details = JSON.parse(current.details) as Record<string, unknown>;
        const key = current.type === "breastfeed" ? "segments" : "pauses";
        const intervals = Array.isArray(details[key])
          ? (details[key] as Array<{ startedAt: string; endedAt?: string }>)
              .filter((interval) => interval.startedAt < endedAt)
              .map((interval) => ({
                ...interval,
                endedAt:
                  !interval.endedAt || interval.endedAt > endedAt
                    ? endedAt
                    : interval.endedAt,
              }))
          : [];
        details[key] = intervals;
        details.autoStopped = true;
        const intervalSeconds = intervals.reduce(
          (sum, interval) =>
            sum +
            Math.max(
              0,
              Math.floor(
                (Date.parse(interval.endedAt) -
                  Date.parse(interval.startedAt)) /
                  1000,
              ),
            ),
          0,
        );
        const durationSec =
          current.type === "breastfeed"
            ? intervalSeconds
            : Math.max(0, limit / 1000 - intervalSeconds);
        const updated = await db.transaction(async (tx) => {
          const rev = await bump(tx, fid);
          const [row] = await tx
            .update(logEntry)
            .set({
              status: "completed",
              endedAt,
              durationSec,
              details: JSON.stringify(details),
              updatedAt: now.toISOString(),
              updatedBy: userId,
              version: sql`${logEntry.version} + 1`,
              rev,
            })
            .where(
              and(
                eq(logEntry.id, current.id),
                eq(logEntry.version, current.version),
                isNull(logEntry.deletedAt),
              ),
            )
            .returning();
          if (!row) return false;
          await tx.insert(auditLog).values({
            id: createUuidV7(),
            familyId: fid,
            actorUserId: userId,
            entityType: "log_entry",
            entityId: current.id,
            action: "update",
            changes: JSON.stringify({
              autoStopped: true,
              status: "completed",
              endedAt,
              durationSec,
            }),
            at: now.toISOString(),
          });
          return true;
        });
        if (updated) stopped += 1;
      }
      res.json({ stopped });
    }),
  );

  router.post(
    "/logs/:id/timer/action",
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
      const parsed = TimerActionSchema.safeParse(req.body);
      if (!parsed.success)
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Timer action is invalid.",
        );
      const current = await db
        .select()
        .from(logEntry)
        .where(and(eq(logEntry.id, id), isNull(logEntry.deletedAt)))
        .get();
      if (!current || !(await membership(db, current.familyId, userId)))
        return void err(res, 404, "NOT_FOUND", "Timer not found.");
      if (
        current.type === "medicine" ||
        current.type === "bottle" ||
        current.type === "diaper" ||
        current.type === "mpasi"
      )
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "This entry does not support timers.",
        );
      const action = parsed.data.action;
      if (
        (action === "resume" && current.status !== "paused") ||
        (action !== "resume" && current.status !== "running")
      )
        return void err(
          res,
          409,
          "CONFLICT",
          "Timer state changed. Refresh and try again.",
        );
      if (action === "switch" && current.type !== "breastfeed")
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Only breastfeeding timers can switch sides.",
        );
      const serverNowMs = Date.now();
      const requestedAtMs = parsed.data.at ? Date.parse(parsed.data.at) : serverNowMs;
      const startMs = Date.parse(current.startedAt);
      const effectiveAtMs =
        !Number.isNaN(requestedAtMs) &&
        requestedAtMs >= startMs &&
        requestedAtMs <= serverNowMs + 5 * 60_000
          ? requestedAtMs
          : serverNowMs;
      const now = new Date(effectiveAtMs).toISOString();
      const details = JSON.parse(current.details) as Record<string, unknown>;
      const nextStatus: "running" | "paused" =
        action === "pause" ? "paused" : "running";
      if (current.type === "breastfeed") {
        const segments = Array.isArray(details.segments)
          ? (details.segments as Array<{
              side: "left" | "right";
              startedAt: string;
              endedAt?: string;
            }>)
          : [];
        if (action === "resume")
          segments.push({
            side: details.lastSide as "left" | "right",
            startedAt: now,
          });
        else {
          const index = lastOpenIndex(segments);
          if (index >= 0)
            segments[index] = { ...segments[index]!, endedAt: now };
          if (action === "switch") {
            const side = details.lastSide === "left" ? "right" : "left";
            details.lastSide = side;
            segments.push({ side, startedAt: now });
          }
        }
        details.segments = segments;
      } else {
        const pauses = Array.isArray(details.pauses)
          ? (details.pauses as Array<{ startedAt: string; endedAt?: string }>)
          : [];
        if (action === "pause") pauses.push({ startedAt: now });
        if (action === "resume") {
          const index = lastOpenIndex(pauses);
          if (index >= 0) pauses[index] = { ...pauses[index]!, endedAt: now };
        }
        details.pauses = pauses;
      }
      const result = await db.transaction(async (tx) => {
        const rev = await bump(tx, current.familyId);
        const [row] = await tx
          .update(logEntry)
          .set({
            status: nextStatus,
            details: JSON.stringify(details),
            updatedAt: now,
            updatedBy: userId,
            version: sql`${logEntry.version} + 1`,
            rev,
          })
          .where(
            and(eq(logEntry.id, id), eq(logEntry.version, current.version)),
          )
          .returning();
        if (!row) throw new Error("Timer changed concurrently.");
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: current.familyId,
          actorUserId: userId,
          entityType: "log_entry",
          entityId: id,
          action: "update",
          changes: JSON.stringify({ action, status: nextStatus }),
          at: now,
        });
        return row;
      });
      res.json({ ...result, details });
    }),
  );

  router.post(
    "/logs/:id/timer/stop",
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
        .where(and(eq(logEntry.id, id), isNull(logEntry.deletedAt)))
        .get();
      if (!current || !(await membership(db, current.familyId, userId)))
        return void err(res, 404, "NOT_FOUND", "Timer not found.");
      if (current.status !== "running" && current.status !== "paused")
        return void err(res, 409, "CONFLICT", "Timer is not running.");
      const stopParsed = StopTimerSchema.safeParse(req.body ?? {});
      if (!stopParsed.success)
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Invalid timer stop payload.",
        );
      const stopInput = stopParsed.data;
      const effectiveEndMs = stopInput.endedAt
        ? new Date(stopInput.endedAt).valueOf()
        : Date.now();
      if (
        effectiveEndMs > Date.now() + 5 * 60_000 ||
        effectiveEndMs < new Date(current.startedAt).valueOf()
      )
        return void err(res, 400, "VALIDATION_ERROR", "Stop time is invalid.");
      const now = new Date(effectiveEndMs).toISOString();
      const durationWall = Math.max(
        0,
        Math.floor(
          (effectiveEndMs - new Date(current.startedAt).valueOf()) / 1000,
        ),
      );
      const details = JSON.parse(current.details) as Record<string, unknown>;
      let durationSec = durationWall;
      let nextAmountMl = current.amountMl;
      if (current.type === "pumping") {
        if (stopInput.leftMl !== undefined) details.leftMl = stopInput.leftMl;
        if (stopInput.rightMl !== undefined)
          details.rightMl = stopInput.rightMl;
        if (stopInput.amountMl !== undefined) {
          nextAmountMl = stopInput.amountMl;
        } else if (
          stopInput.leftMl !== undefined ||
          stopInput.rightMl !== undefined
        ) {
          nextAmountMl =
            (typeof details.leftMl === "number" ? details.leftMl : 0) +
            (typeof details.rightMl === "number" ? details.rightMl : 0);
        }
      }
      if (current.type === "breastfeed") {
        const segments = Array.isArray(details.segments)
          ? (details.segments as Array<{
              side: "left" | "right";
              startedAt: string;
              endedAt?: string;
            }>)
          : [];
        const openIndex = lastOpenIndex(segments);
        if (openIndex >= 0)
          segments[openIndex] = { ...segments[openIndex]!, endedAt: now };
        durationSec = segments.reduce(
          (sum, segment) =>
            sum +
            Math.max(
              0,
              Math.floor(
                (new Date(segment.endedAt ?? now).valueOf() -
                  new Date(segment.startedAt).valueOf()) /
                  1000,
              ),
            ),
          0,
        );
        details.segments = segments;
      } else if (current.type === "sleep" || current.type === "pumping") {
        const pauses = Array.isArray(details.pauses)
          ? (details.pauses as Array<{ startedAt: string; endedAt?: string }>)
          : [];
        const openIndex = lastOpenIndex(pauses);
        if (openIndex >= 0)
          pauses[openIndex] = { ...pauses[openIndex]!, endedAt: now };
        durationSec = Math.max(
          0,
          durationWall -
            pauses.reduce(
              (sum, pause) =>
                sum +
                Math.max(
                  0,
                  Math.floor(
                    (new Date(pause.endedAt ?? now).valueOf() -
                      new Date(pause.startedAt).valueOf()) /
                      1000,
                  ),
                ),
              0,
            ),
        );
        details.pauses = pauses;
      }
      const stoppedDetails = JSON.stringify(details);
      const updated = await db.transaction(async (tx) => {
        const rev = await bump(tx, current.familyId);
        const [row] = await tx
          .update(logEntry)
          .set({
            status: "completed",
            endedAt: now,
            amountMl: nextAmountMl,
            durationSec,
            details: stoppedDetails,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${logEntry.version} + 1`,
            rev,
          })
          .where(and(eq(logEntry.id, id), eq(logEntry.status, current.status)))
          .returning();
        if (!row) throw new Error("Timer changed concurrently.");
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: current.familyId,
          actorUserId: userId,
          entityType: "log_entry",
          entityId: id,
          action: "update",
          changes: JSON.stringify({
            status: "completed",
            endedAt: now,
            durationSec,
          }),
          at: now,
        });
        return row;
      });
      res.json({ ...updated, details: JSON.parse(updated.details) });
    }),
  );
}
