import { sql } from "drizzle-orm";
import { resolveAiCost } from "../../ai-cost.js";
import { aiUsage } from "../../db/schema.js";
import type { Database as Db } from "../_shared.js";
import { systemInstruction } from "./prompts.js";
import type { ProviderResponse } from "./types.js";

export async function callOpenRouter(
  apiKey: string,
  model: string,
  prompt: string,
): Promise<ProviderResponse> {
  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "x-title": "FamilyCradle",
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 3000,
        usage: { include: true },
        messages: [
          { role: "system", content: systemInstruction },
          { role: "user", content: prompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "family_cradle_insight",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              properties: {
                headline: { type: "string", minLength: 1, maxLength: 120 },
                highlights: {
                  type: "array",
                  maxItems: 4,
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      title: { type: "string", minLength: 1, maxLength: 60 },
                      detail: { type: "string", minLength: 1, maxLength: 240 },
                      metricRef: { type: "string", maxLength: 60 },
                    },
                    required: ["title", "detail"],
                  },
                },
                suggestions: {
                  type: "array",
                  maxItems: 5,
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      title: { type: "string", minLength: 1, maxLength: 60 },
                      detail: { type: "string", minLength: 1, maxLength: 240 },
                    },
                    required: ["title", "detail"],
                  },
                },
                askYourDoctor: {
                  type: "array",
                  maxItems: 3,
                  items: { type: "string", minLength: 1, maxLength: 200 },
                },
                missingData: {
                  type: "array",
                  maxItems: 10,
                  items: { type: "string", minLength: 1, maxLength: 200 },
                },
              },
              required: [
                "headline",
                "highlights",
                "suggestions",
                "askYourDoctor",
                "missingData",
              ],
            },
          },
        },
      }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!response.ok) {
    const error = new Error("OpenRouter request failed.");
    Object.assign(error, { status: response.status });
    throw error;
  }
  const result = (await response.json()) as {
    model?: string;
    choices?: Array<{
      message?: { content?: string };
      finish_reason?: string;
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      cost?: number;
      reasoning_tokens?: number;
      completion_tokens_details?: {
        reasoning_tokens?: number;
      };
    };
  };
  const resolvedModel =
    typeof result.model === "string" && result.model.trim().length > 0
      ? result.model.trim()
      : model;
  const promptTokens = result.usage?.prompt_tokens ?? 0;
  const completionTokens = result.usage?.completion_tokens ?? 0;
  const thinkingTokens =
    result.usage?.completion_tokens_details?.reasoning_tokens ??
    result.usage?.reasoning_tokens ??
    0;
  const totalTokens = result.usage?.total_tokens ?? 0;
  const hasExactCost =
    typeof result.usage?.cost === "number" &&
    Number.isFinite(result.usage.cost) &&
    result.usage.cost >= 0;
  const exactCost = hasExactCost
    ? resolveAiCost({
        exactCostUsd: result.usage?.cost,
        promptTokens,
        completionTokens,
        thinkingTokens,
      })
    : null;
  return {
    text: result.choices?.[0]?.message?.content ?? "",
    finishReason: result.choices?.[0]?.finish_reason,
    model: resolvedModel,
    usage: result.usage
      ? {
          prompt: promptTokens,
          completion: completionTokens,
          thinking: thinkingTokens,
          total: totalTokens,
          ...(exactCost
            ? {
                costUsd: exactCost.costUsd,
                costSource: exactCost.costSource,
              }
            : {}),
        }
      : null,
  };
}

export async function reserveQuota(
  db: Db,
  familyId: string,
  date: string,
  onDemandLimit: number,
  globalLimit: number,
) {
  if (onDemandLimit <= 0 || globalLimit <= 0) {
    return false;
  }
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
  return Boolean(reserved);
}
