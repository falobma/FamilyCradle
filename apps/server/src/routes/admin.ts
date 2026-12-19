import { parseEnabledModules } from "@familycradle/shared";
import { and, desc, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  GLOBAL_AI_CONFIG_ID,
  USD_TO_IDR,
  getEffectiveSystemAiDefaults,
  isMissingAiUsageEventTableError,
  isMissingTableError,
  resolveAiCost,
  type AiCostSource,
  type AiFeature,
  type AiOnExpiryBehavior,
} from "../ai-cost.js";
import { adminDeleteUserAccount } from "../account-deletion.js";
import {
  GLOBAL_SUPPORT_CONFIG_ID,
  getPublicSupportConfig,
} from "./support.js";
import {
  account,
  aiInsight,
  aiUsage,
  aiUsageEvent,
  apiRateLimit,
  auditLog,
  authEmailRateLimit,
  careSchedule,
  child,
  childMilestone,
  childPhoto,
  childVaccine,
  curhatAudio,
  curhatDailySummary,
  curhatEntry,
  family,
  familyAccountControl,
  familyAiOverride,
  familyInvite,
  familyMember,
  growthMeasurement,
  growthPhoto,
  inviteRateLimit,
  logEntry,
  medicinePlan,
  mpasiFood,
  notificationLog,
  pushSubscription,
  rateLimit,
  reminderSetting,
  session,
  supporterNote,
  systemAiConfig,
  systemBanner,
  systemSupportConfig,
  user,
  userAccountControl,
  userProfile,
} from "../db/schema.js";
import {
  isSuperAdminEmail,
  isVerifiedSuperAdmin,
  parseSuperAdminEmails,
} from "../super-admin.js";
import {
  parseBody,
  routeHandler as handler,
  routeParam,
  sendError,
  sessionUserId,
} from "./_shared.js";
import type { Database } from "./_shared.js";
import { currentWeek, dateParts } from "./insights/metrics.js";
import {
  DAILY_GLOBAL_LIMIT,
  DAILY_ON_DEMAND_LIMIT,
  WEEKLY_SUCCESSFUL_LIMIT,
} from "./insights/types.js";

export type AdminRangeKey = "7d" | "30d" | "90d" | "all";
export type BannerTone = "info" | "warning" | "maintenance" | "release";

export type PublicAnnouncementBanner = {
  enabled: boolean;
  tone: BannerTone;
  title: string;
  message: string;
  linkLabel: string | null;
  linkUrl: string | null;
  dismissible: boolean;
  updatedAt: string;
};

const GLOBAL_BANNER_ID = "global";

const LOG_TYPES = [
  "bottle",
  "breastfeed",
  "diaper",
  "sleep",
  "mpasi",
  "pumping",
  "medicine",
  "symptom",
] as const;

const TRACKABLE_MODULES = [
  "breastfeed",
  "bottle",
  "pumping",
  "diaper",
  "sleep",
  "mpasi",
  "illness",
] as const;

const AI_FEATURES: AiFeature[] = ["insight", "curhat_reply", "curhat_summary"];

const SafeLinkUrlSchema = z
  .string()
  .trim()
  .max(300)
  .refine(
    (value) =>
      value === "" ||
      value.startsWith("/") ||
      value.startsWith("https://") ||
      value.startsWith("http://"),
    { message: "Link URL must start with '/', 'https://', or 'http://'." },
  );

const IsoTimestampSchema = z
  .string()
  .trim()
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Must be a valid ISO timestamp.",
  });

const FamilyAiOverrideInputSchema = z
  .strictObject({
    aiPaused: z.boolean().default(false),
    dailyOnDemandLimit: z
      .number()
      .int()
      .min(0)
      .max(10_000)
      .nullable()
      .optional(),
    dailyGlobalLimit: z
      .number()
      .int()
      .min(0)
      .max(50_000)
      .nullable()
      .optional(),
    weeklyInsightLimit: z
      .number()
      .int()
      .min(0)
      .max(1_000)
      .nullable()
      .optional(),
    bonusCredits: z.number().int().min(0).max(100_000).optional(),
    aiExpiresAt: IsoTimestampSchema.nullable().optional(),
    onExpiry: z.enum(["disable_ai", "revert_to_default"]).optional(),
    note: z.string().trim().max(200).nullable().optional(),
  })
  .refine(
    (input) =>
      input.dailyOnDemandLimit === null ||
      input.dailyOnDemandLimit === undefined ||
      input.dailyGlobalLimit === null ||
      input.dailyGlobalLimit === undefined ||
      input.dailyGlobalLimit >= input.dailyOnDemandLimit,
    {
      path: ["dailyGlobalLimit"],
      message:
        "Daily global limit must be greater than or equal to daily on-demand limit.",
    },
  );

const FamilyAiUsageActionSchema = z.strictObject({
  deltaBonusCredits: z.number().int().min(-10_000).max(10_000).optional(),
  resetTodayCounters: z.boolean().optional(),
  resetWeeklyInsights: z.boolean().optional(),
});

const SystemAiConfigInputSchema = z
  .strictObject({
    defaultFreeAiEnabled: z.boolean(),
    dailyOnDemandLimit: z
      .number()
      .int()
      .min(0)
      .max(10_000)
      .nullable()
      .optional(),
    dailyGlobalLimit: z
      .number()
      .int()
      .min(0)
      .max(50_000)
      .nullable()
      .optional(),
    weeklyInsightLimit: z
      .number()
      .int()
      .min(0)
      .max(1_000)
      .nullable()
      .optional(),
  })
  .refine(
    (input) =>
      input.dailyOnDemandLimit === null ||
      input.dailyOnDemandLimit === undefined ||
      input.dailyGlobalLimit === null ||
      input.dailyGlobalLimit === undefined ||
      input.dailyGlobalLimit >= input.dailyOnDemandLimit,
    {
      path: ["dailyGlobalLimit"],
      message:
        "Daily global limit must be greater than or equal to daily on-demand limit.",
    },
  );

const UserStatusInputSchema = z.strictObject({
  disabled: z.boolean(),
  reason: z.string().trim().max(240).nullable().optional(),
});

const DeleteUserInputSchema = z.strictObject({
  soleFamilyMode: z
    .enum(["block", "soft_delete", "hard_delete"])
    .default("block"),
});

const FamilyStatusInputSchema = z.strictObject({
  suspended: z.boolean(),
  reason: z.string().trim().max(240).nullable().optional(),
});

const QrisImageDataSchema = z
  .string()
  .trim()
  .max(700_000)
  .refine(
    (value) =>
      /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value),
    {
      message: "QRIS image must be a valid PNG, JPEG, or WebP data URL.",
    },
  );

const SupportConfigInputSchema = z.strictObject({
  enabled: z.boolean().default(true),
  merchantName: z.string().trim().min(1).max(80).default("FamilyCradle"),
  nmid: z.string().trim().max(64).nullable().optional(),
  qrisImageData: QrisImageDataSchema.nullable().optional(),
  noteEn: z.string().trim().max(500).nullable().optional(),
  noteId: z.string().trim().max(500).nullable().optional(),
});

const UpdateSupporterNoteInputSchema = z.strictObject({
  status: z.enum(["unread", "acknowledged"]),
  adminNote: z.string().trim().max(240).nullable().optional(),
});

const SystemBannerInputSchema = z
  .strictObject({
    enabled: z.boolean(),
    tone: z.enum(["info", "warning", "maintenance", "release"]).default("info"),
    title: z.string().trim().max(120).default(""),
    message: z.string().trim().max(500).default(""),
    linkLabel: z.string().trim().max(60).nullable().optional(),
    linkUrl: SafeLinkUrlSchema.nullable().optional(),
    dismissible: z.boolean().default(true),
  })
  .refine(
    (input) =>
      !input.enabled || input.title.length > 0 || input.message.length > 0,
    {
      path: ["message"],
      message: "An enabled banner needs a title or message.",
    },
  );

function parseRange(raw: unknown): {
  key: AdminRangeKey;
  days: number | null;
  trendDays: number;
} {
  if (raw === "7d") return { key: "7d", days: 7, trendDays: 7 };
  if (raw === "90d") return { key: "90d", days: 90, trendDays: 90 };
  if (raw === "all") return { key: "all", days: null, trendDays: 30 };
  return { key: "30d", days: 30, trendDays: 30 };
}

function roundUsd(value: number): number {
  return Number(value.toFixed(6));
}

function roundIdr(usd: number): number {
  return Number((usd * USD_TO_IDR).toFixed(2));
}

function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Number(((part / whole) * 100).toFixed(1));
}

function maskRateLimitKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 10) return `${trimmed.slice(0, 4)}…`;
  return `${trimmed.slice(0, 8)}…${trimmed.slice(-4)}`;
}

function parseLegacyCurhatUsage(raw: string | null | undefined): {
  model: string;
  promptTokens: number;
  completionTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number;
  costSource: AiCostSource;
} | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      model?: unknown;
      inputTokens?: unknown;
      outputTokens?: unknown;
      thinkingTokens?: unknown;
      totalTokens?: unknown;
      costUsd?: unknown;
      costSource?: unknown;
    };
    const promptTokens =
      typeof parsed.inputTokens === "number"
        ? Math.max(0, Math.round(parsed.inputTokens))
        : 0;
    const completionTokens =
      typeof parsed.outputTokens === "number"
        ? Math.max(0, Math.round(parsed.outputTokens))
        : 0;
    const thinkingTokens =
      typeof parsed.thinkingTokens === "number"
        ? Math.max(0, Math.round(parsed.thinkingTokens))
        : 0;
    const totalTokens = Math.max(
      promptTokens + completionTokens + thinkingTokens,
      typeof parsed.totalTokens === "number"
        ? Math.round(parsed.totalTokens)
        : 0,
    );
    const exactCost =
      typeof parsed.costUsd === "number" && Number.isFinite(parsed.costUsd)
        ? parsed.costUsd
        : null;
    const resolved = resolveAiCost({
      exactCostUsd: exactCost,
      promptTokens,
      completionTokens,
      thinkingTokens,
    });
    const explicitSource: AiCostSource =
      parsed.costSource === "exact" || parsed.costSource === "estimated"
        ? parsed.costSource
        : resolved.costSource;
    return {
      model:
        typeof parsed.model === "string" && parsed.model.trim()
          ? parsed.model.trim()
          : "unknown",
      promptTokens,
      completionTokens,
      thinkingTokens,
      totalTokens,
      costUsd: resolved.costUsd,
      costSource: explicitSource,
    };
  } catch {
    return null;
  }
}

function buildDateAxis(now: Date, trendDays: number): string[] {
  const days: string[] = [];
  const base = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  for (let offset = trendDays - 1; offset >= 0; offset -= 1) {
    const dayDate = new Date(base - offset * 24 * 60 * 60 * 1000);
    days.push(dayDate.toISOString().slice(0, 10));
  }
  return days;
}

export async function getSystemBanner(
  db: Database,
): Promise<PublicAnnouncementBanner | null> {
  try {
    const row = await db
      .select({
        enabled: systemBanner.enabled,
        tone: systemBanner.tone,
        title: systemBanner.title,
        message: systemBanner.message,
        linkLabel: systemBanner.linkLabel,
        linkUrl: systemBanner.linkUrl,
        dismissible: systemBanner.dismissible,
        updatedAt: systemBanner.updatedAt,
      })
      .from(systemBanner)
      .where(eq(systemBanner.id, GLOBAL_BANNER_ID))
      .get();
    if (!row) return null;
    return {
      enabled: row.enabled,
      tone: row.tone,
      title: row.title,
      message: row.message,
      linkLabel: row.linkLabel ?? null,
      linkUrl: row.linkUrl ?? null,
      dismissible: row.dismissible,
      updatedAt: row.updatedAt,
    };
  } catch (error) {
    if (isMissingTableError(error, "system_banner")) {
      return null;
    }
    throw error;
  }
}

type UnifiedAiEvent = {
  id: string;
  familyId: string;
  userId: string | null;
  feature: AiFeature;
  model: string;
  promptTokens: number;
  completionTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number;
  costSource: AiCostSource;
  createdAt: string;
};

