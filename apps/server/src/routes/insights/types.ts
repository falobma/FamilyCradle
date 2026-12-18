import { z } from "zod";

export type InsightKind =
  "pattern" | "milk_suggestion" | "sleep_suggestion" | "mpasi_suggestion";
export type Language = "id" | "en" | "mixed";
export type JsonRecord = Record<string, unknown>;
export type TokenUsage = {
  prompt: number;
  completion: number;
  thinking?: number;
  total: number;
  costUsd?: number | null;
  costSource?: "exact" | "estimated";
};
export type ProviderResponse = {
  text: string;
  finishReason: string | undefined;
  model?: string;
  usage?: TokenUsage | null;
};

export const InsightOutputSchema = z.strictObject({
  headline: z.string().trim().min(1).max(120),
  highlights: z
    .array(
      z.strictObject({
        title: z.string().trim().min(1).max(60),
        detail: z.string().trim().min(1).max(240),
        metricRef: z.string().trim().max(60).optional(),
      }),
    )
    .max(4),
  suggestions: z
    .array(
      z.strictObject({
        title: z.string().trim().min(1).max(60),
        detail: z.string().trim().min(1).max(240),
      }),
    )
    .max(5),
  askYourDoctor: z.array(z.string().trim().min(1).max(200)).max(3),
  missingData: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
});
export type InsightOutput = z.infer<typeof InsightOutputSchema>;

export const FeedbackSchema = z.strictObject({
  feedback: z.enum(["helpful", "not_helpful", "unsafe"]),
});
export const GenerateSchema = z.strictObject({
  kind: z.enum([
    "pattern",
    "milk_suggestion",
    "sleep_suggestion",
    "mpasi_suggestion",
  ]),
  language: z.enum(["id", "en", "mixed"]).optional(),
});
export const UuidSchema = z.string().uuid();
export const DAILY_ON_DEMAND_LIMIT = 50;
export const DAILY_GLOBAL_LIMIT = 200;
export const WEEKLY_SUCCESSFUL_LIMIT = 10;
export const PROMPT_VERSION = "2026-11-29-v1";
