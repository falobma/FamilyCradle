import {
  CurhatCreateEntrySchema,
  CurhatSummarizeSchema,
  isLogTypeEnabled,
  isModuleEnabled,
  MAX_CURHAT_AUDIO_BYTES,
  parseEnabledModules,
  UuidSchema,
} from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { and, asc, desc, eq, gte, isNull, lt, lte, ne } from "drizzle-orm";
import { Router } from "express";
import {
  child,
  curhatAudio,
  curhatDailySummary,
  curhatEntry,
  family,
  familyMember,
  growthMeasurement,
  logEntry,
  medicinePlan,
  mpasiFood,
  user,
  userProfile,
} from "../db/schema.js";
import { createUuidV7 } from "../ids.js";
import {
  bumpFamilyRev,
  parseBody,
  routeHandler as handler,
  routeParam,
  sendError,
  sessionUserId,
} from "./_shared.js";
import type { Database } from "./_shared.js";
import { dateParts, localMidnight } from "./insights/metrics.js";
import { DAILY_GLOBAL_LIMIT, DAILY_ON_DEMAND_LIMIT } from "./insights/types.js";

import {
  FALLBACK_INPUT_USD_PER_M,
  FALLBACK_OUTPUT_USD_PER_M,
  USD_TO_IDR,
  recordAiUsageEvent,
  refundBonusCredit,
  reserveDailyQuotaOrBonus,
  resolveAiCost,
  resolveFamilyAiLimits,
} from "../ai-cost.js";

export type CurhatAiUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number | null;
  costSource?: "exact" | "estimated";
  estimatedCostIdr: number | null;
};

const DEFAULT_USD_TO_IDR = USD_TO_IDR;
const CURHAT_RETENTION_DAYS = 7;

type CurhatProviderResult =
  | string
  | {
      text: string;
      usage?: CurhatAiUsage | null;
    };

type CurhatReplyProvider = (args: {
  system: string;
  userPrompt: string;
  audioBase64?: string;
  audioFormat?: string;
  jsonSchema?: Record<string, unknown>;
}) => Promise<CurhatProviderResult>;

function unwrapProviderResult(result: CurhatProviderResult): {
  text: string;
  usage: CurhatAiUsage | null;
} {
  if (typeof result === "string") {
    return { text: result, usage: null };
  }
  return { text: result.text, usage: result.usage ?? null };
}

function parseStoredAiUsage(raw: string | null | undefined): CurhatAiUsage | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CurhatAiUsage>;
    if (
      typeof parsed.inputTokens === "number" &&
      typeof parsed.outputTokens === "number"
    ) {
      return {
        model: typeof parsed.model === "string" ? parsed.model : "",
        inputTokens: parsed.inputTokens,
        outputTokens: parsed.outputTokens,
        thinkingTokens:
          typeof parsed.thinkingTokens === "number" ? parsed.thinkingTokens : 0,
        totalTokens:
          typeof parsed.totalTokens === "number"
            ? parsed.totalTokens
            : parsed.inputTokens +
              parsed.outputTokens +
              (typeof parsed.thinkingTokens === "number"
                ? parsed.thinkingTokens
                : 0),
        costUsd: typeof parsed.costUsd === "number" ? parsed.costUsd : null,
        estimatedCostIdr:
          typeof parsed.estimatedCostIdr === "number"
            ? parsed.estimatedCostIdr
            : null,
      };
    }
  } catch {
    // ignore malformed usage json
  }
  return null;
}

async function callOpenRouterCurhat(
  apiKey: string,
  model: string,
  args: Parameters<CurhatReplyProvider>[0],
): Promise<{ text: string; usage: CurhatAiUsage | null }> {
  const userContent: unknown = args.audioBase64
    ? [
        { type: "text", text: args.userPrompt },
        {
          type: "input_audio",
          input_audio: {
            data: args.audioBase64,
            format: args.audioFormat ?? "webm",
          },
        },
      ]
    : args.userPrompt;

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
        temperature: 0.5,
        max_tokens: 1200,
        usage: { include: true },
        messages: [
          { role: "system", content: args.system },
          { role: "user", content: userContent },
        ],
        ...(args.jsonSchema
          ? {
              response_format: {
                type: "json_schema",
                json_schema: {
                  name: "curhat_daily_summary",
                  strict: true,
                  schema: args.jsonSchema,
                },
              },
            }
          : {}),
      }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) {
    throw new Error(`AI provider error (${response.status})`);
  }
  const json = (await response.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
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
  const text = json.choices?.[0]?.message?.content?.trim() ?? "";
  let usage: CurhatAiUsage | null = null;
  if (json.usage) {
    const inputTokens = Math.max(0, Math.round(json.usage.prompt_tokens ?? 0));
    const rawCompletion = Math.max(
      0,
      Math.round(json.usage.completion_tokens ?? 0),
    );
    const thinkingTokens = Math.max(
      0,
      Math.round(
        json.usage.completion_tokens_details?.reasoning_tokens ??
          json.usage.reasoning_tokens ??
          0,
      ),
    );
    const outputTokens =
      rawCompletion >= thinkingTokens
        ? rawCompletion - thinkingTokens
        : rawCompletion;
    const totalTokens = Math.max(
      inputTokens + outputTokens + thinkingTokens,
      Math.round(json.usage.total_tokens ?? 0),
    );
    const exactCostUsd =
      typeof json.usage.cost === "number" && Number.isFinite(json.usage.cost)
        ? json.usage.cost
        : null;
    const costUsd =
      exactCostUsd !== null
        ? exactCostUsd
        : (inputTokens * FALLBACK_INPUT_USD_PER_M +
            (outputTokens + thinkingTokens) * FALLBACK_OUTPUT_USD_PER_M) /
          1_000_000;
    const estimatedCostIdr = Number((costUsd * DEFAULT_USD_TO_IDR).toFixed(2));
    usage = {
      model: json.model ?? model,
      inputTokens,
      outputTokens,
      thinkingTokens,
      totalTokens,
      costUsd: Number(costUsd.toFixed(6)),
      costSource: exactCostUsd !== null ? "exact" : "estimated",
      estimatedCostIdr,
    };
  }
  return { text, usage };
}

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/webm;codecs=opus",
  "audio/mp4",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/ogg",
  "audio/ogg;codecs=opus",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
]);

function normalizeAudioMime(mime?: string): string {
  return (mime ?? "audio/webm").trim().toLowerCase().replace(/\s+/g, "");
}

function hasValidAudioMagicBytes(
  normalizedMime: string,
  bytes: Buffer,
): boolean {
  if (bytes.length < 4) return false;
  if (normalizedMime.startsWith("audio/webm")) {
    return (
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3
    );
  }
  if (normalizedMime.startsWith("audio/ogg")) {
    return bytes.subarray(0, 4).toString("ascii") === "OggS";
  }
  if (normalizedMime === "audio/wav") {
    return (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WAVE"
    );
  }
  if (normalizedMime.startsWith("audio/mp4")) {
    return (
      bytes.length >= 8 && bytes.subarray(4, 8).toString("ascii") === "ftyp"
    );
  }
  if (normalizedMime === "audio/mpeg" || normalizedMime === "audio/mp3") {
    return (
      bytes.subarray(0, 3).toString("ascii") === "ID3" ||
      (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)
    );
  }
  return false;
}

