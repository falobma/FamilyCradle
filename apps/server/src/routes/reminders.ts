import { isAllowedPushEndpoint } from "@familycradle/shared";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import type { createDatabase } from "../db/client.js";
import {
  child,
  family,
  familyMember,
  pushSubscription,
  reminderSetting,
} from "../db/schema.js";
import { createUuidV7 } from "../ids.js";
import type { Environment } from "../config.js";

type Database = ReturnType<typeof createDatabase>["db"];
const kinds = [
  "feed_interval",
  "pump_interval",
  "medicine",
  "vaccine",
  "timer",
] as const;
const SubscriptionSchema = z.strictObject({
  endpoint: z.string().url().max(2048),
  expirationTime: z.number().nullable().optional(),
  keys: z.strictObject({
    p256dh: z.string().min(20).max(200),
    auth: z.string().min(10).max(100),
  }),
});
const SettingsSchema = z.strictObject({
  familyId: z.string().uuid(),
  settings: z
    .array(
      z.strictObject({
        childId: z.string().uuid(),
        kind: z.enum(kinds),
        enabled: z.boolean(),
        intervalHours: z.number().int().min(1).max(12).nullable(),
        quietStart: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .nullable(),
        quietEnd: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .nullable(),
        ignoreQuietHours: z.boolean(),
        hideDetails: z.boolean(),
      }),
    )
    .min(1)
    .max(50),
});
const RemoveSubscriptionSchema = z.strictObject({
  endpoint: z.string().url().max(2048),
});

function currentUserId(response: Response) {
  const session = response.locals.session as
    { user?: { id?: unknown } } | undefined;
  return typeof session?.user?.id === "string" ? session.user.id : null;
}

function error(
  response: Response,
  status: number,
  code: string,
  message: string,
) {
  response.status(status).json({ error: { code, message } });
}

