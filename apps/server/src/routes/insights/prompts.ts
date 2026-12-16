import type { InsightKind } from "./types.js";

export const commonAllergenSynonyms = [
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

export const systemInstruction = `You are FamilyCradle's friendly baby-journal assistant for parents and caregivers in Indonesia.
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

export const taskInstructions: Record<InsightKind, string> = {
  pattern:
    "Describe up to four notable patterns in the last 14 days from the provided feeding, sleep, and recorded growth metrics. Each highlight must be directly supported by an input metric. Do not make a medical interpretation. When missingData is non-empty, describe the available categories and repeat the missing categories clearly in missingData.",
  milk_suggestion:
    "Analyze the child's milk and feeding patterns from the provided 14-day data: daily bottle volume and breastfeeding frequency versus feedingMode/milkTarget, average and median feeding intervals, ASI (direct nursing & ASIP bottle) versus formula/mixed balance, pumping output versus ASIP bottle usage (stash balance), and leftover milk waste trends. Be warm, encouraging, and non-judgmental for any feeding mode (exclusive ASI, mixed, or formula). Never recommend specific formula brands, supplements, or medical doses. Use only numbers present in the input. Offer up to four practical, gentle suggestions and up to three helpful questions to ask a pediatrician or lactation consultant if relevant.",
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

export function populationComparison(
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
  const compare = (observed: number, p3: number, _p50: number, p97: number) =>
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
