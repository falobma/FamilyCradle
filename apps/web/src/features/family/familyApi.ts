import type { QuickLogAction, TrackableModule } from "@familycradle/shared";

export type User = { id: string; name: string; email: string };

export type FamilySummary = {
  id: string;
  name: string;
  role: "mom" | "dad" | "caregiver";
  suspended?: boolean;
  suspendedReason?: string | null;
};

export type Child = {
  id: string;
  name: string;
  sex: "male" | "female";
  dateOfBirth: string;
  birthWeightG: number;
  birthLengthMm: number | null;
  birthHeadCircMm: number | null;
  gestationalAgeWeeks?: number | null;
  gestationalAgeDays?: number | null;
  feedingMode: "breastmilk" | "formula" | "mixed";
  milkTargetMode: "auto" | "manual";
  milkTargetManualMl: number | null;
  allergiesNote?: string | null;
  avatar?: string;
  color?: string;
  hasPhoto?: boolean;
  photoUpdatedAt?: string | null;
  version: number;
};

export type FamilyAiAccess = {
  enabled: boolean;
  reason: "paused" | "expired" | "free_tier_disabled" | null;
  expiresAt: string | null;
};

export type FamilyDetails = FamilySummary & {
  myRole: "mom" | "dad" | "caregiver";
  aiConsent: boolean;
  aiAccess?: FamilyAiAccess;
  timezone: string;
  timezones: string[];
  pumpingSideMode: "combined" | "separate";
  quickBottleMl: number[];
  quickLogActions?: QuickLogAction[];
  enabledModules?: TrackableModule[];
  defaultChildId: string | null;
  version: number;
  members: Array<{
    id: string;
    userId: string;
    displayName: string;
    role: "mom" | "dad" | "caregiver";
    isMe: boolean;
  }>;
  children: Child[];
  deletedChildren: Child[];
};

export type FamilyInvite = {
  id: string;
  targetRole: "parent" | "caregiver";
  createdBy: string | null;
  expiresAt: string;
};

export type PortalPhase =
  | "loading"
  | "signed-out"
  | "consent"
  | "families"
  | "new-family"
  | "family";

export type ReminderSetting = {
  childId: string;
  childName: string;
  kind: "feed_interval" | "pump_interval" | "medicine" | "vaccine" | "timer";
  enabled: boolean;
  intervalHours: number | null;
  quietStart: string | null;
  quietEnd: string | null;
  ignoreQuietHours: boolean;
  hideDetails: boolean;
};

export type CareScheduleItem = {
  id: string | null;
  childId: string | null;
  childName: string | null;
  kind: "feeding" | "pumping";
  enabled: boolean;
  dailyCount: number;
  intervalMinutes: number;
  startTime: string;
  carryOverOvernight: boolean;
  version: number;
};

export type CareScheduleCheckItem = {
  id: string;
  familyId: string;
  childId: string | null;
  kind: "feeding" | "pumping";
  checkedAt: string;
  note: string | null;
  createdBy: string;
  createdByDisplayName?: string;
  version: number;
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<T> {
  const options: RequestInit = { method, credentials: "same-origin" };
  if (body) {
    options.headers = { "content-type": "application/json" };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload &&
      typeof payload.error === "object" &&
      payload.error !== null &&
      "message" in payload.error &&
      typeof payload.error.message === "string"
        ? payload.error.message
        : typeof payload === "object" &&
            payload !== null &&
            "message" in payload &&
            typeof payload.message === "string"
          ? payload.message
          : `Request failed (${response.status}).`;
    const code =
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload &&
      typeof payload.error === "object" &&
      payload.error !== null &&
      "code" in payload.error &&
      typeof payload.error.code === "string"
        ? payload.error.code
        : typeof payload === "object" &&
            payload !== null &&
            "code" in payload &&
            typeof payload.code === "string"
          ? payload.code
          : undefined;
    if (
      response.status === 403 &&
      code === "ACCOUNT_DISABLED" &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new Event("familycradle:account-disabled"));
    }
    throw new ApiRequestError(message, response.status, code);
  }
  return payload as T;
}

export function isParentRole(role: FamilySummary["role"]) {
  return role === "mom" || role === "dad";
}

export function buildOptionalChildFields(
  form: FormData,
  includeNulls: boolean,
): Record<string, unknown> {
  const birthLengthRaw = String(form.get("birthLengthCm") ?? "").trim();
  const birthHeadRaw = String(form.get("birthHeadCircCm") ?? "").trim();
  const weeksRaw = String(form.get("gestationalAgeWeeks") ?? "").trim();
  const daysRaw = String(form.get("gestationalAgeDays") ?? "").trim();
  const feedingMode = String(form.get("feedingMode") ?? "mixed");
  const allergiesRaw = String(form.get("allergiesNote") ?? "").trim();
  const avatarRaw = String(form.get("avatar") ?? "").trim();

  const birthLengthMm = birthLengthRaw
    ? Math.round(Number(birthLengthRaw) * 10)
    : null;
  const birthHeadCircMm = birthHeadRaw
    ? Math.round(Number(birthHeadRaw) * 10)
    : null;
  const gestationalAgeWeeks = weeksRaw ? Number(weeksRaw) : null;
  const gestationalAgeDays =
    weeksRaw && daysRaw !== "" ? Number(daysRaw) : null;
  const allergiesNote = allergiesRaw || null;

  const payload: Record<string, unknown> = { feedingMode };
  if (avatarRaw) {
    payload.avatar = avatarRaw;
  }
  if (includeNulls || birthLengthMm !== null) {
    payload.birthLengthMm = birthLengthMm;
  }
  if (includeNulls || birthHeadCircMm !== null) {
    payload.birthHeadCircMm = birthHeadCircMm;
  }
  if (includeNulls || gestationalAgeWeeks !== null) {
    payload.gestationalAgeWeeks = gestationalAgeWeeks;
  }
  if (includeNulls || gestationalAgeDays !== null) {
    payload.gestationalAgeDays = gestationalAgeDays;
  }
  if (includeNulls || allergiesNote !== null) {
    payload.allergiesNote = allergiesNote;
  }
  return payload;
}
