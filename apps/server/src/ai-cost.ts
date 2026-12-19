import { and, eq, gt, sql } from "drizzle-orm";
import {
  aiUsage,
  aiUsageEvent,
  familyAiOverride,
  systemAiConfig,
} from "./db/schema.js";
import { createUuidV7 } from "./ids.js";
import type { Database, Transaction } from "./routes/_shared.js";

export const USD_TO_IDR = 16_500;
// Conservative fallback rates (USD per 1M tokens) only when OpenRouter omits `usage.cost`
export const FALLBACK_INPUT_USD_PER_M = 0.25;
export const FALLBACK_OUTPUT_USD_PER_M = 1.25;

export type AiFeature = "insight" | "curhat_reply" | "curhat_summary";
export type AiCostSource = "exact" | "estimated";

export function estimateAiCostUsd(tokens: {
  promptTokens: number;
  completionTokens: number;
  thinkingTokens?: number;
}): number {
  const prompt = Math.max(0, tokens.promptTokens);
  const completion = Math.max(0, tokens.completionTokens);
  const thinking = Math.max(0, tokens.thinkingTokens ?? 0);
  const raw =
    (prompt * FALLBACK_INPUT_USD_PER_M +
      (completion + thinking) * FALLBACK_OUTPUT_USD_PER_M) /
    1_000_000;
  return Number(raw.toFixed(6));
}

export function resolveAiCost(input: {
  exactCostUsd?: number | null | undefined;
  promptTokens: number;
  completionTokens: number;
  thinkingTokens?: number;
}): { costUsd: number; costSource: AiCostSource; estimatedCostIdr: number } {
  const exact =
    typeof input.exactCostUsd === "number" &&
    Number.isFinite(input.exactCostUsd) &&
    input.exactCostUsd >= 0
      ? Number(input.exactCostUsd.toFixed(6))
      : null;
  if (exact !== null) {
    return {
      costUsd: exact,
      costSource: "exact",
      estimatedCostIdr: Number((exact * USD_TO_IDR).toFixed(2)),
    };
  }
  const estimated = estimateAiCostUsd(input);
  return {
    costUsd: estimated,
    costSource: "estimated",
    estimatedCostIdr: Number((estimated * USD_TO_IDR).toFixed(2)),
  };
}

export function isMissingTableError(error: unknown, tableName: string): boolean {
  let current: unknown = error;
  const needle = `no such table: ${tableName}`;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const message =
      current instanceof Error ? current.message : String(current);
    if (message.includes(needle)) {
      return true;
    }
    current =
      typeof current === "object" && current !== null && "cause" in current
        ? (current as { cause?: unknown }).cause
        : null;
  }
  return false;
}

export function isMissingAiUsageEventTableError(error: unknown): boolean {
  return isMissingTableError(error, "ai_usage_event");
}

export const GLOBAL_AI_CONFIG_ID = "global";

export type AiPauseReason = "paused" | "expired" | "free_tier_disabled" | null;
export type AiOnExpiryBehavior = "disable_ai" | "revert_to_default";

export type EffectiveSystemAiDefaults = {
  defaultFreeAiEnabled: boolean;
  onDemandLimit: number;
  globalLimit: number;
  weeklyLimit: number;
  hasCustomConfig: boolean;
  updatedAt: string | null;
};

export async function getEffectiveSystemAiDefaults(
  db: Database,
  envDefaults: {
    onDemandLimit: number;
    globalLimit: number;
    weeklyLimit: number;
  },
): Promise<EffectiveSystemAiDefaults> {
  try {
    const row = await db
      .select({
        defaultFreeAiEnabled: systemAiConfig.defaultFreeAiEnabled,
        dailyOnDemandLimit: systemAiConfig.dailyOnDemandLimit,
        dailyGlobalLimit: systemAiConfig.dailyGlobalLimit,
        weeklyInsightLimit: systemAiConfig.weeklyInsightLimit,
        updatedAt: systemAiConfig.updatedAt,
      })
      .from(systemAiConfig)
      .where(eq(systemAiConfig.id, GLOBAL_AI_CONFIG_ID))
      .get();
    if (!row) {
      return {
        defaultFreeAiEnabled: true,
        onDemandLimit: envDefaults.onDemandLimit,
        globalLimit: envDefaults.globalLimit,
        weeklyLimit: envDefaults.weeklyLimit,
        hasCustomConfig: false,
        updatedAt: null,
      };
    }
    const onDemand = row.dailyOnDemandLimit ?? envDefaults.onDemandLimit;
    const global =
      row.dailyGlobalLimit ?? Math.max(envDefaults.globalLimit, onDemand);
    return {
      defaultFreeAiEnabled: row.defaultFreeAiEnabled,
      onDemandLimit: onDemand,
      globalLimit: Math.max(global, onDemand),
      weeklyLimit: row.weeklyInsightLimit ?? envDefaults.weeklyLimit,
      hasCustomConfig: true,
      updatedAt: row.updatedAt,
    };
  } catch (error) {
    if (isMissingTableError(error, "system_ai_config")) {
      return {
        defaultFreeAiEnabled: true,
        onDemandLimit: envDefaults.onDemandLimit,
        globalLimit: envDefaults.globalLimit,
        weeklyLimit: envDefaults.weeklyLimit,
        hasCustomConfig: false,
        updatedAt: null,
      };
    }
    throw error;
  }
}