function audioFormatFromMime(mime?: string): string {
  const lower = (mime ?? "").toLowerCase();
  if (lower.includes("mp4") || lower.includes("m4a") || lower.includes("aac"))
    return "mp4";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("wav")) return "wav";
  if (lower.includes("mp3") || lower.includes("mpeg")) return "mp3";
  return "webm";
}

function shiftDateString(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function nextDateString(dateStr: string): string {
  return shiftDateString(dateStr, 1);
}

function formatInfantAge(dobIso: string, refDateIso: string): string {
  const dobMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso);
  const refMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(refDateIso);
  if (!dobMatch || !refMatch) return `born ${dobIso}`;
  const bY = Number(dobMatch[1]);
  const bM = Number(dobMatch[2]);
  const bD = Number(dobMatch[3]);
  const rY = Number(refMatch[1]);
  const rM = Number(refMatch[2]);
  const rD = Number(refMatch[3]);
  const birthMs = Date.UTC(bY, bM - 1, bD);
  const refMs = Date.UTC(rY, rM - 1, rD);
  const totalDays = Math.max(0, Math.floor((refMs - birthMs) / 86_400_000));
  if (totalDays < 14) {
    return `${totalDays} day${totalDays === 1 ? "" : "s"} old (born ${dobIso})`;
  }
  if (totalDays < 60) {
    const weeks = Math.floor(totalDays / 7);
    const remDays = totalDays % 7;
    return `${weeks} week${weeks === 1 ? "" : "s"}${remDays > 0 ? `, ${remDays} day${remDays === 1 ? "" : "s"}` : ""} (${totalDays} days old, born ${dobIso})`;
  }
  let months = (rY - bY) * 12 + (rM - bM);
  let days = rD - bD;
  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(Date.UTC(rY, rM - 1, 0)).getUTCDate();
    days += prevMonthLastDay;
  }
  if (months < 0) months = 0;
  return `${months} month${months === 1 ? "" : "s"}${days > 0 ? `, ${days} day${days === 1 ? "" : "s"}` : ""} (${totalDays} days old, born ${dobIso})`;
}

