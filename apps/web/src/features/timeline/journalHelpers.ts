export type Child = {
  id: string;
  name: string;
  dateOfBirth: string;
  sex: "male" | "female";
  avatar?: string;
  color?: string;
  hasPhoto?: boolean;
  photoUpdatedAt?: string | null;
};

export type Entry = {
  id: string;
  type: string;
  childId: string | null;
  startedAt: string;
  endedAt: string | null;
  status: string;
  amountMl: number | null;
  details: Record<string, unknown>;
  note: string | null;
  createdBy: string;
  createdByDisplayName?: string;
  updatedBy: string;
  updatedByDisplayName?: string;
  version: number;
  durationSec: number | null;
};

export type HistoryItem = {
  action: string;
  changes: Record<string, unknown>;
  at: string;
  actorDisplayName: string;
};

export type SyncResponse = {
  items: Array<{ table: string; row: { id: string; rev: number } }>;
  rev: number;
  hasMore: boolean;
};

export const types = [
  "bottle",
  "breastfeed",
  "diaper",
  "sleep",
  "mpasi",
  "pumping",
  "medicine",
  "symptom",
] as const;

export const actionIcons: Record<string, string> = {
  bottle: "🍼",
  breastfeed: "🤱",
  diaper: "🧷",
  sleep: "🌙",
  mpasi: "🥣",
  pumping: "🫙",
  medicine: "💊",
  symptom: "🌡️",
};

export const sleepLocations = [
  ["crib", "sleepLocationCrib"],
  ["cosleep", "sleepLocationCosleep"],
  ["contact", "sleepLocationContact"],
  ["stroller", "sleepLocationStroller"],
  ["car", "sleepLocationCar"],
  ["swing", "sleepLocationSwing"],
  ["other", "sleepOptionOther"],
] as const;

export const sleepMethods = [
  ["self", "sleepMethodSelf"],
  ["nursing", "sleepMethodNursing"],
  ["bottle", "sleepMethodBottle"],
  ["rocking", "sleepMethodRocking"],
  ["pacifier", "sleepMethodPacifier"],
  ["other", "sleepOptionOther"],
] as const;

export const sleepQualities = [
  ["nyenyak", "sleepQualitySound"],
  ["gelisah", "sleepQualityRestless"],
  ["sering_bangun", "sleepQualityFrequentWaking"],
] as const;

export function uuidV7() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let time = Date.now();
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = time & 0xff;
    time = Math.floor(time / 256);
  }
  bytes[6] = 0x70 | (bytes[6]! & 0x0f);
  bytes[8] = 0x80 | (bytes[8]! & 0x3f);
  const hex = [...bytes]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function localDate(value = new Date()) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

export function familyDateInTz(timeZone: string, value = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(value);
    const values = Object.fromEntries(
      parts.map(({ type, value: partValue }) => [type, partValue]),
    );
    return `${values.year}-${values.month}-${values.day}`;
  } catch {
    return localDate(value);
  }
}

export function localDateTimeInput(value = new Date()) {
  return new Date(value.valueOf() - value.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export function sleepDurationBetween(
  start: string,
  end: string,
): number | null {
  if (!start || !end) return null;
  const duration = new Date(end).valueOf() - new Date(start).valueOf();
  return Number.isFinite(duration) && duration > 0 ? duration : null;
}

export function breastfeedManualDuration(
  left: string,
  right: string,
): number | null {
  if (!left.trim() || !right.trim()) return null;
  const values = [Number(left), Number(right)];
  if (values.some((value) => !Number.isInteger(value) || value < 0))
    return null;
  const total = values[0]! + values[1]!;
  return total >= 1 && total <= 120 ? total : null;
}

export function incrementBreastfeedMinutes(
  value: string,
  increment: number,
): string | null {
  const minutes = value.trim() === "" ? 0 : Number(value);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes + increment > 120)
    return null;
  return String(minutes + increment);
}

export function breastfeedEditedStart(original: string, time: string): string {
  return time === localDateTimeInput(new Date(original))
    ? original
    : new Date(time).toISOString();
}

export function incrementPumpingAmount(
  value: string,
  increment: number,
  maximum: number,
): string | null {
  const amount = value.trim() === "" ? 0 : Number(value);
  if (!Number.isInteger(amount) || amount < 0 || amount + increment > maximum)
    return null;
  return String(amount + increment);
}

export function formatElapsed(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((part) => String(part).padStart(2, "0")).join(":");
}

export class JournalApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  onServerDate?: (
    dateHeader: string | null,
    requestStartedAt: number,
    responseReceivedAt: number,
  ) => void,
): Promise<T> {
  const options: RequestInit = { method, credentials: "same-origin" };
  if (body !== undefined) {
    options.headers = { "content-type": "application/json" };
    options.body = JSON.stringify(body);
  }
  const requestStartedAt = Date.now();
  const response = await fetch(path, options);
  onServerDate?.(response.headers.get("Date"), requestStartedAt, Date.now());
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload &&
      typeof payload.error === "object" &&
      payload.error !== null &&
      "message" in payload.error &&
      typeof payload.error.message === "string"
        ? payload.error.message
        : `Request failed (${response.status}).`;
    throw new JournalApiError(message, response.status);
  }
  return response.status === 204
    ? (undefined as T)
    : ((await response.json()) as T);
}
