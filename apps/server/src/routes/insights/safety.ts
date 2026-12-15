import { commonAllergenSynonyms } from "./prompts.js";
import { InsightOutputSchema } from "./types.js";
import type {
  InsightKind,
  InsightOutput,
  JsonRecord,
  Language,
} from "./types.js";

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

export function safeOutput(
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

export function fallbackOutput(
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

export function parseInsightOutput(value: string) {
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

export function retryable(error: unknown) {
  if (error instanceof Error && error.name === "TimeoutError") return true;
  if (typeof error !== "object" || error === null || !("status" in error))
    return false;
  return typeof error.status === "number" && error.status >= 500;
}