function formatLocalTime(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: timezone,
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

function buildFallbackSummary(
  childName: string,
  date: string,
  userMessages: string[],
  dayStats: {
    bottleMl: number;
    breastfeeds: number;
    sleepMin: number;
    wetCount: number;
    pupCount: number;
    poopColors: Record<string, number>;
    poopTextures: Record<string, number>;
    rashCount: number;
  },
  language: "id" | "en" | "mixed",
) {
  const isEn = language === "en";
  const snippet = userMessages
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(" ");
  const highlights: string[] = [];
  if (dayStats.bottleMl > 0 || dayStats.breastfeeds > 0) {
    highlights.push(
      isEn
        ? `Feeding: ${dayStats.breastfeeds} nursing sessions, ${dayStats.bottleMl} ml bottle`
        : `Susu: ${dayStats.breastfeeds}x menyusu langsung, ${dayStats.bottleMl} ml botol`,
    );
  }
  if (dayStats.sleepMin > 0) {
    const h = Math.floor(dayStats.sleepMin / 60);
    const m = dayStats.sleepMin % 60;
    highlights.push(
      isEn
        ? `Sleep logged: ${h}h ${m}m`
        : `Total tidur tercatat: ${h} jam ${m} menit`,
    );
  }
  if (dayStats.wetCount > 0 || dayStats.pupCount > 0) {
    const colorSummary = Object.entries(dayStats.poopColors)
      .map(([c, n]) => `${c} (${n})`)
      .join(", ");
    highlights.push(
      isEn
        ? `Diapers: ${dayStats.wetCount} wet, ${dayStats.pupCount} poop${colorSummary ? ` — colors: ${colorSummary}` : ""}`
        : `Popok: ${dayStats.wetCount} pipis, ${dayStats.pupCount} pup${colorSummary ? ` — warna: ${colorSummary}` : ""}`,
    );
  }
  if (userMessages.length > 0) {
    highlights.push(
      isEn
        ? `${userMessages.length} reflection(s) saved for ${date}`
        : `${userMessages.length} catatan curhat tersimpan hari ini`,
    );
  }
  return {
    headline: isEn
      ? `A day with ${childName}`
      : `Cerita hari ini bersama ${childName}`,
    mood: "hangat",
    story: snippet
      ? snippet.slice(0, 650)
      : isEn
        ? `Saved ${childName}'s moments for ${date}.`
        : `Catatan momen ${childName} pada ${date} sudah tersimpan.`,
    highlights,
  };
}

export function createCurhatRouter(
  db: Database,
  options: {
    apiKey?: string;
    model?: string;
    provider?: CurhatReplyProvider;
    now?: () => Date;
    onDemandLimit?: number;
    globalLimit?: number;
  } = {},
) {
  const router = Router();
  const now = options.now ?? (() => new Date());
  const model = options.model ?? "openai/gpt-6-luna";
  const onDemandLimit = options.onDemandLimit ?? DAILY_ON_DEMAND_LIMIT;
  const globalLimit = options.globalLimit ?? DAILY_GLOBAL_LIMIT;

  const invokeAi: CurhatReplyProvider | null = options.provider
    ? options.provider
    : options.apiKey
      ? (args) => callOpenRouterCurhat(options.apiKey!, model, args)
      : null;

  async function getChildContext(childId: string, userId: string) {
    return db
      .select({
        familyId: family.id,
        timezone: family.timezone,
        aiConsent: family.aiConsent,
        enabledModules: family.enabledModules,
        childId: child.id,
        childName: child.name,
        nickname: child.nickname,
        sex: child.sex,
        dateOfBirth: child.dateOfBirth,
        gestationalAgeWeeks: child.gestationalAgeWeeks,
        gestationalAgeDays: child.gestationalAgeDays,
        birthWeightG: child.birthWeightG,
        birthLengthMm: child.birthLengthMm,
        birthHeadCircMm: child.birthHeadCircMm,
        feedingMode: child.feedingMode,
        milkTargetMode: child.milkTargetMode,
        milkTargetManualMl: child.milkTargetManualMl,
        allergiesNote: child.allergiesNote,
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

  async function getDayStats(
    familyId: string,
    childId: string,
    dateStr: string,
    timezone: string,
    enabledModules?: readonly TrackableModule[],
  ) {
    const startIso = localMidnight(dateStr, timezone);
    const endIso = localMidnight(nextDateString(dateStr), timezone);
    const rows = await db
      .select({
        type: logEntry.type,
        status: logEntry.status,
        amountMl: logEntry.amountMl,
        durationSec: logEntry.durationSec,
        details: logEntry.details,
      })
      .from(logEntry)
      .where(
        and(
          eq(logEntry.familyId, familyId),
          eq(logEntry.childId, childId),
          gte(logEntry.startedAt, startIso),
          lte(logEntry.startedAt, endIso),
          isNull(logEntry.deletedAt),
        ),
      );
    let bottleMl = 0;
    let bottleCount = 0;
    const bottleByType: Record<string, number> = {
      asip: 0,
      formula: 0,
      mixed: 0,
    };
    let breastfeeds = 0;
    let breastfeedMin = 0;
    let pumpingCount = 0;
    let pumpingMl = 0;
    let mpasiCount = 0;
    let sleepCount = 0;
    let sleepMin = 0;
    let activeSleepRunning = false;
    let wetCount = 0;
    let pupCount = 0;
    let rashCount = 0;
    const poopColors: Record<string, number> = {};
    const poopTextures: Record<string, number> = {};
    const symptomsToday: string[] = [];
    const medicinesToday: string[] = [];

    for (const row of rows) {
      if (enabledModules && !isLogTypeEnabled(enabledModules, row.type)) {
        continue;
      }
      let details: Record<string, unknown>;
      try {
        details = JSON.parse(row.details) as Record<string, unknown>;
      } catch {
        details = {};
      }
      if (row.type === "bottle") {
        bottleCount += 1;
        const leftover =
          typeof details.leftoverMl === "number" ? details.leftoverMl : 0;
        const consumed = Math.max(0, (row.amountMl ?? 0) - leftover);
        bottleMl += consumed;
        const milkType =
          typeof details.milkType === "string" ? details.milkType : "mixed";
        if (milkType in bottleByType) {
          bottleByType[milkType] = (bottleByType[milkType] ?? 0) + consumed;
        }
      } else if (row.type === "breastfeed") {
        breastfeeds += 1;
        breastfeedMin += Math.round((row.durationSec ?? 0) / 60);
      } else if (row.type === "pumping") {
        pumpingCount += 1;
        pumpingMl += row.amountMl ?? 0;
      } else if (row.type === "mpasi") {
        mpasiCount += 1;
      } else if (row.type === "sleep") {
        sleepCount += 1;
        sleepMin += Math.round((row.durationSec ?? 0) / 60);
        if (row.status === "running" || row.status === "paused") {
          activeSleepRunning = true;
        }
      } else if (row.type === "diaper") {
        const k = details.kind;
        if (k === "wet" || k === "mixed") wetCount += 1;
        if (k === "pup" || k === "mixed") pupCount += 1;
        if (typeof details.color === "string" && details.color) {
          poopColors[details.color] = (poopColors[details.color] ?? 0) + 1;
        }
        if (typeof details.consistency === "string" && details.consistency) {
          poopTextures[details.consistency] =
            (poopTextures[details.consistency] ?? 0) + 1;
        }
        if (details.rash === true) rashCount += 1;
      } else if (row.type === "symptom") {
        const tempC =
          typeof details.temperatureC === "number"
            ? `${details.temperatureC}°C`
            : "";
        const symList = Array.isArray(details.symptoms)
          ? details.symptoms.filter((s): s is string => typeof s === "string")
          : [];
        const label = [tempC, ...symList].filter(Boolean).join(", ");
        if (label) symptomsToday.push(label);
      } else if (row.type === "medicine") {
        const medName =
          typeof details.name === "string" && details.name.trim()
            ? details.name.trim()
            : "medicine";
        const dose =
          typeof details.dose === "string" || typeof details.dose === "number"
            ? ` ${details.dose}${typeof details.unit === "string" ? details.unit : ""}`
            : "";
        medicinesToday.push(`${medName}${dose}`);
      }
    }
    return {
      bottleMl,
      bottleCount,
      bottleByType,
      breastfeeds,
      breastfeedMin,
      pumpingCount,
      pumpingMl,
      mpasiCount,
      sleepCount,
      sleepMin,
      activeSleepRunning,
      wetCount,
      pupCount,
      poopColors,
      poopTextures,
      rashCount,
      symptomsToday,
      medicinesToday,
    };
  }

  async function getInfantAiSupplement(
    ctx: NonNullable<Awaited<ReturnType<typeof getChildContext>>>,
    entryDate: string,
    enabledModules: readonly TrackableModule[],
  ) {
    const sevenDaysAgoIso = localMidnight(
      shiftDateString(entryDate, -7),
      ctx.timezone,
    );
    const todayStartIso = localMidnight(entryDate, ctx.timezone);

    const [latestGrowth, recentRows, activeMeds, reactionFoods] =
      await Promise.all([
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
              eq(growthMeasurement.familyId, ctx.familyId),
              eq(growthMeasurement.childId, ctx.childId),
              isNull(growthMeasurement.deletedAt),
            ),
          )
          .orderBy(desc(growthMeasurement.measuredAt))
          .limit(1)
          .get(),
        db
          .select({
            type: logEntry.type,
            startedAt: logEntry.startedAt,
            amountMl: logEntry.amountMl,
            durationSec: logEntry.durationSec,
            details: logEntry.details,
          })
          .from(logEntry)
          .where(
            and(
              eq(logEntry.familyId, ctx.familyId),
              eq(logEntry.childId, ctx.childId),
              gte(logEntry.startedAt, sevenDaysAgoIso),
              lt(logEntry.startedAt, todayStartIso),
              isNull(logEntry.deletedAt),
            ),
          ),
        db
          .select({
            name: medicinePlan.name,
            dose: medicinePlan.dose,
            unit: medicinePlan.unit,
          })
          .from(medicinePlan)
          .where(
            and(
              eq(medicinePlan.familyId, ctx.familyId),
              eq(medicinePlan.childId, ctx.childId),
              eq(medicinePlan.status, "active"),
              isNull(medicinePlan.deletedAt),
            ),
          )
          .limit(6),
        db
          .select({
            name: mpasiFood.name,
            reactionStatus: mpasiFood.reactionStatus,
          })
          .from(mpasiFood)
          .where(
            and(
              eq(mpasiFood.familyId, ctx.familyId),
              eq(mpasiFood.childId, ctx.childId),
              ne(mpasiFood.reactionStatus, "none"),
              isNull(mpasiFood.deletedAt),
            ),
          )
          .limit(10),
      ]);

    const activeDays = new Set<string>();
    let totalBottleMl = 0;
    let totalBreastfeeds = 0;
    let totalSleepMin = 0;
    let totalMpasi = 0;

    for (const row of recentRows) {
      if (!isLogTypeEnabled(enabledModules, row.type)) continue;
      activeDays.add(dateParts(new Date(row.startedAt), ctx.timezone));
      if (row.type === "bottle") {
        let leftover = 0;
        try {
          const parsed = JSON.parse(row.details) as Record<string, unknown>;
          if (typeof parsed.leftoverMl === "number") leftover = parsed.leftoverMl;
        } catch {
          // ignore
        }
        totalBottleMl += Math.max(0, (row.amountMl ?? 0) - leftover);
      } else if (row.type === "breastfeed") {
        totalBreastfeeds += 1;
      } else if (row.type === "sleep") {
        totalSleepMin += Math.round((row.durationSec ?? 0) / 60);
      } else if (row.type === "mpasi") {
        totalMpasi += 1;
      }
    }

    const daysCount = activeDays.size;
    return {
      latestGrowth: latestGrowth ?? null,
      baseline7d:
        daysCount > 0
          ? {
              loggedDays: daysCount,
              avgBottleMlPerDay: Math.round(totalBottleMl / daysCount),
              avgBreastfeedsPerDay: Number(
                (totalBreastfeeds / daysCount).toFixed(1),
              ),
              avgSleepMinPerDay: Math.round(totalSleepMin / daysCount),
              avgMpasiPerDay: Number((totalMpasi / daysCount).toFixed(1)),
            }
          : null,
      activeMedicinePlans: activeMeds.map((m) => `${m.name} (${m.dose} ${m.unit})`),
      flaggedFoods: reactionFoods.map((f) => `${f.name} (${f.reactionStatus})`),
    };
  }

  async function pruneOldCurhat(
    familyId: string,
    childId: string,
    todayStr: string,
  ) {
    const cutoffDate = shiftDateString(todayStr, -(CURHAT_RETENTION_DAYS - 1));
    await Promise.all([
      db
        .delete(curhatEntry)
        .where(
          and(
            eq(curhatEntry.familyId, familyId),
            eq(curhatEntry.childId, childId),
            lt(curhatEntry.entryDate, cutoffDate),
          ),
        ),
      db
        .delete(curhatDailySummary)
        .where(
          and(
            eq(curhatDailySummary.familyId, familyId),
            eq(curhatDailySummary.childId, childId),
            lt(curhatDailySummary.summaryDate, cutoffDate),
          ),
        ),
    ]);
  }

  // List curhat entries & daily summary for a specific date
  router.get(
    "/children/:cid/curhat",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const childId = routeParam(request, "cid");
      if (!UuidSchema.safeParse(childId).success) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const ctx = await getChildContext(childId, userId);
      if (!ctx) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const todayStr = dateParts(now(), ctx.timezone);
      const retentionCutoffDate = shiftDateString(
        todayStr,
        -(CURHAT_RETENTION_DAYS - 1),
      );
      const queryDate =
        typeof request.query.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(request.query.date)
          ? request.query.date
          : todayStr;

      const [rows, summaryRow, recentDatesRows, anyEntryRow] = await Promise.all([
        db
          .select({
            entry: curhatEntry,
            authorName: userProfile.displayName,
            fallbackName: user.name,
          })
          .from(curhatEntry)
          .leftJoin(userProfile, eq(curhatEntry.createdBy, userProfile.userId))
          .leftJoin(user, eq(curhatEntry.createdBy, user.id))
          .where(
            and(
              eq(curhatEntry.familyId, ctx.familyId),
              eq(curhatEntry.childId, childId),
              eq(curhatEntry.entryDate, queryDate),
              isNull(curhatEntry.deletedAt),
            ),
          )
          .orderBy(asc(curhatEntry.createdAt)),
        db
          .select()
          .from(curhatDailySummary)
          .where(
            and(
              eq(curhatDailySummary.familyId, ctx.familyId),
              eq(curhatDailySummary.childId, childId),
              eq(curhatDailySummary.summaryDate, queryDate),
            ),
          )
          .get(),
        db
          .select({ summaryDate: curhatDailySummary.summaryDate })
          .from(curhatDailySummary)
          .where(
            and(
              eq(curhatDailySummary.familyId, ctx.familyId),
              eq(curhatDailySummary.childId, childId),
              gte(curhatDailySummary.summaryDate, retentionCutoffDate),
            ),
          )
          .orderBy(desc(curhatDailySummary.summaryDate))
          .limit(CURHAT_RETENTION_DAYS),
        db
          .select({ id: curhatEntry.id })
          .from(curhatEntry)
          .where(
            and(
              eq(curhatEntry.familyId, ctx.familyId),
              isNull(curhatEntry.deletedAt),
            ),
          )
          .limit(1)
          .get(),
      ]);

      response.json({
        date: queryDate,
        aiEnabled: Boolean(invokeAi && ctx.aiConsent),
        hasAnyEntry: Boolean(anyEntryRow),
        entries: rows.map(({ entry, authorName, fallbackName }) => ({
          id: entry.id,
          entryDate: entry.entryDate,
          role: entry.role,
          inputMode: entry.inputMode,
          content: entry.content,
          hasAudio: entry.hasAudio,
          durationSec: entry.durationSec,
          createdAt: entry.createdAt,
          createdByName: authorName ?? fallbackName ?? "",
          aiUsage: parseStoredAiUsage(entry.aiUsageJson),
        })),
        dailySummary: summaryRow
          ? {
              id: summaryRow.id,
              summaryDate: summaryRow.summaryDate,
              headline: summaryRow.headline,
              story: summaryRow.story,
              mood: summaryRow.mood,
              highlights: JSON.parse(summaryRow.highlights) as string[],
              updatedAt: summaryRow.updatedAt,
            }
          : null,
        recentSummaryDates: recentDatesRows.map((r) => r.summaryDate),
      });
    }),
  );

  // List saved daily summaries for timeline integration
  router.get(
    "/children/:cid/curhat/summaries",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const childId = routeParam(request, "cid");
      if (!UuidSchema.safeParse(childId).success) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const ctx = await getChildContext(childId, userId);
      if (!ctx) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }
      const rows = await db
        .select()
        .from(curhatDailySummary)
        .where(
          and(
            eq(curhatDailySummary.familyId, ctx.familyId),
            eq(curhatDailySummary.childId, childId),
          ),
        )
        .orderBy(desc(curhatDailySummary.summaryDate))
        .limit(30);

      response.json({
        items: rows.map((row) => ({
          id: row.id,
          summaryDate: row.summaryDate,
          headline: row.headline,
          story: row.story,
          mood: row.mood,
          highlights: JSON.parse(row.highlights) as string[],
          updatedAt: row.updatedAt,
        })),
      });
    }),
  );

  // Fetch lazy-loaded voice recording for a curhat entry
  router.get(
    "/curhat/entries/:entryId/audio",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const entryId = routeParam(request, "entryId");
      if (!UuidSchema.safeParse(entryId).success) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid entry ID.");
        return;
      }
      const row = await db
        .select({
          familyId: curhatEntry.familyId,
          mimeType: curhatAudio.mimeType,
          data: curhatAudio.data,
        })
        .from(curhatEntry)
        .innerJoin(curhatAudio, eq(curhatAudio.entryId, curhatEntry.id))
        .innerJoin(
          familyMember,
          and(
            eq(familyMember.familyId, curhatEntry.familyId),
            eq(familyMember.userId, userId),
            isNull(familyMember.removedAt),
          ),
        )
        .where(and(eq(curhatEntry.id, entryId), isNull(curhatEntry.deletedAt)))
        .get();
      if (!row) {
        sendError(response, 404, "NOT_FOUND", "Audio recording not found.");
        return;
      }
      response.json({ mimeType: row.mimeType, audioBase64: row.data });
    }),
  );

  // Post a voice or text curhat message + get empathetic AI reply
  router.post(
    "/children/:cid/curhat",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const childId = routeParam(request, "cid");
      if (!UuidSchema.safeParse(childId).success) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const body = parseBody(request, response, CurhatCreateEntrySchema);
      if (!body) return;

      const ctx = await getChildContext(childId, userId);
      if (!ctx) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }

      let normalizedAudioMime: string | null = null;
      if (body.audioBase64) {
        normalizedAudioMime = normalizeAudioMime(body.mimeType);
        if (!ALLOWED_AUDIO_MIMES.has(normalizedAudioMime)) {
          sendError(
            response,
            400,
            "VALIDATION_ERROR",
            "Unsupported voice recording format.",
          );
          return;
        }
        const audioBuffer = Buffer.from(body.audioBase64, "base64");
        if (audioBuffer.length > MAX_CURHAT_AUDIO_BYTES) {
          sendError(
            response,
            413,
            "TOO_LARGE",
            "Voice recording exceeds maximum allowed size.",
          );
          return;
        }
        if (!hasValidAudioMagicBytes(normalizedAudioMime, audioBuffer)) {
          sendError(
            response,
            400,
            "VALIDATION_ERROR",
            "Voice recording data does not match a valid audio container.",
          );
          return;
        }
      }

      const quotaDate = dateParts(now(), ctx.timezone);
      const entryDate = body.entryDate ?? quotaDate;
      const language = body.language ?? "id";
      const timestamp = now().toISOString();
      let contentText = body.content.trim();

      // If voice note arrived without client-side transcript, transcribe via AI if available
      if (!contentText && body.audioBase64 && invokeAi && ctx.aiConsent) {
        let transcribeUsedBonus = false;
        try {
          const transcribeLimits = await resolveFamilyAiLimits(
            db,
            ctx.familyId,
            {
              onDemandLimit,
              globalLimit,
              weeklyLimit: 10,
            },
            now(),
          );
          if (!transcribeLimits.aiPaused) {
            const reservation = await reserveDailyQuotaOrBonus(
              db,
              ctx.familyId,
              quotaDate,
              transcribeLimits.onDemandLimit,
              transcribeLimits.globalLimit,
              transcribeLimits.bonusCredits,
            );
            if (reservation.allowed) {
              transcribeUsedBonus = reservation.usedBonus;
              const transcriptResult = unwrapProviderResult(
                await invokeAi({
                  system:
                    "Transcribe this parent's voice note faithfully in its spoken language (Bahasa Indonesia or English). Return only the plain transcript text without quotes or commentary.",
                  userPrompt: "Please transcribe this voice note accurately.",
                  audioBase64: body.audioBase64,
                  audioFormat: audioFormatFromMime(
                    normalizedAudioMime ?? undefined,
                  ),
                }),
              );
              if (transcriptResult.text) contentText = transcriptResult.text;
              if (transcriptResult.usage) {
                const resolvedCost = resolveAiCost({
                  exactCostUsd: transcriptResult.usage.costUsd,
                  promptTokens: transcriptResult.usage.inputTokens,
                  completionTokens: transcriptResult.usage.outputTokens,
                  thinkingTokens: transcriptResult.usage.thinkingTokens,
                });
                await recordAiUsageEvent(db, {
                  familyId: ctx.familyId,
                  childId,
                  userId,
                  feature: "curhat_reply",
                  sourceId: null,
                  model: transcriptResult.usage.model || model,
                  promptTokens: transcriptResult.usage.inputTokens,
                  completionTokens: transcriptResult.usage.outputTokens,
                  thinkingTokens: transcriptResult.usage.thinkingTokens,
                  totalTokens: transcriptResult.usage.totalTokens,
                  costUsd: resolvedCost.costUsd,
                  costSource: resolvedCost.costSource,
                  createdAt: now().toISOString(),
                }).catch(() => undefined);
              }
            }
          }
        } catch {
          if (transcribeUsedBonus) {
            await refundBonusCredit(db, ctx.familyId).catch(() => undefined);
          }
          // Keep audio saved even if server transcription fails
        }
      }
      if (!contentText) {
        contentText =
          language === "en"
            ? "[Voice note saved]"
            : "[Rekaman suara tersimpan]";
      }

      const userEntryId = createUuidV7();
      await db.transaction(async (tx) => {
        const rev = await bumpFamilyRev(tx, ctx.familyId);
        await tx.insert(curhatEntry).values({
          id: userEntryId,
          familyId: ctx.familyId,
          childId,
          createdBy: userId,
          entryDate,
          role: "user",
          inputMode: body.audioBase64 ? "voice" : body.inputMode,
          content: contentText,
          hasAudio: Boolean(body.audioBase64),
          durationSec: body.durationSec ?? null,
          createdAt: timestamp,
          rev,
        });
        if (body.audioBase64) {
          await tx.insert(curhatAudio).values({
            entryId: userEntryId,
            mimeType: normalizedAudioMime ?? "audio/webm",
            data: body.audioBase64,
          });
        }
      });

      // Generate supportive companion reply (or automatic notice if AI access is expired/disabled)
      let assistantEntry: {
        id: string;
        entryDate: string;
        role: "assistant";
        inputMode: "text";
        content: string;
        hasAudio: false;
        durationSec: null;
        createdAt: string;
        aiUsage: CurhatAiUsage | null;
      } | null = null;

      const familyLimits = await resolveFamilyAiLimits(
        db,
        ctx.familyId,
        {
          onDemandLimit,
          globalLimit,
          weeklyLimit: 10,
        },
        now(),
      );

      if (familyLimits.aiPaused) {
        const expDate = familyLimits.aiExpiresAt?.slice(0, 10) ?? null;
        const autoReplyText =
          language === "en"
            ? familyLimits.pauseReason === "expired"
              ? expDate
                ? `Your AI capabilities expired on ${expDate}. Please contact the admin at Falobma36@gmail.com to renew your AI access.`
                : "Your AI capabilities have expired. Please contact the admin at Falobma36@gmail.com to renew your AI access."
              : "Your AI capabilities are currently disabled. Please contact the admin at Falobma36@gmail.com to enable AI access."
            : familyLimits.pauseReason === "expired"
              ? expDate
                ? `Kemampuan AI Anda telah berakhir pada ${expDate}. Silakan hubungi admin di Falobma36@gmail.com untuk memperpanjang akses AI.`
                : "Kemampuan AI Anda telah berakhir. Silakan hubungi admin di Falobma36@gmail.com untuk memperpanjang akses AI."
              : "Kemampuan AI Anda saat ini tidak aktif. Silakan hubungi admin di Falobma36@gmail.com untuk mengaktifkan akses AI.";
        const assistantId = createUuidV7();
        const replyTime = new Date(Date.now() + 10).toISOString();
        await db.transaction(async (tx) => {
          const rev = await bumpFamilyRev(tx, ctx.familyId);
          await tx.insert(curhatEntry).values({
            id: assistantId,
            familyId: ctx.familyId,
            childId,
            createdBy: userId,
            entryDate,
            role: "assistant",
            inputMode: "text",
            content: autoReplyText,
            hasAudio: false,
            durationSec: null,
            aiUsageJson: null,
            createdAt: replyTime,
            rev,
          });
        });
        assistantEntry = {
          id: assistantId,
          entryDate,
          role: "assistant",
          inputMode: "text",
          content: autoReplyText,
          hasAudio: false,
          durationSec: null,
          createdAt: replyTime,
          aiUsage: null,
        };
      } else if (invokeAi && ctx.aiConsent) {
        let replyUsedBonus = false;
        try {
          const reservation = await reserveDailyQuotaOrBonus(
            db,
            ctx.familyId,
            quotaDate,
            familyLimits.onDemandLimit,
            familyLimits.globalLimit,
            familyLimits.bonusCredits,
          );
          if (reservation.allowed) {
            replyUsedBonus = reservation.usedBonus;
            const enabledMods = parseEnabledModules(ctx.enabledModules);
            const [priorEntries, dayStats, supplement] = await Promise.all([
              db
                .select({
                  role: curhatEntry.role,
                  content: curhatEntry.content,
                })
                .from(curhatEntry)
                .where(
                  and(
                    eq(curhatEntry.childId, childId),
                    eq(curhatEntry.entryDate, entryDate),
                    isNull(curhatEntry.deletedAt),
                  ),
                )
                .orderBy(asc(curhatEntry.createdAt))
                .limit(12),
              getDayStats(
                ctx.familyId,
                childId,
                entryDate,
                ctx.timezone,
                enabledMods,
              ),
              getInfantAiSupplement(ctx, entryDate, enabledMods),
            ]);

            const langInstruction =
              language === "en"
                ? "Reply warmly in English."
                : language === "mixed"
                  ? "Reply warmly in casual English/Indonesian mix (retaining Bunda/Ayah/ASI/tidur naturally)."
                  : "Jawab dengan hangat, empatik, santai, dan suportif dalam Bahasa Indonesia.";
            const convo = priorEntries
              .map(
                (e) =>
                  `${e.role === "user" ? "Parent" : "Companion"}: ${e.content}`,
              )
              .join("\n");

            const ageText = formatInfantAge(ctx.dateOfBirth, entryDate);
            const gestationText =
              ctx.gestationalAgeWeeks !== null
                ? `, born at ${ctx.gestationalAgeWeeks}w${ctx.gestationalAgeDays ?? 0}d gestation`
                : "";
            const latestWeightG =
              supplement.latestGrowth?.weightG ?? ctx.birthWeightG;
            const weightSource = supplement.latestGrowth?.weightG
              ? `latest measured on ${supplement.latestGrowth.measuredAt.slice(0, 10)}`
              : "birth weight (no newer growth check logged yet)";
            const latestLengthMm =
              supplement.latestGrowth?.lengthMm ?? ctx.birthLengthMm;
            const latestHeadMm =
              supplement.latestGrowth?.headCircMm ?? ctx.birthHeadCircMm;

            const profileLines = [
              `Name: ${ctx.childName}${ctx.nickname ? ` (nickname: ${ctx.nickname})` : ""}`,
              `Age: ${ageText}${gestationText}`,
              `Sex: ${ctx.sex}`,
              `Feeding mode: ${ctx.feedingMode}`,
              ctx.milkTargetMode === "manual" && ctx.milkTargetManualMl
                ? `Family configured daily milk target: ${ctx.milkTargetManualMl} ml/day`
                : "Daily milk target: auto (not manually overridden)",
              `Weight: ${(latestWeightG / 1000).toFixed(2)} kg (${latestWeightG} g, ${weightSource})`,
              latestLengthMm
                ? `Length/height: ${(latestLengthMm / 10).toFixed(1)} cm`
                : null,
              latestHeadMm
                ? `Head circumference: ${(latestHeadMm / 10).toFixed(1)} cm`
                : null,
              ctx.allergiesNote ? `Allergies note: ${ctx.allergiesNote}` : null,
              supplement.flaggedFoods.length > 0
                ? `Flagged MPASI foods: ${supplement.flaggedFoods.join(", ")}`
                : null,
              supplement.activeMedicinePlans.length > 0
                ? `Active medicine plans: ${supplement.activeMedicinePlans.join(", ")}`
                : null,
              `Enabled tracking modules: ${enabledMods.join(", ")}`,
            ].filter((line): line is string => Boolean(line));

            const bottleBreakdown = [
              dayStats.bottleByType.asip
                ? `${dayStats.bottleByType.asip}ml ASIP/breastmilk`
                : "",
              dayStats.bottleByType.formula
                ? `${dayStats.bottleByType.formula}ml formula`
                : "",
              dayStats.bottleByType.mixed
                ? `${dayStats.bottleByType.mixed}ml mixed`
                : "",
            ]
              .filter(Boolean)
              .join(", ");

            const poopDetails = [
              Object.keys(dayStats.poopColors).length > 0
                ? `poop colors: ${Object.entries(dayStats.poopColors)
                    .map(([c, n]) => `${c}=${n}`)
                    .join(", ")}`
                : "",
              Object.keys(dayStats.poopTextures).length > 0
                ? `textures: ${Object.entries(dayStats.poopTextures)
                    .map(([tx, n]) => `${tx}=${n}`)
                    .join(", ")}`
                : "",
              dayStats.rashCount > 0 ? `rash noted (${dayStats.rashCount})` : "",
            ]
              .filter(Boolean)
              .join("; ");

            const todayParts: string[] = [];
            if (isModuleEnabled(enabledMods, "breastfeed")) {
              todayParts.push(
                `nursing: ${dayStats.breastfeeds}x${dayStats.breastfeedMin > 0 ? ` (${dayStats.breastfeedMin} min)` : ""}`,
              );
            }
            if (isModuleEnabled(enabledMods, "bottle")) {
              todayParts.push(
                `bottle: ${dayStats.bottleCount}x, ${dayStats.bottleMl}ml${bottleBreakdown ? ` [${bottleBreakdown}]` : ""}`,
              );
            }
            if (isModuleEnabled(enabledMods, "pumping") && dayStats.pumpingCount > 0) {
              todayParts.push(
                `pumping: ${dayStats.pumpingCount}x (${dayStats.pumpingMl}ml)`,
              );
            }
            if (isModuleEnabled(enabledMods, "mpasi")) {
              todayParts.push(`MPASI meals: ${dayStats.mpasiCount}x`);
            }
            if (isModuleEnabled(enabledMods, "sleep")) {
              todayParts.push(
                `sleep: ${dayStats.sleepCount}x (${dayStats.sleepMin} min${dayStats.activeSleepRunning ? ", currently sleeping" : ""})`,
              );
            }
            if (isModuleEnabled(enabledMods, "diaper")) {
              todayParts.push(
                `diapers: ${dayStats.wetCount} wet, ${dayStats.pupCount} poop${poopDetails ? ` (${poopDetails})` : ""}`,
              );
            }
            if (dayStats.symptomsToday.length > 0) {
              todayParts.push(
                `symptoms logged: ${dayStats.symptomsToday.join("; ")}`,
              );
            }
            if (dayStats.medicinesToday.length > 0) {
              todayParts.push(
                `medicines logged: ${dayStats.medicinesToday.join(", ")}`,
              );
            }

            const baselineLine = supplement.baseline7d
              ? `Prior 7-day baseline (${supplement.baseline7d.loggedDays} logged day${supplement.baseline7d.loggedDays === 1 ? "" : "s"}): avg ${supplement.baseline7d.avgBottleMlPerDay}ml bottle/day, ${supplement.baseline7d.avgBreastfeedsPerDay} nursing/day, ${supplement.baseline7d.avgSleepMinPerDay} min sleep/day${isModuleEnabled(enabledMods, "mpasi") ? `, ${supplement.baseline7d.avgMpasiPerDay} MPASI/day` : ""}.`
              : "Prior 7-day baseline: no earlier days logged yet.";

            const localTimeStr = formatLocalTime(now(), ctx.timezone);

            const { text: replyText, usage: replyUsage } = unwrapProviderResult(
              await invokeAi({
                system: `You are FamilyCradle's warm, knowledgeable, empathetic parenting companion listening to a parent share ("curhat") or ask practical questions about their baby. ${langInstruction}
Rules:
- ALWAYS use the provided Infant Profile (age, weight, feeding mode, targets, growth, allergies, active medicines), Today's Snapshot, and 7-Day Baseline directly. NEVER ask the parent for the baby's age, weight, or feeding mode when it is already provided.
- When the parent asks an informational question (e.g., typical daily milk volume for their baby's age/weight, wake windows, feeding rhythm, MPASI readiness), give a clear, practical, age- and weight-specific general guideline (e.g., for infants under 6 months, ~150 ml/kg/day or typical age range, factoring in breastmilk vs formula vs mixed) while reminding them that individual babies vary and to confirm with their pediatrician for medical advice.
- Keep replies concise (2-5 short sentences), warm, and non-judgmental. Never diagnose medical conditions.
- Remember that 0 logged entries today (like 0 wet diapers or 0 naps, especially early in the day) usually means the parent hasn't logged them yet—do NOT alarm the parent or bring up urgent warnings about unlogged counts unless the parent explicitly reports a symptom or expresses concern.`,
                userPrompt: `Current local time: ${entryDate} ${localTimeStr} (${ctx.timezone})

Infant Profile:
${profileLines.map((l) => `- ${l}`).join("\n")}

Today's logged routine snapshot (${entryDate}):
${todayParts.length > 0 ? todayParts.join(" | ") : "No activities logged yet today."}

${baselineLine}

Conversation today:
${convo}

Write a warm, helpful, directly informed response to the latest message.`,
              }),
            );
            if (replyText) {
              const assistantId = createUuidV7();
              const replyTime = new Date(Date.now() + 10).toISOString();
              await db.transaction(async (tx) => {
                const rev = await bumpFamilyRev(tx, ctx.familyId);
                await tx.insert(curhatEntry).values({
                  id: assistantId,
                  familyId: ctx.familyId,
                  childId,
                  createdBy: userId,
                  entryDate,
                  role: "assistant",
                  inputMode: "text",
                  content: replyText.slice(0, 2000),
                  hasAudio: false,
                  durationSec: null,
                  aiUsageJson: replyUsage ? JSON.stringify(replyUsage) : null,
                  createdAt: replyTime,
                  rev,
                });
                const replyCost = resolveAiCost({
                  exactCostUsd:
                    replyUsage?.costSource === "exact"
                      ? replyUsage.costUsd
                      : replyUsage?.costUsd,
                  promptTokens: replyUsage?.inputTokens ?? 0,
                  completionTokens: replyUsage?.outputTokens ?? 0,
                  thinkingTokens: replyUsage?.thinkingTokens ?? 0,
                });
                await recordAiUsageEvent(tx, {
                  familyId: ctx.familyId,
                  childId,
                  userId,
                  feature: "curhat_reply",
                  sourceId: assistantId,
                  model: replyUsage?.model || model,
                  promptTokens: replyUsage?.inputTokens ?? 0,
                  completionTokens: replyUsage?.outputTokens ?? 0,
                  thinkingTokens: replyUsage?.thinkingTokens ?? 0,
                  totalTokens: replyUsage?.totalTokens ?? 0,
                  costUsd: replyCost.costUsd,
                  costSource:
                    replyUsage?.costSource ??
                    (replyUsage?.costUsd !== null &&
                    replyUsage?.costUsd !== undefined
                      ? "exact"
                      : replyCost.costSource),
                  createdAt: replyTime,
                });
              });
              assistantEntry = {
                id: assistantId,
                entryDate,
                role: "assistant",
                inputMode: "text",
                content: replyText.slice(0, 2000),
                hasAudio: false,
                durationSec: null,
                createdAt: replyTime,
                aiUsage: replyUsage,
              };
            }
          }
        } catch {
          if (replyUsedBonus) {
            await refundBonusCredit(db, ctx.familyId).catch(() => undefined);
          }
          // User's curhat is already safely saved; skip AI reply silently on transient provider error
        }
      }

      void pruneOldCurhat(ctx.familyId, childId, quotaDate).catch(
        () => undefined,
      );

      response.status(201).json({
        userEntry: {
          id: userEntryId,
          entryDate,
          role: "user",
          inputMode: body.audioBase64 ? "voice" : body.inputMode,
          content: contentText,
          hasAudio: Boolean(body.audioBase64),
          durationSec: body.durationSec ?? null,
          createdAt: timestamp,
        },
        assistantEntry,
      });
    }),
  );

  // Compile all curhat entries + daily routine into a keepsake "Tutup Hari" summary
  router.post(
    "/children/:cid/curhat/summarize",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const childId = routeParam(request, "cid");
      if (!UuidSchema.safeParse(childId).success) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid child ID.");
        return;
      }
      const body = parseBody(request, response, CurhatSummarizeSchema);
      if (!body) return;

      const ctx = await getChildContext(childId, userId);
      if (!ctx) {
        sendError(response, 404, "NOT_FOUND", "Child not found.");
        return;
      }

      const summaryLimits = await resolveFamilyAiLimits(
        db,
        ctx.familyId,
        {
          onDemandLimit,
          globalLimit,
          weeklyLimit: 10,
        },
        now(),
      );
      if (summaryLimits.aiPaused) {
        const expDate = summaryLimits.aiExpiresAt?.slice(0, 10) ?? null;
        sendError(
          response,
          403,
          "AI_PAUSED",
          summaryLimits.pauseReason === "expired"
            ? expDate
              ? `Your AI capabilities expired on ${expDate}. Please contact the admin at Falobma36@gmail.com to renew your AI access.`
              : "Your AI capabilities have expired. Please contact the admin at Falobma36@gmail.com to renew your AI access."
            : "Your AI capabilities are currently disabled. Please contact the admin at Falobma36@gmail.com to enable AI access.",
        );
        return;
      }

      const summaryDate = body.date ?? dateParts(now(), ctx.timezone);
      const language = body.language ?? "id";

      const [entries, dayStats] = await Promise.all([
        db
          .select()
          .from(curhatEntry)
          .where(
            and(
              eq(curhatEntry.familyId, ctx.familyId),
              eq(curhatEntry.childId, childId),
              eq(curhatEntry.entryDate, summaryDate),
              isNull(curhatEntry.deletedAt),
            ),
          )
          .orderBy(asc(curhatEntry.createdAt)),
        getDayStats(
          ctx.familyId,
          childId,
          summaryDate,
          ctx.timezone,
          parseEnabledModules(ctx.enabledModules),
        ),
      ]);

      const userMessages = entries
        .filter((e) => e.role === "user")
        .map((e) => e.content);

      if (
        userMessages.length === 0 &&
        dayStats.bottleMl === 0 &&
        dayStats.breastfeeds === 0 &&
        dayStats.sleepMin === 0 &&
        dayStats.wetCount === 0 &&
        dayStats.pupCount === 0
      ) {
        sendError(
          response,
          422,
          "INSUFFICIENT_DATA",
          "Add at least one curhat note or daily log before creating a summary.",
        );
        return;
      }

      let summary = buildFallbackSummary(
        ctx.childName,
        summaryDate,
        userMessages,
        dayStats,
        language,
      );
      let usedModel = "local-summary";
      let summaryAiUsage: CurhatAiUsage | null = null;
      let summaryCalledAi = false;

      const quotaDate = dateParts(now(), ctx.timezone);
      if (invokeAi && ctx.aiConsent) {
        let summaryUsedBonus = false;
        try {
          const reservation = await reserveDailyQuotaOrBonus(
            db,
            ctx.familyId,
            quotaDate,
            summaryLimits.onDemandLimit,
            summaryLimits.globalLimit,
            summaryLimits.bonusCredits,
          );
          if (reservation.allowed) {
            summaryUsedBonus = reservation.usedBonus;
            const langNote =
              language === "en"
                ? "Write in warm English."
                : language === "mixed"
                  ? "Write in warm Bahasa Indonesia / English mix."
                  : "Tulis dalam Bahasa Indonesia yang hangat, personal, dan menyentuh seperti buku harian orang tua.";
            const { text: raw, usage: providerUsage } = unwrapProviderResult(
              await invokeAi({
                system: `You create a warm keepsake end-of-day ("Tutup Hari") summary card for parents about their baby's day, combining their voice/text reflections with the day's routine numbers. ${langNote} Never diagnose medical conditions. Return strictly valid JSON.`,
                userPrompt: JSON.stringify({
                  childName: ctx.childName,
                  infantAge: formatInfantAge(ctx.dateOfBirth, summaryDate),
                  sex: ctx.sex,
                  feedingMode: ctx.feedingMode,
                  date: summaryDate,
                  routineSnapshot: dayStats,
                  parentReflections: userMessages,
                }),
                jsonSchema: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    headline: { type: "string", minLength: 1, maxLength: 100 },
                    mood: {
                      type: "string",
                      enum: [
                        "ceria",
                        "hangat",
                        "tenang",
                        "rewel",
                        "lelah_tapi_bersyukur",
                      ],
                    },
                    story: { type: "string", minLength: 1, maxLength: 900 },
                    highlights: {
                      type: "array",
                      maxItems: 5,
                      items: { type: "string", minLength: 1, maxLength: 160 },
                    },
                  },
                  required: ["headline", "mood", "story", "highlights"],
                },
              }),
            );
            summaryCalledAi = true;
            summaryAiUsage = providerUsage;
            if (raw) {
              const parsed = JSON.parse(raw) as {
                headline?: string;
                mood?: string;
                story?: string;
                highlights?: string[];
              };
              if (parsed.headline && parsed.story) {
                summary = {
                  headline: parsed.headline.slice(0, 100),
                  mood: parsed.mood ?? "hangat",
                  story: parsed.story.slice(0, 900),
                  highlights: Array.isArray(parsed.highlights)
                    ? parsed.highlights.slice(0, 5)
                    : summary.highlights,
                };
                usedModel = providerUsage?.model || model;
              }
            }
          }
        } catch {
          if (summaryUsedBonus) {
            await refundBonusCredit(db, ctx.familyId).catch(() => undefined);
          }
          // Gracefully persist fallback summary so user always gets a saved keepsake
        }
      }

      const timestamp = now().toISOString();
      const summaryId = createUuidV7();
      await db.transaction(async (tx) => {
        const rev = await bumpFamilyRev(tx, ctx.familyId);
        await tx
          .insert(curhatDailySummary)
          .values({
            id: summaryId,
            familyId: ctx.familyId,
            childId,
            summaryDate,
            headline: summary.headline,
            story: summary.story,
            mood: summary.mood,
            highlights: JSON.stringify(summary.highlights),
            model: usedModel,
            createdBy: userId,
            createdAt: timestamp,
            updatedAt: timestamp,
            rev,
          })
          .onConflictDoUpdate({
            target: [
              curhatDailySummary.childId,
              curhatDailySummary.summaryDate,
            ],
            set: {
              headline: summary.headline,
              story: summary.story,
              mood: summary.mood,
              highlights: JSON.stringify(summary.highlights),
              model: usedModel,
              updatedAt: timestamp,
              rev,
            },
          });
        if (summaryCalledAi) {
          const summaryCost = resolveAiCost({
            exactCostUsd: summaryAiUsage?.costUsd,
            promptTokens: summaryAiUsage?.inputTokens ?? 0,
            completionTokens: summaryAiUsage?.outputTokens ?? 0,
            thinkingTokens: summaryAiUsage?.thinkingTokens ?? 0,
          });
          await recordAiUsageEvent(tx, {
            familyId: ctx.familyId,
            childId,
            userId,
            feature: "curhat_summary",
            sourceId: null,
            model: summaryAiUsage?.model || usedModel,
            promptTokens: summaryAiUsage?.inputTokens ?? 0,
            completionTokens: summaryAiUsage?.outputTokens ?? 0,
            thinkingTokens: summaryAiUsage?.thinkingTokens ?? 0,
            totalTokens: summaryAiUsage?.totalTokens ?? 0,
            costUsd: summaryCost.costUsd,
            costSource:
              summaryAiUsage?.costSource ??
              (summaryAiUsage?.costUsd !== null &&
              summaryAiUsage?.costUsd !== undefined
                ? "exact"
                : summaryCost.costSource),
            createdAt: timestamp,
          });
        }
      });

      const saved = await db
        .select()
        .from(curhatDailySummary)
        .where(
          and(
            eq(curhatDailySummary.childId, childId),
            eq(curhatDailySummary.summaryDate, summaryDate),
          ),
        )
        .get();

      response.json({
        dailySummary: saved
          ? {
              id: saved.id,
              summaryDate: saved.summaryDate,
              headline: saved.headline,
              story: saved.story,
              mood: saved.mood,
              highlights: JSON.parse(saved.highlights) as string[],
              updatedAt: saved.updatedAt,
            }
          : null,
      });
    }),
  );

  // Soft-delete a curhat entry & purge its audio blob
  router.delete(
    "/curhat/entries/:entryId",
    handler(async (request, response) => {
      const userId = sessionUserId(response);
      if (!userId) {
        sendError(response, 401, "UNAUTHENTICATED", "Authentication required.");
        return;
      }
      const entryId = routeParam(request, "entryId");
      if (!UuidSchema.safeParse(entryId).success) {
        sendError(response, 400, "VALIDATION_ERROR", "Invalid entry ID.");
        return;
      }
      const existing = await db
        .select({
          id: curhatEntry.id,
          familyId: curhatEntry.familyId,
          createdBy: curhatEntry.createdBy,
          memberRole: familyMember.role,
        })
        .from(curhatEntry)
        .innerJoin(
          familyMember,
          and(
            eq(familyMember.familyId, curhatEntry.familyId),
            eq(familyMember.userId, userId),
            isNull(familyMember.removedAt),
          ),
        )
        .where(and(eq(curhatEntry.id, entryId), isNull(curhatEntry.deletedAt)))
        .get();
      if (!existing) {
        sendError(response, 404, "NOT_FOUND", "Curhat entry not found.");
        return;
      }
      if (
        existing.createdBy !== userId &&
        existing.memberRole === "caregiver"
      ) {
        sendError(
          response,
          403,
          "FORBIDDEN",
          "Caregivers can only delete their own journal entries.",
        );
        return;
      }
      const timestamp = now().toISOString();
      await db.transaction(async (tx) => {
        const rev = await bumpFamilyRev(tx, existing.familyId);
        await tx.delete(curhatAudio).where(eq(curhatAudio.entryId, entryId));
        await tx
          .update(curhatEntry)
          .set({ deletedAt: timestamp, hasAudio: false, rev })
          .where(eq(curhatEntry.id, entryId));
      });
      response.status(204).end();
    }),
  );

  return router;
}
