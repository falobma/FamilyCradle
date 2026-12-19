import {
  CreateFamilySchema,
  parseEnabledModules,
  primaryQuickActionsForModule,
  UpdateFamilySchema,
} from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { and, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Router } from "express";
import { getSuspendedFamilyMap } from "../../account-control.js";
import { resolveFamilyAiLimits } from "../../ai-cost.js";
import {
  DAILY_GLOBAL_LIMIT,
  DAILY_ON_DEMAND_LIMIT,
  WEEKLY_SUCCESSFUL_LIMIT,
} from "../insights/types.js";
import {
  auditLog,
  child,
  childPhoto,
  family,
  familyMember,
  familyRevCounter,
  logEntry,
  user,
  userProfile,
} from "../../db/schema.js";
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
  AiConsentSchema,
  ConfirmFamilyNameSchema,
  FAMILY_LIMIT,
  getMembership,
  parseQuickBottleMl,
  parseQuickLogActions,
  SOFT_DELETE_MS,
  validParam,
} from "./helpers.js";

export function registerFamilyCrudRoutes(router: Router, database: Database) {
  router.get(
    "/families",
    route(async (_request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const [memberships, suspendedMap] = await Promise.all([
        database
          .select({ member: familyMember, family })
          .from(familyMember)
          .innerJoin(family, eq(familyMember.familyId, family.id))
          .where(
            and(
              eq(familyMember.userId, userId),
              isNull(familyMember.removedAt),
              isNull(family.deletedAt),
            ),
          ),
        getSuspendedFamilyMap(database),
      ]);
      response.json({
        items: memberships.map(({ member, family: item }) => {
          const suspendState = suspendedMap.get(item.id);
          return {
            id: item.id,
            name: item.name,
            timezone: item.timezone,
            role: member.role,
            memberId: member.id,
            suspended: Boolean(suspendState?.suspended),
            suspendedReason: suspendState?.reason ?? null,
          };
        }),
      });
    }),
  );

  router.get(
    "/families/deleted",
    route(async (_request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const items = await database
        .select({
          id: family.id,
          name: family.name,
          timezone: family.timezone,
          role: familyMember.role,
          purgeAfter: family.purgeAfter,
        })
        .from(familyMember)
        .innerJoin(family, eq(familyMember.familyId, family.id))
        .where(
          and(
            eq(familyMember.userId, userId),
            isNull(familyMember.removedAt),
            isNotNull(family.deletedAt),
            gt(family.purgeAfter, new Date().toISOString()),
          ),
        );
      response.json({
        items: items.filter((item) => item.role !== "caregiver"),
      });
    }),
  );

  router.put(
    "/families/:fid/ai-consent",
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
      const body = parseBody(request, response, AiConsentSchema);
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

      const now = new Date().toISOString();
      const result = await database.transaction(async (transaction) => {
        const [changed] = await transaction
          .update(family)
          .set({
            aiConsent: body.enabled,
            aiConsentBy: userId,
            aiConsentAt: now,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${family.version} + 1`,
          })
          .where(
            and(
              eq(family.id, familyId),
              isNull(family.deletedAt),
              eq(family.aiConsent, !body.enabled),
              sql`exists (select 1 from ${familyMember} where ${familyMember.familyId} = ${family.id} and ${familyMember.userId} = ${userId} and ${familyMember.removedAt} is null and ${familyMember.role} in ('mom', 'dad'))`,
            ),
          )
          .returning();
        if (!changed) {
          const currentAccess = await transaction
            .select({ member: familyMember, family })
            .from(familyMember)
            .innerJoin(family, eq(familyMember.familyId, family.id))
            .where(
              and(
                eq(familyMember.familyId, familyId),
                eq(familyMember.userId, userId),
                isNull(familyMember.removedAt),
                isNull(family.deletedAt),
              ),
            )
            .get();
          if (!currentAccess) return { status: 404 as const };
          if (currentAccess.member.role === "caregiver")
            return { status: 403 as const };
          return { status: 200 as const, family: currentAccess.family };
        }

        const rev = await bumpFamilyRev(transaction, familyId);
        const [updated] = await transaction
          .update(family)
          .set({ rev })
          .where(eq(family.id, familyId))
          .returning();
        if (!updated)
          throw new Error("Family disappeared during consent update.");
        await transaction.insert(auditLog).values({
          id: createUuidV7(),
          familyId,
          actorUserId: userId,
          entityType: "family",
          entityId: familyId,
          action: "update",
          changes: JSON.stringify({ aiConsent: body.enabled }),
          at: now,
        });
        return { status: 200 as const, family: updated };
      });

      if (result.status === 404) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
      } else if (result.status === 403) {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
      } else {
        response.json({
          enabled: result.family.aiConsent,
          changedBy: result.family.aiConsentBy,
          changedAt: result.family.aiConsentAt,
          version: result.family.version,
          rev: result.family.rev,
        });
      }
    }),
  );

  router.post(
    "/families",
    route(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const body = parseBody(request, response, CreateFamilySchema);
      if (!body) return;

      const [profile] = await database
        .select({ timezone: userProfile.timezone })
        .from(userProfile)
        .where(eq(userProfile.userId, userId));
      const timezone = body.timezone ?? profile?.timezone ?? "Asia/Jakarta";
      try {
        new Intl.DateTimeFormat("en", { timeZone: timezone });
      } catch {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid IANA timezone.");
        return;
      }

      const currentFamilies = await database
        .select({ id: family.id })
        .from(familyMember)
        .innerJoin(family, eq(familyMember.familyId, family.id))
        .where(
          and(
            eq(familyMember.userId, userId),
            isNull(familyMember.removedAt),
            isNull(family.deletedAt),
          ),
        );
      if (currentFamilies.length >= FAMILY_LIMIT) {
        sendError(response, 409, "CONFLICT", "Family limit reached.");
        return;
      }

      const id = createUuidV7();
      const now = new Date().toISOString();
      await database.transaction(async (transaction) => {
        await transaction.insert(family).values({
          id,
          name: body.name,
          timezone,
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
          updatedBy: userId,
        });
        await transaction.insert(familyRevCounter).values({
          familyId: id,
          rev: 1,
        });
        await transaction.insert(familyMember).values({
          id: createUuidV7(),
          familyId: id,
          userId,
          role: body.myRole,
          joinedAt: now,
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
          updatedBy: userId,
        });
        await transaction
          .update(userProfile)
          .set({ lastActiveFamilyId: id, lastActiveChildId: null })
          .where(eq(userProfile.userId, userId));
      });

      response.status(201).json({
        id,
        name: body.name,
        timezone,
        myRole: body.myRole,
      });
    }),
  );

  router.get(
    "/families/:fid",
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
      const access = await getMembership(database, familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      const members = await database
        .select({
          id: familyMember.id,
          userId: familyMember.userId,
          role: familyMember.role,
          joinedAt: familyMember.joinedAt,
          displayName: userProfile.displayName,
          name: user.name,
        })
        .from(familyMember)
        .innerJoin(user, eq(familyMember.userId, user.id))
        .leftJoin(userProfile, eq(familyMember.userId, userProfile.userId))
        .where(
          and(
            eq(familyMember.familyId, familyId),
            isNull(familyMember.removedAt),
          ),
        );
      const childRows = await database
        .select({
          child,
          photoUpdatedAt: childPhoto.updatedAt,
        })
        .from(child)
        .leftJoin(childPhoto, eq(child.id, childPhoto.childId))
        .where(and(eq(child.familyId, familyId), isNull(child.deletedAt)))
        .orderBy(child.sortOrder);
      const children = childRows.map(({ child: item, photoUpdatedAt }) => ({
        ...item,
        hasPhoto: Boolean(photoUpdatedAt),
        photoUpdatedAt: photoUpdatedAt ?? null,
      }));
      const deletedChildren =
        access.member.role === "caregiver"
          ? []
          : await database
              .select()
              .from(child)
              .where(
                and(
                  eq(child.familyId, familyId),
                  isNotNull(child.deletedAt),
                  gt(child.purgeAfter, new Date().toISOString()),
                ),
              )
              .orderBy(child.sortOrder);
      const aiLimits = await resolveFamilyAiLimits(database, familyId, {
        onDemandLimit: DAILY_ON_DEMAND_LIMIT,
        globalLimit: DAILY_GLOBAL_LIMIT,
        weeklyLimit: WEEKLY_SUCCESSFUL_LIMIT,
      });
      response.json({
        ...access.family,
        aiAccess: {
          enabled: !aiLimits.aiPaused,
          reason: aiLimits.pauseReason,
          expiresAt: aiLimits.aiExpiresAt,
        },
        quickBottleMl: parseQuickBottleMl(access.family.quickBottleMl),
        quickLogActions: parseQuickLogActions(access.family.quickLogActions),
        enabledModules: parseEnabledModules(access.family.enabledModules),
        timezones: [
          ...new Set([
            ...Intl.supportedValuesOf("timeZone"),
            "UTC",
            access.family.timezone,
          ]),
        ].sort(),
        role: access.member.role,
        myRole: access.member.role,
        members: members.map((member) => ({
          id: member.id,
          userId: member.userId,
          role: member.role,
          joinedAt: member.joinedAt,
          displayName: member.displayName ?? member.name,
          isMe: member.userId === userId,
        })),
        children,
        deletedChildren,
      });
    }),
  );

  router.post(
    "/families/:fid/select",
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
      const access = await getMembership(database, familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      await database
        .update(userProfile)
        .set({ lastActiveFamilyId: familyId, lastActiveChildId: null })
        .where(eq(userProfile.userId, userId));
      response.json({ familyId });
    }),
  );

  router.patch(
    "/families/:fid",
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
      const body = parseBody(request, response, UpdateFamilySchema);
      if (!body) return;
      const access = await getMembership(database, familyId, userId);
      if (!access) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      const onlyQuickConfig = Object.keys(body).every(
        (key) => key === "quickBottleMl" || key === "quickLogActions",
      );
      if (access.member.role === "caregiver" && !onlyQuickConfig) {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      if (body.timezone) {
        try {
          new Intl.DateTimeFormat("en", { timeZone: body.timezone });
        } catch {
          sendError(
            response,
            400,
            "VALIDATION_ERROR",
            "Invalid IANA timezone.",
          );
          return;
        }
      }

      const now = new Date().toISOString();
      const prevModules = parseEnabledModules(access.family.enabledModules);
      const nextModules =
        body.enabledModules !== undefined
          ? parseEnabledModules(body.enabledModules)
          : null;

      // Guard against disabling timer-capable modules while a timer is running/paused
      const disabledTimerTypes: Array<"sleep" | "breastfeed" | "pumping"> = [];
      if (nextModules !== null) {
        for (const timerMod of ["sleep", "breastfeed", "pumping"] as const) {
          if (
            prevModules.includes(timerMod) &&
            !nextModules.includes(timerMod)
          ) {
            disabledTimerTypes.push(timerMod);
          }
        }
      }

      if (disabledTimerTypes.length > 0 && !body.stopRunningTimers) {
        const running = await database
          .select({ id: logEntry.id, type: logEntry.type })
          .from(logEntry)
          .where(
            and(
              eq(logEntry.familyId, familyId),
              isNull(logEntry.deletedAt),
              inArray(logEntry.status, ["running", "paused"]),
              inArray(logEntry.type, disabledTimerTypes),
            ),
          );
        if (running.length > 0) {
          const activeTimerTypes = [...new Set(running.map((r) => r.type))];
          response.status(409).json({
            error: {
              code: "ACTIVE_TIMERS",
              message:
                "Stop active timers before turning off those tracking modules.",
              activeTimerTypes,
            },
          });
          return;
        }
      }

      const updated = await database.transaction(async (transaction) => {
        if (body.defaultChildId) {
          const target = await transaction
            .select({ id: child.id })
            .from(child)
            .where(
              and(
                eq(child.id, body.defaultChildId),
                eq(child.familyId, familyId),
                isNull(child.deletedAt),
              ),
            )
            .get();
          if (!target) return null;
        }
        const rev = await bumpFamilyRev(transaction, familyId);

        // If confirmed, stop active timers for newly disabled modules cleanly
        if (disabledTimerTypes.length > 0 && body.stopRunningTimers) {
          const running = await transaction
            .select()
            .from(logEntry)
            .where(
              and(
                eq(logEntry.familyId, familyId),
                isNull(logEntry.deletedAt),
                inArray(logEntry.status, ["running", "paused"]),
                inArray(logEntry.type, disabledTimerTypes),
              ),
            );
          for (const timer of running) {
            const elapsedSec = Math.max(
              0,
              Math.floor((Date.parse(now) - Date.parse(timer.startedAt)) / 1000),
            );
            await transaction
              .update(logEntry)
              .set({
                status: "completed",
                endedAt: now,
                durationSec: elapsedSec,
                updatedAt: now,
                updatedBy: userId,
                version: sql`${logEntry.version} + 1`,
                rev,
              })
              .where(eq(logEntry.id, timer.id));
            await transaction.insert(auditLog).values({
              id: createUuidV7(),
              familyId,
              actorUserId: userId,
              entityType: "log_entry",
              entityId: timer.id,
              action: "update",
              changes: JSON.stringify({
                status: "completed",
                endedAt: now,
                stoppedByModuleDisable: true,
              }),
              at: now,
            });
          }
        }

        const { quickBottleMl, quickLogActions } = body;
        const rest = {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
          ...(body.pumpingSideMode !== undefined
            ? { pumpingSideMode: body.pumpingSideMode }
            : {}),
          ...(body.defaultChildId !== undefined
            ? { defaultChildId: body.defaultChildId }
            : {}),
        };

        // When re-enabling a module with no quick-log shortcuts yet, auto-add its primary shortcuts
        let effectiveQuickActions = quickLogActions;
        if (nextModules !== null && quickLogActions === undefined) {
          const newlyEnabled = nextModules.filter(
            (mod: TrackableModule) => !prevModules.includes(mod),
          );
          if (newlyEnabled.length > 0) {
            const currentActions = parseQuickLogActions(
              access.family.quickLogActions,
            );
            const merged = new Set(currentActions);
            for (const mod of newlyEnabled) {
              const primaries = primaryQuickActionsForModule(mod);
              if (!primaries.some((action) => merged.has(action))) {
                for (const action of primaries) merged.add(action);
              }
            }
            effectiveQuickActions = [...merged];
          }
        }

        const [row] = await transaction
          .update(family)
          .set({
            ...rest,
            ...(quickBottleMl
              ? { quickBottleMl: JSON.stringify(quickBottleMl) }
              : {}),
            ...(effectiveQuickActions !== undefined
              ? {
                  quickLogActions: JSON.stringify([
                    ...new Set(effectiveQuickActions),
                  ]),
                }
              : {}),
            ...(nextModules !== null
              ? { enabledModules: JSON.stringify(nextModules) }
              : {}),
            updatedAt: now,
            updatedBy: userId,
            version: sql`${family.version} + 1`,
            rev,
          })
          .where(and(eq(family.id, familyId), isNull(family.deletedAt)))
          .returning();

        if (row && nextModules !== null) {
          await transaction.insert(auditLog).values({
            id: createUuidV7(),
            familyId,
            actorUserId: userId,
            entityType: "family",
            entityId: familyId,
            action: "update",
            changes: JSON.stringify({ enabledModules: nextModules }),
            at: now,
          });
        }
        return row;
      });
      if (!updated) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Default child must be an active child in this family.",
        );
        return;
      }
      response.json({
        ...updated,
        quickBottleMl: parseQuickBottleMl(updated.quickBottleMl),
        quickLogActions: parseQuickLogActions(updated.quickLogActions),
        enabledModules: parseEnabledModules(updated.enabledModules),
      });
    }),
  );

  router.delete(
    "/families/:fid",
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
      const body = parseBody(request, response, ConfirmFamilyNameSchema);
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
      if (body.confirmName !== access.family.name) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Family name did not match.",
        );
        return;
      }
      const now = new Date();
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        await transaction
          .update(family)
          .set({
            deletedAt: now.toISOString(),
            purgeAfter: new Date(now.valueOf() + SOFT_DELETE_MS).toISOString(),
            updatedAt: now.toISOString(),
            updatedBy: userId,
            version: sql`${family.version} + 1`,
            rev,
          })
          .where(eq(family.id, familyId));
        await transaction
          .update(userProfile)
          .set({ lastActiveFamilyId: null, lastActiveChildId: null })
          .where(
            and(
              eq(userProfile.userId, userId),
              eq(userProfile.lastActiveFamilyId, familyId),
            ),
          );
      });
      response.status(204).end();
    }),
  );

  router.post(
    "/families/:fid/restore",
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
      const access = await getMembership(database, familyId, userId, true);
      if (!access || !access.family.deletedAt) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      if (access.member.role === "caregiver") {
        sendError(response, 403, "FORBIDDEN", "Parent permission required.");
        return;
      }
      if (
        !access.family.purgeAfter ||
        access.family.purgeAfter <= new Date().toISOString()
      ) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      await database.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, familyId);
        await transaction
          .update(family)
          .set({
            deletedAt: null,
            purgeAfter: null,
            updatedAt: new Date().toISOString(),
            updatedBy: userId,
            version: sql`${family.version} + 1`,
            rev,
          })
          .where(eq(family.id, familyId));
      });
      response.json({ id: familyId, restored: true });
    }),
  );
}
