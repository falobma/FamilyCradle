import {
  CurhatCreateEntrySchema,
  CurhatSummarizeSchema,
  isLogTypeEnabled,
  MAX_CURHAT_AUDIO_BYTES,
  parseEnabledModules,
  UuidSchema,
} from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { and, asc, desc, eq, gte, isNull, lte } from "drizzle-orm";
import { Router } from "express";
import {
  child,
  curhatAudio,
  curhatDailySummary,
  curhatEntry,
  family,
  familyMember,
  logEntry,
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
import { reserveQuota } from "./insights/provider.js";
import { DAILY_GLOBAL_LIMIT, DAILY_ON_DEMAND_LIMIT } from "./insights/types.js";

type CurhatReplyProvider = (args: {
  system: string;
  userPrompt: string;
  audioBase64?: string;
  audioFormat?: string;
  jsonSchema?: Record<string, unknown>;
}) => Promise<string>;

async function callOpenRouterCurhat(
  apiKey: string,
  model: string,
  args: Parameters<CurhatReplyProvider>[0],
): Promise<string> {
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
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content?.trim() ?? "";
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

function nextDateString(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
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
        dateOfBirth: child.dateOfBirth,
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
    let breastfeeds = 0;
    let sleepMin = 0;
    let wetCount = 0;
    let pupCount = 0;
    let rashCount = 0;
    const poopColors: Record<string, number> = {};
    const poopTextures: Record<string, number> = {};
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
        const leftover =
          typeof details.leftoverMl === "number" ? details.leftoverMl : 0;
        bottleMl += Math.max(0, (row.amountMl ?? 0) - leftover);
      } else if (row.type === "breastfeed") {
        breastfeeds += 1;
      } else if (row.type === "sleep") {
        sleepMin += Math.round((row.durationSec ?? 0) / 60);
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
      }
    }
    return {
      bottleMl,
      breastfeeds,
      sleepMin,
      wetCount,
      pupCount,
      poopColors,
      poopTextures,
      rashCount,
    };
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
      const queryDate =
        typeof request.query.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(request.query.date)
          ? request.query.date
          : dateParts(now(), ctx.timezone);

      const [rows, summaryRow, recentDatesRows] = await Promise.all([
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
            ),
          )
          .orderBy(desc(curhatDailySummary.summaryDate))
          .limit(14),
      ]);

      response.json({
        date: queryDate,
        aiEnabled: Boolean(invokeAi && ctx.aiConsent),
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
        try {
          if (
            await reserveQuota(
              db,
              ctx.familyId,
              quotaDate,
              onDemandLimit,
              globalLimit,
            )
          ) {
            const transcript = await invokeAi({
              system:
                "Transcribe this parent's voice note faithfully in its spoken language (Bahasa Indonesia or English). Return only the plain transcript text without quotes or commentary.",
              userPrompt: "Please transcribe this voice note accurately.",
              audioBase64: body.audioBase64,
              audioFormat: audioFormatFromMime(
                normalizedAudioMime ?? undefined,
              ),
            });
            if (transcript) contentText = transcript;
          }
        } catch {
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

      // Generate supportive companion reply when AI is enabled & consented
      let assistantEntry: {
        id: string;
        entryDate: string;
        role: "assistant";
        inputMode: "text";
        content: string;
        hasAudio: false;
        durationSec: null;
        createdAt: string;
      } | null = null;

      if (invokeAi && ctx.aiConsent) {
        try {
          if (
            await reserveQuota(
              db,
              ctx.familyId,
              quotaDate,
              onDemandLimit,
              globalLimit,
            )
          ) {
            const [priorEntries, dayStats] = await Promise.all([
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
                parseEnabledModules(ctx.enabledModules),
              ),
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
            ]
              .filter(Boolean)
              .join("; ");
            const replyText = await invokeAi({
              system: `You are FamilyCradle's warm, empathetic parenting companion listening to a parent share ("curhat") about their baby's day. ${langInstruction} Keep replies concise (2-4 short sentences), validate their feelings, celebrate small wins, and never diagnose medical conditions or judge feeding/parenting choices.`,
              userPrompt: `Baby name: ${ctx.childName}\nToday's logged routine snapshot (${entryDate}): ${dayStats.breastfeeds} nursing, ${dayStats.bottleMl}ml bottle, ${dayStats.sleepMin} min sleep, ${dayStats.wetCount} wet, ${dayStats.pupCount} poop${poopDetails ? ` (${poopDetails})` : ""}.\n\nConversation today:\n${convo}\n\nWrite a warm, supportive response to the latest message.`,
            });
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
                  createdAt: replyTime,
                  rev,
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
              };
            }
          }
        } catch {
          // User's curhat is already safely saved; skip AI reply silently on transient provider error
        }
      }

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

      const quotaDate = dateParts(now(), ctx.timezone);
      if (invokeAi && ctx.aiConsent) {
        try {
          if (
            await reserveQuota(
              db,
              ctx.familyId,
              quotaDate,
              onDemandLimit,
              globalLimit,
            )
          ) {
            const langNote =
              language === "en"
                ? "Write in warm English."
                : language === "mixed"
                  ? "Write in warm Bahasa Indonesia / English mix."
                  : "Tulis dalam Bahasa Indonesia yang hangat, personal, dan menyentuh seperti buku harian orang tua.";
            const raw = await invokeAi({
              system: `You create a warm keepsake end-of-day ("Tutup Hari") summary card for parents about their baby's day, combining their voice/text reflections with the day's routine numbers. ${langNote} Never diagnose medical conditions. Return strictly valid JSON.`,
              userPrompt: JSON.stringify({
                childName: ctx.childName,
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
            });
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
                usedModel = model;
              }
            }
          }
        } catch {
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
