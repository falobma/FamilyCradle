import { createHash } from "node:crypto";
import {
  isFeedingEnabled,
  isModuleEnabled,
  parseEnabledModules,
} from "@familycradle/shared";
import { and, desc, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";
import { Router } from "express";
import {
  consumeBonusCredit,
  recordAiUsageEvent,
  refundBonusCredit,
  reserveDailyQuotaOrBonus,
  resolveAiCost,
  resolveFamilyAiLimits,
  type ResolvedFamilyAiLimits,
} from "../ai-cost.js";
import {
  aiInsight,
  child,
  family,
  familyMember,
  growthMeasurement,
  logEntry,
  mpasiFood,
  userProfile,
} from "../db/schema.js";
import { correctedAgeDays as computeCorrectedAgeDays } from "../health/rules.js";
import { createUuidV7 } from "../ids.js";
import {
  bumpFamilyRev,
  routeHandler as handler,
  sendError,
  sessionUserId,
} from "./_shared.js";
import type { Database as Db } from "./_shared.js";
import {
  addDays,
  calculateMetrics,
  currentWeek,
  dateParts,
  detailsFor,
  localMidnight,
  previousWeek,
} from "./insights/metrics.js";
import { populationComparison, taskInstructions } from "./insights/prompts.js";
import { callOpenRouter } from "./insights/provider.js";
import {
  fallbackOutput,
  parseInsightOutput,
  retryable,
  safeOutput,
} from "./insights/safety.js";
import {
  DAILY_GLOBAL_LIMIT,
  DAILY_ON_DEMAND_LIMIT,
  FeedbackSchema,
  GenerateSchema,
  PROMPT_VERSION,
  UuidSchema,
  WEEKLY_SUCCESSFUL_LIMIT,
} from "./insights/types.js";
import type {
  JsonRecord,
  Language,
  ProviderResponse,
} from "./insights/types.js";

function normalizeTokenUsage(usage: ProviderResponse["usage"]) {
  if (!usage) return null;
  return {
    prompt: usage.prompt,
    completion: usage.completion,
    thinking: usage.thinking ?? 0,
    total: usage.total,
  };
}

function buildWeeklyQuota(
  used: number,
  limit: number,
  resetsAt: string,
  extra?: {
    bonusCredits?: number;
    aiPaused?: boolean;
    pauseReason?: ResolvedFamilyAiLimits["pauseReason"];
    aiExpiresAt?: string | null;
  },
) {
  const bonusCredits = Math.max(0, extra?.bonusCredits ?? 0);
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used) + bonusCredits,
    resetsAt,
    ...(bonusCredits > 0 ? { bonusCredits } : {}),
    ...(extra?.aiPaused
      ? { aiPaused: true, pauseReason: extra.pauseReason ?? "paused" }
      : {}),
    ...(extra?.aiExpiresAt ? { aiExpiresAt: extra.aiExpiresAt } : {}),
  };
}

function effectiveWeekStart(
  weekStartAt: string,
  weeklyResetAt: string | null,
): string {
  if (weeklyResetAt && weeklyResetAt > weekStartAt) {
    return weeklyResetAt;
  }
  return weekStartAt;
}

async function countWeeklySuccessfulInsights(
  executor: Pick<Db, "select">,
  familyId: string,
  weekStartAt: string,
  weekEndAt: string,
) {
  const row = await executor
    .select({ count: sql<number>`count(*)` })
    .from(aiInsight)
    .where(
      and(
        eq(aiInsight.familyId, familyId),
        gte(aiInsight.createdAt, weekStartAt),
        lt(aiInsight.createdAt, weekEndAt),
      ),
    )
    .get();
  return Number(row?.count ?? 0);
}

