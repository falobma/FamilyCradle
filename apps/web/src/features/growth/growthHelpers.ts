import type { TFunction } from "i18next";
import { parseLocalizedDecimal } from "@familycradle/shared";
import type { GrowthTarget } from "../../lib/growth-trends";

export type Child = {
  id: string;
  name: string;
  dateOfBirth: string;
  sex: "male" | "female";
};

export type GrowthData = {
  birthPoint: {
    weightG: number;
    lengthMm: number | null;
    headCircMm: number | null;
  };
  items: Array<{
    id: string;
    version: number;
    measuredAt: string;
    createdAt: string;
    weightG: number | null;
    lengthMm: number | null;
    headCircMm: number | null;
    place: "home" | "posyandu" | "clinic_doctor" | "hospital" | "other" | null;
    note: string | null;
    hasPhoto: boolean;
    createdByName: string;
    updatedByName: string;
    previousWeightDeltaG: number | null;
    daysSincePrevious: number | null;
    averageWeightDeltaGPerDay: number | null;
  }>;
  targets: GrowthTarget[];
};

export function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function daysAgoDate(days: number) {
  const date = new Date(Date.now() - days * 86_400_000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function numericValue(value: FormDataEntryValue | null, label: string) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const parsed = parseLocalizedDecimal(raw);
  if (parsed === null || parsed <= 0) throw new Error(`${label}: ${raw}`);
  return parsed;
}

export function measurementFields(form: FormData, t: TFunction) {
  const weightKg = numericValue(form.get("weightKg"), t("weightKg"));
  const lengthCm = numericValue(form.get("lengthCm"), t("lengthCm"));
  const headCm = numericValue(form.get("headCm"), t("headCircumference"));
  if (weightKg === null && lengthCm === null && headCm === null) {
    throw new Error(t("growthNeedsMeasurement"));
  }
  return {
    measuredAt: form.get("measuredAt"),
    weightG: weightKg === null ? null : Math.round(weightKg * 1000),
    lengthMm: lengthCm === null ? null : Math.round(lengthCm * 10),
    headCircMm: headCm === null ? null : Math.round(headCm * 10),
    place: form.get("place") || null,
    note: String(form.get("note") ?? "").trim() || null,
  };
}
