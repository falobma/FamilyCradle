import { and, isNotNull, lt, lte, or, sql } from "drizzle-orm";
import type { createDatabase } from "./db/client.js";
import {
  apiRateLimit,
  auditLog,
  child,
  childMilestone,
  childVaccine,
  curhatDailySummary,
  curhatEntry,
  family,
  growthMeasurement,
  growthTarget,
  logEntry,
  mpasiFood,
} from "./db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];
const RESTORE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const CURHAT_RETENTION_DAYS = 7;
const CURHAT_RETENTION_MS = CURHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const AUDIT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

export async function purgeExpiredData(db: Database, now = new Date()) {
  const nowIso = now.toISOString();
  const softDeleteCutoff = new Date(
    now.valueOf() - RESTORE_WINDOW_MS,
  ).toISOString();
  const curhatCutoff = new Date(
    now.valueOf() - CURHAT_RETENTION_MS,
  ).toISOString();
  const curhatCutoffDate = curhatCutoff.slice(0, 10);
  const auditCutoff = new Date(
    now.valueOf() - AUDIT_RETENTION_MS,
  ).toISOString();

  await db.run(sql`PRAGMA foreign_keys = ON`);

  return db.transaction(async (tx) => {
    const deletedFamilies = await tx
      .delete(family)
      .where(
        and(
          isNotNull(family.deletedAt),
          isNotNull(family.purgeAfter),
          lte(family.purgeAfter, nowIso),
        ),
      )
      .returning({ id: family.id });

    const deletedChildren = await tx
      .delete(child)
      .where(
        and(
          isNotNull(child.deletedAt),
          isNotNull(child.purgeAfter),
          lte(child.purgeAfter, nowIso),
        ),
      )
      .returning({ id: child.id });

    const logs = await tx
      .delete(logEntry)
      .where(
        and(
          isNotNull(logEntry.deletedAt),
          lte(logEntry.deletedAt, softDeleteCutoff),
        ),
      );
    const growth = await tx
      .delete(growthMeasurement)
      .where(
        and(
          isNotNull(growthMeasurement.deletedAt),
          lte(growthMeasurement.deletedAt, softDeleteCutoff),
        ),
      );
    const targets = await tx
      .delete(growthTarget)
      .where(
        and(
          isNotNull(growthTarget.deletedAt),
          lte(growthTarget.deletedAt, softDeleteCutoff),
        ),
      );
    const vaccines = await tx
      .delete(childVaccine)
      .where(
        and(
          isNotNull(childVaccine.deletedAt),
          lte(childVaccine.deletedAt, softDeleteCutoff),
        ),
      );
    const milestones = await tx
      .delete(childMilestone)
      .where(
        and(
          isNotNull(childMilestone.deletedAt),
          lte(childMilestone.deletedAt, softDeleteCutoff),
        ),
      );
    const foods = await tx
      .delete(mpasiFood)
      .where(
        and(
          isNotNull(mpasiFood.deletedAt),
          lte(mpasiFood.deletedAt, softDeleteCutoff),
        ),
      );
    const curhatEntries = await tx
      .delete(curhatEntry)
      .where(
        or(
          and(
            isNotNull(curhatEntry.deletedAt),
            lte(curhatEntry.deletedAt, softDeleteCutoff),
          ),
          lte(curhatEntry.createdAt, curhatCutoff),
        ),
      );
    const curhatSummaries = await tx
      .delete(curhatDailySummary)
      .where(lt(curhatDailySummary.summaryDate, curhatCutoffDate));
    const audit = await tx
      .delete(auditLog)
      .where(lte(auditLog.at, auditCutoff));
    const staleRateLimits = await tx
      .delete(apiRateLimit)
      .where(
        lte(apiRateLimit.windowStartedAt, now.valueOf() - 24 * 60 * 60 * 1000),
      );

    return {
      purgedFamilies: deletedFamilies.length,
      purgedChildren: deletedChildren.length,
      purgedLogs: logs.rowsAffected,
      purgedGrowthMeasurements: growth.rowsAffected,
      purgedGrowthTargets: targets.rowsAffected,
      purgedVaccines: vaccines.rowsAffected,
      purgedMilestones: milestones.rowsAffected,
      purgedFoods: foods.rowsAffected,
      purgedCurhatEntries: curhatEntries.rowsAffected,
      purgedCurhatSummaries: curhatSummaries.rowsAffected,
      purgedAuditRows: audit.rowsAffected,
      purgedRateLimitRows: staleRateLimits.rowsAffected,
    };
  });
}