export type ResolvedFamilyAiLimits = {
  aiPaused: boolean;
  pauseReason: AiPauseReason;
  manualPaused: boolean;
  aiExpiresAt: string | null;
  onExpiry: AiOnExpiryBehavior;
  isExpired: boolean;
  onDemandLimit: number;
  globalLimit: number;
  weeklyLimit: number;
  bonusCredits: number;
  weeklyResetAt: string | null;
  hasOverride: boolean;
};

export async function resolveFamilyAiLimits(
  db: Database,
  familyId: string,
  defaults: {
    onDemandLimit: number;
    globalLimit: number;
    weeklyLimit: number;
  },
  now: Date = new Date(),
): Promise<ResolvedFamilyAiLimits> {
  const sysDefaults = await getEffectiveSystemAiDefaults(db, defaults);
  try {
    const override = await db
      .select({
        aiPaused: familyAiOverride.aiPaused,
        dailyOnDemandLimit: familyAiOverride.dailyOnDemandLimit,
        dailyGlobalLimit: familyAiOverride.dailyGlobalLimit,
        weeklyInsightLimit: familyAiOverride.weeklyInsightLimit,
        bonusCredits: familyAiOverride.bonusCredits,
        aiExpiresAt: familyAiOverride.aiExpiresAt,
        onExpiry: familyAiOverride.onExpiry,
        weeklyResetAt: familyAiOverride.weeklyResetAt,
      })
      .from(familyAiOverride)
      .where(eq(familyAiOverride.familyId, familyId))
      .get();
    if (!override) {
      const freeBlocked = !sysDefaults.defaultFreeAiEnabled;
      return {
        aiPaused: freeBlocked,
        pauseReason: freeBlocked ? "free_tier_disabled" : null,
        manualPaused: false,
        aiExpiresAt: null,
        onExpiry: "disable_ai",
        isExpired: false,
        onDemandLimit: sysDefaults.onDemandLimit,
        globalLimit: sysDefaults.globalLimit,
        weeklyLimit: sysDefaults.weeklyLimit,
        bonusCredits: 0,
        weeklyResetAt: null,
        hasOverride: false,
      };
    }

    const aiExpiresAt = override.aiExpiresAt ?? null;
    const onExpiry: AiOnExpiryBehavior =
      override.onExpiry === "revert_to_default"
        ? "revert_to_default"
        : "disable_ai";
    const isExpired = Boolean(aiExpiresAt && now.toISOString() >= aiExpiresAt);

    let pauseReason: AiPauseReason = null;
    if (override.aiPaused) {
      pauseReason = "paused";
    } else if (isExpired && onExpiry === "disable_ai") {
      pauseReason = "expired";
    } else if (
      isExpired &&
      onExpiry === "revert_to_default" &&
      !sysDefaults.defaultFreeAiEnabled
    ) {
      pauseReason = "free_tier_disabled";
    }

    const useCustomCaps = !isExpired || onExpiry !== "revert_to_default";
    const effOnDemand = useCustomCaps
      ? (override.dailyOnDemandLimit ?? sysDefaults.onDemandLimit)
      : sysDefaults.onDemandLimit;
    const effGlobalRaw = useCustomCaps
      ? (override.dailyGlobalLimit ??
        Math.max(sysDefaults.globalLimit, effOnDemand))
      : sysDefaults.globalLimit;
    const effGlobal = Math.max(effGlobalRaw, effOnDemand);
    const effWeekly = useCustomCaps
      ? (override.weeklyInsightLimit ?? sysDefaults.weeklyLimit)
      : sysDefaults.weeklyLimit;

    return {
      aiPaused: pauseReason !== null,
      pauseReason,
      manualPaused: override.aiPaused,
      aiExpiresAt,
      onExpiry,
      isExpired,
      onDemandLimit: effOnDemand,
      globalLimit: effGlobal,
      weeklyLimit: effWeekly,
      bonusCredits: Math.max(0, override.bonusCredits ?? 0),
      weeklyResetAt: override.weeklyResetAt ?? null,
      hasOverride: true,
    };
  } catch (error) {
    if (isMissingTableError(error, "family_ai_override")) {
      const freeBlocked = !sysDefaults.defaultFreeAiEnabled;
      return {
        aiPaused: freeBlocked,
        pauseReason: freeBlocked ? "free_tier_disabled" : null,
        manualPaused: false,
        aiExpiresAt: null,
        onExpiry: "disable_ai",
        isExpired: false,
        onDemandLimit: sysDefaults.onDemandLimit,
        globalLimit: sysDefaults.globalLimit,
        weeklyLimit: sysDefaults.weeklyLimit,
        bonusCredits: 0,
        weeklyResetAt: null,
        hasOverride: false,
      };
    }
    throw error;
  }
}

