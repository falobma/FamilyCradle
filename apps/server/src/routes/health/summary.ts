import { UuidSchema } from "@familycradle/shared";
import { and, desc, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Router } from "express";
import { growthMeasurement, logEntry } from "../../db/schema.js";
import {
  calculateMilkTarget,
  calculateWakeWindow,
  correctedAgeDays,
  correctedAgeMonths,
  correctedAgeRemainderDays,
  familyDate,
} from "../../health/rules.js";
import {
  routeHandler as handler,
  routeParam,
  sendError,
  sessionUserId,
} from "../_shared.js";
import type { Database } from "../_shared.js";
import { getAccess } from "./helpers.js";

export function registerSummaryRoutes(router: Router, database: Database) {
  router.get(
    "/children/:cid/health-summary",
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
      const now = new Date().toISOString();
      const [measurements, bottleEntries, sleepEntries] = await Promise.all([
        database
          .select()
          .from(growthMeasurement)
          .where(
            and(
              eq(growthMeasurement.familyId, access.profile.familyId),
              eq(growthMeasurement.childId, cid),
              isNull(growthMeasurement.deletedAt),
            ),
          )
          .orderBy(desc(growthMeasurement.measuredAt)),
        database
          .select()
          .from(logEntry)
          .where(
            and(
              eq(logEntry.familyId, access.profile.familyId),
              eq(logEntry.childId, cid),
              inArray(logEntry.type, ["bottle", "breastfeed"]),
              isNull(logEntry.deletedAt),
              gt(
                logEntry.startedAt,
                new Date(Date.now() - 4 * 86_400_000).toISOString(),
              ),
            ),
          ),
        database
          .select({ endedAt: logEntry.endedAt })
          .from(logEntry)
          .where(
            and(
              eq(logEntry.familyId, access.profile.familyId),
              eq(logEntry.childId, cid),
              eq(logEntry.type, "sleep"),
              eq(logEntry.status, "completed"),
              isNull(logEntry.deletedAt),
              isNotNull(logEntry.endedAt),
            ),
          )
          .orderBy(desc(logEntry.endedAt))
          .limit(1),
      ]);
      const today = familyDate(now, access.familyTimezone);
      const milkTarget = calculateMilkTarget({
        child: access.profile,
        measurements,
        bottleEntries,
        now,
        timeZone: access.familyTimezone,
      });
      const wakeWindow = calculateWakeWindow(
        access.profile,
        sleepEntries[0]?.endedAt ?? null,
        `${today}T00:00:00.000Z`,
      );
      response.json({
        childId: cid,
        today,
        ageDays: correctedAgeDays(access.profile, today),
        correctedAgeMonths: correctedAgeMonths(access.profile, today),
        correctedAgeRemainderDays: correctedAgeRemainderDays(
          access.profile,
          today,
        ),
        isPremature: (access.profile.gestationalAgeWeeks ?? 40) < 37,
        milkTarget,
        wakeWindow,
      });
    }),
  );
}