export function createInsightsRouter(
  db: Db,
  options: {
    apiKey?: string;
    model?: string;
    onDemandLimit?: number;
    globalLimit?: number;
    weeklyLimit?: number;
    generate?: (prompt: string) => Promise<ProviderResponse>;
    now?: () => Date;
  } = {},
) {
  const router = Router();
  const now = options.now ?? (() => new Date());
  const model = options.model ?? "openai/gpt-6-luna";
  const onDemandLimit = options.onDemandLimit ?? DAILY_ON_DEMAND_LIMIT;
  const globalLimit = options.globalLimit ?? DAILY_GLOBAL_LIMIT;
  const weeklyLimit = options.weeklyLimit ?? WEEKLY_SUCCESSFUL_LIMIT;
  const generate = options.generate
    ? (_apiKey: string, _model: string, prompt: string) =>
        options.generate!(prompt)
    : callOpenRouter;

  async function getContext(childId: string, userId: string) {
    return db
      .select({
        familyId: family.id,
        timezone: family.timezone,
        aiConsent: family.aiConsent,
        enabledModules: family.enabledModules,
        childId: child.id,
        dateOfBirth: child.dateOfBirth,
        sex: child.sex,
        feedingMode: child.feedingMode,
        milkTargetMode: child.milkTargetMode,
        milkTargetManualMl: child.milkTargetManualMl,
        birthWeightG: child.birthWeightG,
        gestationalAgeWeeks: child.gestationalAgeWeeks,
        gestationalAgeDays: child.gestationalAgeDays,
      })
      .from(child)
      .innerJoin(family, eq(family.id, child.familyId))
      .innerJoin(
        familyMember,
        and(
          eq(familyMember.familyId, family.id),
          eq(familyMember.userId, userId),
          isNull(familyMember.removedAt),
        ),
      )
      .where(
        and(
          eq(child.id, childId),
          isNull(child.deletedAt),
          isNull(family.deletedAt),
        ),
      )
      .get();
  }

  async function loadData(
    context: NonNullable<Awaited<ReturnType<typeof getContext>>>,
    userId: string,
    currentTime: Date,
  ) {
    const week = previousWeek(currentTime, context.timezone);
    const today = dateParts(currentTime, context.timezone);
    const fourteenDaysAgo = localMidnight(
      addDays(today, -13),
      context.timezone,
    );
    const [
      weekLogs,
      recentLogs,
      weekGrowth,
      weekPumping,
      recentPumping,
      recentGrowth,
      foods,
    ] = await Promise.all([
      db
        .select({
          type: logEntry.type,
          startedAt: logEntry.startedAt,
          endedAt: logEntry.endedAt,
          amountMl: logEntry.amountMl,
          durationSec: logEntry.durationSec,
          details: logEntry.details,
        })
        .from(logEntry)
        .where(
          and(
            eq(logEntry.familyId, context.familyId),
            eq(logEntry.childId, context.childId),
            gte(logEntry.startedAt, week.startAt),
            lt(logEntry.startedAt, week.endAt),
            isNull(logEntry.deletedAt),
            eq(logEntry.status, "completed"),
          ),
        ),
      db
        .select({
          type: logEntry.type,
          startedAt: logEntry.startedAt,
          endedAt: logEntry.endedAt,
          amountMl: logEntry.amountMl,
          durationSec: logEntry.durationSec,
          details: logEntry.details,
        })
        .from(logEntry)
        .where(
          and(
            eq(logEntry.familyId, context.familyId),
            eq(logEntry.childId, context.childId),
            gte(logEntry.startedAt, fourteenDaysAgo),
            lte(logEntry.startedAt, currentTime.toISOString()),
            isNull(logEntry.deletedAt),
            eq(logEntry.status, "completed"),
          ),
        ),
      db
        .select({
          measuredAt: growthMeasurement.measuredAt,
          weightG: growthMeasurement.weightG,
          lengthMm: growthMeasurement.lengthMm,
          headCircMm: growthMeasurement.headCircMm,
        })
        .from(growthMeasurement)
        .where(
          and(
            eq(growthMeasurement.familyId, context.familyId),
            eq(growthMeasurement.childId, context.childId),
            gte(growthMeasurement.measuredAt, week.start),
            lt(growthMeasurement.measuredAt, addDays(week.end, 1)),
            isNull(growthMeasurement.deletedAt),
          ),
        ),
      db
        .select({
          startedAt: logEntry.startedAt,
          endedAt: logEntry.endedAt,
          amountMl: logEntry.amountMl,
          durationSec: logEntry.durationSec,
        })
        .from(logEntry)
        .where(
          and(
            eq(logEntry.familyId, context.familyId),
            isNull(logEntry.childId),
            eq(logEntry.type, "pumping"),
            gte(logEntry.startedAt, week.startAt),
            lt(logEntry.startedAt, week.endAt),
            isNull(logEntry.deletedAt),
            eq(logEntry.status, "completed"),
          ),
        ),
      db
        .select({
          startedAt: logEntry.startedAt,
          endedAt: logEntry.endedAt,
          amountMl: logEntry.amountMl,
          durationSec: logEntry.durationSec,
        })
        .from(logEntry)
        .where(
          and(
            eq(logEntry.familyId, context.familyId),
            isNull(logEntry.childId),
            eq(logEntry.type, "pumping"),
            gte(logEntry.startedAt, fourteenDaysAgo),
            lte(logEntry.startedAt, currentTime.toISOString()),
            isNull(logEntry.deletedAt),
            eq(logEntry.status, "completed"),
          ),
        ),
      db
        .select({
          measuredAt: growthMeasurement.measuredAt,
          weightG: growthMeasurement.weightG,
          lengthMm: growthMeasurement.lengthMm,
          headCircMm: growthMeasurement.headCircMm,
        })
        .from(growthMeasurement)
        .where(
          and(
            eq(growthMeasurement.familyId, context.familyId),
            eq(growthMeasurement.childId, context.childId),
            gte(growthMeasurement.measuredAt, addDays(today, -13)),
            lte(growthMeasurement.measuredAt, today),
            isNull(growthMeasurement.deletedAt),
          ),
        ),
      db
        .select({
          name: mpasiFood.name,
          reactionStatus: mpasiFood.reactionStatus,
          isCommonAllergen: mpasiFood.isCommonAllergen,
          firstIntroducedAt: mpasiFood.firstIntroducedAt,
        })
        .from(mpasiFood)
        .where(
          and(
            eq(mpasiFood.familyId, context.familyId),
            eq(mpasiFood.childId, context.childId),
            isNull(mpasiFood.deletedAt),
          ),
        ),
    ]);
    const ageDays = Math.max(
      0,
      Math.floor(
        (Date.parse(`${today}T00:00:00Z`) -
          Date.parse(`${context.dateOfBirth}T00:00:00Z`)) /
          86_400_000,
      ),
    );
    const correctedAgeDays = computeCorrectedAgeDays(context, today);
    const weeklyMetrics = calculateMetrics(
      weekLogs,
      weekGrowth,
      weekPumping,
      context.timezone,
      context.dateOfBirth,
    );
    const recentMetrics = calculateMetrics(
      recentLogs,
      recentGrowth,
      recentPumping,
      context.timezone,
      context.dateOfBirth,
    );
    const mpasiLogs = recentLogs.filter((entry) => entry.type === "mpasi");
    const textures = mpasiLogs
      .map((entry) => detailsFor(entry).texture)
      .filter((texture): texture is string => typeof texture === "string");
    const triedFoodNames = foods
      .filter(
        (food) =>
          food.reactionStatus === "none" && food.firstIntroducedAt !== null,
      )
      .map((food) => food.name)
      .filter((name) => name.length > 0);
    const avoidFoods = foods
      .filter((food) => food.reactionStatus !== "none")
      .map((food) => food.name)
      .filter((name) => name.length > 0);
    const language =
      (
        await db
          .select({ language: userProfile.language })
          .from(userProfile)
          .where(eq(userProfile.userId, userId))
          .get()
      )?.language ?? "id";
    const latestGrowth = [...recentGrowth]
      .sort((left, right) => left.measuredAt.localeCompare(right.measuredAt))
      .at(-1);
    return {
      week: { start: week.start, end: week.end, ...weeklyMetrics },
      ageDays,
      correctedAgeDays,
      sex: context.sex,
      feedingMode: context.feedingMode,
      language: language as Language,
      populationComparison: populationComparison(
        context.sex === "male" ? "male" : "female",
        ageDays,
        latestGrowth?.weightG ?? null,
        latestGrowth?.lengthMm ?? null,
      ),
      recent: {
        windowDays: 14,
        ...recentMetrics,
        latestTexture: textures.at(-1) ?? null,
        triedFoods: [...new Set(triedFoodNames)],
        avoidFoods: [...new Set(avoidFoods)],
        allergenFoodsNotTried: foods
          .filter(
            (food) =>
              food.isCommonAllergen &&
              food.reactionStatus === "none" &&
              !triedFoodNames.includes(food.name),
          )
          .map((food) => food.name),
      },
    };
  }

  router.get(
    "/children/:cid/insights",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = request.params.cid ?? "";
      if (!userId)
        return void sendError(
          response,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      if (!UuidSchema.safeParse(childId).success)
        return void sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Invalid child ID.",
        );
      const context = await getContext(childId, userId);
      if (!context)
        return void sendError(response, 404, "NOT_FOUND", "Child not found.");
      const currentTime = now();
      const quotaWeek = currentWeek(currentTime, context.timezone);
      const [data, insights, familyLimits] = await Promise.all([
        loadData(context, userId, currentTime),
        db
          .select({
            id: aiInsight.id,
            kind: aiInsight.kind,
            model: aiInsight.model,
            content: aiInsight.content,
            createdAt: aiInsight.createdAt,
            feedback: aiInsight.feedback,
            promptTokens: aiInsight.promptTokens,
            completionTokens: aiInsight.completionTokens,
            thinkingTokens: aiInsight.thinkingTokens,
            totalTokens: aiInsight.totalTokens,
          })
          .from(aiInsight)
          .where(
            and(
              eq(aiInsight.familyId, context.familyId),
              eq(aiInsight.childId, childId),
            ),
          )
          .orderBy(desc(aiInsight.createdAt))
          .limit(10),
        resolveFamilyAiLimits(
          db,
          context.familyId,
          {
            onDemandLimit,
            globalLimit,
            weeklyLimit,
          },
          currentTime,
        ),
      ]);
      const usedThisWeek = await countWeeklySuccessfulInsights(
        db,
        context.familyId,
        effectiveWeekStart(quotaWeek.startAt, familyLimits.weeklyResetAt),
        quotaWeek.endAt,
      );
      response.json({
        consentEnabled: context.aiConsent,
        week: data.week,
        weeklyQuota: buildWeeklyQuota(
          usedThisWeek,
          familyLimits.weeklyLimit,
          quotaWeek.endAt,
          {
            bonusCredits: familyLimits.bonusCredits,
            aiPaused: familyLimits.aiPaused,
            pauseReason: familyLimits.pauseReason,
            aiExpiresAt: familyLimits.aiExpiresAt,
          },
        ),
        populationComparison: data.populationComparison,
        insights: insights.map((insight) => ({
          id: insight.id,
          kind: insight.kind,
          model: insight.model,
          content: JSON.parse(insight.content),
          createdAt: insight.createdAt,
          feedback: insight.feedback,
          tokenUsage:
            insight.promptTokens === null &&
            insight.completionTokens === null &&
            insight.thinkingTokens === null &&
            insight.totalTokens === null
              ? null
              : {
                  prompt: insight.promptTokens ?? 0,
                  completion: insight.completionTokens ?? 0,
                  thinking: insight.thinkingTokens ?? 0,
                  total: insight.totalTokens ?? 0,
                },
        })),
      });
    }),
  );

  router.post(
    "/children/:cid/insights",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      const childId = request.params.cid ?? "";
      if (!userId)
        return void sendError(
          response,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      if (!UuidSchema.safeParse(childId).success)
        return void sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Invalid child ID.",
        );
      const parsed = GenerateSchema.safeParse(request.body);
      if (!parsed.success)
        return void sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Invalid insight request.",
        );
      const context = await getContext(childId, userId);
      if (!context)
        return void sendError(response, 404, "NOT_FOUND", "Child not found.");
      if (!context.aiConsent)
        return void sendError(
          response,
          403,
          "AI_CONSENT_REQUIRED",
          "A parent must enable family AI analysis before generating insights.",
        );
      if (!options.apiKey && !options.generate)
        return void sendError(
          response,
          503,
          "AI_UNAVAILABLE",
          "AI insights are not configured on the server.",
        );

      const currentTime = now();
      const data = await loadData(context, userId, currentTime);
      const { kind } = parsed.data;
      const language = parsed.data.language ?? data.language;
      const recent = data.recent;
      if (kind === "mpasi_suggestion" && data.ageDays < 180)
        return void sendError(
          response,
          422,
          "AGE_RESTRICTION",
          "MPASI suggestions are available from six months of age.",
        );
      if (!recent.daysWithLogs && recent.growth.measurementCount === 0)
        return void sendError(
          response,
          422,
          "INSUFFICIENT_DATA",
          "There is not enough recent journal data.",
        );

      const enabledModules = parseEnabledModules(context.enabledModules);
      const missingData: string[] = [];
      if (kind === "pattern") {
        if (recent.daysWithLogs < 14)
          missingData.push(
            `${14 - recent.daysWithLogs} of the 14 days have no journal records.`,
          );
        if (recent.growth.measurementCount === 0)
          missingData.push(
            "No recorded growth measurements in the 14-day window.",
          );
        if (
          (isFeedingEnabled(enabledModules) ||
            isModuleEnabled(enabledModules, "pumping")) &&
          recent.feeding.bottleSessions === 0 &&
          recent.feeding.breastfeedingSessions === 0 &&
          recent.feeding.pumpingSessions === 0
        )
          missingData.push("No feeding records.");
        if (
          isModuleEnabled(enabledModules, "sleep") &&
          recent.sleep.sessions === 0
        )
          missingData.push("No sleep records.");
        if (
          isModuleEnabled(enabledModules, "mpasi") &&
          recent.mpasiMeals === 0
        )
          missingData.push("No MPASI records.");
      } else if (kind === "milk_suggestion") {
        const totalMilkLogs =
          recent.feeding.bottleSessions +
          recent.feeding.breastfeedingSessions +
          recent.feeding.pumpingSessions;
        if (totalMilkLogs === 0)
          missingData.push(
            "No recent milk, breastfeeding, or pumping records.",
          );
        else if (totalMilkLogs < 3)
          missingData.push(
            `Only ${totalMilkLogs} feeding/pumping record(s) are available in the 14-day window.`,
          );
      } else if (kind === "sleep_suggestion") {
        if (recent.sleep.sessions === 0)
          missingData.push("No recent sleep records.");
        else if (recent.sleep.sessions < 3)
          missingData.push(
            `Only ${recent.sleep.sessions} sleep record(s) are available.`,
          );
      } else if (kind === "mpasi_suggestion") {
        if (recent.mpasiMeals === 0) missingData.push("No MPASI records.");
        if (recent.latestTexture === null)
          missingData.push("No latest recorded texture.");
      }

      const input: JsonRecord = {
        child: {
          ageDays: data.ageDays,
          correctedAgeDays: data.correctedAgeDays,
          sex: data.sex,
          feedingMode: data.feedingMode,
          ...(kind === "milk_suggestion"
            ? {
                milkTargetMode: context.milkTargetMode,
                ...(context.milkTargetManualMl !== null
                  ? { milkTargetManualMl: context.milkTargetManualMl }
                  : {}),
                birthWeightG: context.birthWeightG,
              }
            : {}),
        },
        language,
        kind,
        trackedModules: enabledModules,
        data: recent,
        populationComparison: data.populationComparison,
        missingData,
        ...(kind === "mpasi_suggestion" ? { allergenObservationDays: 3 } : {}),
      };
      const inputJson = JSON.stringify(input);
      const inputHash = createHash("sha256")
        .update(`${PROMPT_VERSION}:${inputJson}`)
        .digest("hex");
      const cutoff = new Date(
        currentTime.valueOf() - 24 * 60 * 60_000,
      ).toISOString();
      const quotaWeek = currentWeek(currentTime, context.timezone);
      const familyLimits = await resolveFamilyAiLimits(
        db,
        context.familyId,
        {
          onDemandLimit,
          globalLimit,
          weeklyLimit,
        },
        currentTime,
      );
      if (familyLimits.aiPaused) {
        if (familyLimits.pauseReason === "expired") {
          return void sendError(
            response,
            403,
            "AI_ACCESS_EXPIRED",
            "Your AI capabilities have expired. Please contact the admin at Falobma36@gmail.com to renew your AI access.",
          );
        }
        return void sendError(
          response,
          403,
          "AI_PAUSED",
          "Your AI capabilities are currently disabled. Please contact the admin at Falobma36@gmail.com to enable AI access.",
        );
      }
      const weekStartForQuota = effectiveWeekStart(
        quotaWeek.startAt,
        familyLimits.weeklyResetAt,
      );
      const cached = await db
        .select()
        .from(aiInsight)
        .where(
          and(
            eq(aiInsight.familyId, context.familyId),
            eq(aiInsight.childId, childId),
            eq(aiInsight.kind, kind),
            eq(aiInsight.inputHash, inputHash),
            gte(aiInsight.createdAt, cutoff),
          ),
        )
        .get();
      if (cached) {
        const usedThisWeek = await countWeeklySuccessfulInsights(
          db,
          context.familyId,
          weekStartForQuota,
          quotaWeek.endAt,
        );
        response.json({
          id: cached.id,
          kind: cached.kind,
          model: cached.model,
          content: JSON.parse(cached.content),
          createdAt: cached.createdAt,
          feedback: cached.feedback,
          tokenUsage:
            cached.promptTokens === null &&
            cached.completionTokens === null &&
            cached.thinkingTokens === null &&
            cached.totalTokens === null
              ? null
              : {
                  prompt: cached.promptTokens ?? 0,
                  completion: cached.completionTokens ?? 0,
                  thinking: cached.thinkingTokens ?? 0,
                  total: cached.totalTokens ?? 0,
                },
          cached: true,
          populationComparison: data.populationComparison,
          weeklyQuota: buildWeeklyQuota(
            usedThisWeek,
            familyLimits.weeklyLimit,
            quotaWeek.endAt,
            {
              bonusCredits: familyLimits.bonusCredits,
              aiPaused: familyLimits.aiPaused,
              pauseReason: familyLimits.pauseReason,
              aiExpiresAt: familyLimits.aiExpiresAt,
            },
          ),
        });
        return;
      }

      const usedThisWeek = await countWeeklySuccessfulInsights(
        db,
        context.familyId,
        weekStartForQuota,
        quotaWeek.endAt,
      );
      const effectiveWeeklyLimit = familyLimits.weeklyLimit;
      const effectiveOnDemandLimit = familyLimits.onDemandLimit;
      const effectiveGlobalLimit = familyLimits.globalLimit;
      const currentBonusCredits = familyLimits.bonusCredits;
      if (usedThisWeek >= effectiveWeeklyLimit && currentBonusCredits <= 0) {
        return void sendError(
          response,
          429,
          "AI_WEEKLY_LIMIT_EXCEEDED",
          `The family AI limit of ${effectiveWeeklyLimit} successful insights per week has been reached. Please try again next week.`,
        );
      }

      const usageDate = dateParts(currentTime, context.timezone);

      const prompt = `${taskInstructions[kind]}\n\nLanguage: ${language}\nStructured input:\n${inputJson}`;
      let providerResponse: ProviderResponse | undefined;
      let bonusConsumedOnDaily = false;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const latestContext = await getContext(childId, userId);
        if (!latestContext)
          return void sendError(response, 404, "NOT_FOUND", "Child not found.");
        if (!latestContext.aiConsent)
          return void sendError(
            response,
            403,
            "AI_CONSENT_REQUIRED",
            "Family AI consent was withdrawn.",
          );
        const reservation = await reserveDailyQuotaOrBonus(
          db,
          context.familyId,
          usageDate,
          effectiveOnDemandLimit,
          effectiveGlobalLimit,
          bonusConsumedOnDaily ? 0 : currentBonusCredits,
        );
        if (!reservation.allowed) {
          return void sendError(
            response,
            429,
            "AI_QUOTA_EXCEEDED",
            "The family AI limit has been reached for today. Please try again tomorrow.",
          );
        }
        if (reservation.usedBonus) {
          bonusConsumedOnDaily = true;
        }
        try {
          providerResponse = await generate(
            options.apiKey ?? "",
            model,
            prompt,
          );
          break;
        } catch (error) {
          if (attempt === 0 && retryable(error)) continue;
          if (bonusConsumedOnDaily) {
            await refundBonusCredit(db, context.familyId);
          }
          sendError(
            response,
            502,
            "AI_PROVIDER_ERROR",
            "The AI service could not complete this request. Please try again.",
          );
          return;
        }
      }
      const latestContext = await getContext(childId, userId);
      if (!latestContext)
        return void sendError(response, 404, "NOT_FOUND", "Child not found.");
      if (!latestContext.aiConsent)
        return void sendError(
          response,
          403,
          "AI_CONSENT_REQUIRED",
          "Family AI consent was withdrawn.",
        );
      if (!providerResponse) throw new Error("Missing AI provider response.");
      const { text: rawOutput, finishReason } = providerResponse;
      const resolvedModel = providerResponse.model?.trim() || model;
      const normalizedUsage = normalizeTokenUsage(providerResponse.usage);
      const resolvedCost = resolveAiCost({
        exactCostUsd: providerResponse.usage?.costUsd,
        promptTokens: normalizedUsage?.prompt ?? 0,
        completionTokens: normalizedUsage?.completion ?? 0,
        thinkingTokens: normalizedUsage?.thinking ?? 0,
      });
      const parsedOutput = parseInsightOutput(rawOutput);
      const normalizedFinishReason = finishReason?.toLowerCase();
      const rejectionReason =
        normalizedFinishReason &&
        !["stop", "completed"].includes(normalizedFinishReason)
          ? ["length", "max_tokens"].includes(normalizedFinishReason)
            ? "truncated_response"
            : "provider_incomplete"
          : "reason" in parsedOutput
            ? parsedOutput.reason
            : safeOutput(
                parsedOutput.output,
                input,
                kind,
                recent.avoidFoods,
                data.ageDays,
              );
      if (rejectionReason || !("output" in parsedOutput)) {
        if (bonusConsumedOnDaily) {
          await refundBonusCredit(db, context.familyId);
        }
        const baseRejectionReason = rejectionReason?.startsWith(
          "unsupported_number:",
        )
          ? "unsupported_number"
          : rejectionReason;
        const unsupportedNumber = rejectionReason?.startsWith(
          "unsupported_number:",
        )
          ? rejectionReason.slice("unsupported_number:".length)
          : null;
        const trimmed = rawOutput.trim();
        request.log.warn(
          {
            kind,
            rejectionReason: baseRejectionReason,
            unsupportedNumber,
            finishReason,
            responseLength: rawOutput.length,
            startsWithObject: trimmed.startsWith("{"),
            endsWithObject: trimmed.endsWith("}"),
            startsWithCodeFence: trimmed.startsWith("```"),
          },
          "AI response rejected",
        );
        await recordAiUsageEvent(db, {
          familyId: context.familyId,
          childId,
          userId,
          feature: "insight",
          sourceId: null,
          model: resolvedModel,
          promptTokens: normalizedUsage?.prompt ?? 0,
          completionTokens: normalizedUsage?.completion ?? 0,
          thinkingTokens: normalizedUsage?.thinking ?? 0,
          totalTokens: normalizedUsage?.total ?? 0,
          costUsd: resolvedCost.costUsd,
          costSource: resolvedCost.costSource,
          createdAt: currentTime.toISOString(),
        }).catch(() => undefined);
        response.json({
          kind,
          model: resolvedModel,
          content: fallbackOutput(language, baseRejectionReason),
          createdAt: currentTime.toISOString(),
          cached: false,
          fallback: true,
          tokenUsage: normalizedUsage,
          rejectionReason: baseRejectionReason,
          ...(unsupportedNumber ? { rejectionDetail: unsupportedNumber } : {}),
          populationComparison: data.populationComparison,
          weeklyQuota: buildWeeklyQuota(
            usedThisWeek,
            effectiveWeeklyLimit,
            quotaWeek.endAt,
            {
              bonusCredits: currentBonusCredits,
              aiPaused: false,
              pauseReason: null,
              aiExpiresAt: familyLimits.aiExpiresAt,
            },
          ),
        });
        return;
      }
      const generated = parsedOutput.output;

      const start = localMidnight(
        addDays(dateParts(currentTime, context.timezone), -13),
        context.timezone,
      );
      const id = createUuidV7();
      const createdAt = currentTime.toISOString();
      const saveResult = await db.transaction(async (transaction) => {
        const usedInTx = await countWeeklySuccessfulInsights(
          transaction,
          context.familyId,
          weekStartForQuota,
          quotaWeek.endAt,
        );
        let consumedBonusForWeekly = false;
        if (usedInTx >= effectiveWeeklyLimit) {
          if (!bonusConsumedOnDaily) {
            const consumed = await consumeBonusCredit(
              transaction,
              context.familyId,
            );
            if (!consumed) {
              return { quotaExceeded: true as const };
            }
            consumedBonusForWeekly = true;
          }
        }
        const rev = await bumpFamilyRev(transaction, context.familyId);
        const [result] = await transaction
          .insert(aiInsight)
          .values({
            id,
            familyId: context.familyId,
            childId,
            kind,
            periodStart: start,
            periodEnd: createdAt,
            language,
            content: JSON.stringify(generated),
            model: resolvedModel,
            promptVersion: PROMPT_VERSION,
            inputHash,
            promptTokens: normalizedUsage?.prompt ?? null,
            completionTokens: normalizedUsage?.completion ?? null,
            thinkingTokens: normalizedUsage?.thinking ?? null,
            totalTokens: normalizedUsage?.total ?? null,
            createdBy: userId,
            createdAt,
            rev,
          })
          .returning({
            id: aiInsight.id,
            kind: aiInsight.kind,
            model: aiInsight.model,
            content: aiInsight.content,
            createdAt: aiInsight.createdAt,
          });
        await recordAiUsageEvent(transaction, {
          familyId: context.familyId,
          childId,
          userId,
          feature: "insight",
          sourceId: id,
          model: resolvedModel,
          promptTokens: normalizedUsage?.prompt ?? 0,
          completionTokens: normalizedUsage?.completion ?? 0,
          thinkingTokens: normalizedUsage?.thinking ?? 0,
          totalTokens: normalizedUsage?.total ?? 0,
          costUsd: resolvedCost.costUsd,
          costSource: resolvedCost.costSource,
          createdAt,
        });
        return {
          quotaExceeded: false as const,
          saved: result,
          usedAfter: usedInTx + 1,
          bonusAfter: Math.max(
            0,
            currentBonusCredits -
              (bonusConsumedOnDaily || consumedBonusForWeekly ? 1 : 0),
          ),
        };
      });
      if (saveResult.quotaExceeded) {
        return void sendError(
          response,
          429,
          "AI_WEEKLY_LIMIT_EXCEEDED",
          `The family AI limit of ${effectiveWeeklyLimit} successful insights per week has been reached. Please try again next week.`,
        );
      }
      if (!saveResult.saved)
        throw new Error("AI insight insert did not return a row.");
      response.json({
        id: saveResult.saved.id,
        kind: saveResult.saved.kind,
        model: saveResult.saved.model,
        content: JSON.parse(saveResult.saved.content),
        createdAt: saveResult.saved.createdAt,
        tokenUsage: normalizedUsage,
        cached: false,
        populationComparison: data.populationComparison,
        weeklyQuota: buildWeeklyQuota(
          saveResult.usedAfter,
          effectiveWeeklyLimit,
          quotaWeek.endAt,
          {
            bonusCredits: saveResult.bonusAfter,
            aiPaused: false,
            pauseReason: null,
            aiExpiresAt: familyLimits.aiExpiresAt,
          },
        ),
      });
    }),
  );

  router.post(
    "/insights/:id/feedback",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      const insightId = request.params.id ?? "";
      if (!userId)
        return void sendError(
          response,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      if (!UuidSchema.safeParse(insightId).success)
        return void sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Invalid insight ID.",
        );
      const parsed = FeedbackSchema.safeParse(request.body);
      if (!parsed.success)
        return void sendError(
          response,
          400,
          "VALIDATION_ERROR",
          "Invalid feedback.",
        );
      const target = await db
        .select({
          familyId: aiInsight.familyId,
        })
        .from(aiInsight)
        .innerJoin(family, eq(family.id, aiInsight.familyId))
        .innerJoin(familyMember, eq(familyMember.familyId, family.id))
        .where(
          and(
            eq(aiInsight.id, insightId),
            eq(familyMember.userId, userId),
            isNull(familyMember.removedAt),
            isNull(family.deletedAt),
          ),
        )
        .get();
      if (!target)
        return void sendError(response, 404, "NOT_FOUND", "Insight not found.");
      const currentTime = now().toISOString();
      await db.transaction(async (transaction) => {
        const rev = await bumpFamilyRev(transaction, target.familyId);
        const [updated] = await transaction
          .update(aiInsight)
          .set({
            feedback: parsed.data.feedback,
            feedbackBy: userId,
            feedbackAt: currentTime,
            rev,
          })
          .where(eq(aiInsight.id, insightId))
          .returning({ id: aiInsight.id });
        if (!updated) throw new Error("Insight disappeared during feedback.");
      });
      response.json({ id: insightId, feedback: parsed.data.feedback });
    }),
  );

  return router;
}