export function createReminderRouter(db: Database, environment: Environment) {
  const router = Router();

  router.get("/reminders", async (request, response, next) => {
    try {
      const userId = currentUserId(response);
      if (!userId) {
        error(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const familyId =
        typeof request.query.familyId === "string"
          ? request.query.familyId
          : "";
      if (!z.string().uuid().safeParse(familyId).success) {
        error(
          response,
          400,
          "VALIDATION_ERROR",
          "A valid family ID is required.",
        );
        return;
      }
      const member = await db
        .select({ id: familyMember.id })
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
      if (!member) {
        error(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      const [children, saved, subscriptions] = await Promise.all([
        db
          .select({ id: child.id, name: child.name })
          .from(child)
          .where(and(eq(child.familyId, familyId), isNull(child.deletedAt))),
        db
          .select()
          .from(reminderSetting)
          .where(
            and(
              eq(reminderSetting.userId, userId),
              eq(reminderSetting.familyId, familyId),
            ),
          ),
        db
          .select({
            id: pushSubscription.id,
            disabledAt: pushSubscription.disabledAt,
          })
          .from(pushSubscription)
          .where(eq(pushSubscription.userId, userId)),
      ]);
      const settings = children.flatMap((profile) =>
        kinds.map((kind) => {
          const row = saved.find(
            (item) => item.childId === profile.id && item.kind === kind,
          );
          return {
            childId: profile.id,
            childName: profile.name,
            kind,
            enabled:
              row?.enabled ?? ["medicine", "vaccine", "timer"].includes(kind),
            intervalHours:
              row?.intervalHours ??
              (["feed_interval", "pump_interval"].includes(kind) ? 3 : null),
            quietStart: row?.quietStart ?? null,
            quietEnd: row?.quietEnd ?? null,
            ignoreQuietHours: row?.ignoreQuietHours ?? false,
            hideDetails: row?.hideDetails ?? false,
          };
        }),
      );
      response.json({
        vapidPublicKey: environment.VAPID_PUBLIC_KEY ?? null,
        pushEnabled: subscriptions.some(
          (subscription) => !subscription.disabledAt,
        ),
        settings,
      });
    } catch (caught) {
      next(caught);
    }
  });

  router.put("/reminders", async (request, response, next) => {
    try {
      const userId = currentUserId(response);
      if (!userId) {
        error(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const parsed = SettingsSchema.safeParse(request.body);
      if (!parsed.success) {
        const detail = parsed.error.issues
          .map((issue) => {
            const path = issue.path.length ? `${issue.path.join(".")}: ` : "";
            return `${path}${issue.message}`;
          })
          .join("; ");
        error(
          response,
          400,
          "VALIDATION_ERROR",
          detail
            ? `Invalid reminder settings (${detail}).`
            : "Invalid reminder settings.",
        );
        return;
      }
      const { familyId, settings } = parsed.data;
      const membership = await db
        .select({ id: familyMember.id })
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
      if (!membership) {
        error(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }
      const childIds = [...new Set(settings.map((setting) => setting.childId))];
      const children = await db
        .select({ id: child.id })
        .from(child)
        .where(
          and(
            eq(child.familyId, familyId),
            isNull(child.deletedAt),
            inArray(child.id, childIds),
          ),
        );
      if (children.length !== childIds.length) {
        error(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        for (const setting of settings) {
          await tx
            .insert(reminderSetting)
            .values({
              id: createUuidV7(),
              userId,
              familyId,
              childId: setting.childId,
              kind: setting.kind,
              enabled: setting.enabled,
              intervalHours: setting.intervalHours,
              quietStart: setting.quietStart,
              quietEnd: setting.quietEnd,
              ignoreQuietHours: setting.ignoreQuietHours,
              hideDetails: setting.hideDetails,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [
                reminderSetting.userId,
                reminderSetting.childId,
                reminderSetting.kind,
              ],
              set: {
                enabled: setting.enabled,
                intervalHours: setting.intervalHours,
                quietStart: setting.quietStart,
                quietEnd: setting.quietEnd,
                ignoreQuietHours: setting.ignoreQuietHours,
                hideDetails: setting.hideDetails,
                updatedAt: now,
              },
            });
        }
      });
      response.status(204).end();
    } catch (caught) {
      next(caught);
    }
  });

  router.post("/push/subscriptions", async (request, response, next) => {
    try {
      const userId = currentUserId(response);
      if (!userId) {
        error(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const parsed = SubscriptionSchema.safeParse(request.body);
      if (!parsed.success || !isAllowedPushEndpoint(parsed.data.endpoint)) {
        error(response, 400, "VALIDATION_ERROR", "Invalid push subscription.");
        return;
      }
      if (
        !environment.VAPID_PUBLIC_KEY ||
        !environment.VAPID_PRIVATE_KEY ||
        !environment.VAPID_SUBJECT
      ) {
        error(
          response,
          503,
          "NOT_CONFIGURED",
          "Push notifications are not configured.",
        );
        return;
      }
      const now = new Date().toISOString();
      await db
        .insert(pushSubscription)
        .values({
          id: createUuidV7(),
          userId,
          endpoint: parsed.data.endpoint,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          failureCount: 0,
          disabledAt: null,
          createdAt: now,
          lastUsedAt: now,
        })
        .onConflictDoUpdate({
          target: pushSubscription.endpoint,
          set: {
            userId,
            p256dh: parsed.data.keys.p256dh,
            auth: parsed.data.keys.auth,
            failureCount: 0,
            disabledAt: null,
            lastUsedAt: now,
          },
        });
      response.status(201).json({ enabled: true });
    } catch (caught) {
      next(caught);
    }
  });

  router.delete("/push/subscriptions", async (request, response, next) => {
    try {
      const userId = currentUserId(response);
      if (!userId) {
        error(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const parsed = RemoveSubscriptionSchema.safeParse(request.body);
      if (!parsed.success) {
        error(response, 400, "VALIDATION_ERROR", "Invalid push subscription.");
        return;
      }
      await db
        .delete(pushSubscription)
        .where(
          and(
            eq(pushSubscription.userId, userId),
            eq(pushSubscription.endpoint, parsed.data.endpoint),
          ),
        );
      response.status(204).end();
    } catch (caught) {
      next(caught);
    }
  });

  return router;
}
