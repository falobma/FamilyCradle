import { eq } from "drizzle-orm";
import { aiUsageEvent, familyAiOverride } from "./db/schema.js";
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

export async function resolveFamilyAiLimits(
  db: Database,
  familyId: string,
  defaults: {
    onDemandLimit: number;
    globalLimit: number;
    weeklyLimit: number;
  },
): Promise<{
  aiPaused: boolean;
  onDemandLimit: number;
  globalLimit: number;
  weeklyLimit: number;
  hasOverride: boolean;
}> {
  try {
    const override = await db
      .select({
        aiPaused: familyAiOverride.aiPaused,
        dailyOnDemandLimit: familyAiOverride.dailyOnDemandLimit,
        dailyGlobalLimit: familyAiOverride.dailyGlobalLimit,
        weeklyInsightLimit: familyAiOverride.weeklyInsightLimit,
      })
      .from(familyAiOverride)
      .where(eq(familyAiOverride.familyId, familyId))
      .get();
    if (!override) {
      return {
        aiPaused: false,
        onDemandLimit: defaults.onDemandLimit,
        globalLimit: defaults.globalLimit,
        weeklyLimit: defaults.weeklyLimit,
        hasOverride: false,
      };
    }
    return {
      aiPaused: override.aiPaused,
      onDemandLimit: override.dailyOnDemandLimit ?? defaults.onDemandLimit,
      globalLimit: override.dailyGlobalLimit ?? defaults.globalLimit,
      weeklyLimit: override.weeklyInsightLimit ?? defaults.weeklyLimit,
      hasOverride: true,
    };
  } catch (error) {
    if (isMissingTableError(error, "family_ai_override")) {
      return {
        aiPaused: false,
        onDemandLimit: defaults.onDemandLimit,
        globalLimit: defaults.globalLimit,
        weeklyLimit: defaults.weeklyLimit,
        hasOverride: false,
      };
    }
    throw error;
  }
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