export async function consumeBonusCredit(
  db: Database | Transaction,
  familyId: string,
): Promise<boolean> {
  try {
    const [updated] = await db
      .update(familyAiOverride)
      .set({
        bonusCredits: sql`${familyAiOverride.bonusCredits} - 1`,
      })
      .where(
        and(
          eq(familyAiOverride.familyId, familyId),
          gt(familyAiOverride.bonusCredits, 0),
        ),
      )
      .returning({ bonusCredits: familyAiOverride.bonusCredits });
    return Boolean(updated);
  } catch (error) {
    if (isMissingTableError(error, "family_ai_override")) {
      return false;
    }
    throw error;
  }
}

export async function refundBonusCredit(
  db: Database | Transaction,
  familyId: string,
): Promise<void> {
  try {
    await db
      .update(familyAiOverride)
      .set({
        bonusCredits: sql`${familyAiOverride.bonusCredits} + 1`,
      })
      .where(eq(familyAiOverride.familyId, familyId));
  } catch (error) {
    if (!isMissingTableError(error, "family_ai_override")) {
      throw error;
    }
  }
}

export async function reserveDailyQuotaOrBonus(
  db: Database,
  familyId: string,
  date: string,
  onDemandLimit: number,
  globalLimit: number,
  bonusCredits: number,
): Promise<{ allowed: boolean; usedBonus: boolean }> {
  if (onDemandLimit > 0 && globalLimit > 0) {
    const [reserved] = await db
      .insert(aiUsage)
      .values({
        familyId,
        usageDate: date,
        onDemandCalls: 1,
        totalCalls: 1,
      })
      .onConflictDoUpdate({
        target: [aiUsage.familyId, aiUsage.usageDate],
        set: {
          onDemandCalls: sql`${aiUsage.onDemandCalls} + 1`,
          totalCalls: sql`${aiUsage.totalCalls} + 1`,
        },
        where: sql`${aiUsage.onDemandCalls} < ${onDemandLimit} AND ${aiUsage.totalCalls} < ${globalLimit}`,
      })
      .returning({
        onDemandCalls: aiUsage.onDemandCalls,
        totalCalls: aiUsage.totalCalls,
      });
    if (reserved) {
      return { allowed: true, usedBonus: false };
    }
  }
  if (bonusCredits > 0) {
    const consumed = await consumeBonusCredit(db, familyId);
    if (consumed) {
      return { allowed: true, usedBonus: true };
    }
  }
  return { allowed: false, usedBonus: false };
}

export async function recordAiUsageEvent(
  db: Database | Transaction,
  event: {
    familyId: string;
    childId?: string | null;
    userId?: string | null;
    feature: AiFeature;
    sourceId?: string | null;
    model: string;
    promptTokens: number;
    completionTokens: number;
    thinkingTokens?: number;
    totalTokens?: number;
    costUsd: number;
    costSource: AiCostSource;
    createdAt: string;
  },
) {
  const promptTokens = Math.max(0, Math.round(event.promptTokens));
  const completionTokens = Math.max(0, Math.round(event.completionTokens));
  const thinkingTokens = Math.max(0, Math.round(event.thinkingTokens ?? 0));
  const totalTokens = Math.max(
    promptTokens + completionTokens + thinkingTokens,
    Math.round(event.totalTokens ?? 0),
  );
  const costUsd =
    Number.isFinite(event.costUsd) && event.costUsd >= 0
      ? Number(event.costUsd.toFixed(6))
      : 0;

  try {
    await db
      .insert(aiUsageEvent)
      .values({
        id: createUuidV7(),
        familyId: event.familyId,
        childId: event.childId ?? null,
        userId: event.userId ?? null,
        feature: event.feature,
        sourceId: event.sourceId ?? null,
        model: event.model || "unknown",
        promptTokens,
        completionTokens,
        thinkingTokens,
        totalTokens,
        costUsd,
        costSource: event.costSource,
        createdAt: event.createdAt,
      })
      .onConflictDoNothing();
  } catch (error) {
    if (!isMissingAiUsageEventTableError(error)) {
      throw error;
    }
  }
}
