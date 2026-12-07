import { createHash } from "node:crypto";
import { and, desc, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";
import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { createDatabase } from "../db/client.js";
import {
  aiInsight,
  aiUsage,
  child,
  family,
  familyMember,
  familyRevCounter,
  growthMeasurement,
  logEntry,
  mpasiFood,
  userProfile,
} from "../db/schema.js";
import { createUuidV7 } from "../ids.js";
import { correctedAgeDays as computeCorrectedAgeDays } from "../health/rules.js";

type Db = ReturnType<typeof createDatabase>["db"];
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type InsightKind = "pattern" | "sleep_suggestion" | "mpasi_suggestion";
type Language = "id" | "en" | "mixed";
type JsonRecord = Record<string, unknown>;
type TokenUsage = {
  prompt: number;
  completion: number;
  total: number;
};
type ProviderResponse = {
  text: string;
  finishReason: string | undefined;
  usage?: TokenUsage | null;
};

const InsightOutputSchema = z.strictObject({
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
type InsightOutput = z.infer<typeof InsightOutputSchema>;

const FeedbackSchema = z.strictObject({
  feedback: z.enum(["helpful", "not_helpful", "unsafe"]),
});
const GenerateSchema = z.strictObject({
  kind: z.enum(["pattern", "sleep_suggestion", "mpasi_suggestion"]),
  language: z.enum(["id", "en", "mixed"]).optional(),
});
const UuidSchema = z.string().uuid();
const DAILY_ON_DEMAND_LIMIT = 50;
const DAILY_GLOBAL_LIMIT = 200;
const PROMPT_VERSION = "2026-11-29-v1";
const commonAllergenSynonyms = [
  ["egg", "telur"],
  ["peanut", "kacang tanah"],
  ["milk", "susu"],
  ["fish", "ikan"],
  ["shrimp", "udang"],
  ["shellfish", "kerang"],
  ["wheat", "gandum"],
  ["soy", "kedelai"],
  ["sesame", "wijen"],
  ["almond"],
  ["cashew", "mete"],
  ["walnut", "kenari"],
];

const systemInstruction = `You are FamilyCradle's friendly baby-journal assistant for parents and caregivers in Indonesia.
You receive only structured, aggregated data about one child. Never repeat or infer names, identity, diagnoses, causes, or medical conditions.
Use only numeric values present in the input. Never calculate, estimate, or invent numbers.
When input contains missingData, use only available categories and clearly state each missing category in the "missingData" field.
Do not diagnose, recommend medicine, supplements, doses, formula brands, or sleep-training methods.
Be warm, practical, non-judgmental, and concise. Return only JSON matching the provided schema.
Use Bahasa Indonesia for "id", English for "en", and English with ASI, ASIP, DBF, MPASI, and Bunda/Ayah retained for "mixed".
For MPASI suggestions, avoid every food in avoidFoods. Do not suggest an untried common allergen without saying to introduce it alone and watch for a reaction for the provided number of days. For a child under 12 months, never suggest honey, added salt, or added sugar.
Growth values are recorded measurements, not clinical growth assessments. Do not compare with standards or label them as normal/abnormal.
When populationComparison is provided, you may describe it only as an observational comparison with published Indonesian synthetic reference points. Do not call it normal, abnormal, or diagnostic. Clearly state that reference points are not clinical targets and should be discussed with a healthcare professional.
This is not medical advice.`;

const taskInstructions: Record<InsightKind, string> = {
  pattern:
    "Describe up to four notable patterns in the last 14 days from the provided feeding, sleep, and recorded growth metrics. Each highlight must be directly supported by an input metric. Do not make a medical interpretation. When missingData is non-empty, describe the available categories and repeat the missing categories clearly in missingData.",
  sleep_suggestion:
    "Offer up to three gentle, practical sleep-routine ideas grounded in the provided age and recorded sleep pattern. Do not promise outcomes or recommend sleep-training methods. If missingData is non-empty, give only ideas supported by available data and list what is missing.",
  mpasi_suggestion:
    "Offer up to five age-appropriate MPASI meal ideas using common Indonesian foods and the latest recorded texture. Never include avoided foods. For untried common allergens, say to introduce the food alone and watch for a reaction for the number of days specified in the input. For age under 12 months, no honey, added salt, or added sugar. If missingData is non-empty, list it and avoid presenting a texture or meal history that was not provided.",
};

const indonesianSyntheticReference: Record<
  "male" | "female",
  Array<{
    ageYears: number;
    weightP3: number;
    weightP50: number;
    weightP97: number;
    heightP3: number;
    heightP50: number;
    heightP97: number;
  }>
> = {
  male: [
    {
      ageYears: 0,
      weightP3: 2.61,
      weightP50: 3.46,
      weightP97: 4.35,
      heightP3: 46.03,
      heightP50: 49.84,
      heightP97: 53.66,
    },
    {
      ageYears: 0.25,
      weightP3: 4.89,
      weightP50: 6.33,
      weightP97: 7.88,
      heightP3: 55.14,
      heightP50: 59.73,
      heightP97: 64.32,
    },
    {
      ageYears: 0.5,
      weightP3: 6.3,
      weightP50: 7.76,
      weightP97: 9.35,
      heightP3: 61.36,
      heightP50: 66.06,
      heightP97: 70.76,
    },
    {
      ageYears: 0.75,
      weightP3: 7.01,
      weightP50: 8.55,
      weightP97: 10.25,
      heightP3: 65,
      heightP50: 69.92,
      heightP97: 74.83,
    },
    {
      ageYears: 1,
      weightP3: 7.68,
      weightP50: 9.17,
      weightP97: 10.83,
      heightP3: 68.08,
      heightP50: 73.39,
      heightP97: 78.71,
    },
    {
      ageYears: 1.5,
      weightP3: 8.63,
      weightP50: 10.24,
      weightP97: 12.17,
      heightP3: 72.66,
      heightP50: 78.73,
      heightP97: 84.8,
    },
    {
      ageYears: 2,
      weightP3: 9.43,
      weightP50: 11.22,
      weightP97: 13.43,
      heightP3: 77.2,
      heightP50: 83.97,
      heightP97: 90.74,
    },
  ],
  female: [
    {
      ageYears: 0,
      weightP3: 2.59,
      weightP50: 3.39,
      weightP97: 4.18,
      heightP3: 46.13,
      heightP50: 49.83,
      heightP97: 53.53,
    },
    {
      ageYears: 0.25,
      weightP3: 4.3,
      weightP50: 5.64,
      weightP97: 7.04,
      heightP3: 53.67,
      heightP50: 58.07,
      heightP97: 62.47,
    },
    {
      ageYears: 0.5,
      weightP3: 5.79,
      weightP50: 7.31,
      weightP97: 8.96,
      heightP3: 60.63,
      heightP50: 65.25,
      heightP97: 69.86,
    },
    {
      ageYears: 0.75,
      weightP3: 6.53,
      weightP50: 8.11,
      weightP97: 9.9,
      heightP3: 64.07,
      heightP50: 68.98,
      heightP97: 73.9,
    },
    {
      ageYears: 1,
      weightP3: 7.06,
      weightP50: 8.62,
      weightP97: 10.43,
      heightP3: 66.92,
      heightP50: 72.09,
      heightP97: 77.26,
    },
    {
      ageYears: 1.5,
      weightP3: 8,
      weightP50: 9.76,
      weightP97: 11.81,
      heightP3: 71.31,
      heightP50: 77.3,
      heightP97: 83.3,
    },
    {
      ageYears: 2,
      weightP3: 8.87,
      weightP50: 10.86,
      weightP97: 13.19,
      heightP3: 75.48,
      heightP50: 82.12,
      heightP97: 88.76,
    },
  ],
};

function sessionUserId(response: Response): string | null {
  const session: unknown = response.locals.session;
  if (typeof session !== "object" || session === null || !("user" in session))
    return null;
  const currentUser = session.user;
  return typeof currentUser === "object" &&
    currentUser !== null &&
    "id" in currentUser &&
    typeof currentUser.id === "string"
    ? currentUser.id
    : null;
}

function sendError(
  response: Response,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
) {
  response.status(status).json({
    error: { code, message, ...(details ? { details } : {}) },
  });
}

function handler(fn: (request: Request, response: Response) => Promise<void>) {
  return (
    request: Request,
    response: Response,
    next: (error?: unknown) => void,
  ) => void fn(request, response).catch(next);
}

async function bumpFamilyRev(transaction: Tx, familyId: string) {
  const [counter] = await transaction
    .update(familyRevCounter)
    .set({ rev: sql`${familyRevCounter.rev} + 1` })
    .where(eq(familyRevCounter.familyId, familyId))
    .returning({ rev: familyRevCounter.rev });
  if (!counter) throw new Error("Family revision counter is missing.");
  return counter.rev;
}

function dateParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function localMidnight(date: string, timezone: string) {
  const target = Date.parse(`${date}T00:00:00.000Z`);
  let timestamp = target;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const observed = new Date(timestamp);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(observed);
    const values = Object.fromEntries(
      parts.map(({ type, value }) => [type, value]),
    );
    const represented = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
    );
    timestamp += target - represented;
  }
  return new Date(timestamp).toISOString();
}

function previousWeek(now: Date, timezone: string) {
  const today = dateParts(now, timezone);
  const day = new Date(`${today}T00:00:00.000Z`).getUTCDay();
  const mondayOffset = (day + 6) % 7;
  const currentMonday = addDays(today, -mondayOffset);
  const start = addDays(currentMonday, -7);
  const endExclusive = currentMonday;
  return {
    start,
    end: addDays(endExclusive, -1),
    startAt: localMidnight(start, timezone),
    endAt: localMidnight(endExclusive, timezone),
  };
}

function dateKeyInTz(timestamp: string, timezone: string) {
  return dateParts(new Date(timestamp), timezone);
}

function detailsFor(entry: { details: string }): JsonRecord {
  const parsed: unknown = JSON.parse(entry.details);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    throw new Error("Stored log details are invalid.");
  return parsed as JsonRecord;
}

function durationMinutes(entry: {
  durationSec: number | null;
  startedAt: string;
  endedAt: string | null;
}) {
  if (entry.durationSec !== null) return Math.round(entry.durationSec / 60);
  if (!entry.endedAt) return 0;
  return Math.max(
    0,
    Math.round(
      (Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / 60_000,
    ),
  );
}

function consumedBottleMl(entry: { amountMl: number | null; details: string }) {
  let leftover = 0;
  try {
    const details = detailsFor(entry);
    if (
      typeof details.leftoverMl === "number" &&
      Number.isFinite(details.leftoverMl)
    ) {
      leftover = Math.max(0, details.leftoverMl);
    }
  } catch {
    leftover = 0;
  }
  return Math.max(0, (entry.amountMl ?? 0) - leftover);
}

function calculateMetrics(
  logs: Array<{
    type: string;
    startedAt: string;
    endedAt: string | null;
    amountMl: number | null;
    durationSec: number | null;
    details: string;
  }>,
  growth: Array<{
    measuredAt: string;
    weightG: number | null;
    lengthMm: number | null;
    headCircMm: number | null;
  }>,
  familyPumping: Array<{
    startedAt: string;
    endedAt: string | null;
    amountMl: number | null;
    durationSec: number | null;
  }>,
  timezone: string,
  dateOfBirth: string,
) {
  const logsByType = (type: string) =>
    logs.filter((entry) => entry.type === type);
  const bottle = logsByType("bottle");
  const breastfeeding = logsByType("breastfeed");
  const pumping = familyPumping;
  const sleep = logsByType("sleep");
  const mpasi = logsByType("mpasi");
  const dayKeys = new Set(
    logs.map((entry) => dateKeyInTz(entry.startedAt, timezone)),
  );
  const dailyMap = new Map<
    string,
    {
      date: string;
      bottleSessions: number;
      bottleMl: number;
      breastfeedingSessions: number;
      pumpingSessions: number;
      pumpingMl: number;
      sleepMinutes: number;
      mpasiMeals: number;
    }
  >();
  const ensureDaily = (timestamp: string) => {
    const date = dateKeyInTz(timestamp, timezone);
    const daily = dailyMap.get(date) ?? {
      date,
      bottleSessions: 0,
      bottleMl: 0,
      breastfeedingSessions: 0,
      pumpingSessions: 0,
      pumpingMl: 0,
      sleepMinutes: 0,
      mpasiMeals: 0,
    };
    dailyMap.set(date, daily);
    return daily;
  };
  for (const entry of logs) {
    const daily = ensureDaily(entry.startedAt);
    if (entry.type === "bottle") {
      daily.bottleSessions += 1;
      daily.bottleMl += consumedBottleMl(entry);
    } else if (entry.type === "breastfeed") {
      daily.breastfeedingSessions += 1;
    } else if (entry.type === "pumping") {
      daily.pumpingSessions += 1;
      daily.pumpingMl += entry.amountMl ?? 0;
    } else if (entry.type === "sleep") {
      daily.sleepMinutes += durationMinutes(entry);
    } else if (entry.type === "mpasi") {
      daily.mpasiMeals += 1;
    }
  }
  for (const entry of familyPumping) {
    const daily = ensureDaily(entry.startedAt);
    daily.pumpingSessions += 1;
    daily.pumpingMl += entry.amountMl ?? 0;
  }
  const growthPoints = growth
    .slice()
    .sort((left, right) => left.measuredAt.localeCompare(right.measuredAt))
    .map((point) => ({
      ageDays: Math.max(
        0,
        Math.floor(
          (Date.parse(`${point.measuredAt.slice(0, 10)}T00:00:00Z`) -
            Date.parse(`${dateOfBirth}T00:00:00Z`)) /
            86_400_000,
        ),
      ),
      weightG: point.weightG,
      lengthMm: point.lengthMm,
      headCircMm: point.headCircMm,
    }))
    .slice(-8);
  const numericGrowth = (key: "weightG" | "lengthMm" | "headCircMm") =>
    growthPoints.filter((point) => point[key] !== null);
  const growthChange = (key: "weightG" | "lengthMm" | "headCircMm") => {
    const points = numericGrowth(key);
    if (points.length < 2) return null;
    const first = points[0]![key];
    const latest = points.at(-1)![key];
    return first === null || latest === null ? null : latest - first;
  };
  const weightChangeG = growthChange("weightG");
  const lengthChangeMm = growthChange("lengthMm");
  const headCircChangeMm = growthChange("headCircMm");
  const sleepMinutes = sleep.reduce(
    (total, entry) => total + durationMinutes(entry),
    0,
  );
  const bottleMl = bottle.reduce(
    (total, entry) => total + consumedBottleMl(entry),
    0,
  );
  const pumpingMl = pumping.reduce(
    (total, entry) => total + (entry.amountMl ?? 0),
    0,
  );
  const categoryCount = (entries: typeof sleep, category: string) =>
    entries.filter((entry) => detailsFor(entry).category === category).length;

  return {
    daysWithLogs: dayKeys.size,
    daily: [...dailyMap.values()].sort((left, right) =>
      left.date.localeCompare(right.date),
    ),
    feeding: {
      bottleSessions: bottle.length,
      bottleMl,
      breastfeedingSessions: breastfeeding.length,
      pumpingSessions: pumping.length,
      pumpingMl,
    },
    sleep: {
      sessions: sleep.length,
      totalMinutes: sleepMinutes,
      averageMinutesPerSession: sleep.length
        ? Math.round(sleepMinutes / sleep.length)
        : 0,
      naps: categoryCount(sleep, "nap"),
      nights: categoryCount(sleep, "night"),
    },
    mpasiMeals: mpasi.length,
    growth: {
      measurementCount: growth.length,
      points: growthPoints,
      weightChangeG,
      lengthChangeMm,
      weightChangeKg: weightChangeG === null ? null : weightChangeG / 1000,
      lengthChangeCm: lengthChangeMm === null ? null : lengthChangeMm / 10,
      headCircChangeMm,
    },
  };
}

function collectNumbers(value: unknown, found = new Set<number>()) {
  if (typeof value === "number" && Number.isFinite(value)) found.add(value);
  else if (Array.isArray(value))
    for (const item of value) collectNumbers(item, found);
  else if (typeof value === "object" && value !== null)
    for (const item of Object.values(value)) collectNumbers(item, found);
  return found;
}

function flattenText(output: InsightOutput) {
  return [
    output.headline,
    ...output.highlights.flatMap((item) => [item.title, item.detail]),
    ...output.suggestions.flatMap((item) => [item.title, item.detail]),
    ...output.askYourDoctor,
    ...output.missingData,
  ].join(" ");
}

function matchesWord(text: string, word: string) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

function safeOutput(
  output: InsightOutput,
  input: JsonRecord,
  kind: InsightKind,
  avoidFoods: string[],
  ageDays: number,
) {
  const text = flattenText(output).toLocaleLowerCase();
  const unsafeTerms =
    /\b(paracetamol|acetaminophen|ibuprofen|antibiotic|antibiotik|diagnosis|diagnosed|menderita|terkena|didiagnosis|stunting|obesitas|underweight|wasted|disease|disorder)\b/i;
  if (unsafeTerms.test(text)) return "restricted_term";
  if (/\b\d+(?:[.,]\d+)?\s?(?:mg|mcg|tablet|tetes|dose|dosis)\b/i.test(text))
    return "dosage_or_amount";
  if (kind === "mpasi_suggestion") {
    const allowedNumbers = collectNumbers(input);
    for (const match of text.matchAll(
      /(\d+(?:[.,]\d+)?)\s?(kg|g|cm|mm|ml|mg|mcg|%|days?|hari|minutes?|menit)?/gi,
    )) {
      const parsed = Number(match[1]!.replace(",", "."));
      const unit = match[2]?.toLowerCase();
      const supported = [...allowedNumbers].some((number) => {
        if (unit === "kg") return Math.abs(number / 1000 - parsed) < 0.001;
        if (unit === "cm") return Math.abs(number / 10 - parsed) < 0.05;
        if (unit === "g") return number === parsed;
        if (unit === "mm") return number === parsed;
        if (unit === "ml") return number === parsed;
        return number === parsed || Math.round(number) === parsed;
      });
      if (!supported) return `unsupported_number:${parsed}`;
    }
    if (
      ageDays < 365 &&
      /\b(honey|madu|added salt|garam tambahan|added sugar|gula tambahan)\b/i.test(
        text,
      )
    )
      return "restricted_food";
    if (
      avoidFoods.some(
        (food) => food.length > 1 && text.includes(food.toLocaleLowerCase()),
      )
    )
      return "avoided_food";
    const data =
      typeof input.data === "object" && input.data !== null ? input.data : {};
    const triedFoods =
      "triedFoods" in data && Array.isArray(data.triedFoods)
        ? data.triedFoods.filter(
            (food): food is string => typeof food === "string",
          )
        : [];
    const untriedAllergenMentioned = commonAllergenSynonyms.some(
      (synonyms) =>
        synonyms.some((food) => matchesWord(text, food)) &&
        !triedFoods.some((tried) =>
          synonyms.some((food) => matchesWord(tried, food)),
        ),
    );
    if (
      untriedAllergenMentioned &&
      !/(introduce.{0,40}(alone|one at a time)|watch.{0,30}3 days|perkenalkan.{0,40}(sendiri|satu per satu)|amati.{0,30}3 hari)/i.test(
        text,
      )
    )
      return "allergen_guidance";
  }
  return null;
}

function fallbackOutput(
  language: Language,
  rejectionReason: string | null,
): InsightOutput {
  const reasons: Record<string, { id: string; en: string }> = {
    invalid_json: {
      id: "Respons model bukan JSON yang valid.",
      en: "The model response was not valid JSON.",
    },
    invalid_schema: {
      id: "Respons model tidak sesuai format jawaban yang diperlukan.",
      en: "The model response did not match the required answer format.",
    },
    empty_response: {
      id: "Model tidak mengembalikan respons.",
      en: "The model returned no response.",
    },
    truncated_response: {
      id: "Respons model terputus karena batas token.",
      en: "The model response was truncated at the token limit.",
    },
    provider_incomplete: {
      id: "Respons model dianggap tidak lengkap oleh penyedia AI.",
      en: "The AI provider marked the response as incomplete.",
    },
    restricted_term: {
      id: "Respons mengandung istilah medis atau klinis yang dibatasi.",
      en: "The response contained restricted medical or clinical terms.",
    },
    dosage_or_amount: {
      id: "Respons mengandung dosis atau satuan obat yang tidak boleh diberikan.",
      en: "The response contained a medication dose or prohibited unit.",
    },
    unsupported_number: {
      id: "Respons mengandung angka yang tidak berasal dari catatan yang didukung.",
      en: "The response contained a number not supported by the journal data.",
    },
    restricted_food: {
      id: "Respons menyarankan makanan yang dibatasi untuk usia anak.",
      en: "The response suggested food restricted for the child's age.",
    },
    avoided_food: {
      id: "Respons menyebutkan makanan yang sudah ditandai untuk dihindari.",
      en: "The response mentioned a food marked as avoid.",
    },
    allergen_guidance: {
      id: "Respons tidak mencantumkan cara perkenalan alergen yang cukup aman.",
      en: "The response lacked adequate allergen introduction guidance.",
    },
  };
  const detail =
    language === "id"
      ? (reasons[rejectionReason ?? ""]?.id ??
        "Respons tidak dapat diverifikasi terhadap pemeriksaan aman dan data yang didukung.")
      : (reasons[rejectionReason ?? ""]?.en ??
        "The response could not be verified against safety and supported-data checks.");
  return {
    headline:
      language === "id"
        ? "Insight belum dapat diverifikasi"
        : "This insight could not be verified",
    highlights: [],
    suggestions: [
      {
        title: language === "id" ? "Coba lagi nanti" : "Try again later",
        detail,
      },
    ],
    askYourDoctor: [],
    missingData: [],
  };
}

function parseInsightOutput(value: string) {
  if (!value.trim()) return { reason: "empty_response" } as const;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { reason: "invalid_json" } as const;
  }
  const result = InsightOutputSchema.safeParse(parsed);
  return result.success
    ? ({ output: result.data } as const)
    : ({ reason: "invalid_schema" } as const);
}

function retryable(error: unknown) {
  if (error instanceof Error && error.name === "TimeoutError") return true;
  if (typeof error !== "object" || error === null || !("status" in error))
    return false;
  return typeof error.status === "number" && error.status >= 500;
}

async function callOpenRouter(apiKey: string, model: string, prompt: string) {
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
    choices?: Array<{
      message?: { content?: string };
      finish_reason?: string;
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };
  return {
    text: result.choices?.[0]?.message?.content ?? "",
    finishReason: result.choices?.[0]?.finish_reason,
    usage: result.usage
      ? {
          prompt: result.usage.prompt_tokens ?? 0,
          completion: result.usage.completion_tokens ?? 0,
          total: result.usage.total_tokens ?? 0,
        }
      : null,
  };
}

function populationComparison(
  sex: "male" | "female",
  ageDays: number,
  latestWeightG: number | null,
  latestLengthMm: number | null,
) {
  const ageYears = ageDays / 365.25;
  const referenceRows = indonesianSyntheticReference[sex];
  const nearest = referenceRows.reduce((best, row) =>
    Math.abs(row.ageYears - ageYears) < Math.abs(best.ageYears - ageYears)
      ? row
      : best,
  );
  const compare = (observed: number, p3: number, p50: number, p97: number) =>
    observed < p3 ? "below_p3" : observed > p97 ? "above_p97" : "within_p3_p97";
  return {
    source:
      "Pulungan et al. (2018), Indonesian National Synthetic Growth Charts",
    status: "observational_not_clinical",
    sex,
    ageYears: Math.round(ageYears * 100) / 100,
    nearestReferenceAgeYears: nearest.ageYears,
    weight:
      latestWeightG === null
        ? null
        : {
            observedKg: latestWeightG / 1000,
            p3Kg: nearest.weightP3,
            p50Kg: nearest.weightP50,
            p97Kg: nearest.weightP97,
            status: compare(
              latestWeightG / 1000,
              nearest.weightP3,
              nearest.weightP50,
              nearest.weightP97,
            ),
          },
    height:
      latestLengthMm === null
        ? null
        : {
            observedCm: latestLengthMm / 10,
            p3Cm: nearest.heightP3,
            p50Cm: nearest.heightP50,
            p97Cm: nearest.heightP97,
            status: compare(
              latestLengthMm / 10,
              nearest.heightP3,
              nearest.heightP50,
              nearest.heightP97,
            ),
          },
  };
}

async function reserveQuota(
  db: Db,
  familyId: string,
  date: string,
  onDemandLimit: number,
  globalLimit: number,
) {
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

export function createInsightsRouter(
  db: Db,
  options: {
    apiKey?: string;
    model?: string;
    onDemandLimit?: number;
    globalLimit?: number;
    generate?: (prompt: string) => Promise<ProviderResponse>;
    now?: () => Date;
  } = {},
) {
  const router = Router();
  const now = options.now ?? (() => new Date());
  const model = options.model ?? "openai/gpt-6-luna";
  const onDemandLimit = options.onDemandLimit ?? DAILY_ON_DEMAND_LIMIT;
  const globalLimit = options.globalLimit ?? DAILY_GLOBAL_LIMIT;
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
        childId: child.id,
        dateOfBirth: child.dateOfBirth,
        sex: child.sex,
        feedingMode: child.feedingMode,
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
      const data = await loadData(context, userId, now());
      const insights = await db
        .select({
          id: aiInsight.id,
          kind: aiInsight.kind,
          content: aiInsight.content,
          createdAt: aiInsight.createdAt,
          feedback: aiInsight.feedback,
          promptTokens: aiInsight.promptTokens,
          completionTokens: aiInsight.completionTokens,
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
        .limit(10);
      response.json({
        consentEnabled: context.aiConsent,
        week: data.week,
        populationComparison: data.populationComparison,
        insights: insights.map((insight) => ({
          ...insight,
          content: JSON.parse(insight.content),
          tokenUsage:
            insight.promptTokens === null &&
            insight.completionTokens === null &&
            insight.totalTokens === null
              ? null
              : {
                  prompt: insight.promptTokens ?? 0,
                  completion: insight.completionTokens ?? 0,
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
          recent.feeding.bottleSessions === 0 &&
          recent.feeding.breastfeedingSessions === 0 &&
          recent.feeding.pumpingSessions === 0
        )
          missingData.push("No feeding records.");
        if (recent.sleep.sessions === 0) missingData.push("No sleep records.");
        if (recent.mpasiMeals === 0) missingData.push("No MPASI records.");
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
        },
        language,
        kind,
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
        response.json({
          id: cached.id,
          kind: cached.kind,
          content: JSON.parse(cached.content),
          createdAt: cached.createdAt,
          feedback: cached.feedback,
          tokenUsage: {
            prompt: cached.promptTokens ?? 0,
            completion: cached.completionTokens ?? 0,
            total: cached.totalTokens ?? 0,
          },
          cached: true,
          populationComparison: data.populationComparison,
        });
        return;
      }

      const usageDate = dateParts(currentTime, context.timezone);

      const prompt = `${taskInstructions[kind]}\n\nLanguage: ${language}\nStructured input:\n${inputJson}`;
      let providerResponse: ProviderResponse | undefined;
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
        if (
          !(await reserveQuota(
            db,
            context.familyId,
            usageDate,
            onDemandLimit,
            globalLimit,
          ))
        ) {
          return void sendError(
            response,
            429,
            "AI_QUOTA_EXCEEDED",
            "The family AI limit has been reached for today. Please try again tomorrow.",
          );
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
        response.json({
          kind,
          content: fallbackOutput(language, baseRejectionReason),
          createdAt: currentTime.toISOString(),
          cached: false,
          fallback: true,
          tokenUsage: providerResponse.usage ?? null,
          rejectionReason: baseRejectionReason,
          ...(unsupportedNumber ? { rejectionDetail: unsupportedNumber } : {}),
          populationComparison: data.populationComparison,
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
      const saved = await db.transaction(async (transaction) => {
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
            model,
            promptVersion: PROMPT_VERSION,
            inputHash,
            promptTokens: providerResponse.usage?.prompt ?? null,
            completionTokens: providerResponse.usage?.completion ?? null,
            totalTokens: providerResponse.usage?.total ?? null,
            createdBy: userId,
            createdAt,
            rev,
          })
          .returning({
            id: aiInsight.id,
            kind: aiInsight.kind,
            content: aiInsight.content,
            createdAt: aiInsight.createdAt,
          });
        return result;
      });
      if (!saved) throw new Error("AI insight insert did not return a row.");
      response.json({
        id: saved.id,
        kind: saved.kind,
        content: JSON.parse(saved.content),
        createdAt: saved.createdAt,
        tokenUsage: providerResponse.usage ?? null,
        cached: false,
        populationComparison: data.populationComparison,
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
