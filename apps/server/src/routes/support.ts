import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { isMissingTableError } from "../ai-cost.js";
import {
  family,
  familyMember,
  supporterNote,
  systemSupportConfig,
} from "../db/schema.js";
import { createUuidV7 } from "../ids.js";
import {
  parseBody,
  routeHandler as handler,
  sendError,
  sessionUserId,
} from "./_shared.js";
import type { Database } from "./_shared.js";

export const GLOBAL_SUPPORT_CONFIG_ID = "global";

export type PublicSupportConfig = {
  enabled: boolean;
  merchantName: string;
  nmid: string | null;
  qrisImageData: string | null;
  noteEn: string | null;
  noteId: string | null;
  updatedAt: string;
};

const SupporterScreenshotSchema = z
  .string()
  .trim()
  .max(750_000)
  .refine(
    (value) =>
      /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value),
    {
      message: "Screenshot must be a valid PNG, JPEG, or WebP image.",
    },
  );

const SupporterNoteInputSchema = z.strictObject({
  senderName: z.string().trim().min(1).max(60),
  amountIdr: z.number().int().min(1_000).max(100_000_000).nullable().optional(),
  message: z.string().trim().min(1).max(240),
  screenshotData: SupporterScreenshotSchema.nullable().optional(),
  familyId: z.string().uuid().nullable().optional(),
});

export async function getPublicSupportConfig(
  db: Database,
): Promise<PublicSupportConfig> {
  const fallback: PublicSupportConfig = {
    enabled: true,
    merchantName: "FamilyCradle",
    nmid: null,
    qrisImageData: null,
    noteEn: null,
    noteId: null,
    updatedAt: new Date(0).toISOString(),
  };
  try {
    const row = await db
      .select({
        enabled: systemSupportConfig.enabled,
        merchantName: systemSupportConfig.merchantName,
        nmid: systemSupportConfig.nmid,
        qrisImageData: systemSupportConfig.qrisImageData,
        noteEn: systemSupportConfig.noteEn,
        noteId: systemSupportConfig.noteId,
        updatedAt: systemSupportConfig.updatedAt,
      })
      .from(systemSupportConfig)
      .where(eq(systemSupportConfig.id, GLOBAL_SUPPORT_CONFIG_ID))
      .get();
    if (!row) return fallback;
    return {
      enabled: row.enabled,
      merchantName: row.merchantName || "FamilyCradle",
      nmid: row.nmid ?? null,
      qrisImageData: row.qrisImageData ?? null,
      noteEn: row.noteEn ?? null,
      noteId: row.noteId ?? null,
      updatedAt: row.updatedAt,
    };
  } catch (error) {
    if (isMissingTableError(error, "system_support_config")) {
      return fallback;
    }
    throw error;
  }
}

export function createSupportRouter(
  db: Database,
  options: { now?: () => Date } = {},
) {
  const router = Router();
  const getNow = options.now ?? (() => new Date());

  router.post(
    "/support/notes",
    handler(async (request: Request, response: Response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }

      const supportConfig = await getPublicSupportConfig(db);
      if (!supportConfig.enabled) {
        sendError(
          response,
          403,
          "SUPPORT_DISABLED",
          "The support feature is currently disabled.",
        );
        return;
      }

      const input = parseBody(request, response, SupporterNoteInputSchema);
      if (!input) return;

      const now = getNow();
      const nowIso = now.toISOString();
      const dayAgoIso = new Date(
        now.getTime() - 24 * 60 * 60 * 1000,
      ).toISOString();

      const recentCountRow = await db
        .select({ count: sql<number>`count(*)` })
        .from(supporterNote)
        .where(
          and(
            eq(supporterNote.userId, userId),
            gte(supporterNote.createdAt, dayAgoIso),
          ),
        )
        .get();
      if (Number(recentCountRow?.count ?? 0) >= 5) {
        sendError(
          response,
          429,
          "RATE_LIMITED",
          "You have already sent several thank-you notes today. Please try again tomorrow.",
        );
        return;
      }

      let resolvedFamilyId: string | null;
      if (input.familyId) {
        const member = await db
          .select({ familyId: familyMember.familyId })
          .from(familyMember)
          .innerJoin(family, eq(family.id, familyMember.familyId))
          .where(
            and(
              eq(familyMember.familyId, input.familyId),
              eq(familyMember.userId, userId),
              isNull(familyMember.removedAt),
              isNull(family.deletedAt),
            ),
          )
          .get();
        resolvedFamilyId = member?.familyId ?? null;
      } else {
        const firstFamily = await db
          .select({ familyId: familyMember.familyId })
          .from(familyMember)
          .innerJoin(family, eq(family.id, familyMember.familyId))
          .where(
            and(
              eq(familyMember.userId, userId),
              isNull(familyMember.removedAt),
              isNull(family.deletedAt),
            ),
          )
          .get();
        resolvedFamilyId = firstFamily?.familyId ?? null;
      }

      const record = {
        id: createUuidV7(),
        userId,
        familyId: resolvedFamilyId,
        senderName: input.senderName,
        amountIdr: input.amountIdr ?? null,
        message: input.message,
        screenshotData: input.screenshotData ?? null,
        status: "unread" as const,
        adminNote: null,
        acknowledgedBy: null,
        acknowledgedAt: null,
        createdAt: nowIso,
      };

      await db.insert(supporterNote).values(record);

      response.status(201).json({
        note: {
          id: record.id,
          senderName: record.senderName,
          amountIdr: record.amountIdr,
          message: record.message,
          hasScreenshot: Boolean(record.screenshotData),
          createdAt: record.createdAt,
        },
      });
    }),
  );

  return router;
}