export function createAdminRouter(
  db: Database,
  options: {
    superAdminEmails?: ReadonlySet<string>;
    now?: () => Date;
    aiDefaults?: {
      dailyOnDemandLimit: number;
      dailyGlobalLimit: number;
      weeklyInsightLimit: number;
    };
  } = {},
) {
  const router = Router();
  const superAdminEmails = options.superAdminEmails ?? parseSuperAdminEmails();
  const getNow = options.now ?? (() => new Date());
  const aiDefaults = {
    dailyOnDemandLimit:
      options.aiDefaults?.dailyOnDemandLimit ?? DAILY_ON_DEMAND_LIMIT,
    dailyGlobalLimit:
      options.aiDefaults?.dailyGlobalLimit ?? DAILY_GLOBAL_LIMIT,
    weeklyInsightLimit:
      options.aiDefaults?.weeklyInsightLimit ?? WEEKLY_SUCCESSFUL_LIMIT,
  };

  async function requireSuperAdmin(response: Response) {
    const currentUserId = sessionUserId(response);
    if (!currentUserId) {
      sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
      return null;
    }
    const superAdminCheck = await isVerifiedSuperAdmin(
      db,
      currentUserId,
      superAdminEmails,
    );
    if (!superAdminCheck.ok) {
      sendError(response, 403, "FORBIDDEN", "Super admin access required.");
      return null;
    }
    return { userId: currentUserId, email: superAdminCheck.email };
  }

  router.get(
    "/admin/overview",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const now = getNow();
      const nowIso = now.toISOString();
      const range = parseRange(request.query.range);
      const rangeStartDate =
        range.days !== null
          ? new Date(now.getTime() - range.days * 24 * 60 * 60 * 1000)
          : null;
      const rangeStartIso = rangeStartDate
        ? rangeStartDate.toISOString()
        : "1970-01-01T00:00:00.000Z";
      const rangeStartMs = rangeStartDate ? rangeStartDate.getTime() : 0;
      const last24hIso = new Date(
        now.getTime() - 24 * 60 * 60 * 1000,
      ).toISOString();
      const last7dIso = new Date(
        now.getTime() - 7 * 24 * 60 * 60 * 1000,
      ).toISOString();
      const last30dIso = new Date(
        now.getTime() - 30 * 24 * 60 * 60 * 1000,
      ).toISOString();
      const dateAxis = buildDateAxis(now, range.trendDays);
      const trendStartIso = `${dateAxis[0] ?? nowIso.slice(0, 10)}T00:00:00.000Z`;
      const recentQuotaWindowDate = new Date(
        now.getTime() - 2 * 24 * 60 * 60 * 1000,
      )
        .toISOString()
        .slice(0, 10);

      const [
        allUsers,
        userProfilesRows,
        accountProviderRows,
        activeSessionsCountRow,
        totalSessionsCountRow,
        userLastSessions,
        allFamilies,
        activeMembers,
        allInvites,
        allChildren,
        logsByFamilyRows,
        logsByTypeRows,
        logsDailyRows,
        logsLast24hRow,
        logsByUserRows,
        growthCountRow,
        vaccinesGivenCountRow,
        milestonesAchievedCountRow,
        medicinePlansCountRow,
        mpasiFoodsCountRow,
        curhatEntriesCountRow,
        curhatSummariesCountRow,
        aiInsightsCountRow,
        auditLogCountRow,
        activeScheduleFamiliesRows,
        activeMedicineFamiliesRows,
        pushSubscriptionsRows,
        reminderSettingsRows,
        notificationStatsRow,
        childPhotoStorageRow,
        growthPhotoStorageRow,
        curhatAudioStorageRow,
        authEmailRateRows,
        apiRateRows,
        inviteRateRows,
        coreRateRows,
        aiUsageEventRows,
        allAiInsightRows,
        legacyCurhatRows,
        aiQuotaByFamilyRows,
        recentDailyQuotaRows,
        aiOverrideRows,
        bannerRow,
        userControlRows,
        familyControlRows,
        effectiveSystemAi,
        supportConfigRow,
        supporterNoteRows,
      ] = await Promise.all([
        db
          .select({
            id: user.id,
            name: user.name,
            email: user.email,
            emailVerified: user.emailVerified,
            createdAt: user.createdAt,
            termsAccepted: user.termsAccepted,
            privacyAccepted: user.privacyAccepted,
            adultConfirmed: user.adultConfirmed,
            authorizedCaregiver: user.authorizedCaregiver,
            tosVersion: user.tosVersion,
          })
          .from(user)
          .orderBy(desc(user.createdAt)),
        db
          .select({
            userId: userProfile.userId,
            language: userProfile.language,
            nightMode: userProfile.nightMode,
            timezone: userProfile.timezone,
          })
          .from(userProfile),
        db
          .select({
            userId: account.userId,
            providerId: account.providerId,
          })
          .from(account),
        db
          .select({ count: sql<number>`count(*)` })
          .from(session)
          .where(gt(session.expiresAt, now))
          .get(),
        db.select({ count: sql<number>`count(*)` }).from(session).get(),
        db
          .select({
            userId: session.userId,
            lastSessionAt: sql<number>`max(${session.createdAt})`,
          })
          .from(session)
          .groupBy(session.userId),
        db
          .select({
            id: family.id,
            name: family.name,
            timezone: family.timezone,
            aiConsent: family.aiConsent,
            enabledModules: family.enabledModules,
            createdBy: family.createdBy,
            createdAt: family.createdAt,
            updatedAt: family.updatedAt,
            deletedAt: family.deletedAt,
            purgeAfter: family.purgeAfter,
          })
          .from(family),
        db
          .select({
            familyId: familyMember.familyId,
            userId: familyMember.userId,
            role: familyMember.role,
          })
          .from(familyMember)
          .where(isNull(familyMember.removedAt)),
        db
          .select({
            id: familyInvite.id,
            expiresAt: familyInvite.expiresAt,
            usedAt: familyInvite.usedAt,
            revokedAt: familyInvite.revokedAt,
          })
          .from(familyInvite),
        db
          .select({
            id: child.id,
            familyId: child.familyId,
            createdAt: child.createdAt,
            deletedAt: child.deletedAt,
            purgeAfter: child.purgeAfter,
          })
          .from(child),
        db
          .select({
            familyId: logEntry.familyId,
            totalLogs: sql<number>`count(*)`,
            logsInRange: sql<number>`sum(case when ${logEntry.createdAt} >= ${rangeStartIso} then 1 else 0 end)`,
            logsLast24h: sql<number>`sum(case when ${logEntry.createdAt} >= ${last24hIso} then 1 else 0 end)`,
            logsLast7d: sql<number>`sum(case when ${logEntry.createdAt} >= ${last7dIso} then 1 else 0 end)`,
            logsLast30d: sql<number>`sum(case when ${logEntry.createdAt} >= ${last30dIso} then 1 else 0 end)`,
            lastLogAt: sql<string | null>`max(${logEntry.createdAt})`,
          })
          .from(logEntry)
          .where(isNull(logEntry.deletedAt))
          .groupBy(logEntry.familyId),
        db
          .select({
            type: logEntry.type,
            count: sql<number>`count(*)`,
            countInRange: sql<number>`sum(case when ${logEntry.createdAt} >= ${rangeStartIso} then 1 else 0 end)`,
          })
          .from(logEntry)
          .where(isNull(logEntry.deletedAt))
          .groupBy(logEntry.type),
        db
          .select({
            day: sql<string>`substr(${logEntry.createdAt}, 1, 10)`,
            count: sql<number>`count(*)`,
          })
          .from(logEntry)
          .where(
            and(
              isNull(logEntry.deletedAt),
              sql`${logEntry.createdAt} >= ${trendStartIso}`,
            ),
          )
          .groupBy(sql`substr(${logEntry.createdAt}, 1, 10)`),
        db
          .select({ count: sql<number>`count(*)` })
          .from(logEntry)
          .where(
            and(
              isNull(logEntry.deletedAt),
              sql`${logEntry.createdAt} >= ${last24hIso}`,
            ),
          )
          .get(),
        db
          .select({
            userId: logEntry.createdBy,
            totalLogs: sql<number>`count(*)`,
            distinctDays: sql<number>`count(distinct substr(${logEntry.createdAt}, 1, 10))`,
            logsLast24h: sql<number>`sum(case when ${logEntry.createdAt} >= ${last24hIso} then 1 else 0 end)`,
            logsLast7d: sql<number>`sum(case when ${logEntry.createdAt} >= ${last7dIso} then 1 else 0 end)`,
            logsLast30d: sql<number>`sum(case when ${logEntry.createdAt} >= ${last30dIso} then 1 else 0 end)`,
          })
          .from(logEntry)
          .where(isNull(logEntry.deletedAt))
          .groupBy(logEntry.createdBy),
        db
          .select({ count: sql<number>`count(*)` })
          .from(growthMeasurement)
          .where(isNull(growthMeasurement.deletedAt))
          .get(),
        db
          .select({ count: sql<number>`count(*)` })
          .from(childVaccine)
          .where(
            and(
              isNull(childVaccine.deletedAt),
              isNotNull(childVaccine.givenDate),
            ),
          )
          .get(),
        db
          .select({ count: sql<number>`count(*)` })
          .from(childMilestone)
          .where(
            and(
              isNull(childMilestone.deletedAt),
              eq(childMilestone.achieved, true),
            ),
          )
          .get(),
        db
          .select({ count: sql<number>`count(*)` })
          .from(medicinePlan)
          .where(isNull(medicinePlan.deletedAt))
          .get(),
        db
          .select({ count: sql<number>`count(*)` })
          .from(mpasiFood)
          .where(isNull(mpasiFood.deletedAt))
          .get(),
        db
          .select({ count: sql<number>`count(*)` })
          .from(curhatEntry)
          .where(isNull(curhatEntry.deletedAt))
          .get(),
        db
          .select({ count: sql<number>`count(*)` })
          .from(curhatDailySummary)
          .get(),
        db.select({ count: sql<number>`count(*)` }).from(aiInsight).get(),
        db.select({ count: sql<number>`count(*)` }).from(auditLog).get(),
        db
          .select({ familyId: careSchedule.familyId })
          .from(careSchedule)
          .where(eq(careSchedule.enabled, true))
          .groupBy(careSchedule.familyId),
        db
          .select({ familyId: medicinePlan.familyId })
          .from(medicinePlan)
          .where(
            and(
              isNull(medicinePlan.deletedAt),
              eq(medicinePlan.status, "active"),
            ),
          )
          .groupBy(medicinePlan.familyId),
        db
          .select({
            userId: pushSubscription.userId,
            failureCount: pushSubscription.failureCount,
            disabledAt: pushSubscription.disabledAt,
          })
          .from(pushSubscription),
        db
          .select({
            familyId: reminderSetting.familyId,
            kind: reminderSetting.kind,
            enabled: reminderSetting.enabled,
          })
          .from(reminderSetting)
          .where(eq(reminderSetting.enabled, true)),
        db
          .select({
            sentTotal: sql<number>`count(*)`,
            sentLast7d: sql<number>`sum(case when ${notificationLog.sentAt} >= ${last7dIso} then 1 else 0 end)`,
            sentLast24h: sql<number>`sum(case when ${notificationLog.sentAt} >= ${last24hIso} then 1 else 0 end)`,
            lastSentAt: sql<string | null>`max(${notificationLog.sentAt})`,
          })
          .from(notificationLog)
          .get(),
        db
          .select({
            count: sql<number>`count(*)`,
            bytes: sql<number>`coalesce(sum(length(${childPhoto.data})), 0)`,
          })
          .from(childPhoto)
          .get(),
        db
          .select({
            count: sql<number>`count(*)`,
            bytes: sql<number>`coalesce(sum(length(${growthPhoto.data})), 0)`,
          })
          .from(growthPhoto)
          .get(),
        db
          .select({
            count: sql<number>`count(*)`,
            bytes: sql<number>`coalesce(sum(length(${curhatAudio.data})), 0)`,
          })
          .from(curhatAudio)
          .get(),
        db
          .select({
            key: authEmailRateLimit.key,
            count: authEmailRateLimit.count,
            windowStartedAt: authEmailRateLimit.windowStartedAt,
          })
          .from(authEmailRateLimit),
        db
          .select({
            key: apiRateLimit.key,
            count: apiRateLimit.count,
            windowStartedAt: apiRateLimit.windowStartedAt,
          })
          .from(apiRateLimit),
        db
          .select({
            key: inviteRateLimit.key,
            count: inviteRateLimit.count,
            windowStartedAt: inviteRateLimit.windowStartedAt,
          })
          .from(inviteRateLimit),
        db
          .select({
            key: rateLimit.key,
            count: rateLimit.count,
            lastRequest: rateLimit.lastRequest,
          })
          .from(rateLimit),
        db
          .select({
            id: aiUsageEvent.id,
            familyId: aiUsageEvent.familyId,
            userId: aiUsageEvent.userId,
            feature: aiUsageEvent.feature,
            sourceId: aiUsageEvent.sourceId,
            model: aiUsageEvent.model,
            promptTokens: aiUsageEvent.promptTokens,
            completionTokens: aiUsageEvent.completionTokens,
            thinkingTokens: aiUsageEvent.thinkingTokens,
            totalTokens: aiUsageEvent.totalTokens,
            costUsd: aiUsageEvent.costUsd,
            costSource: aiUsageEvent.costSource,
            createdAt: aiUsageEvent.createdAt,
          })
          .from(aiUsageEvent)
          .catch((error: unknown) => {
            if (isMissingAiUsageEventTableError(error)) {
              return [];
            }
            throw error;
          }),
        db
          .select({
            id: aiInsight.id,
            familyId: aiInsight.familyId,
            createdBy: aiInsight.createdBy,
            kind: aiInsight.kind,
            model: aiInsight.model,
            promptTokens: aiInsight.promptTokens,
            completionTokens: aiInsight.completionTokens,
            thinkingTokens: aiInsight.thinkingTokens,
            totalTokens: aiInsight.totalTokens,
            feedback: aiInsight.feedback,
            feedbackAt: aiInsight.feedbackAt,
            createdAt: aiInsight.createdAt,
          })
          .from(aiInsight),
        db
          .select({
            id: curhatEntry.id,
            familyId: curhatEntry.familyId,
            createdBy: curhatEntry.createdBy,
            aiUsageJson: curhatEntry.aiUsageJson,
            createdAt: curhatEntry.createdAt,
          })
          .from(curhatEntry)
          .where(
            and(
              isNotNull(curhatEntry.aiUsageJson),
              ne(curhatEntry.aiUsageJson, ""),
            ),
          ),
        db
          .select({
            familyId: aiUsage.familyId,
            totalCalls: sql<number>`sum(${aiUsage.totalCalls})`,
            onDemandCalls: sql<number>`sum(${aiUsage.onDemandCalls})`,
          })
          .from(aiUsage)
          .groupBy(aiUsage.familyId),
        db
          .select({
            familyId: aiUsage.familyId,
            usageDate: aiUsage.usageDate,
            onDemandCalls: aiUsage.onDemandCalls,
            totalCalls: aiUsage.totalCalls,
          })
          .from(aiUsage)
          .where(sql`${aiUsage.usageDate} >= ${recentQuotaWindowDate}`),
        db
          .select({
            familyId: familyAiOverride.familyId,
            aiPaused: familyAiOverride.aiPaused,
            dailyOnDemandLimit: familyAiOverride.dailyOnDemandLimit,
            dailyGlobalLimit: familyAiOverride.dailyGlobalLimit,
            weeklyInsightLimit: familyAiOverride.weeklyInsightLimit,
            bonusCredits: familyAiOverride.bonusCredits,
            aiExpiresAt: familyAiOverride.aiExpiresAt,
            onExpiry: familyAiOverride.onExpiry,
            weeklyResetAt: familyAiOverride.weeklyResetAt,
            note: familyAiOverride.note,
            updatedAt: familyAiOverride.updatedAt,
          })
          .from(familyAiOverride)
          .catch((error: unknown) => {
            if (isMissingTableError(error, "family_ai_override")) {
              return [];
            }
            throw error;
          }),
        getSystemBanner(db),
        db
          .select({
            userId: userAccountControl.userId,
            disabled: userAccountControl.disabled,
            reason: userAccountControl.reason,
            disabledAt: userAccountControl.disabledAt,
            updatedAt: userAccountControl.updatedAt,
          })
          .from(userAccountControl)
          .catch((error: unknown) => {
            if (isMissingTableError(error, "user_account_control")) {
              return [];
            }
            throw error;
          }),
        db
          .select({
            familyId: familyAccountControl.familyId,
            suspended: familyAccountControl.suspended,
            reason: familyAccountControl.reason,
            suspendedAt: familyAccountControl.suspendedAt,
            updatedAt: familyAccountControl.updatedAt,
          })
          .from(familyAccountControl)
          .catch((error: unknown) => {
            if (isMissingTableError(error, "family_account_control")) {
              return [];
            }
            throw error;
          }),
        getEffectiveSystemAiDefaults(db, {
          onDemandLimit: aiDefaults.dailyOnDemandLimit,
          globalLimit: aiDefaults.dailyGlobalLimit,
          weeklyLimit: aiDefaults.weeklyInsightLimit,
        }),
        getPublicSupportConfig(db),
        db
          .select({
            id: supporterNote.id,
            userId: supporterNote.userId,
            familyId: supporterNote.familyId,
            senderName: supporterNote.senderName,
            amountIdr: supporterNote.amountIdr,
            message: supporterNote.message,
            screenshotData: supporterNote.screenshotData,
            status: supporterNote.status,
            adminNote: supporterNote.adminNote,
            acknowledgedAt: supporterNote.acknowledgedAt,
            createdAt: supporterNote.createdAt,
          })
          .from(supporterNote)
          .orderBy(desc(supporterNote.createdAt))
          .limit(100)
          .catch((error: unknown) => {
            if (isMissingTableError(error, "supporter_note")) {
              return [];
            }
            throw error;
          }),
      ]);

      const effectiveAiDefaults = {
        defaultFreeAiEnabled: effectiveSystemAi.defaultFreeAiEnabled,
        dailyOnDemandLimit: effectiveSystemAi.onDemandLimit,
        dailyGlobalLimit: effectiveSystemAi.globalLimit,
        weeklyInsightLimit: effectiveSystemAi.weeklyLimit,
      };
      const userControlById = new Map(
        userControlRows.map((row) => [row.userId, row]),
      );
      const familyControlById = new Map(
        familyControlRows.map((row) => [row.familyId, row]),
      );

      // --- Users ---
      const activeUsers = allUsers.filter((u) => u.tosVersion !== "deleted");
      const deletedUsersCount = allUsers.length - activeUsers.length;
      const verifiedUsers = activeUsers.filter((u) => u.emailVerified).length;
      const consentAcceptedUsers = activeUsers.filter(
        (u) =>
          u.termsAccepted &&
          u.privacyAccepted &&
          u.adultConfirmed &&
          u.authorizedCaregiver,
      ).length;
      const newUsersInRange = activeUsers.filter(
        (u) => u.createdAt.getTime() >= rangeStartMs,
      ).length;

      const userById = new Map(activeUsers.map((u) => [u.id, u]));
      const lastSessionByUser = new Map<string, string>();
      for (const row of userLastSessions) {
        if (typeof row.lastSessionAt === "number" && row.lastSessionAt > 0) {
          lastSessionByUser.set(
            row.userId,
            new Date(row.lastSessionAt).toISOString(),
          );
        }
      }

      const logCountByUser = new Map<string, number>();
      const usersWithAnyLog = new Set<string>();
      const usersLogged7dPlus = new Set<string>();
      const activeUserIds1d = new Set<string>();
      const activeUserIds7d = new Set<string>();
      const activeUserIds30d = new Set<string>();

      for (const row of logsByUserRows) {
        const total = Number(row.totalLogs ?? 0);
        const distinctDays = Number(row.distinctDays ?? 0);
        const last24 = Number(row.logsLast24h ?? 0);
        const last7 = Number(row.logsLast7d ?? 0);
        const last30 = Number(row.logsLast30d ?? 0);
        logCountByUser.set(row.userId, total);
        if (userById.has(row.userId)) {
          if (total > 0) usersWithAnyLog.add(row.userId);
          if (distinctDays >= 7) usersLogged7dPlus.add(row.userId);
          if (last24 > 0) activeUserIds1d.add(row.userId);
          if (last7 > 0) activeUserIds7d.add(row.userId);
          if (last30 > 0) activeUserIds30d.add(row.userId);
        }
      }

      // --- Families & Members & Children ---
      const activeFamilies = allFamilies.filter((f) => f.deletedAt === null);
      const deletedFamiliesList = allFamilies.filter(
        (f) => f.deletedAt !== null,
      );
      const deletedFamilies = deletedFamiliesList.length;
      const familiesWithAiConsent = activeFamilies.filter(
        (f) => f.aiConsent,
      ).length;
      const newFamiliesInRange = activeFamilies.filter(
        (f) => f.createdAt >= rangeStartIso,
      ).length;

      const familyById = new Map(allFamilies.map((f) => [f.id, f]));
      const activeFamilyIds = new Set(activeFamilies.map((f) => f.id));

      const membersByFamily = new Map<
        string,
        Array<{ userId: string; role: "mom" | "dad" | "caregiver" }>
      >();
      const familyCountByUser = new Map<string, number>();
      const familiesByUser = new Map<string, Set<string>>();
      const roleCounts = { mom: 0, dad: 0, caregiver: 0 };

      for (const member of activeMembers) {
        if (!activeFamilyIds.has(member.familyId)) continue;
        const list = membersByFamily.get(member.familyId) ?? [];
        list.push({ userId: member.userId, role: member.role });
        membersByFamily.set(member.familyId, list);
        familyCountByUser.set(
          member.userId,
          (familyCountByUser.get(member.userId) ?? 0) + 1,
        );
        const userFams = familiesByUser.get(member.userId) ?? new Set<string>();
        userFams.add(member.familyId);
        familiesByUser.set(member.userId, userFams);
        roleCounts[member.role] += 1;
      }

      const activeChildren = allChildren.filter(
        (c) => c.deletedAt === null && activeFamilyIds.has(c.familyId),
      );
      const deletedChildrenList = allChildren.filter(
        (c) => c.deletedAt !== null,
      );
      const deletedChildren = allChildren.length - activeChildren.length;
      const newChildrenInRange = activeChildren.filter(
        (c) => c.createdAt >= rangeStartIso,
      ).length;

      const childCountByFamily = new Map<string, number>();
      for (const c of activeChildren) {
        childCountByFamily.set(
          c.familyId,
          (childCountByFamily.get(c.familyId) ?? 0) + 1,
        );
      }

      // Users who have at least 1 child in one of their active families
      const usersInFamily = new Set<string>();
      const usersWithChild = new Set<string>();
      for (const u of activeUsers) {
        const userFams = familiesByUser.get(u.id);
        if (userFams && userFams.size > 0) {
          usersInFamily.add(u.id);
          for (const fid of userFams) {
            if ((childCountByFamily.get(fid) ?? 0) > 0) {
              usersWithChild.add(u.id);
              break;
            }
          }
        }
      }

      // --- Logs ---
      const logStatsByFamily = new Map<
        string,
        {
          totalLogs: number;
          logsInRange: number;
          logsLast24h: number;
          logsLast7d: number;
          logsLast30d: number;
          lastLogAt: string | null;
        }
      >();
      let totalLogs = 0;
      let logsInRange = 0;
      const activeFamilyIds1d = new Set<string>();
      const activeFamilyIds7d = new Set<string>();
      const activeFamilyIds30d = new Set<string>();

      for (const row of logsByFamilyRows) {
        const count = Number(row.totalLogs ?? 0);
        const inRange = Number(row.logsInRange ?? 0);
        const last24 = Number(row.logsLast24h ?? 0);
        const last7 = Number(row.logsLast7d ?? 0);
        const last30 = Number(row.logsLast30d ?? 0);
        totalLogs += count;
        logsInRange += inRange;
        if (activeFamilyIds.has(row.familyId)) {
          if (last24 > 0) activeFamilyIds1d.add(row.familyId);
          if (last7 > 0) activeFamilyIds7d.add(row.familyId);
          if (last30 > 0) activeFamilyIds30d.add(row.familyId);
        }
        logStatsByFamily.set(row.familyId, {
          totalLogs: count,
          logsInRange: inRange,
          logsLast24h: last24,
          logsLast7d: last7,
          logsLast30d: last30,
          lastLogAt: row.lastLogAt ?? null,
        });
      }

      const logTypeMap = new Map<
        string,
        { count: number; countInRange: number }
      >();
      for (const row of logsByTypeRows) {
        logTypeMap.set(row.type, {
          count: Number(row.count ?? 0),
          countInRange: Number(row.countInRange ?? 0),
        });
      }
      const logsByType = LOG_TYPES.map((type) => ({
        type,
        count: logTypeMap.get(type)?.count ?? 0,
        countInRange: logTypeMap.get(type)?.countInRange ?? 0,
      })).sort((a, b) => b.count - a.count);

      // --- Unified AI Usage & Costs (deduplicated via sourceId) ---
      const recordedSourceIds = new Set<string>();
      const unifiedAiEvents: UnifiedAiEvent[] = [];

      for (const ev of aiUsageEventRows) {
        if (ev.sourceId) recordedSourceIds.add(ev.sourceId);
        unifiedAiEvents.push({
          id: ev.id,
          familyId: ev.familyId,
          userId: ev.userId,
          feature: ev.feature,
          model: ev.model,
          promptTokens: ev.promptTokens,
          completionTokens: ev.completionTokens,
          thinkingTokens: ev.thinkingTokens,
          totalTokens: ev.totalTokens,
          costUsd: ev.costUsd,
          costSource: ev.costSource,
          createdAt: ev.createdAt,
        });
      }

      const overrideByFamily = new Map(
        aiOverrideRows.map((row) => [row.familyId, row]),
      );

      // Track weekly insight usage per family & feedback analytics
      const familyWeekRangeById = new Map<
        string,
        { startAt: string; endAt: string }
      >();
      for (const fam of activeFamilies) {
        const weekRange = currentWeek(now, fam.timezone);
        const resetAt = overrideByFamily.get(fam.id)?.weeklyResetAt ?? null;
        const effectiveStartAt =
          resetAt && resetAt > weekRange.startAt ? resetAt : weekRange.startAt;
        familyWeekRangeById.set(fam.id, {
          startAt: effectiveStartAt,
          endAt: weekRange.endAt,
        });
      }
      const weeklyInsightsByFamily = new Map<string, number>();

      const feedbackTotals = {
        helpful: 0,
        notHelpful: 0,
        unsafe: 0,
        unrated: 0,
        totalInsights: allAiInsightRows.length,
      };
      const feedbackByModelMap = new Map<
        string,
        { helpful: number; notHelpful: number; unsafe: number; total: number }
      >();
      const feedbackByKindMap = new Map<
        string,
        { helpful: number; notHelpful: number; unsafe: number; total: number }
      >();
      const flaggedInsights: Array<{
        id: string;
        familyId: string;
        familyName: string;
        kind: string;
        model: string;
        feedback: "not_helpful" | "unsafe";
        feedbackAt: string | null;
        createdAt: string;
      }> = [];

      for (const ins of allAiInsightRows) {
        const weekRange = familyWeekRangeById.get(ins.familyId);
        if (
          weekRange &&
          ins.createdAt >= weekRange.startAt &&
          ins.createdAt < weekRange.endAt
        ) {
          weeklyInsightsByFamily.set(
            ins.familyId,
            (weeklyInsightsByFamily.get(ins.familyId) ?? 0) + 1,
          );
        }

        const mFb = feedbackByModelMap.get(ins.model) ?? {
          helpful: 0,
          notHelpful: 0,
          unsafe: 0,
          total: 0,
        };
        mFb.total += 1;
        const kFb = feedbackByKindMap.get(ins.kind) ?? {
          helpful: 0,
          notHelpful: 0,
          unsafe: 0,
          total: 0,
        };
        kFb.total += 1;

        if (ins.feedback === "helpful") {
          feedbackTotals.helpful += 1;
          mFb.helpful += 1;
          kFb.helpful += 1;
        } else if (ins.feedback === "not_helpful") {
          feedbackTotals.notHelpful += 1;
          mFb.notHelpful += 1;
          kFb.notHelpful += 1;
          flaggedInsights.push({
            id: ins.id,
            familyId: ins.familyId,
            familyName: familyById.get(ins.familyId)?.name ?? "Deleted family",
            kind: ins.kind,
            model: ins.model,
            feedback: "not_helpful",
            feedbackAt: ins.feedbackAt ?? null,
            createdAt: ins.createdAt,
          });
        } else if (ins.feedback === "unsafe") {
          feedbackTotals.unsafe += 1;
          mFb.unsafe += 1;
          kFb.unsafe += 1;
          flaggedInsights.push({
            id: ins.id,
            familyId: ins.familyId,
            familyName: familyById.get(ins.familyId)?.name ?? "Deleted family",
            kind: ins.kind,
            model: ins.model,
            feedback: "unsafe",
            feedbackAt: ins.feedbackAt ?? null,
            createdAt: ins.createdAt,
          });
        } else {
          feedbackTotals.unrated += 1;
        }
        feedbackByModelMap.set(ins.model, mFb);
        feedbackByKindMap.set(ins.kind, kFb);

        if (recordedSourceIds.has(ins.id)) continue;
        const promptTokens = Math.max(0, ins.promptTokens ?? 0);
        const completionTokens = Math.max(0, ins.completionTokens ?? 0);
        const thinkingTokens = Math.max(0, ins.thinkingTokens ?? 0);
        const totalTokens = Math.max(
          promptTokens + completionTokens + thinkingTokens,
          ins.totalTokens ?? 0,
        );
        const resolved = resolveAiCost({
          promptTokens,
          completionTokens,
          thinkingTokens,
        });
        unifiedAiEvents.push({
          id: `legacy-insight-${ins.id}`,
          familyId: ins.familyId,
          userId: ins.createdBy,
          feature: "insight",
          model: ins.model,
          promptTokens,
          completionTokens,
          thinkingTokens,
          totalTokens,
          costUsd: resolved.costUsd,
          costSource: "estimated",
          createdAt: ins.createdAt,
        });
      }

      flaggedInsights.sort((a, b) =>
        (b.feedbackAt ?? b.createdAt).localeCompare(
          a.feedbackAt ?? a.createdAt,
        ),
      );

      for (const cur of legacyCurhatRows) {
        if (recordedSourceIds.has(cur.id)) continue;
        const parsed = parseLegacyCurhatUsage(cur.aiUsageJson);
        if (!parsed) continue;
        unifiedAiEvents.push({
          id: `legacy-curhat-${cur.id}`,
          familyId: cur.familyId,
          userId: cur.createdBy,
          feature: "curhat_reply",
          model: parsed.model,
          promptTokens: parsed.promptTokens,
          completionTokens: parsed.completionTokens,
          thinkingTokens: parsed.thinkingTokens,
          totalTokens: parsed.totalTokens,
          costUsd: parsed.costUsd,
          costSource: parsed.costSource,
          createdAt: cur.createdAt,
        });
      }

      // Mark users & families active in 1d/7d/30d if they triggered AI calls
      for (const ev of unifiedAiEvents) {
        if (ev.userId && userById.has(ev.userId)) {
          if (ev.createdAt >= last24hIso) activeUserIds1d.add(ev.userId);
          if (ev.createdAt >= last7dIso) activeUserIds7d.add(ev.userId);
          if (ev.createdAt >= last30dIso) activeUserIds30d.add(ev.userId);
        }
        if (activeFamilyIds.has(ev.familyId)) {
          if (ev.createdAt >= last24hIso) activeFamilyIds1d.add(ev.familyId);
          if (ev.createdAt >= last7dIso) activeFamilyIds7d.add(ev.familyId);
          if (ev.createdAt >= last30dIso) activeFamilyIds30d.add(ev.familyId);
        }
      }

      const aiQuotaByFamily = new Map<string, number>();
      let aiQuotaCallsAllTime = 0;
      for (const row of aiQuotaByFamilyRows) {
        const calls = Number(row.totalCalls ?? 0);
        aiQuotaByFamily.set(row.familyId, calls);
        aiQuotaCallsAllTime += calls;
      }

      const recentQuotaByFamilyDate = new Map<
        string,
        { onDemandCalls: number; totalCalls: number }
      >();
      for (const row of recentDailyQuotaRows) {
        recentQuotaByFamilyDate.set(`${row.familyId}:${row.usageDate}`, {
          onDemandCalls: Number(row.onDemandCalls ?? 0),
          totalCalls: Number(row.totalCalls ?? 0),
        });
      }

      type FamilyAiAgg = {
        callsAllTime: number;
        callsInRange: number;
        promptTokensAllTime: number;
        completionTokensAllTime: number;
        thinkingTokensAllTime: number;
        totalTokensAllTime: number;
        totalTokensInRange: number;
        costUsdAllTime: number;
        costUsdInRange: number;
        lastAiAt: string | null;
        breakdown: {
          insight: number;
          curhatReply: number;
          curhatSummary: number;
        };
      };

      const aiByFamily = new Map<string, FamilyAiAgg>();
      const featureAgg = new Map<
        AiFeature,
        {
          calls: number;
          callsInRange: number;
          promptTokens: number;
          completionTokens: number;
          thinkingTokens: number;
          tokens: number;
          costUsd: number;
          costUsdInRange: number;
        }
      >();
      for (const feat of AI_FEATURES) {
        featureAgg.set(feat, {
          calls: 0,
          callsInRange: 0,
          promptTokens: 0,
          completionTokens: 0,
          thinkingTokens: 0,
          tokens: 0,
          costUsd: 0,
          costUsdInRange: 0,
        });
      }
      const modelAgg = new Map<
        string,
        {
          calls: number;
          promptTokens: number;
          completionTokens: number;
          thinkingTokens: number;
          tokens: number;
          costUsd: number;
          costUsdInRange: number;
        }
      >();

      let aiTotalCalls = 0;
      let aiRangeCalls = 0;
      let aiPromptTokens = 0;
      let aiCompletionTokens = 0;
      let aiThinkingTokens = 0;
      let aiTotalTokens = 0;
      let aiRangeTokens = 0;
      let aiTotalCostUsd = 0;
      let aiRangeCostUsd = 0;
      let exactCostCalls = 0;
      let estimatedCostCalls = 0;

      const dailyAiMap = new Map<
        string,
        { calls: number; costUsd: number; tokens: number }
      >();

      for (const ev of unifiedAiEvents) {
        const inRange = ev.createdAt >= rangeStartIso;
        aiTotalCalls += 1;
        aiPromptTokens += ev.promptTokens;
        aiCompletionTokens += ev.completionTokens;
        aiThinkingTokens += ev.thinkingTokens;
        aiTotalTokens += ev.totalTokens;
        aiTotalCostUsd += ev.costUsd;
        if (ev.costSource === "exact") exactCostCalls += 1;
        else estimatedCostCalls += 1;

        if (inRange) {
          aiRangeCalls += 1;
          aiRangeTokens += ev.totalTokens;
          aiRangeCostUsd += ev.costUsd;
        }

        const fAgg = aiByFamily.get(ev.familyId) ?? {
          callsAllTime: 0,
          callsInRange: 0,
          promptTokensAllTime: 0,
          completionTokensAllTime: 0,
          thinkingTokensAllTime: 0,
          totalTokensAllTime: 0,
          totalTokensInRange: 0,
          costUsdAllTime: 0,
          costUsdInRange: 0,
          lastAiAt: null,
          breakdown: { insight: 0, curhatReply: 0, curhatSummary: 0 },
        };
        fAgg.callsAllTime += 1;
        fAgg.promptTokensAllTime += ev.promptTokens;
        fAgg.completionTokensAllTime += ev.completionTokens;
        fAgg.thinkingTokensAllTime += ev.thinkingTokens;
        fAgg.totalTokensAllTime += ev.totalTokens;
        fAgg.costUsdAllTime += ev.costUsd;
        if (inRange) {
          fAgg.callsInRange += 1;
          fAgg.totalTokensInRange += ev.totalTokens;
          fAgg.costUsdInRange += ev.costUsd;
        }
        if (!fAgg.lastAiAt || ev.createdAt > fAgg.lastAiAt) {
          fAgg.lastAiAt = ev.createdAt;
        }
        if (ev.feature === "insight") fAgg.breakdown.insight += 1;
        else if (ev.feature === "curhat_reply") fAgg.breakdown.curhatReply += 1;
        else fAgg.breakdown.curhatSummary += 1;
        aiByFamily.set(ev.familyId, fAgg);

        const feat = featureAgg.get(ev.feature)!;
        feat.calls += 1;
        feat.promptTokens += ev.promptTokens;
        feat.completionTokens += ev.completionTokens;
        feat.thinkingTokens += ev.thinkingTokens;
        feat.tokens += ev.totalTokens;
        feat.costUsd += ev.costUsd;
        if (inRange) {
          feat.callsInRange += 1;
          feat.costUsdInRange += ev.costUsd;
        }

        const mAgg = modelAgg.get(ev.model) ?? {
          calls: 0,
          promptTokens: 0,
          completionTokens: 0,
          thinkingTokens: 0,
          tokens: 0,
          costUsd: 0,
          costUsdInRange: 0,
        };
        mAgg.calls += 1;
        mAgg.promptTokens += ev.promptTokens;
        mAgg.completionTokens += ev.completionTokens;
        mAgg.thinkingTokens += ev.thinkingTokens;
        mAgg.tokens += ev.totalTokens;
        mAgg.costUsd += ev.costUsd;
        if (inRange) mAgg.costUsdInRange += ev.costUsd;
        modelAgg.set(ev.model, mAgg);

        const dayKey = ev.createdAt.slice(0, 10);
        const dAgg = dailyAiMap.get(dayKey) ?? {
          calls: 0,
          costUsd: 0,
          tokens: 0,
        };
        dAgg.calls += 1;
        dAgg.costUsd += ev.costUsd;
        dAgg.tokens += ev.totalTokens;
        dailyAiMap.set(dayKey, dAgg);
      }

      // --- Daily Trend Series ---
      const dailyLogsMap = new Map<string, number>();
      for (const row of logsDailyRows) {
        dailyLogsMap.set(row.day, Number(row.count ?? 0));
      }
      const dailyNewUsersMap = new Map<string, number>();
      for (const u of activeUsers) {
        const dayKey = u.createdAt.toISOString().slice(0, 10);
        dailyNewUsersMap.set(dayKey, (dailyNewUsersMap.get(dayKey) ?? 0) + 1);
      }

      const dailyTrend = dateAxis.map((date) => {
        const aiDay = dailyAiMap.get(date);
        const costUsd = roundUsd(aiDay?.costUsd ?? 0);
        return {
          date,
          logs: dailyLogsMap.get(date) ?? 0,
          newUsers: dailyNewUsersMap.get(date) ?? 0,
          aiCalls: aiDay?.calls ?? 0,
          aiTokens: aiDay?.tokens ?? 0,
          aiCostUsd: costUsd,
          aiCostIdr: roundIdr(costUsd),
        };
      });

      // --- Per-Family Breakdown (with live quota + overrides) ---
      const familiesTable = activeFamilies
        .map((fam) => {
          const members = membersByFamily.get(fam.id) ?? [];
          const logStats = logStatsByFamily.get(fam.id);
          const aiStats = aiByFamily.get(fam.id);
          const creator = userById.get(fam.createdBy);
          const ownerEmails = Array.from(
            new Set(
              members
                .filter((m) => m.role === "mom" || m.role === "dad")
                .map((m) => userById.get(m.userId)?.email)
                .filter((email): email is string => Boolean(email)),
            ),
          );
          if (ownerEmails.length === 0 && creator?.email) {
            ownerEmails.push(creator.email);
          }

          const lastActivityCandidates = [
            logStats?.lastLogAt ?? null,
            aiStats?.lastAiAt ?? null,
            fam.updatedAt,
          ].filter((v): v is string => Boolean(v));
          lastActivityCandidates.sort();
          const lastActivityAt =
            lastActivityCandidates[lastActivityCandidates.length - 1] ??
            fam.createdAt;

          const costAllTime = roundUsd(aiStats?.costUsdAllTime ?? 0);
          const costInRange = roundUsd(aiStats?.costUsdInRange ?? 0);

          const override = overrideByFamily.get(fam.id) ?? null;
          const familyControl = familyControlById.get(fam.id) ?? null;
          const aiExpiresAt = override?.aiExpiresAt ?? null;
          const onExpiry: AiOnExpiryBehavior =
            override?.onExpiry === "revert_to_default"
              ? "revert_to_default"
              : "disable_ai";
          const isAiExpired = Boolean(aiExpiresAt && nowIso >= aiExpiresAt);
          const useCustomCaps = !isAiExpired || onExpiry !== "revert_to_default";
          const effDailyOnDemand =
            override && useCustomCaps
              ? (override.dailyOnDemandLimit ??
                effectiveAiDefaults.dailyOnDemandLimit)
              : effectiveAiDefaults.dailyOnDemandLimit;
          const effDailyGlobalRaw =
            override && useCustomCaps
              ? (override.dailyGlobalLimit ??
                Math.max(
                  effectiveAiDefaults.dailyGlobalLimit,
                  effDailyOnDemand,
                ))
              : effectiveAiDefaults.dailyGlobalLimit;
          const effDailyGlobal = Math.max(effDailyGlobalRaw, effDailyOnDemand);
          const effWeeklyInsight =
            override && useCustomCaps
              ? (override.weeklyInsightLimit ??
                effectiveAiDefaults.weeklyInsightLimit)
              : effectiveAiDefaults.weeklyInsightLimit;
          const bonusCredits = Math.max(0, override?.bonusCredits ?? 0);
          const effectivelyAiPaused =
            Boolean(override?.aiPaused) ||
            (isAiExpired && onExpiry === "disable_ai") ||
            ((!override || (isAiExpired && onExpiry === "revert_to_default")) &&
              !effectiveAiDefaults.defaultFreeAiEnabled);

          const famTodayStr = dateParts(now, fam.timezone);
          const todayUsage = recentQuotaByFamilyDate.get(
            `${fam.id}:${famTodayStr}`,
          );
          const todayOnDemandCalls = todayUsage?.onDemandCalls ?? 0;
          const todayTotalCalls = todayUsage?.totalCalls ?? 0;
          const weeklyUsed = weeklyInsightsByFamily.get(fam.id) ?? 0;

          const nearQuotaLimit =
            !effectivelyAiPaused &&
            bonusCredits === 0 &&
            ((effDailyOnDemand > 0 &&
              todayOnDemandCalls / effDailyOnDemand >= 0.8) ||
              (effDailyGlobal > 0 && todayTotalCalls / effDailyGlobal >= 0.8) ||
              (effWeeklyInsight > 0 && weeklyUsed / effWeeklyInsight >= 0.8));

          return {
            id: fam.id,
            name: fam.name,
            timezone: fam.timezone,
            createdAt: fam.createdAt,
            aiConsent: fam.aiConsent,
            suspended: Boolean(familyControl?.suspended),
            suspendedReason: familyControl?.suspended
              ? (familyControl.reason ?? null)
              : null,
            suspendedAt: familyControl?.suspended
              ? (familyControl.suspendedAt ?? null)
              : null,
            creatorEmail: creator?.email ?? null,
            ownerEmails,
            memberCount: members.length,
            childCount: childCountByFamily.get(fam.id) ?? 0,
            totalLogs: logStats?.totalLogs ?? 0,
            logsInRange: logStats?.logsInRange ?? 0,
            lastActivityAt,
            aiCallsAllTime: aiStats?.callsAllTime ?? 0,
            aiCallsInRange: aiStats?.callsInRange ?? 0,
            aiQuotaCallsAllTime: aiQuotaByFamily.get(fam.id) ?? 0,
            aiTokensAllTime: aiStats?.totalTokensAllTime ?? 0,
            aiTokensInRange: aiStats?.totalTokensInRange ?? 0,
            aiCostUsdAllTime: costAllTime,
            aiCostIdrAllTime: roundIdr(costAllTime),
            aiCostUsdInRange: costInRange,
            aiCostIdrInRange: roundIdr(costInRange),
            aiBreakdown: aiStats?.breakdown ?? {
              insight: 0,
              curhatReply: 0,
              curhatSummary: 0,
            },
            aiQuotaToday: {
              onDemandCalls: todayOnDemandCalls,
              totalCalls: todayTotalCalls,
              dailyOnDemandLimit: effDailyOnDemand,
              dailyGlobalLimit: effDailyGlobal,
            },
            aiInsightsThisWeek: {
              used: weeklyUsed,
              limit: effWeeklyInsight,
            },
            aiEffectivePaused: effectivelyAiPaused,
            aiBonusCredits: bonusCredits,
            aiOverride: override
              ? {
                  aiPaused: override.aiPaused,
                  dailyOnDemandLimit: override.dailyOnDemandLimit,
                  dailyGlobalLimit: override.dailyGlobalLimit,
                  weeklyInsightLimit: override.weeklyInsightLimit,
                  bonusCredits,
                  aiExpiresAt,
                  onExpiry,
                  isExpired: isAiExpired,
                  weeklyResetAt: override.weeklyResetAt ?? null,
                  note: override.note,
                  updatedAt: override.updatedAt,
                }
              : null,
            nearQuotaLimit,
          };
        })
        .sort(
          (a, b) =>
            b.aiCostUsdAllTime - a.aiCostUsdAllTime ||
            b.totalLogs - a.totalLogs ||
            b.createdAt.localeCompare(a.createdAt),
        );

      const familiesWithAiUsageCount = familiesTable.filter(
        (f) => f.aiCallsAllTime > 0,
      ).length;
      const totalCostUsdRounded = roundUsd(aiTotalCostUsd);
      const rangeCostUsdRounded = roundUsd(aiRangeCostUsd);

      // --- Activation Funnel ---
      const funnelRaw = [
        { key: "signed_up", label: "Signed up", count: activeUsers.length },
        { key: "email_verified", label: "Email verified", count: verifiedUsers },
        {
          key: "consent_accepted",
          label: "Consent accepted",
          count: consentAcceptedUsers,
        },
        {
          key: "in_family",
          label: "Joined or created family",
          count: usersInFamily.size,
        },
        { key: "has_child", label: "Added a child", count: usersWithChild.size },
        {
          key: "first_log",
          label: "Logged first activity",
          count: usersWithAnyLog.size,
        },
        {
          key: "logged_7d_plus",
          label: "Logged across 7+ days",
          count: usersLogged7dPlus.size,
        },
      ];
      const activationFunnel = funnelRaw.map((stage, idx) => {
        const prevCount =
          idx === 0 ? stage.count : (funnelRaw[idx - 1]?.count ?? stage.count);
        return {
          ...stage,
          pctOfSignups: pct(stage.count, activeUsers.length),
          pctOfPrev: idx === 0 ? 100 : pct(stage.count, prevCount),
        };
      });

      // --- Retention & Quiet Families ---
      const quietFamilies = familiesTable
        .filter((f) => {
          if (f.totalLogs === 0) return false;
          const lastLogAt = logStatsByFamily.get(f.id)?.lastLogAt;
          return Boolean(lastLogAt && lastLogAt < last7dIso);
        })
        .map((f) => {
          const lastLogAt =
            logStatsByFamily.get(f.id)?.lastLogAt ?? f.lastActivityAt;
          const daysSilent = Math.max(
            7,
            Math.floor(
              (now.getTime() - new Date(lastLogAt).getTime()) /
                (24 * 60 * 60 * 1000),
            ),
          );
          return {
            id: f.id,
            name: f.name,
            ownerEmails: f.ownerEmails,
            totalLogs: f.totalLogs,
            lastActivityAt: lastLogAt,
            daysSilent,
          };
        })
        .sort((a, b) => b.totalLogs - a.totalLogs || a.daysSilent - b.daysSilent)
        .slice(0, 20);

      const retention = {
        dauUsers: activeUserIds1d.size,
        wauUsers: activeUserIds7d.size,
        mauUsers: activeUserIds30d.size,
        userStickinessPct: pct(activeUserIds1d.size, activeUserIds30d.size),
        dauFamilies: activeFamilyIds1d.size,
        wauFamilies: activeFamilyIds7d.size,
        mauFamilies: activeFamilyIds30d.size,
        familyStickinessPct: pct(
          activeFamilyIds1d.size,
          activeFamilyIds30d.size,
        ),
        quietFamilies,
      };

      // --- Co-Parenting & Invites ---
      let soloFamilies = 0;
      let multiCaregiverFamilies = 0;
      let totalActiveMembersInActiveFamilies = 0;
      for (const fam of activeFamilies) {
        const count = (membersByFamily.get(fam.id) ?? []).length;
        totalActiveMembersInActiveFamilies += count;
        if (count >= 2) multiCaregiverFamilies += 1;
        else soloFamilies += 1;
      }

      let invitesRedeemed = 0;
      let invitesRevoked = 0;
      let invitesExpired = 0;
      let invitesPendingActive = 0;
      for (const inv of allInvites) {
        if (inv.usedAt) invitesRedeemed += 1;
        else if (inv.revokedAt) invitesRevoked += 1;
        else if (inv.expiresAt < nowIso) invitesExpired += 1;
        else invitesPendingActive += 1;
      }

      const collaboration = {
        soloFamilies,
        multiCaregiverFamilies,
        multiCaregiverPct: pct(multiCaregiverFamilies, activeFamilies.length),
        avgMembersPerFamily:
          activeFamilies.length > 0
            ? Number(
                (
                  totalActiveMembersInActiveFamilies / activeFamilies.length
                ).toFixed(2),
              )
            : 0,
        roles: roleCounts,
        invites: {
          total: allInvites.length,
          redeemed: invitesRedeemed,
          pendingActive: invitesPendingActive,
          expired: invitesExpired,
          revoked: invitesRevoked,
          conversionPct: pct(invitesRedeemed, allInvites.length),
        },
      };

      // --- Audience (Auth, Language, Theme, Timezones, Modules) ---
      const providersByUser = new Map<string, Set<string>>();
      for (const acc of accountProviderRows) {
        if (!userById.has(acc.userId)) continue;
        const set = providersByUser.get(acc.userId) ?? new Set<string>();
        set.add(acc.providerId);
        providersByUser.set(acc.userId, set);
      }
      let googleOnly = 0;
      let passwordOnly = 0;
      let bothLinked = 0;
      let otherAuth = 0;
      for (const u of activeUsers) {
        const set = providersByUser.get(u.id);
        const hasGoogle = set?.has("google") ?? false;
        const hasCredential = set?.has("credential") ?? false;
        if (hasGoogle && hasCredential) bothLinked += 1;
        else if (hasGoogle) googleOnly += 1;
        else if (hasCredential) passwordOnly += 1;
        else otherAuth += 1;
      }
      const unverifiedUsers = activeUsers.length - verifiedUsers;

      const langCounts = new Map<string, number>([
        ["id", 0],
        ["en", 0],
        ["mixed", 0],
      ]);
      const nightCounts = new Map<string, number>([
        ["auto", 0],
        ["on", 0],
        ["off", 0],
      ]);
      let profileTotal = 0;
      for (const prof of userProfilesRows) {
        if (!userById.has(prof.userId)) continue;
        profileTotal += 1;
        langCounts.set(prof.language, (langCounts.get(prof.language) ?? 0) + 1);
        nightCounts.set(
          prof.nightMode,
          (nightCounts.get(prof.nightMode) ?? 0) + 1,
        );
      }

      const tzCounts = new Map<string, number>();
      const moduleCounts = new Map<string, number>();
      for (const mod of TRACKABLE_MODULES) moduleCounts.set(mod, 0);

      for (const fam of activeFamilies) {
        tzCounts.set(fam.timezone, (tzCounts.get(fam.timezone) ?? 0) + 1);
        const enabled = parseEnabledModules(fam.enabledModules);
        for (const mod of enabled) {
          moduleCounts.set(mod, (moduleCounts.get(mod) ?? 0) + 1);
        }
      }

      const reminderFamilies = new Set<string>();
      const reminderByKindMap = new Map<string, number>();
      for (const rem of reminderSettingsRows) {
        if (activeFamilyIds.has(rem.familyId)) {
          reminderFamilies.add(rem.familyId);
        }
        reminderByKindMap.set(
          rem.kind,
          (reminderByKindMap.get(rem.kind) ?? 0) + 1,
        );
      }

      const audience = {
        authProviders: {
          googleOnly,
          passwordOnly,
          bothLinked,
          other: otherAuth,
          unverifiedUsers,
          unverifiedPct: pct(unverifiedUsers, activeUsers.length),
        },
        languages: Array.from(langCounts.entries()).map(([code, count]) => ({
          code,
          count,
          pct: pct(count, profileTotal),
        })),
        nightModes: Array.from(nightCounts.entries()).map(([mode, count]) => ({
          mode,
          count,
          pct: pct(count, profileTotal),
        })),
        timezones: Array.from(tzCounts.entries())
          .map(([timezone, count]) => ({ timezone, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 10),
        modules: TRACKABLE_MODULES.map((mod) => {
          const count = moduleCounts.get(mod) ?? 0;
          return {
            module: mod,
            familyCount: count,
            pct: pct(count, activeFamilies.length),
          };
        }).sort((a, b) => b.familyCount - a.familyCount),
        activeCareSchedulesFamilies: activeScheduleFamiliesRows.filter((r) =>
          activeFamilyIds.has(r.familyId),
        ).length,
        activeMedicinePlansFamilies: activeMedicineFamiliesRows.filter((r) =>
          activeFamilyIds.has(r.familyId),
        ).length,
        remindersEnabledFamilies: reminderFamilies.size,
      };

      // --- Operations: Storage, Notifications, Security Radar, Pending Purges ---
      const childPhotoCount = Number(childPhotoStorageRow?.count ?? 0);
      const childPhotoBytes = Number(childPhotoStorageRow?.bytes ?? 0);
      const growthPhotoCount = Number(growthPhotoStorageRow?.count ?? 0);
      const growthPhotoBytes = Number(growthPhotoStorageRow?.bytes ?? 0);
      const curhatAudioCount = Number(curhatAudioStorageRow?.count ?? 0);
      const curhatAudioBytes = Number(curhatAudioStorageRow?.bytes ?? 0);

      let activePushSubs = 0;
      let disabledPushSubs = 0;
      let pushTotalFailures = 0;
      const pushFamilies = new Set<string>();
      for (const sub of pushSubscriptionsRows) {
        pushTotalFailures += Number(sub.failureCount ?? 0);
        if (sub.disabledAt) {
          disabledPushSubs += 1;
        } else {
          activePushSubs += 1;
          const fams = familiesByUser.get(sub.userId);
          if (fams) {
            for (const fid of fams) pushFamilies.add(fid);
          }
        }
      }

      const summarizeRateBuckets = (
        rows: Array<{ key: string; count: number; ts: number }>,
        source: "auth_email" | "api" | "invite" | "auth_core",
      ) => {
        let maxCount = 0;
        let totalHits = 0;
        for (const r of rows) {
          if (r.count > maxCount) maxCount = r.count;
          totalHits += r.count;
        }
        return {
          summary: {
            activeBuckets: rows.length,
            maxCount,
            totalHits,
          },
          items: rows.map((r) => ({
            source,
            maskedKey: maskRateLimitKey(r.key),
            count: r.count,
            at: r.ts > 0 ? new Date(r.ts).toISOString() : null,
          })),
        };
      };

      const authEmailRL = summarizeRateBuckets(
        authEmailRateRows.map((r) => ({
          key: r.key,
          count: r.count,
          ts: r.windowStartedAt,
        })),
        "auth_email",
      );
      const apiRL = summarizeRateBuckets(
        apiRateRows.map((r) => ({
          key: r.key,
          count: r.count,
          ts: r.windowStartedAt,
        })),
        "api",
      );
      const inviteRL = summarizeRateBuckets(
        inviteRateRows.map((r) => ({
          key: r.key,
          count: r.count,
          ts: r.windowStartedAt,
        })),
        "invite",
      );
      const coreRL = summarizeRateBuckets(
        coreRateRows.map((r) => ({
          key: r.key,
          count: r.count,
          ts: r.lastRequest,
        })),
        "auth_core",
      );

      const topHotKeys = [
        ...authEmailRL.items,
        ...apiRL.items,
        ...inviteRL.items,
        ...coreRL.items,
      ]
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);

      const operations = {
        storage: {
          childPhotos: { count: childPhotoCount, bytes: childPhotoBytes },
          growthPhotos: { count: growthPhotoCount, bytes: growthPhotoBytes },
          curhatAudios: { count: curhatAudioCount, bytes: curhatAudioBytes },
          totalMediaBytes:
            childPhotoBytes + growthPhotoBytes + curhatAudioBytes,
          tableRows: [
            { table: "log_entry", rows: totalLogs },
            { table: "audit_log", rows: Number(auditLogCountRow?.count ?? 0) },
            {
              table: "curhat_entry",
              rows: Number(curhatEntriesCountRow?.count ?? 0),
            },
            {
              table: "ai_insight",
              rows: Number(aiInsightsCountRow?.count ?? 0),
            },
            { table: "ai_usage_event", rows: aiUsageEventRows.length },
            {
              table: "growth_measurement",
              rows: Number(growthCountRow?.count ?? 0),
            },
            {
              table: "notification_log",
              rows: Number(notificationStatsRow?.sentTotal ?? 0),
            },
            {
              table: "session",
              rows: Number(totalSessionsCountRow?.count ?? 0),
            },
          ].sort((a, b) => b.rows - a.rows),
        },
        notifications: {
          activeSubscriptions: activePushSubs,
          disabledSubscriptions: disabledPushSubs,
          familiesWithPush: pushFamilies.size,
          totalFailures: pushTotalFailures,
          enabledRemindersTotal: reminderSettingsRows.length,
          enabledRemindersByKind: Array.from(reminderByKindMap.entries())
            .map(([kind, count]) => ({ kind, count }))
            .sort((a, b) => b.count - a.count),
          sentTotal: Number(notificationStatsRow?.sentTotal ?? 0),
          sentLast7d: Number(notificationStatsRow?.sentLast7d ?? 0),
          sentLast24h: Number(notificationStatsRow?.sentLast24h ?? 0),
          lastSentAt: notificationStatsRow?.lastSentAt ?? null,
        },
        securityRadar: {
          authEmailRateLimits: authEmailRL.summary,
          apiRateLimits: apiRL.summary,
          inviteRateLimits: inviteRL.summary,
          authCoreRateLimits: coreRL.summary,
          topHotKeys,
        },
        pendingPurges: {
          families: deletedFamiliesList
            .map((f) => ({
              id: f.id,
              name: f.name,
              deletedAt: f.deletedAt ?? "",
              purgeAfter: f.purgeAfter ?? null,
            }))
            .sort((a, b) =>
              (a.purgeAfter ?? a.deletedAt).localeCompare(
                b.purgeAfter ?? b.deletedAt,
              ),
            ),
          children: deletedChildrenList
            .map((c) => ({
              id: c.id,
              familyId: c.familyId,
              familyName: familyById.get(c.familyId)?.name ?? "Deleted family",
              deletedAt: c.deletedAt ?? "",
              purgeAfter: c.purgeAfter ?? null,
            }))
            .sort((a, b) =>
              (a.purgeAfter ?? a.deletedAt).localeCompare(
                b.purgeAfter ?? b.deletedAt,
              ),
            ),
        },
      };

      // --- All Active Users (no 100-row truncation) ---
      const parentCountByFamily = new Map<string, number>();
      for (const [famId, list] of membersByFamily.entries()) {
        const parentCount = list.filter(
          (m) => m.role === "mom" || m.role === "dad",
        ).length;
        parentCountByFamily.set(famId, parentCount);
      }

      const recentUsers = activeUsers.map((u) => {
        const ctrl = userControlById.get(u.id);
        const memberFamilies: Array<{
          id: string;
          name: string;
          role: "mom" | "dad" | "caregiver";
          isSoleParent: boolean;
        }> = [];
        const userFamIds = familiesByUser.get(u.id);
        if (userFamIds) {
          for (const fid of userFamIds) {
            const fam = familyById.get(fid);
            const role = membersByFamily
              .get(fid)
              ?.find((m) => m.userId === u.id)?.role;
            if (fam && role) {
              const isParent = role === "mom" || role === "dad";
              memberFamilies.push({
                id: fid,
                name: fam.name,
                role,
                isSoleParent:
                  isParent && (parentCountByFamily.get(fid) ?? 0) <= 1,
              });
            }
          }
        }
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          emailVerified: u.emailVerified,
          createdAt: u.createdAt.toISOString(),
          familyCount: familyCountByUser.get(u.id) ?? 0,
          logCount: logCountByUser.get(u.id) ?? 0,
          lastSessionAt: lastSessionByUser.get(u.id) ?? null,
          isSuperAdmin:
            u.emailVerified && isSuperAdminEmail(u.email, superAdminEmails),
          disabled: Boolean(ctrl?.disabled),
          disabledReason: ctrl?.disabled ? (ctrl.reason ?? null) : null,
          disabledAt: ctrl?.disabled ? (ctrl.disabledAt ?? null) : null,
          families: memberFamilies,
        };
      });

      const disabledUsersCount = recentUsers.filter((u) => u.disabled).length;
      const suspendedFamiliesCount = familiesTable.filter(
        (f) => f.suspended,
      ).length;
      const supporterNotes = supporterNoteRows.map((note) => ({
        id: note.id,
        userId: note.userId,
        userEmail: note.userId ? (userById.get(note.userId)?.email ?? null) : null,
        familyId: note.familyId,
        familyName: note.familyId
          ? (familyById.get(note.familyId)?.name ?? null)
          : null,
        senderName: note.senderName,
        amountIdr: note.amountIdr ?? null,
        message: note.message,
        screenshotData: note.screenshotData ?? null,
        status: note.status,
        adminNote: note.adminNote ?? null,
        acknowledgedAt: note.acknowledgedAt ?? null,
        createdAt: note.createdAt,
      }));
      const unreadSupporterNotesCount = supporterNotes.filter(
        (n) => n.status === "unread",
      ).length;

      // --- Recent AI Events ---
      const recentAiEvents = [...unifiedAiEvents]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 40)
        .map((ev) => ({
          id: ev.id,
          familyId: ev.familyId,
          familyName: familyById.get(ev.familyId)?.name ?? "Deleted family",
          feature: ev.feature,
          model: ev.model,
          promptTokens: ev.promptTokens,
          completionTokens: ev.completionTokens,
          thinkingTokens: ev.thinkingTokens,
          totalTokens: ev.totalTokens,
          costUsd: roundUsd(ev.costUsd),
          costIdr: roundIdr(ev.costUsd),
          costSource: ev.costSource,
          createdAt: ev.createdAt,
        }));

      const aiByFeature = AI_FEATURES.map((feature) => {
        const entry = featureAgg.get(feature)!;
        const costUsd = roundUsd(entry.costUsd);
        const costUsdInRange = roundUsd(entry.costUsdInRange);
        return {
          feature,
          calls: entry.calls,
          callsInRange: entry.callsInRange,
          promptTokens: entry.promptTokens,
          completionTokens: entry.completionTokens,
          thinkingTokens: entry.thinkingTokens,
          tokens: entry.tokens,
          avgTokensPerCall:
            entry.calls > 0 ? Math.round(entry.tokens / entry.calls) : 0,
          costPer1kTokensUsd:
            entry.tokens > 0 ? roundUsd((entry.costUsd / entry.tokens) * 1000) : 0,
          costUsd,
          costIdr: roundIdr(costUsd),
          costUsdInRange,
          costIdrInRange: roundIdr(costUsdInRange),
        };
      });

      const aiByModel = Array.from(modelAgg.entries())
        .map(([model, entry]) => {
          const costUsd = roundUsd(entry.costUsd);
          const costUsdInRange = roundUsd(entry.costUsdInRange);
          return {
            model,
            calls: entry.calls,
            promptTokens: entry.promptTokens,
            completionTokens: entry.completionTokens,
            thinkingTokens: entry.thinkingTokens,
            tokens: entry.tokens,
            avgTokensPerCall:
              entry.calls > 0 ? Math.round(entry.tokens / entry.calls) : 0,
            costPer1kTokensUsd:
              entry.tokens > 0
                ? roundUsd((entry.costUsd / entry.tokens) * 1000)
                : 0,
            costUsd,
            costIdr: roundIdr(costUsd),
            costUsdInRange,
            costIdrInRange: roundIdr(costUsdInRange),
          };
        })
        .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

      const ratedInsights =
        feedbackTotals.helpful +
        feedbackTotals.notHelpful +
        feedbackTotals.unsafe;

      const aiFeedback = {
        totals: {
          ...feedbackTotals,
          helpfulRatePct: pct(feedbackTotals.helpful, ratedInsights),
        },
        byModel: Array.from(feedbackByModelMap.entries())
          .map(([model, stats]) => ({ model, ...stats }))
          .sort((a, b) => b.unsafe - a.unsafe || b.total - a.total),
        byKind: Array.from(feedbackByKindMap.entries())
          .map(([kind, stats]) => ({ kind, ...stats }))
          .sort((a, b) => b.unsafe - a.unsafe || b.total - a.total),
        flaggedRecent: flaggedInsights.slice(0, 25),
      };

      response.json({
        generatedAt: nowIso,
        superAdminEmail: admin.email,
        range: range.key,
        usdToIdr: USD_TO_IDR,
        aiDefaults: {
          dailyOnDemandLimit: effectiveAiDefaults.dailyOnDemandLimit,
          dailyGlobalLimit: effectiveAiDefaults.dailyGlobalLimit,
          weeklyInsightLimit: effectiveAiDefaults.weeklyInsightLimit,
        },
        systemAiConfig: {
          defaultFreeAiEnabled: effectiveAiDefaults.defaultFreeAiEnabled,
          dailyOnDemandLimit: effectiveSystemAi.hasCustomConfig
            ? effectiveAiDefaults.dailyOnDemandLimit
            : null,
          dailyGlobalLimit: effectiveSystemAi.hasCustomConfig
            ? effectiveAiDefaults.dailyGlobalLimit
            : null,
          weeklyInsightLimit: effectiveSystemAi.hasCustomConfig
            ? effectiveAiDefaults.weeklyInsightLimit
            : null,
          envDefaults: aiDefaults,
          updatedAt: effectiveSystemAi.updatedAt,
        },
        kpis: {
          totalUsers: activeUsers.length,
          disabledUsers: disabledUsersCount,
          deletedUsers: deletedUsersCount,
          verifiedUsers,
          newUsersInRange,
          activeSessionsNow: Number(activeSessionsCountRow?.count ?? 0),
          activeUsers7d: activeUserIds7d.size,
          totalFamilies: activeFamilies.length,
          suspendedFamilies: suspendedFamiliesCount,
          deletedFamilies,
          unreadSupporterNotes: unreadSupporterNotesCount,
          familiesWithAiConsent,
          familiesWithAiUsage: familiesWithAiUsageCount,
          newFamiliesInRange,
          totalChildren: activeChildren.length,
          deletedChildren,
          newChildrenInRange,
          totalLogs,
          logsInRange,
          logsLast24h: Number(logsLast24hRow?.count ?? 0),
          healthRecords: {
            growthMeasurements: Number(growthCountRow?.count ?? 0),
            vaccinesGiven: Number(vaccinesGivenCountRow?.count ?? 0),
            milestonesAchieved: Number(milestonesAchievedCountRow?.count ?? 0),
            medicinePlans: Number(medicinePlansCountRow?.count ?? 0),
            mpasiFoods: Number(mpasiFoodsCountRow?.count ?? 0),
            curhatEntries: Number(curhatEntriesCountRow?.count ?? 0),
            curhatSummaries: Number(curhatSummariesCountRow?.count ?? 0),
            aiInsights: Number(aiInsightsCountRow?.count ?? 0),
            pushSubscriptions: activePushSubs,
          },
          ai: {
            totalCalls: aiTotalCalls,
            quotaCallsAllTime: aiQuotaCallsAllTime,
            rangeCalls: aiRangeCalls,
            promptTokens: aiPromptTokens,
            completionTokens: aiCompletionTokens,
            thinkingTokens: aiThinkingTokens,
            totalTokens: aiTotalTokens,
            rangeTokens: aiRangeTokens,
            totalCostUsd: totalCostUsdRounded,
            totalCostIdr: roundIdr(totalCostUsdRounded),
            rangeCostUsd: rangeCostUsdRounded,
            rangeCostIdr: roundIdr(rangeCostUsdRounded),
            avgCostPerAiFamilyUsd:
              familiesWithAiUsageCount > 0
                ? roundUsd(aiTotalCostUsd / familiesWithAiUsageCount)
                : 0,
            avgCostPerCallUsd:
              aiTotalCalls > 0 ? roundUsd(aiTotalCostUsd / aiTotalCalls) : 0,
            exactCostCalls,
            estimatedCostCalls,
          },
        },
        logsByType,
        dailyTrend,
        aiByFeature,
        aiByModel,
        aiFeedback,
        activationFunnel,
        retention,
        collaboration,
        audience,
        operations,
        banner: bannerRow ?? {
          enabled: false,
          tone: "info" as BannerTone,
          title: "",
          message: "",
          linkLabel: null,
          linkUrl: null,
          dismissible: true,
          updatedAt: nowIso,
        },
        families: familiesTable,
        recentUsers,
        recentAiEvents,
        supportConfig: supportConfigRow,
        supporterNotes,
      });
    }),
  );

  // Per-family AI Quota Override, Expiry & Pause Control
  router.put(
    "/admin/families/:familyId/ai-override",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const familyId = routeParam(request, "familyId");
      if (!familyId) {
        sendError(response, 400, "VALIDATION_ERROR", "Missing family ID.");
        return;
      }
      const existingFamily = await db
        .select({ id: family.id })
        .from(family)
        .where(and(eq(family.id, familyId), isNull(family.deletedAt)))
        .get();
      if (!existingFamily) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }

      const input = parseBody(request, response, FamilyAiOverrideInputSchema);
      if (!input) return;

      const existingOverride = await db
        .select({
          bonusCredits: familyAiOverride.bonusCredits,
          aiExpiresAt: familyAiOverride.aiExpiresAt,
          onExpiry: familyAiOverride.onExpiry,
          weeklyResetAt: familyAiOverride.weeklyResetAt,
        })
        .from(familyAiOverride)
        .where(eq(familyAiOverride.familyId, familyId))
        .get();

      const updatedAt = getNow().toISOString();
      const normalizedExpiresAt =
        input.aiExpiresAt === undefined
          ? (existingOverride?.aiExpiresAt ?? null)
          : input.aiExpiresAt
            ? new Date(input.aiExpiresAt).toISOString()
            : null;
      const record = {
        familyId,
        aiPaused: input.aiPaused,
        dailyOnDemandLimit: input.dailyOnDemandLimit ?? null,
        dailyGlobalLimit: input.dailyGlobalLimit ?? null,
        weeklyInsightLimit: input.weeklyInsightLimit ?? null,
        bonusCredits:
          input.bonusCredits !== undefined
            ? input.bonusCredits
            : (existingOverride?.bonusCredits ?? 0),
        aiExpiresAt: normalizedExpiresAt,
        onExpiry:
          input.onExpiry ??
          (existingOverride?.onExpiry === "revert_to_default"
            ? "revert_to_default"
            : "disable_ai"),
        weeklyResetAt: existingOverride?.weeklyResetAt ?? null,
        note: input.note?.trim() ? input.note.trim() : null,
        updatedBy: admin.userId,
        updatedAt,
      };

      await db
        .insert(familyAiOverride)
        .values(record)
        .onConflictDoUpdate({
          target: familyAiOverride.familyId,
          set: {
            aiPaused: record.aiPaused,
            dailyOnDemandLimit: record.dailyOnDemandLimit,
            dailyGlobalLimit: record.dailyGlobalLimit,
            weeklyInsightLimit: record.weeklyInsightLimit,
            bonusCredits: record.bonusCredits,
            aiExpiresAt: record.aiExpiresAt,
            onExpiry: record.onExpiry,
            note: record.note,
            updatedBy: record.updatedBy,
            updatedAt: record.updatedAt,
          },
        });

      response.json({ override: record });
    }),
  );

  // Instant Per-Family AI Usage Actions (Non-expiring bonus credits + daily/weekly reset)
  router.post(
    "/admin/families/:familyId/ai-usage",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const familyId = routeParam(request, "familyId");
      if (!familyId) {
        sendError(response, 400, "VALIDATION_ERROR", "Missing family ID.");
        return;
      }
      const existingFamily = await db
        .select({ id: family.id, timezone: family.timezone })
        .from(family)
        .where(and(eq(family.id, familyId), isNull(family.deletedAt)))
        .get();
      if (!existingFamily) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }

      const input = parseBody(request, response, FamilyAiUsageActionSchema);
      if (!input) return;

      const now = getNow();
      const nowIso = now.toISOString();

      if (input.resetTodayCounters) {
        const todayStr = dateParts(now, existingFamily.timezone);
        await db
          .insert(aiUsage)
          .values({
            familyId,
            usageDate: todayStr,
            onDemandCalls: 0,
            totalCalls: 0,
          })
          .onConflictDoUpdate({
            target: [aiUsage.familyId, aiUsage.usageDate],
            set: { onDemandCalls: 0, totalCalls: 0 },
          });
      }

      let nextBonusCredits: number;
      let nextWeeklyResetAt: string | null;
      if (
        (input.deltaBonusCredits !== undefined &&
          input.deltaBonusCredits !== 0) ||
        input.resetWeeklyInsights
      ) {
        const existing = await db
          .select({
            bonusCredits: familyAiOverride.bonusCredits,
            weeklyResetAt: familyAiOverride.weeklyResetAt,
          })
          .from(familyAiOverride)
          .where(eq(familyAiOverride.familyId, familyId))
          .get();
        nextBonusCredits = Math.max(
          0,
          Math.min(
            100_000,
            (existing?.bonusCredits ?? 0) + (input.deltaBonusCredits ?? 0),
          ),
        );
        nextWeeklyResetAt = input.resetWeeklyInsights
          ? nowIso
          : (existing?.weeklyResetAt ?? null);

        await db
          .insert(familyAiOverride)
          .values({
            familyId,
            aiPaused: false,
            dailyOnDemandLimit: null,
            dailyGlobalLimit: null,
            weeklyInsightLimit: null,
            bonusCredits: nextBonusCredits,
            aiExpiresAt: null,
            onExpiry: "disable_ai",
            weeklyResetAt: nextWeeklyResetAt,
            note: null,
            updatedBy: admin.userId,
            updatedAt: nowIso,
          })
          .onConflictDoUpdate({
            target: familyAiOverride.familyId,
            set: {
              bonusCredits: nextBonusCredits,
              weeklyResetAt: nextWeeklyResetAt,
              updatedBy: admin.userId,
              updatedAt: nowIso,
            },
          });
      } else {
        const existing = await db
          .select({
            bonusCredits: familyAiOverride.bonusCredits,
            weeklyResetAt: familyAiOverride.weeklyResetAt,
          })
          .from(familyAiOverride)
          .where(eq(familyAiOverride.familyId, familyId))
          .get();
        nextBonusCredits = existing?.bonusCredits ?? 0;
        nextWeeklyResetAt = existing?.weeklyResetAt ?? null;
      }

      response.json({
        ok: true,
        bonusCredits: nextBonusCredits,
        resetTodayCounters: Boolean(input.resetTodayCounters),
        weeklyResetAt: nextWeeklyResetAt,
      });
    }),
  );

  // Suspend / Unsuspend Entire Family Workspace
  router.put(
    "/admin/families/:familyId/status",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const familyId = routeParam(request, "familyId");
      if (!familyId) {
        sendError(response, 400, "VALIDATION_ERROR", "Missing family ID.");
        return;
      }
      const existingFamily = await db
        .select({ id: family.id })
        .from(family)
        .where(and(eq(family.id, familyId), isNull(family.deletedAt)))
        .get();
      if (!existingFamily) {
        sendError(response, 404, "NOT_FOUND", "Family not found.");
        return;
      }

      const input = parseBody(request, response, FamilyStatusInputSchema);
      if (!input) return;

      const updatedAt = getNow().toISOString();
      const reason = input.reason?.trim() ? input.reason.trim() : null;
      const suspendedAt = input.suspended ? updatedAt : null;

      await db
        .insert(familyAccountControl)
        .values({
          familyId,
          suspended: input.suspended,
          reason,
          suspendedAt,
          suspendedBy: admin.userId,
          updatedAt,
        })
        .onConflictDoUpdate({
          target: familyAccountControl.familyId,
          set: {
            suspended: input.suspended,
            reason,
            suspendedAt,
            suspendedBy: admin.userId,
            updatedAt,
          },
        });

      response.json({
        familyId,
        suspended: input.suspended,
        reason,
        suspendedAt,
        updatedAt,
      });
    }),
  );

  // Disable / Enable User Account (instant session revocation + push stop)
  router.put(
    "/admin/users/:userId/status",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const targetUserId = routeParam(request, "userId");
      if (!targetUserId) {
        sendError(response, 400, "VALIDATION_ERROR", "Missing user ID.");
        return;
      }

      const targetUser = await db
        .select({
          id: user.id,
          email: user.email,
          tosVersion: user.tosVersion,
        })
        .from(user)
        .where(eq(user.id, targetUserId))
        .get();
      if (!targetUser || targetUser.tosVersion === "deleted") {
        sendError(response, 404, "NOT_FOUND", "User not found.");
        return;
      }

      const input = parseBody(request, response, UserStatusInputSchema);
      if (!input) return;

      if (
        input.disabled &&
        (targetUser.id === admin.userId ||
          isSuperAdminEmail(targetUser.email, superAdminEmails))
      ) {
        sendError(
          response,
          409,
          "CONFLICT",
          "Cannot disable your own account or another super administrator.",
        );
        return;
      }

      const updatedAt = getNow().toISOString();
      const reason = input.reason?.trim() ? input.reason.trim() : null;
      const disabledAt = input.disabled ? updatedAt : null;

      await db.transaction(async (tx) => {
        await tx
          .insert(userAccountControl)
          .values({
            userId: targetUserId,
            disabled: input.disabled,
            reason,
            disabledAt,
            disabledBy: admin.userId,
            updatedAt,
          })
          .onConflictDoUpdate({
            target: userAccountControl.userId,
            set: {
              disabled: input.disabled,
              reason,
              disabledAt,
              disabledBy: admin.userId,
              updatedAt,
            },
          });

        if (input.disabled) {
          await tx.delete(session).where(eq(session.userId, targetUserId));
          await tx
            .update(pushSubscription)
            .set({ disabledAt: updatedAt })
            .where(
              and(
                eq(pushSubscription.userId, targetUserId),
                isNull(pushSubscription.disabledAt),
              ),
            );
        }
      });

      response.json({
        userId: targetUserId,
        disabled: input.disabled,
        reason,
        disabledAt,
        updatedAt,
      });
    }),
  );

  // Admin Delete User Account (with safe sole-parent family cascade option)
  router.delete(
    "/admin/users/:userId",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const targetUserId = routeParam(request, "userId");
      if (!targetUserId) {
        sendError(response, 400, "VALIDATION_ERROR", "Missing user ID.");
        return;
      }

      const targetUser = await db
        .select({
          id: user.id,
          email: user.email,
          tosVersion: user.tosVersion,
        })
        .from(user)
        .where(eq(user.id, targetUserId))
        .get();
      if (!targetUser || targetUser.tosVersion === "deleted") {
        sendError(response, 404, "NOT_FOUND", "User not found.");
        return;
      }

      if (
        targetUser.id === admin.userId ||
        isSuperAdminEmail(targetUser.email, superAdminEmails)
      ) {
        sendError(
          response,
          409,
          "CONFLICT",
          "Cannot delete your own account or another super administrator.",
        );
        return;
      }

      const rawBody =
        request.body && typeof request.body === "object" ? request.body : {};
      const parsed = DeleteUserInputSchema.safeParse({
        soleFamilyMode:
          typeof request.query.soleFamilyMode === "string"
            ? request.query.soleFamilyMode
            : (rawBody as { soleFamilyMode?: unknown }).soleFamilyMode,
      });
      if (!parsed.success) {
        sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Invalid account deletion options.",
        );
        return;
      }

      const result = await adminDeleteUserAccount(db, targetUserId, {
        soleFamilyMode: parsed.data.soleFamilyMode,
        now: getNow(),
      });
      if (!result.ok) {
        response.status(409).json({
          error: {
            code: "SOLE_PARENT",
            message:
              "This user is the sole parent in one or more active families. Choose whether to soft-delete or permanently delete those families.",
            soleParentFamilies: result.soleParentFamilies,
          },
        });
        return;
      }

      response.json(result);
    }),
  );

  // Global Default AI Policy Control (editable live without .env redeploy)
  router.put(
    "/admin/ai-config",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const input = parseBody(request, response, SystemAiConfigInputSchema);
      if (!input) return;

      const updatedAt = getNow().toISOString();
      const record = {
        id: GLOBAL_AI_CONFIG_ID,
        defaultFreeAiEnabled: input.defaultFreeAiEnabled,
        dailyOnDemandLimit: input.dailyOnDemandLimit ?? null,
        dailyGlobalLimit: input.dailyGlobalLimit ?? null,
        weeklyInsightLimit: input.weeklyInsightLimit ?? null,
        updatedBy: admin.userId,
        updatedAt,
      };

      await db
        .insert(systemAiConfig)
        .values(record)
        .onConflictDoUpdate({
          target: systemAiConfig.id,
          set: {
            defaultFreeAiEnabled: record.defaultFreeAiEnabled,
            dailyOnDemandLimit: record.dailyOnDemandLimit,
            dailyGlobalLimit: record.dailyGlobalLimit,
            weeklyInsightLimit: record.weeklyInsightLimit,
            updatedBy: record.updatedBy,
            updatedAt: record.updatedAt,
          },
        });

      response.json({ config: record });
    }),
  );

  // Live QRIS Support Page Configuration
  router.put(
    "/admin/support-config",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const input = parseBody(request, response, SupportConfigInputSchema);
      if (!input) return;

      const existing = await getPublicSupportConfig(db);
      const updatedAt = getNow().toISOString();
      const qrisImageData =
        input.qrisImageData === undefined
          ? existing.qrisImageData
          : input.qrisImageData;

      const record = {
        id: GLOBAL_SUPPORT_CONFIG_ID,
        enabled: input.enabled,
        merchantName: input.merchantName,
        nmid: input.nmid?.trim() ? input.nmid.trim() : null,
        qrisImageData,
        noteEn: input.noteEn?.trim() ? input.noteEn.trim() : null,
        noteId: input.noteId?.trim() ? input.noteId.trim() : null,
        updatedBy: admin.userId,
        updatedAt,
      };

      await db
        .insert(systemSupportConfig)
        .values(record)
        .onConflictDoUpdate({
          target: systemSupportConfig.id,
          set: {
            enabled: record.enabled,
            merchantName: record.merchantName,
            nmid: record.nmid,
            qrisImageData: record.qrisImageData,
            noteEn: record.noteEn,
            noteId: record.noteId,
            updatedBy: record.updatedBy,
            updatedAt: record.updatedAt,
          },
        });

      response.json({
        support: {
          enabled: record.enabled,
          merchantName: record.merchantName,
          nmid: record.nmid,
          qrisImageData: record.qrisImageData,
          noteEn: record.noteEn,
          noteId: record.noteId,
          updatedAt: record.updatedAt,
        },
      });
    }),
  );

  // Supporter Thank-You Note Moderation
  router.patch(
    "/admin/supporter-notes/:noteId",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const noteId = routeParam(request, "noteId");
      if (!noteId) {
        sendError(response, 400, "VALIDATION_ERROR", "Missing note ID.");
        return;
      }

      const input = parseBody(
        request,
        response,
        UpdateSupporterNoteInputSchema,
      );
      if (!input) return;

      const nowIso = getNow().toISOString();
      const [updated] = await db
        .update(supporterNote)
        .set({
          status: input.status,
          adminNote: input.adminNote?.trim() ? input.adminNote.trim() : null,
          acknowledgedBy:
            input.status === "acknowledged" ? admin.userId : null,
          acknowledgedAt: input.status === "acknowledged" ? nowIso : null,
        })
        .where(eq(supporterNote.id, noteId))
        .returning({ id: supporterNote.id, status: supporterNote.status });

      if (!updated) {
        sendError(response, 404, "NOT_FOUND", "Supporter note not found.");
        return;
      }

      response.json({ ok: true, note: updated });
    }),
  );

  router.delete(
    "/admin/supporter-notes/:noteId",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const noteId = routeParam(request, "noteId");
      if (!noteId) {
        sendError(response, 400, "VALIDATION_ERROR", "Missing note ID.");
        return;
      }

      await db.delete(supporterNote).where(eq(supporterNote.id, noteId));
      response.json({ ok: true });
    }),
  );

  router.delete(
    "/admin/families/:familyId/ai-override",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const familyId = routeParam(request, "familyId");
      if (!familyId) {
        sendError(response, 400, "VALIDATION_ERROR", "Missing family ID.");
        return;
      }

      await db
        .delete(familyAiOverride)
        .where(eq(familyAiOverride.familyId, familyId));
      response.json({ ok: true });
    }),
  );

  // Global Announcement / Maintenance Banner Control
  router.put(
    "/admin/banner",
    handler(async (request: Request, response: Response) => {
      response.setHeader("Cache-Control", "no-store");
      const admin = await requireSuperAdmin(response);
      if (!admin) return;

      const input = parseBody(request, response, SystemBannerInputSchema);
      if (!input) return;

      const updatedAt = getNow().toISOString();
      const linkLabel = input.linkLabel?.trim() || null;
      const linkUrl = input.linkUrl?.trim() || null;
      const record = {
        id: GLOBAL_BANNER_ID,
        enabled: input.enabled,
        tone: input.tone,
        title: input.title,
        message: input.message,
        linkLabel: linkUrl ? linkLabel : null,
        linkUrl,
        dismissible: input.dismissible,
        updatedBy: admin.userId,
        updatedAt,
      };

      await db
        .insert(systemBanner)
        .values(record)
        .onConflictDoUpdate({
          target: systemBanner.id,
          set: {
            enabled: record.enabled,
            tone: record.tone,
            title: record.title,
            message: record.message,
            linkLabel: record.linkLabel,
            linkUrl: record.linkUrl,
            dismissible: record.dismissible,
            updatedBy: record.updatedBy,
            updatedAt: record.updatedAt,
          },
        });

      response.json({
        banner: {
          enabled: record.enabled,
          tone: record.tone,
          title: record.title,
          message: record.message,
          linkLabel: record.linkLabel,
          linkUrl: record.linkUrl,
          dismissible: record.dismissible,
          updatedAt: record.updatedAt,
        },
      });
    }),
  );

  return router;
}
