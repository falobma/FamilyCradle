import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  estimateServerClockOffsetMs,
  timerLimitsMs,
} from "@familycradle/shared";
import { GrowthMeasurements } from "./GrowthMeasurements";

type Child = {
  id: string;
  name: string;
  dateOfBirth: string;
  sex: "male" | "female";
};
type Entry = {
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
type HistoryItem = {
  action: string;
  changes: Record<string, unknown>;
  at: string;
  actorDisplayName: string;
};
type SyncResponse = {
  items: Array<{ table: string; row: { id: string; rev: number } }>;
  rev: number;
  hasMore: boolean;
};
const types = [
  "bottle",
  "breastfeed",
  "diaper",
  "sleep",
  "mpasi",
  "pumping",
  "medicine",
] as const;
const actionIcons: Record<string, string> = {
  bottle: "🍼",
  breastfeed: "🤱",
  diaper: "🧷",
  sleep: "🌙",
  mpasi: "🥣",
  pumping: "🫙",
  medicine: "💊",
};
const sleepLocations = [
  ["crib", "sleepLocationCrib"],
  ["cosleep", "sleepLocationCosleep"],
  ["contact", "sleepLocationContact"],
  ["stroller", "sleepLocationStroller"],
  ["car", "sleepLocationCar"],
  ["swing", "sleepLocationSwing"],
  ["other", "sleepOptionOther"],
] as const;
const sleepMethods = [
  ["self", "sleepMethodSelf"],
  ["nursing", "sleepMethodNursing"],
  ["bottle", "sleepMethodBottle"],
  ["rocking", "sleepMethodRocking"],
  ["pacifier", "sleepMethodPacifier"],
  ["other", "sleepOptionOther"],
] as const;
const sleepQualities = [
  ["nyenyak", "sleepQualitySound"],
  ["gelisah", "sleepQualityRestless"],
  ["sering_bangun", "sleepQualityFrequentWaking"],
] as const;
function uuidV7() {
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
function localDate(value = new Date()) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
function localDateTimeInput(value = new Date()) {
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

function PumpingAmount({
  name,
  label,
  initialValue,
  maximum,
}: {
  name: string;
  label: string;
  initialValue: number;
  maximum: number;
}) {
  const [value, setValue] = useState(String(initialValue));
  return (
    <div>
      <label>
        {label}
        <input
          name={name}
          type="number"
          min="0"
          max={maximum}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <div className="journal-dbf-increments">
        {[5, 10].map((increment) => {
          const next = incrementPumpingAmount(value, increment, maximum);
          return (
            <button
              key={increment}
              type="button"
              className="journal-sleep-shortcut"
              disabled={next === null}
              aria-label={`${label} +${increment} ml`}
              onClick={() => {
                if (next !== null) setValue(next);
              }}
            >
              +{increment} ml
            </button>
          );
        })}
      </div>
    </div>
  );
}

class JournalApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function api<T>(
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

export function Journal({
  familyId,
  children,
  pumpingSideMode,
  quickBottleMl,
  defaultChildId,
  familyTimezone,
}: {
  familyId: string;
  children: Child[];
  pumpingSideMode: "combined" | "separate";
  quickBottleMl: number[];
  defaultChildId: string | null;
  familyTimezone: string;
  members: Array<{
    userId: string;
    displayName: string;
    role: "mom" | "dad" | "caregiver";
  }>;
}) {
  const { t } = useTranslation();
  const labels: Record<string, string> = {
    bottle: t("recordBottle"),
    breastfeed: t("recordBreastfeed"),
    diaper: t("recordDiaper"),
    sleep: t("sleep"),
    mpasi: t("recordMpasi"),
    pumping: t("pumping"),
    medicine: t("recordMedicine"),
  };
  const defaultChild =
    children.find((child) => child.id === defaultChildId) ?? children[0];
  const [activeTab, setActiveTab] = useState<"record" | "history" | "insights">(
    "record",
  );
  const [insightsChildId, setInsightsChildId] = useState(
    defaultChild?.id ?? "",
  );
  const [historyView, setHistoryView] = useState<"timeline" | "measurements">(
    "timeline",
  );
  const [historyChildId, setHistoryChildId] = useState(defaultChild?.id ?? "");
  const [growthRevision, setGrowthRevision] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [deletedEntries, setDeletedEntries] = useState<Entry[]>([]);
  const [selectedChildren, setSelectedChildren] = useState<string[]>(() => {
    return defaultChild ? [defaultChild.id] : [];
  });
  useEffect(() => {
    if (!defaultChild) return;
    setInsightsChildId(defaultChild.id);
    setHistoryChildId(defaultChild.id);
  }, [defaultChildId, children]);
  const [kind, setKind] = useState<(typeof types)[number] | null>(null);
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [breastfeedMode, setBreastfeedMode] = useState<"manual" | "timer">(
    "manual",
  );
  const [leftMinutes, setLeftMinutes] = useState("0");
  const [rightMinutes, setRightMinutes] = useState("0");
  const [lastSide, setLastSide] = useState("");
  const [breastfeedDurationError, setBreastfeedDurationError] = useState(false);
  const breastfeedDurationRef = useRef<HTMLInputElement>(null);
  const [pumpingMode, setPumpingMode] = useState<"combined" | "separate">(
    pumpingSideMode,
  );
  const [lastPumpingSideMode, setLastPumpingSideMode] =
    useState(pumpingSideMode);
  if (lastPumpingSideMode !== pumpingSideMode) {
    setLastPumpingSideMode(pumpingSideMode);
    setPumpingMode(pumpingSideMode);
  }
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [recentAction, setRecentAction] = useState<
    { kind: "deleted"; entry: Entry } | { kind: "quick"; ids: string[] } | null
  >(null);
  const [clock, setClock] = useState(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [history, setHistory] = useState<{
    id: string;
    items: HistoryItem[];
  } | null>(null);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [defaultTime, setDefaultTime] = useState(() => localDateTimeInput());
  const [noteOpen, setNoteOpen] = useState(false);
  const [timeValue, setTimeValue] = useState(defaultTime);
  const [sleepMode, setSleepMode] = useState<"running" | "completed">(
    "running",
  );
  const [sleepEndTime, setSleepEndTime] = useState("");
  const [sleepEndError, setSleepEndError] = useState(false);
  const [sleepDetailsOpen, setSleepDetailsOpen] = useState(false);
  const sleepEndRef = useRef<HTMLInputElement>(null);
  const [foodCatalog, setFoodCatalog] = useState<
    Array<{
      id: string;
      name: string;
      isCommonAllergen: boolean;
      reactionStatus: string;
      firstIntroducedAt: string | null;
    }>
  >([]);
  const [selectedFoodIds, setSelectedFoodIds] = useState<string[]>([]);
  const [diaperColor, setDiaperColor] = useState("");
  const [selectedDate, setSelectedDate] = useState(() => localDate());
  const [selectedTypes, setSelectedTypes] = useState<string[]>([...types]);
  const [newestFirst, setNewestFirst] = useState(true);
  const syncRevision = useRef(0);
  const detailDialogRef = useRef<HTMLDialogElement>(null);
  const formDialogRef = useRef<HTMLDialogElement>(null);
  const childSelectorRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const selector = childSelectorRef.current;
      if (
        selector?.open &&
        event.target instanceof Node &&
        !selector.contains(event.target)
      )
        selector.open = false;
    }
    function escape(event: KeyboardEvent) {
      const selector = childSelectorRef.current;
      if (event.key === "Escape" && selector?.open) {
        selector.open = false;
        selector.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  const observeServerDate = useCallback(
    (
      dateHeader: string | null,
      requestStartedAt: number,
      responseReceivedAt: number,
    ) => {
      const offset = estimateServerClockOffsetMs(
        dateHeader,
        requestStartedAt,
        responseReceivedAt,
      );
      if (offset !== null) setServerOffsetMs(offset);
    },
    [],
  );
  const serverNow = clock + serverOffsetMs;

  const refresh = useCallback(async () => {
    const expired = await api<{ stopped: number }>(
      `/api/families/${familyId}/timers/expire`,
      "POST",
      {},
      observeServerDate,
    );
    if (expired.stopped > 0) setMessage(t("timersAutoStopped"));
    const [response, deleted] = await Promise.all([
      api<{ items: Entry[] }>(
        `/api/families/${familyId}/logs`,
        "GET",
        undefined,
        observeServerDate,
      ),
      api<{ items: Entry[] }>(
        `/api/families/${familyId}/logs/deleted`,
        "GET",
        undefined,
        observeServerDate,
      ),
    ]);
    setEntries(response.items);
    setDeletedEntries(deleted.items);
  }, [familyId, observeServerDate, t]);
  const sync = useCallback(async () => {
    let hasMore = true;
    let changed = false;
    try {
      while (hasMore) {
        const previousRevision = syncRevision.current;
        const response = await api<SyncResponse>(
          `/api/families/${familyId}/sync?since=${previousRevision}`,
        );
        syncRevision.current = Math.max(previousRevision, response.rev);
        changed ||= response.items.length > 0;
        if (
          response.items.some(
            (item) =>
              item.table === "growth_measurement" ||
              item.table === "growth_target",
          )
        ) {
          setGrowthRevision((value) => value + 1);
        }
        if (response.hasMore && response.rev <= previousRevision) {
          throw new Error("Family sync pagination did not advance.");
        }
        hasMore = response.hasMore;
      }
    } finally {
      if (changed) await refresh();
    }
  }, [familyId, refresh]);
  useEffect(() => {
    syncRevision.current = 0;
    const poll = () => {
      if (!document.hidden)
        void sync().catch(() => setMessage(t("requestError")));
    };
    const refreshVisible = () => {
      if (!document.hidden)
        void refresh().catch(() => setMessage(t("requestError")));
    };
    const initial = window.setTimeout(() => {
      poll();
      refreshVisible();
    }, 0);
    const timer = window.setInterval(poll, 5000);
    window.addEventListener("focus", poll);
    window.addEventListener("focus", refreshVisible);
    window.addEventListener("online", poll);
    window.addEventListener("online", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
      window.removeEventListener("focus", refreshVisible);
      window.removeEventListener("online", poll);
      window.removeEventListener("online", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [sync, refresh, t]);
  useEffect(() => {
    const deadlines = entries.flatMap((entry) => {
      if (
        (entry.status !== "running" && entry.status !== "paused") ||
        !(entry.type in timerLimitsMs)
      )
        return [];
      const limit = timerLimitsMs[entry.type as keyof typeof timerLimitsMs];
      return [Date.parse(entry.startedAt) + limit];
    });
    if (!deadlines.length) return;
    const delay = Math.max(
      1000,
      Math.min(...deadlines) - (Date.now() + serverOffsetMs),
    );
    const timer = window.setTimeout(() => {
      if (!document.hidden)
        void refresh().catch(() => setMessage(t("requestError")));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [entries, refresh, serverOffsetMs, t]);
  useEffect(() => {
    if (
      !entries.some((entry) => entry.status === "running") &&
      !(kind === "breastfeed" && (breastfeedMode === "manual" || editingEntry))
    )
      return;
    const initial = window.setTimeout(() => setClock(Date.now()), 0);
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [entries, kind, breastfeedMode, editingEntry]);

  function openSheet(type: (typeof types)[number], entry: Entry | null) {
    setActiveTab("record");
    setEditingEntry(entry);
    setKind(type);
    setNoteOpen(Boolean(entry?.note));
    setSelectedFoodIds(
      type === "mpasi" && entry
        ? ((entry.details.foodIds as string[] | undefined) ?? [])
        : [],
    );
    setDiaperColor(String(entry?.details.color ?? ""));
    const nextTime = entry
      ? localDateTimeInput(new Date(entry.startedAt))
      : localDateTimeInput();
    setDefaultTime(nextTime);
    setTimeValue(nextTime);
    if (type === "sleep") {
      setSleepMode(entry?.endedAt ? "completed" : "running");
      setSleepEndTime(
        entry?.endedAt ? localDateTimeInput(new Date(entry.endedAt)) : "",
      );
      setSleepEndError(false);
      setSleepDetailsOpen(
        Boolean(
          entry?.note ||
          entry?.details.location ||
          entry?.details.fallAsleepMethod ||
          entry?.details.quality,
        ),
      );
    }
    if (type === "breastfeed") {
      setBreastfeedMode(
        entry &&
          entry.details.leftSec === undefined &&
          entry.details.rightSec === undefined
          ? "timer"
          : "manual",
      );
      setLeftMinutes(String(Number(entry?.details.leftSec ?? 0) / 60));
      setRightMinutes(String(Number(entry?.details.rightSec ?? 0) / 60));
      setBreastfeedDurationError(false);
      setLastSide(
        entry?.details.lastSide === "left" ||
          entry?.details.lastSide === "right"
          ? entry.details.lastSide
          : "",
      );
    }
    if (type === "pumping")
      setPumpingMode(
        (entry?.details.sideMode as "combined" | "separate") ?? pumpingSideMode,
      );
    if (type === "mpasi") {
      const childId = entry?.childId ?? selectedChildren[0] ?? children[0]?.id;
      if (childId)
        void api<{ items: typeof foodCatalog }>(
          `/api/children/${childId}/foods`,
        )
          .then((result) => setFoodCatalog(result.items))
          .catch(() => setFoodCatalog([]));
    }
  }

  function needsDiaperColorWarning() {
    if (diaperColor === "merah" || diaperColor === "pucat_putih") return true;
    if (diaperColor !== "hitam") return false;
    const date = timeValue.slice(0, 10);
    const childIds = editingEntry?.childId
      ? [editingEntry.childId]
      : selectedChildren;
    return children.some((child) => {
      if (!childIds.includes(child.id)) return false;
      const ageDays =
        (Date.parse(`${date}T00:00:00Z`) -
          Date.parse(`${child.dateOfBirth}T00:00:00Z`)) /
        86_400_000;
      return ageDays >= 4;
    });
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!kind) return;
    if (kind !== "pumping" && selectedChildren.length === 0) {
      setMessage(t("selectChild"));
      return;
    }
    const form = new FormData(event.currentTarget);
    const time = String(form.get("time") ?? "");
    const parsedStartedAt = new Date(time);
    if (!time || Number.isNaN(parsedStartedAt.valueOf())) {
      setMessage(t("requestError"));
      return;
    }
    const startedAt =
      kind === "breastfeed" &&
      editingEntry &&
      Array.isArray(editingEntry.details.segments)
        ? breastfeedEditedStart(editingEntry.startedAt, time)
        : parsedStartedAt.toISOString();
    const data = (name: string) => String(form.get(name) ?? "");
    if (kind === "sleep" && sleepMode === "completed") {
      if (sleepDurationBetween(time, sleepEndTime) === null) {
        setSleepEndError(true);
        sleepEndRef.current?.focus();
        return;
      }
    }
    let details: Record<string, unknown> = {};
    let amountMl: number | undefined;
    let endedAt: string | undefined;
    if (kind === "bottle") {
      amountMl = Number(data("amountMl"));
      details = {
        milkType: data("milkType"),
        ...(data("brand") ? { formulaBrand: data("brand") } : {}),
        ...(data("leftoverMl")
          ? { leftoverMl: Number(data("leftoverMl")) }
          : {}),
      };
    }
    if (
      kind === "breastfeed" &&
      !Array.isArray(editingEntry?.details.segments)
    ) {
      const leftSec = Number(data("leftMinutes") || 0) * 60;
      const rightSec = Number(data("rightMinutes") || 0) * 60;
      const manual = breastfeedMode === "manual";
      if (
        manual &&
        breastfeedManualDuration(leftMinutes, rightMinutes) === null
      ) {
        setBreastfeedDurationError(true);
        breastfeedDurationRef.current?.focus();
        return;
      }
      if (manual)
        endedAt = new Date(
          new Date(startedAt).valueOf() + (leftSec + rightSec) * 1000,
        ).toISOString();
      details = {
        lastSide:
          manual && (leftSec === 0 || rightSec === 0)
            ? leftSec > 0
              ? "left"
              : "right"
            : data("lastSide"),
        ...(manual ? { leftSec, rightSec } : {}),
      };
    }
    if (kind === "diaper")
      details = {
        kind: data("diaperKind"),
        ...(data("pupAmount") ? { pupAmount: data("pupAmount") } : {}),
        ...(data("consistency") ? { consistency: data("consistency") } : {}),
        ...(data("color") ? { color: data("color") } : {}),
        ...(data("rash") ? { rash: true } : {}),
      };
    if (kind === "sleep") {
      details = {
        category: data("category"),
        ...(data("location") ? { location: data("location") } : {}),
        ...(data("fallAsleepMethod")
          ? { fallAsleepMethod: data("fallAsleepMethod") }
          : {}),
        ...(data("quality") ? { quality: data("quality") } : {}),
      };
      if (data("endTime")) endedAt = new Date(data("endTime")).toISOString();
    }
    if (kind === "mpasi")
      details = {
        mealType: data("mealType"),
        texture: data("texture"),
        foodIds: [],
        newFoodIds: [],
        ...(data("portionEaten") ? { portionEaten: data("portionEaten") } : {}),
        ...(data("spoons") ? { spoons: Number(data("spoons")) } : {}),
        ...(data("reaction") && data("reaction") !== "none"
          ? { reaction: { kind: data("reaction"), foodIds: [] } }
          : {}),
      };
    if (kind === "pumping") {
      const sideMode = data("sideMode") || "combined";
      const leftMl = Number(data("leftMl") || 0);
      const rightMl = Number(data("rightMl") || 0);
      amountMl =
        sideMode === "separate"
          ? leftMl + rightMl
          : Number(data("amountMl") || 0);
      details = {
        sideMode,
        ...(sideMode === "separate" ? { leftMl, rightMl } : {}),
        ...(typeof editingEntry?.details.pumpedBy === "string"
          ? { pumpedBy: editingEntry.details.pumpedBy }
          : {}),
      };
      if (data("endTime")) endedAt = new Date(data("endTime")).toISOString();
    }
    if (kind === "medicine")
      details = {
        name: data("medicine"),
        dose: Number(data("dose")),
        unit: data("unit"),
        ...(data("route") ? { route: data("route") } : {}),
        ...(data("reason") ? { reason: data("reason") } : {}),
        ...(data("nextDoseInHours")
          ? { nextDoseInHours: Number(data("nextDoseInHours")) }
          : {}),
      };
    if (kind === "medicine" && !editingEntry) {
      const medicineName = String(details.name ?? "").trim().toLocaleLowerCase();
      const medicineChildIds = selectedChildren;
      const duplicate = entries.some((entry) => {
        if (
          entry.type !== "medicine" ||
          !medicineChildIds.includes(entry.childId ?? "") ||
          String(entry.details.name ?? "").trim().toLocaleLowerCase() !==
            medicineName
        ) {
          return false;
        }
        const ageMs = Date.now() - new Date(entry.startedAt).valueOf();
        return ageMs >= 0 && ageMs < 2 * 60 * 60 * 1000;
      });
      if (duplicate && !window.confirm(t("recentMedicineConfirm"))) return;
    }
    if (editingEntry && kind === "mpasi") {
      details = {
        ...details,
        foodIds: selectedFoodIds.length
          ? selectedFoodIds
          : editingEntry.details.foodIds,
        newFoodIds: editingEntry.details.newFoodIds ?? [],
        ...(details.reaction && typeof details.reaction === "object"
          ? {
              reaction: {
                ...(details.reaction as Record<string, unknown>),
                foodIds:
                  (
                    editingEntry.details.reaction as
                      { foodIds?: string[] } | undefined
                  )?.foodIds ?? editingEntry.details.foodIds,
              },
            }
          : {}),
      };
    }
    if (
      editingEntry &&
      kind === "breastfeed" &&
      Array.isArray(editingEntry.details.segments)
    )
      details = editingEntry.details;
    if (editingEntry && kind === "sleep" && editingEntry.details.pauses)
      details = { ...details, pauses: editingEntry.details.pauses };
    if (editingEntry?.details.autoStopped === true)
      details = { ...details, autoStopped: true };
    if (editingEntry && kind === "pumping" && editingEntry.details.pauses)
      details = { ...details, pauses: editingEntry.details.pauses };
    setBusy(true);
    setMessage("");
    try {
      if (editingEntry) {
        await api(`/api/logs/${editingEntry.id}`, "PATCH", {
          version: editingEntry.version,
          startedAt,
          ...(endedAt ? { endedAt } : {}),
          note: data("note") || null,
          details,
          ...(amountMl !== undefined ? { amountMl } : {}),
        });
        setKind(null);
        setEditingEntry(null);
        setMessage(t("recordSaved"));
        await refresh();
        return;
      }
      const targets = kind === "pumping" ? [null] : selectedChildren;
      const baseId = uuidV7();
      const batchId = targets.length > 1 ? baseId : undefined;
      const foodNames =
        kind === "mpasi"
          ? data("foods")
              .split(",")
              .map((name) => name.trim())
              .filter(Boolean)
          : [];
      const result = await api<{
        allergyWatch?: boolean;
        commonAllergenNames?: string[];
        diaperDoctorNote?: boolean;
      }>(`/api/families/${familyId}/logs`, "POST", {
        id: baseId,
        ...(kind === "pumping"
          ? {}
          : targets.length > 1
            ? { childId: targets[0], childIds: targets }
            : { childId: targets[0] }),
        type: kind,
        startedAt,
        ...(endedAt ? { endedAt } : {}),
        ...(amountMl !== undefined ? { amountMl } : {}),
        details:
          kind === "mpasi"
            ? { ...details, foodIds: selectedFoodIds, foodNames }
            : details,
        note: data("note") || null,
        ...(batchId ? { batchId } : {}),
      });
      const warnings = [
        ...(result.allergyWatch ? [t("allergyWatch")] : []),
        ...(result.diaperDoctorNote ? [t("diaperDoctorNote")] : []),
        ...[...new Set(result.commonAllergenNames ?? [])].map(
          (name) => `${name} · ${t("commonAllergen")}`,
        ),
      ];
      setMessage(warnings.length ? warnings.join(" · ") : t("recordSaved"));
      setKind(null);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  async function reportTimerError(error: unknown) {
    if (error instanceof JournalApiError && error.status === 409) {
      try {
        await refresh();
        setMessage(t("timerChanged"));
      } catch {
        setMessage(t("timerRefreshFailed"));
      }
    } else {
      setMessage(t("requestError"));
    }
  }
  async function stop(entry: Entry) {
    setBusy(true);
    try {
      await api(`/api/logs/${entry.id}/timer/stop`, "POST", {});
      await refresh();
      setMessage("");
    } catch (error) {
      await reportTimerError(error);
    } finally {
      setBusy(false);
    }
  }
  async function timerAction(
    entry: Entry,
    action: "pause" | "resume" | "switch",
  ) {
    setBusy(true);
    try {
      await api(`/api/logs/${entry.id}/timer/action`, "POST", { action });
      await refresh();
      setMessage("");
    } catch (error) {
      await reportTimerError(error);
    } finally {
      setBusy(false);
    }
  }
  async function updateFoodReaction(foodId: string, reactionStatus: string) {
    try {
      await api(`/api/foods/${foodId}`, "PATCH", { reactionStatus });
      setFoodCatalog((current) =>
        current.map((food) =>
          food.id === foodId ? { ...food, reactionStatus } : food,
        ),
      );
    } catch {
      setMessage(t("requestError"));
    }
  }
  async function openHistory(entry: Entry) {
    try {
      const result = await api<{ items: HistoryItem[] }>(
        `/api/logs/${entry.id}/history`,
      );
      setHistory({ id: entry.id, items: result.items });
    } catch {
      setMessage(t("requestError"));
    }
  }
  function elapsed(entry: Entry) {
    if (entry.status === "completed" && entry.durationSec !== null)
      return entry.durationSec;
    if (entry.type === "breastfeed" && Array.isArray(entry.details.segments)) {
      return (
        entry.details.segments as Array<{ startedAt: string; endedAt?: string }>
      ).reduce(
        (sum, segment) =>
          sum +
          Math.max(
            0,
            Math.floor(
              ((segment.endedAt
                ? new Date(segment.endedAt).valueOf()
                : serverNow) -
                new Date(segment.startedAt).valueOf()) /
                1000,
            ),
          ),
        0,
      );
    }
    const wall = Math.max(
      0,
      Math.floor((serverNow - new Date(entry.startedAt).valueOf()) / 1000),
    );
    const pauses = Array.isArray(entry.details.pauses)
      ? (entry.details.pauses as Array<{ startedAt: string; endedAt?: string }>)
      : [];
    return Math.max(
      0,
      wall -
        pauses.reduce(
          (sum, pause) =>
            sum +
            Math.max(
              0,
              Math.floor(
                ((pause.endedAt
                  ? new Date(pause.endedAt).valueOf()
                  : serverNow) -
                  new Date(pause.startedAt).valueOf()) /
                  1000,
              ),
            ),
          0,
        ),
    );
  }
  function formatElapsed(seconds: number) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return [h, m, s].map((part) => String(part).padStart(2, "0")).join(":");
  }
  function sleepDurationForDay(entry: Entry) {
    const dayStart = new Date(`${selectedDate}T00:00:00`).valueOf();
    const dayEndDate = new Date(dayStart);
    dayEndDate.setDate(dayEndDate.getDate() + 1);
    const start = Math.max(dayStart, new Date(entry.startedAt).valueOf());
    const end = Math.min(
      dayEndDate.valueOf(),
      entry.endedAt ? new Date(entry.endedAt).valueOf() : serverNow,
    );
    const sleepWall = Math.max(0, Math.floor((end - start) / 1000));
    const pauses = Array.isArray(entry.details.pauses)
      ? (entry.details.pauses as Array<{ startedAt: string; endedAt?: string }>)
      : [];
    const paused = pauses.reduce((sum, pause) => {
      const pauseStart = Math.max(
        dayStart,
        new Date(pause.startedAt).valueOf(),
      );
      const pauseEnd = Math.min(
        dayEndDate.valueOf(),
        pause.endedAt ? new Date(pause.endedAt).valueOf() : serverNow,
      );
      return sum + Math.max(0, Math.floor((pauseEnd - pauseStart) / 1000));
    }, 0);
    return Math.max(0, sleepWall - paused);
  }
  function detailSummary(entry: Entry) {
    const d = entry.details;
    if (entry.type === "bottle")
      return `${entry.amountMl ?? 0} ml · ${d.milkType === "asip" ? "ASI" : d.milkType === "formula" ? t("formula") : d.milkType === "mixed" ? t("mixedMilk") : ""}`;
    if (entry.type === "breastfeed") return breastfeedSummary(entry);
    if (entry.type === "diaper")
      return [d.kind, d.color].filter(Boolean).join(" · ");
    if (entry.type === "sleep") {
      const location = sleepLocations.find(([value]) => value === d.location);
      return [
        d.category === "nap" || d.category === "night"
          ? t(d.category)
          : d.category,
        location ? t(location[1]) : d.location,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    if (entry.type === "mpasi")
      return [d.mealType, d.texture].filter(Boolean).join(" · ");
    if (entry.type === "pumping") return `${entry.amountMl ?? 0} ml`;
    if (entry.type === "medicine")
      return `${String(d.name ?? "")} · ${String(d.dose ?? "")} ${String(d.unit ?? "")}`;
    return "";
  }
  function breastfeedSummary(entry: Entry) {
    const details = entry.details;
    let left = typeof details.leftSec === "number" ? details.leftSec : 0;
    let right = typeof details.rightSec === "number" ? details.rightSec : 0;
    if (Array.isArray(details.segments)) {
      left = 0;
      right = 0;
      for (const segment of details.segments) {
        if (
          typeof segment !== "object" ||
          segment === null ||
          (segment.side !== "left" && segment.side !== "right") ||
          typeof segment.startedAt !== "string"
        )
          continue;
        const start = Date.parse(segment.startedAt);
        const end =
          typeof segment.endedAt === "string"
            ? Date.parse(segment.endedAt)
            : serverNow;
        if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
        const duration = Math.max(0, Math.floor((end - start) / 1000));
        if (segment.side === "left") left += duration;
        else right += duration;
      }
    }
    if (left > 0 || right > 0)
      return `${t("left")} ${formatElapsed(left)} · ${t("right")} ${formatElapsed(right)}`;
    return details.lastSide === "left"
      ? t("left")
      : details.lastSide === "right"
        ? t("right")
        : "—";
  }
  async function duplicate(entry: Entry) {
    setBusy(true);
    try {
      const details = { ...entry.details };
      if (entry.type === "mpasi") details.newFoodIds = [];
      await api(`/api/families/${familyId}/logs`, "POST", {
        id: uuidV7(),
        ...(entry.childId ? { childId: entry.childId } : {}),
        type: entry.type,
        startedAt: new Date().toISOString(),
        ...(entry.amountMl !== null ? { amountMl: entry.amountMl } : {}),
        details,
        note: entry.note,
      });
      await refresh();
    } catch {
      setMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }
  async function quickLog(type: "bottle" | "diaper", amountMl?: number) {
    if (selectedChildren.length === 0) {
      setMessage(t("selectChild"));
      return;
    }
    setBusy(true);
    try {
      const id = uuidV7();
      const result = await api<{ items: Entry[] }>(
        `/api/families/${familyId}/logs`,
        "POST",
        {
          id,
          childId: selectedChildren[0],
          ...(selectedChildren.length > 1
            ? { childIds: selectedChildren, batchId: id }
            : {}),
          type,
          startedAt: new Date().toISOString(),
          ...(type === "bottle"
            ? { amountMl, details: { milkType: "asip" }, source: "quick" }
            : {
                details: { kind: amountMl === undefined ? "wet" : "pup" },
                source: "quick",
              }),
        },
      );
      const action = {
        kind: "quick" as const,
        ids: result.items.map((entry) => entry.id),
      };
      setRecentAction(action);
      setMessage(t("quickSaved"));
      await refresh();
      window.setTimeout(
        () =>
          setRecentAction((current) => (current === action ? null : current)),
        5000,
      );
    } catch {
      setMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }
  async function remove(entry: Entry) {
    setBusy(true);
    try {
      await api(`/api/logs/${entry.id}`, "DELETE");
      const action = { kind: "deleted" as const, entry };
      setRecentAction(action);
      await refresh();
      setMessage(t("entryDeleted"));
      window.setTimeout(
        () =>
          setRecentAction((current) => (current === action ? null : current)),
        5000,
      );
    } catch {
      setMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  async function undoDelete() {
    if (!recentAction) return;
    setBusy(true);
    try {
      if (recentAction.kind === "quick")
        await api(`/api/families/${familyId}/logs/quick-undo`, "POST", {
          ids: recentAction.ids,
        });
      else await api(`/api/logs/${recentAction.entry.id}/restore`, "POST", {});
      setRecentAction(null);
      setMessage("");
      await refresh();
    } catch {
      setMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }
  async function restoreEntry(entry: Entry) {
    setBusy(true);
    try {
      await api(`/api/logs/${entry.id}/restore`, "POST", {});
      await refresh();
    } catch {
      setMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  const dayEntries = entries.filter((entry) => {
    const dayStart = new Date(`${selectedDate}T00:00:00`);
    const nextDay = new Date(dayStart);
    nextDay.setDate(nextDay.getDate() + 1);
    const startedAt = new Date(entry.startedAt);
    const endedAt = entry.endedAt
      ? new Date(entry.endedAt)
      : new Date(serverNow);
    const overlaps =
      entry.type === "sleep"
        ? startedAt < nextDay && endedAt > dayStart
        : localDate(startedAt) === selectedDate;
    return (
      overlaps &&
      (selectedChildren.length === 0 ||
        entry.childId === null ||
        selectedChildren.includes(entry.childId))
    );
  });
  const bottleMl = dayEntries
    .filter((entry) => entry.type === "bottle")
    .reduce(
      (total, entry) =>
        total +
        Math.max(
          0,
          (entry.amountMl ?? 0) - Number(entry.details.leftoverMl ?? 0),
        ),
      0,
    );
  const latestOf = (type: string) =>
    dayEntries.find((entry) => entry.type === type);
  const handoverTypes = ["bottle", "breastfeed", "sleep", "diaper", "medicine"];
  const handoverEntries = handoverTypes
    .map((type) =>
      entries.find(
        (entry) =>
          entry.type === type &&
          (entry.childId === null ||
            selectedChildren.length === 0 ||
            selectedChildren.includes(entry.childId)),
      ),
    )
    .filter((entry): entry is Entry => Boolean(entry));
  const wetCount = dayEntries.filter(
    (entry) =>
      entry.type === "diaper" &&
      ["wet", "mixed"].includes(String(entry.details.kind)),
  ).length;
  const pupCount = dayEntries.filter(
    (entry) =>
      entry.type === "diaper" &&
      ["pup", "mixed"].includes(String(entry.details.kind)),
  ).length;
  const sleepTotal = dayEntries
    .filter((entry) => entry.type === "sleep")
    .reduce((total, entry) => total + sleepDurationForDay(entry), 0);
  const pumpTotal = dayEntries
    .filter((entry) => entry.type === "pumping")
    .reduce((total, entry) => total + (entry.amountMl ?? 0), 0);
  const latestBreastfeed = latestOf("breastfeed");
  const lastSideUsed = entries.find(
    (entry) =>
      entry.type === "breastfeed" && entry.childId === selectedChildren[0],
  );
  const nextSide = lastSideUsed?.details.lastSide === "left" ? "right" : "left";
  const hourAtDefault = new Date().getHours();
  const sleepCategoryDefault =
    hourAtDefault >= 19 || hourAtDefault < 6 ? "night" : "nap";
  const sleepDurationMs = sleepDurationBetween(timeValue, sleepEndTime);
  const latestSleep = latestOf("sleep");
  const latestPup = dayEntries.find(
    (entry) =>
      entry.type === "diaper" &&
      ["pup", "mixed"].includes(String(entry.details.kind)),
  );
  const nextMedicine = dayEntries.find(
    (entry) =>
      entry.type === "medicine" &&
      typeof entry.details.nextDoseInHours === "number",
  );
  const nextMedicineAt = nextMedicine
    ? new Date(
        new Date(nextMedicine.startedAt).valueOf() +
          Number(nextMedicine.details.nextDoseInHours) * 3600_000,
      )
    : null;
  const runningTimers = entries.filter(
    (entry) => entry.status === "running" || entry.status === "paused",
  );
  const longRunningTimer = runningTimers.find((entry) => {
    const seconds = elapsed(entry);
    return (
      (entry.type === "breastfeed" && seconds > 90 * 60) ||
      (entry.type === "sleep" && seconds > 14 * 3600)
    );
  });
  const viewerTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const timezoneMismatch =
    Boolean(familyTimezone) && viewerTimezone !== familyTimezone;
  const selectedChild = children.find(
    (child) => child.id === selectedChildren[0],
  );
  const insightsChild =
    children.find((child) => child.id === insightsChildId) ?? children[0];
  const historyChild =
    children.find((child) => child.id === historyChildId) ?? children[0];
  const mpasiUnderSixMonths = (() => {
    if (!selectedChild) return false;
    const dob = new Date(`${selectedChild.dateOfBirth}T00:00:00`);
    const months = (clock - dob.valueOf()) / (30.44 * 24 * 3600 * 1000);
    return months < 6;
  })();
  const visibleEntries = entries
    .filter(
      (entry) =>
        selectedTypes.includes(entry.type) &&
        (selectedChildren.length === 0 ||
          entry.childId === null ||
          selectedChildren.includes(entry.childId)),
    )
    .sort((a, b) =>
      newestFirst
        ? b.startedAt.localeCompare(a.startedAt)
        : a.startedAt.localeCompare(b.startedAt),
    );
  const historyGroups = visibleEntries.reduce<
    Array<{ date: string; entries: Entry[] }>
  >((groups, entry) => {
    const date = localDate(new Date(entry.startedAt));
    const currentGroup = groups[groups.length - 1];
    if (currentGroup?.date === date) currentGroup.entries.push(entry);
    else groups.push({ date, entries: [entry] });
    return groups;
  }, []);
  const selectedEntry = selectedEntryId
    ? (entries.find((entry) => entry.id === selectedEntryId) ?? null)
    : null;

  useEffect(() => {
    const dialog = detailDialogRef.current;
    if (!dialog) return;
    if (selectedEntry && !dialog.open) dialog.showModal();
    else if (!selectedEntry && dialog.open) dialog.close();
  }, [selectedEntry]);

  useEffect(() => {
    const dialog = formDialogRef.current;
    if (!dialog) return;
    if (kind && activeTab === "record" && !dialog.open) dialog.showModal();
    else if ((!kind || activeTab !== "record") && dialog.open) dialog.close();
  }, [kind, activeTab]);

  function closeSheet() {
    setKind(null);
    setEditingEntry(null);
  }

  function editEntry(entry: Entry) {
    const type = types.find((candidate) => candidate === entry.type);
    if (!type) return;
    setSelectedEntryId(null);
    openSheet(type, entry);
  }

  return (
    <section
      className="journal"
      aria-label={t(
        activeTab === "record"
          ? "newRecord"
          : activeTab === "history"
            ? "history"
            : "insights",
      )}
    >
      <div
        className="journal-tabs"
        role="group"
        aria-label={t("journalSections")}
      >
        <button
          aria-pressed={activeTab === "record"}
          className="journal-tab"
          onClick={() => setActiveTab("record")}
          type="button"
        >
          <span aria-hidden="true">🏠 </span>
          {t("newRecord")}
        </button>
        <button
          aria-pressed={activeTab === "history"}
          className="journal-tab"
          onClick={() => {
            if (activeTab !== "history") setHistoryView("timeline");
            setActiveTab("history");
          }}
          type="button"
        >
          <span aria-hidden="true">📚 </span>
          {t("history")}
        </button>
        <button
          aria-pressed={activeTab === "insights"}
          className="journal-tab"
          onClick={() => setActiveTab("insights")}
          type="button"
        >
          <span aria-hidden="true">🌱 </span>
          {t("insights")}
        </button>
      </div>
      {activeTab === "history" && (
        <div
          className="journal-tabs"
          role="group"
          aria-label={t("historySections")}
        >
          <button
            type="button"
            className="journal-tab"
            aria-pressed={historyView === "timeline"}
            onClick={() => setHistoryView("timeline")}
          >
            {t("timeline")}
          </button>
          <button
            type="button"
            className="journal-tab"
            aria-pressed={historyView === "measurements"}
            onClick={() => setHistoryView("measurements")}
          >
            {t("historyMeasurements")}
          </button>
        </div>
      )}
      {activeTab === "insights" && (
        <div className="insights-content">
          <div className="journal-heading">
            <div>
              <p className="portal-kicker">{t("insights")}</p>
              <h2>{t("growthTitle")}</h2>
            </div>
            {insightsChild && (
              <label className="insights-child">
                {t("healthChild")}
                <select
                  value={insightsChild.id}
                  onChange={(event) =>
                    setInsightsChildId(event.currentTarget.value)
                  }
                >
                  {children.map((child) => (
                    <option key={child.id} value={child.id}>
                      {child.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <p className="health-review-warning">{t("insightsUnavailable")}</p>
          {insightsChild ? (
            <GrowthMeasurements
              child={insightsChild}
              revision={growthRevision}
              showTrends
            />
          ) : (
            <p className="portal-muted">{t("insightsNoChild")}</p>
          )}
        </div>
      )}
      <div className="journal-heading" hidden={activeTab === "insights"}>
        <div>
          <p className="portal-kicker">
            {t(activeTab === "record" ? "today" : "history")}
          </p>
          <h2>
            {t(
              activeTab === "record"
                ? "newRecord"
                : historyView === "timeline"
                  ? "timeline"
                  : "historyMeasurements",
            )}
          </h2>
        </div>
        {activeTab === "history" &&
          historyView === "measurements" &&
          historyChild && (
            <label className="insights-child">
              {t("healthChild")}
              <select
                value={historyChild.id}
                onChange={(event) =>
                  setHistoryChildId(event.currentTarget.value)
                }
              >
                {children.map((child) => (
                  <option key={child.id} value={child.id}>
                    {child.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        <div className="journal-day-picker" hidden={activeTab !== "record"}>
          <button
            className="journal-day-button"
            type="button"
            onClick={() =>
              setSelectedDate((date) => {
                const d = new Date(`${date}T12:00:00`);
                d.setDate(d.getDate() - 1);
                return localDate(d);
              })
            }
            aria-label={t("previousDay")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m15 5-7 7 7 7" />
            </svg>
          </button>
          <input
            type="date"
            aria-label={t("selectDate")}
            value={selectedDate}
            onChange={(event) => {
              if (event.target.value) setSelectedDate(event.target.value);
            }}
            required
          />
          <button
            className="journal-day-button"
            type="button"
            onClick={() =>
              setSelectedDate((date) => {
                const d = new Date(`${date}T12:00:00`);
                d.setDate(d.getDate() + 1);
                return localDate(d);
              })
            }
            aria-label={t("nextDay")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9 5 7 7-7 7" />
            </svg>
          </button>
        </div>
        {children.length > 1 &&
          (activeTab !== "history" || historyView === "timeline") && (
            <details className="journal-child-select" ref={childSelectorRef}>
              <summary>
                <span>{t("logForChildren")}</span>
                <strong>
                  {selectedChildren.length === children.length
                    ? t("allChildren")
                    : children
                        .filter((child) => selectedChildren.includes(child.id))
                        .map((child) => child.name)
                        .join(", ")}
                </strong>
              </summary>
              <fieldset className="journal-child-options">
                <legend>{t("logForChildren")}</legend>
                <label>
                  <input
                    type="checkbox"
                    checked={selectedChildren.length === children.length}
                    onChange={(event) =>
                      setSelectedChildren(
                        event.target.checked
                          ? children.map((child) => child.id)
                          : defaultChild
                            ? [defaultChild.id]
                            : [],
                      )
                    }
                  />
                  {t("allChildren")}
                </label>
                {children.map((child) => (
                  <label key={child.id}>
                    <input
                      type="checkbox"
                      checked={selectedChildren.includes(child.id)}
                      disabled={
                        selectedChildren.length === 1 &&
                        selectedChildren.includes(child.id)
                      }
                      onChange={(event) =>
                        setSelectedChildren((current) =>
                          event.target.checked
                            ? [...new Set([...current, child.id])]
                            : current.length <= 1
                              ? current
                              : current.filter((id) => id !== child.id),
                        )
                      }
                    />
                    {child.name}
                  </label>
                ))}
              </fieldset>
            </details>
          )}
      </div>
      {activeTab === "history" &&
        historyView === "measurements" &&
        (historyChild ? (
          <GrowthMeasurements
            child={historyChild}
            revision={growthRevision}
            historyOnly
          />
        ) : (
          <p className="portal-muted">{t("insightsNoChild")}</p>
        ))}
      <div className="journal-actions" hidden={activeTab !== "record"}>
        {types.map((type) => (
          <button
            className={`portal-secondary journal-action-${type}`}
            key={type}
            type="button"
            onClick={() => openSheet(type, null)}
          >
            <span className="journal-action-icon" aria-hidden="true">
              {actionIcons[type] ?? "✨"}
            </span>
            {labels[type]}
          </button>
        ))}
      </div>
      <div className="journal-quick-actions" hidden={activeTab !== "record"}>
        <span>{t("quickBottle")}</span>
        {quickBottleMl.map((ml) => (
          <button
            key={ml}
            className="portal-secondary"
            disabled={busy}
            onClick={() => void quickLog("bottle", ml)}
            type="button"
          >
            <span aria-hidden="true">🍼 </span>
            {t("quickBottleAmount", { amount: ml })}
          </button>
        ))}
        <button
          className="portal-secondary"
          disabled={busy}
          onClick={() => void quickLog("diaper")}
          type="button"
        >
          <span aria-hidden="true">💧 </span>
          {t("quickWet")}
        </button>
        <button
          className="portal-secondary"
          disabled={busy}
          onClick={() => void quickLog("diaper", 1)}
          type="button"
        >
          <span aria-hidden="true">🧷 </span>
          {t("quickPup")}
        </button>
      </div>
      {runningTimers.length > 0 && (
        <div className="journal-sticky-timers" hidden={activeTab !== "record"}>
          {runningTimers.map((entry) => {
            if (entry.type !== "breastfeed") {
              return (
                <div key={entry.id} role="status">
                  <strong>{labels[entry.type] ?? entry.type}</strong> ·{" "}
                  {formatElapsed(elapsed(entry))} ·{" "}
                  {entry.createdByDisplayName ?? ""}
                  <button
                    className="portal-inline-button"
                    disabled={busy}
                    onClick={() => void stop(entry)}
                    type="button"
                  >
                    {t(entry.type === "sleep" ? "sleepWakeStop" : "stopTimer")}
                  </button>
                </div>
              );
            }
            const childName =
              children.find((child) => child.id === entry.childId)?.name ??
              t("familyLevel");
            const side =
              entry.details.lastSide === "right" ||
              entry.details.lastSide === "left"
                ? entry.details.lastSide
                : null;
            const switchLabel = t("dbfSwitchTo", {
              side: t(side === "left" ? "right" : "left"),
            });
            return (
              <div className="journal-dbf-timer" key={entry.id}>
                <div className="journal-dbf-timer-heading">
                  <strong>DBF · {childName}</strong>
                  <span role="status">
                    {t(entry.status === "paused" ? "paused" : "timerRunning")} ·{" "}
                    {t(
                      entry.status === "paused" ? "lastSide" : "dbfCurrentSide",
                    )}
                    : {side ? t(side) : t("dbfSideUnavailable")}
                  </span>
                  <span className="journal-timer" aria-live="off">
                    {t("duration")}: {formatElapsed(elapsed(entry))}
                  </span>
                </div>
                <div className="journal-dbf-timer-actions">
                  {entry.status === "running" && side && (
                    <button
                      className="portal-secondary"
                      disabled={busy}
                      type="button"
                      aria-label={t("dbfActionFor", {
                        action: switchLabel,
                        child: childName,
                      })}
                      onClick={() => void timerAction(entry, "switch")}
                    >
                      {switchLabel}
                    </button>
                  )}
                  <button
                    className="portal-secondary"
                    disabled={busy}
                    type="button"
                    aria-label={t("dbfActionFor", {
                      action: t(
                        entry.status === "paused"
                          ? "resumeTimer"
                          : "pauseTimer",
                      ),
                      child: childName,
                    })}
                    onClick={() =>
                      void timerAction(
                        entry,
                        entry.status === "paused" ? "resume" : "pause",
                      )
                    }
                  >
                    {t(
                      entry.status === "paused" ? "resumeTimer" : "pauseTimer",
                    )}
                  </button>
                  <button
                    className="portal-secondary"
                    disabled={busy}
                    type="button"
                    aria-label={t("dbfActionFor", {
                      action: t("dbfFinish"),
                      child: childName,
                    })}
                    onClick={() => void stop(entry)}
                  >
                    {t("dbfFinish")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <details className="journal-handover" hidden={activeTab !== "record"}>
        <summary>
          <strong>{t("handoverTitle")}</strong>
          <span>{t("handoverHelp")}</span>
        </summary>
        {handoverEntries.length > 0 ? (
          <ul>
            {handoverEntries.map((entry) => (
              <li key={entry.id}>
                <span>
                  <strong>{labels[entry.type] ?? entry.type}</strong>
                  {entry.childId && children.length > 1
                    ? ` · ${children.find((child) => child.id === entry.childId)?.name ?? ""}`
                    : ""}
                  {`: ${detailSummary(entry) || t("recordDetails")}`}
                </span>
                <small>
                  {new Date(entry.startedAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {` · ${t("loggedBy")} ${entry.createdByDisplayName ?? ""}`}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="portal-muted">{t("noEntries")}</p>
        )}
      </details>
      <div className="journal-status-grid" hidden={activeTab !== "record"}>
        <article>
          <h3>{t("bottleTotal")}</h3>
          <strong>{bottleMl} ml</strong>
          <span>
            {latestOf("bottle")
              ? `${t("lastEntry")}: ${new Date(latestOf("bottle")!.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
              : t("noEntries")}
          </span>
        </article>
        <article>
          <h3>DBF</h3>
          <strong>
            {latestBreastfeed ? breastfeedSummary(latestBreastfeed) : "—"}
          </strong>
          <span>
            {latestBreastfeed
              ? `${t("lastEntry")}: ${new Date(latestBreastfeed.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
              : t("noEntries")}
          </span>
        </article>
        <article>
          <h3>{t("sleep")}</h3>
          <strong>{formatElapsed(sleepTotal)}</strong>
          <span>
            {latestSleep?.status === "running"
              ? t("timerRunning")
              : `${dayEntries.filter((entry) => entry.type === "sleep").length} ${t("sessions")}`}
          </span>
        </article>
        <article>
          <h3>{t("diaperKind")}</h3>
          <strong>
            {t("wet")}: {wetCount} · {t("pup")}: {pupCount}
          </strong>
          <span>
            {latestPup
              ? `${t("lastPup")}: ${new Date(latestPup.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
              : t("noEntries")}
          </span>
        </article>
        <article>
          <h3>{t("pumping")}</h3>
          <strong>{pumpTotal} ml</strong>
          <span>
            {dayEntries.filter((entry) => entry.type === "pumping").length}{" "}
            {t("sessions")}
          </span>
        </article>
        {nextMedicine && (
          <article>
            <h3>{t("medicineName")}</h3>
            <strong>{String(nextMedicine.details.name)}</strong>
            <span>
              {t("nextDoseAt")}:{" "}
              {nextMedicineAt
                ? nextMedicineAt.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "—"}
            </span>
          </article>
        )}
      </div>
      {timezoneMismatch && (
        <p className="portal-muted" hidden={activeTab !== "record"}>
          {t("familyTimezoneHint")}: {familyTimezone}
        </p>
      )}
      {longRunningTimer && (
        <p
          role="status"
          className="portal-message"
          hidden={activeTab !== "record"}
        >
          {longRunningTimer.type === "breastfeed"
            ? t("stillNursing")
            : t("stillSleeping")}
          <button
            className="portal-inline-button"
            disabled={busy}
            onClick={() => void stop(longRunningTimer)}
            type="button"
          >
            {t("stopTimer")}
          </button>
        </p>
      )}
      {message && !kind && activeTab !== "insights" && (
        <p
          role="status"
          className={`portal-message${
            message === t("recordSaved") || message === t("quickSaved")
              ? " journal-success-message"
              : ""
          }`}
        >
          {(message === t("recordSaved") || message === t("quickSaved")) && (
            <span className="journal-success-mark" aria-hidden="true">✓</span>
          )}
          {message}
          {recentAction && (
            <button
              className="portal-inline-button"
              type="button"
              disabled={busy}
              onClick={() => void undoDelete()}
            >
              {t("undo")}
            </button>
          )}
        </p>
      )}
      <dialog
        aria-labelledby="journal-form-title"
        className="journal-detail-dialog journal-form-dialog"
        onCancel={(event) => {
          event.preventDefault();
          closeSheet();
        }}
        ref={formDialogRef}
      >
        {kind && activeTab === "record" && (
          <form
            className="portal-form journal-sheet"
            key={editingEntry?.id ?? kind}
            onSubmit={(event) => void save(event)}
          >
            <div className="journal-form-header">
              <h3 id="journal-form-title">{labels[kind]}</h3>
              <button
                aria-label={t("close")}
                className="journal-detail-close"
                onClick={closeSheet}
                type="button"
              >
                ×
              </button>
            </div>
            {message && (
              <p role="status" className="portal-message">
                {message}
              </p>
            )}
            {kind === "breastfeed" && !editingEntry && (
              <fieldset className="journal-sleep-choice">
                <legend>{t("dbfStatusQuestion")}</legend>
                <div>
                  {(["manual", "timer"] as const).map((mode) => (
                    <label key={mode}>
                      <input
                        type="radio"
                        name="breastfeedMode"
                        checked={breastfeedMode === mode}
                        onChange={() => {
                          setClock(Date.now());
                          setBreastfeedMode(mode);
                          setBreastfeedDurationError(false);
                        }}
                      />
                      <span>
                        {t(mode === "manual" ? "dbfFinished" : "dbfOngoing")}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {kind === "sleep" && !editingEntry && (
              <fieldset className="journal-sleep-choice">
                <legend>{t("sleepStatusQuestion")}</legend>
                <div>
                  {(["running", "completed"] as const).map((mode) => (
                    <label key={mode}>
                      <input
                        type="radio"
                        name="sleepMode"
                        checked={sleepMode === mode}
                        onChange={() => {
                          setSleepMode(mode);
                          setSleepEndError(false);
                        }}
                      />
                      <span>
                        {t(
                          mode === "running" ? "sleepOngoing" : "sleepFinished",
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {!editingEntry &&
            ((kind === "sleep" && sleepMode === "running") ||
              (kind === "breastfeed" && breastfeedMode === "timer")) ? (
              <>
                <input name="time" type="hidden" value={timeValue} />
                <p className="journal-sleep-hint">
                  {t(
                    kind === "sleep"
                      ? "sleepServerStartHint"
                      : "dbfServerStartHint",
                  )}
                </p>
              </>
            ) : (
              <label>
                {t(
                  kind === "sleep"
                    ? "sleepStartTime"
                    : kind === "breastfeed"
                      ? "dbfStartTime"
                      : "time",
                )}
                <input
                  name="time"
                  type="datetime-local"
                  value={timeValue}
                  onChange={(event) => {
                    setTimeValue(event.target.value);
                    setSleepEndError(false);
                  }}
                  required
                />
              </label>
            )}
            {!editingEntry &&
              (kind !== "sleep" || sleepMode === "completed") &&
              (kind !== "breastfeed" || breastfeedMode === "manual") && (
                <div className="journal-time-chips">
                  {[5, 15, 30].map((minutes) => (
                    <button
                      className={
                        kind === "sleep" ||
                        kind === "breastfeed" ||
                        kind === "pumping"
                          ? "journal-sleep-shortcut"
                          : "portal-inline-button"
                      }
                      key={minutes}
                      type="button"
                      onClick={() => {
                        setTimeValue(
                          localDateTimeInput(
                            new Date(Date.now() - minutes * 60000),
                          ),
                        );
                        setSleepEndError(false);
                      }}
                    >
                      {kind === "sleep" ||
                      kind === "breastfeed" ||
                      kind === "pumping"
                        ? t("sleepMinutesAgo", { count: minutes })
                        : `-${minutes}m`}
                    </button>
                  ))}
                </div>
              )}
            {editingEntry?.amountMl !== null &&
              editingEntry &&
              kind !== "bottle" &&
              kind !== "pumping" && (
                <label>
                  {t("amountMl")}
                  <input
                    name="amountMl"
                    type="number"
                    min="0"
                    max="2000"
                    defaultValue={editingEntry.amountMl ?? 0}
                  />
                </label>
              )}
            {kind === "bottle" && (
              <>
                <label>
                  {t("amountMl")}
                  <input
                    name="amountMl"
                    type="number"
                    min="1"
                    max="400"
                    step="1"
                    required
                    defaultValue={editingEntry?.amountMl ?? undefined}
                  />
                </label>
                <div className="journal-time-chips">
                  {quickBottleMl.map((ml) => (
                    <button
                      className="portal-inline-button"
                      key={ml}
                      type="button"
                      onClick={(event) => {
                        const input = event.currentTarget
                          .closest("form")
                          ?.querySelector<HTMLInputElement>(
                            'input[name="amountMl"]',
                          );
                        if (input) input.value = String(ml);
                      }}
                    >
                      {ml} ml
                    </button>
                  ))}
                </div>
                <label>
                  {t("milkType")}
                  <select
                    name="milkType"
                    defaultValue={String(
                      editingEntry?.details.milkType ?? "asip",
                    )}
                  >
                    <option value="asip">ASI</option>
                    <option value="formula">{t("formula")}</option>
                    <option value="mixed">{t("mixedMilk")}</option>
                  </select>
                </label>
                <label>
                  {t("leftoverMl")}
                  <input
                    name="leftoverMl"
                    type="number"
                    min="0"
                    max="400"
                    defaultValue={Number(
                      editingEntry?.details.leftoverMl ?? "",
                    )}
                  />
                </label>
                <label>
                  {t("brand")}
                  <input
                    name="brand"
                    maxLength={60}
                    defaultValue={String(
                      editingEntry?.details.formulaBrand ?? "",
                    )}
                  />
                </label>
              </>
            )}
            {kind === "breastfeed" && (
              <>
                {Array.isArray(editingEntry?.details.segments) ? (
                  <>
                    <p className="portal-muted">{t("recordedSides")}</p>
                    <p className="journal-sleep-duration">
                      {breastfeedSummary(editingEntry)}
                    </p>
                  </>
                ) : (
                  <>
                    {breastfeedMode === "manual" ? (
                      <>
                        <div className="portal-form-row">
                          {(["left", "right"] as const).map((side) => {
                            const value =
                              side === "left" ? leftMinutes : rightMinutes;
                            const setValue =
                              side === "left"
                                ? setLeftMinutes
                                : setRightMinutes;
                            return (
                              <div key={side}>
                                <label>
                                  {t(
                                    side === "left"
                                      ? "leftMinutes"
                                      : "rightMinutes",
                                  )}
                                  <input
                                    ref={
                                      side === "left"
                                        ? breastfeedDurationRef
                                        : undefined
                                    }
                                    name={`${side}Minutes`}
                                    type="number"
                                    min="0"
                                    max="120"
                                    step="1"
                                    value={value}
                                    onChange={(event) => {
                                      setValue(event.target.value);
                                      setBreastfeedDurationError(false);
                                    }}
                                    aria-invalid={breastfeedDurationError}
                                    aria-describedby={
                                      breastfeedDurationError
                                        ? "dbf-duration-error"
                                        : undefined
                                    }
                                    required
                                  />
                                </label>
                                <div className="journal-dbf-increments">
                                  {[5, 10].map((minutes) => {
                                    const next = incrementBreastfeedMinutes(
                                      value,
                                      minutes,
                                    );
                                    return (
                                      <button
                                        key={minutes}
                                        type="button"
                                        className="journal-sleep-shortcut"
                                        disabled={next === null}
                                        aria-label={t("dbfAddMinutesForSide", {
                                          count: minutes,
                                          side: t(side),
                                        })}
                                        onClick={() => {
                                          if (next !== null) setValue(next);
                                          setBreastfeedDurationError(false);
                                        }}
                                      >
                                        {t("dbfAddMinutes", { count: minutes })}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {breastfeedDurationError ? (
                          <p
                            id="dbf-duration-error"
                            className="journal-sleep-error"
                            role="alert"
                          >
                            {t("invalidDuration")}
                          </p>
                        ) : (
                          <p className="journal-sleep-duration">
                            {t("dbfTotalMinutes", {
                              count:
                                Number(leftMinutes || 0) +
                                Number(rightMinutes || 0),
                            })}
                          </p>
                        )}
                        {breastfeedManualDuration(leftMinutes, rightMinutes) !==
                          null &&
                          new Date(timeValue).valueOf() +
                            (Number(leftMinutes) + Number(rightMinutes)) *
                              60000 >
                            clock && (
                            <p className="journal-sleep-hint" role="status">
                              {t("dbfFutureEndHint")}
                            </p>
                          )}
                        {Number(leftMinutes) > 0 &&
                          Number(rightMinutes) > 0 && (
                            <label>
                              {t("lastSide")}
                              <select
                                name="lastSide"
                                value={lastSide}
                                onChange={(event) =>
                                  setLastSide(event.target.value)
                                }
                                required
                              >
                                <option value="">{t("chooseLastSide")}</option>
                                <option value="left">{t("left")}</option>
                                <option value="right">{t("right")}</option>
                              </select>
                            </label>
                          )}
                      </>
                    ) : (
                      <fieldset
                        className="journal-sleep-choice"
                        key={selectedChildren.join(":")}
                      >
                        <legend>{t("startSide")}</legend>
                        <div>
                          {(["left", "right"] as const).map((side) => (
                            <label key={side}>
                              <input
                                type="radio"
                                name="lastSide"
                                value={side}
                                defaultChecked={
                                  selectedChildren.length === 1 &&
                                  side === nextSide
                                }
                                required
                              />
                              <span>{t(side)}</span>
                            </label>
                          ))}
                        </div>
                        <p className="journal-sleep-hint">
                          {selectedChildren.length === 1
                            ? t("dbfSuggestedSide", { side: t(nextSide) })
                            : t("dbfSharedSideHint")}
                        </p>
                      </fieldset>
                    )}
                  </>
                )}
              </>
            )}
            {kind === "diaper" && (
              <>
                <label>
                  {t("diaperKind")}
                  <select
                    name="diaperKind"
                    defaultValue={String(editingEntry?.details.kind ?? "wet")}
                  >
                    {["wet", "pup", "mixed", "dry"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <div className="portal-form-row">
                  <label>
                    {t("pupAmount")}
                    <select
                      name="pupAmount"
                      defaultValue={String(
                        editingEntry?.details.pupAmount ?? "",
                      )}
                    >
                      <option value="">—</option>
                      {["banyak", "sedang", "sedikit", "cepirit"].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("consistency")}
                    <select
                      name="consistency"
                      defaultValue={String(
                        editingEntry?.details.consistency ?? "",
                      )}
                    >
                      <option value="">—</option>
                      {["cair", "lembek", "normal", "keras", "berbiji"].map(
                        (v) => (
                          <option key={v}>{v}</option>
                        ),
                      )}
                    </select>
                  </label>
                </div>
                <label>
                  {t("color")}
                  <select
                    name="color"
                    onChange={(event) =>
                      setDiaperColor(event.currentTarget.value)
                    }
                    value={diaperColor}
                  >
                    <option value="">—</option>
                    {[
                      "kuning",
                      "hijau",
                      "coklat",
                      "hitam",
                      "merah",
                      "pucat_putih",
                      "lainnya",
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                {needsDiaperColorWarning() && (
                  <p className="portal-message portal-error" role="note">
                    {t("diaperColorWarning")}
                  </p>
                )}
                <label>
                  <input
                    type="checkbox"
                    name="rash"
                    defaultChecked={editingEntry?.details.rash === true}
                  />
                  {t("rash")}
                </label>
              </>
            )}
            {kind === "sleep" && (
              <>
                <fieldset className="journal-sleep-choice">
                  <legend>{t("sleepCategory")}</legend>
                  <div>
                    {(["nap", "night"] as const).map((category) => (
                      <label key={category}>
                        <input
                          type="radio"
                          name="category"
                          value={category}
                          defaultChecked={
                            (editingEntry?.details.category ??
                              sleepCategoryDefault) === category
                          }
                        />
                        <span>{t(category)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {sleepMode === "completed" && (
                  <>
                    <label>
                      {t("sleepEndTime")}
                      <input
                        ref={sleepEndRef}
                        name="endTime"
                        type="datetime-local"
                        value={sleepEndTime}
                        onChange={(event) => {
                          setSleepEndTime(event.target.value);
                          setSleepEndError(false);
                        }}
                        aria-invalid={sleepEndError}
                        aria-describedby={
                          sleepEndError ? "sleep-end-error" : undefined
                        }
                        required
                      />
                    </label>
                    {sleepEndError && (
                      <p
                        id="sleep-end-error"
                        className="journal-sleep-error"
                        role="alert"
                      >
                        {t("sleepEndAfterStart")}
                      </p>
                    )}
                    {sleepDurationMs !== null && (
                      <p className="journal-sleep-duration">
                        {t(
                          editingEntry?.details.pauses
                            ? "sleepDurationWithPauses"
                            : "duration",
                        )}
                        :{" "}
                        <strong>
                          {formatElapsed(Math.floor(sleepDurationMs / 1000))}
                        </strong>
                      </p>
                    )}
                  </>
                )}
                <details
                  className="journal-sleep-details"
                  open={sleepDetailsOpen}
                  onToggle={(event) =>
                    setSleepDetailsOpen(event.currentTarget.open)
                  }
                >
                  <summary>{t("sleepExtraDetails")}</summary>
                  <div>
                    <label>
                      {t("location")}
                      <select
                        name="location"
                        defaultValue={String(
                          editingEntry?.details.location ?? "",
                        )}
                      >
                        <option value="">—</option>
                        {sleepLocations.map(([value, label]) => (
                          <option key={value} value={value}>
                            {t(label)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t("fallAsleepMethod")}
                      <select
                        name="fallAsleepMethod"
                        defaultValue={String(
                          editingEntry?.details.fallAsleepMethod ?? "",
                        )}
                      >
                        <option value="">—</option>
                        {sleepMethods.map(([value, label]) => (
                          <option key={value} value={value}>
                            {t(label)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t("quality")}
                      <select
                        name="quality"
                        defaultValue={String(
                          editingEntry?.details.quality ?? "",
                        )}
                      >
                        <option value="">—</option>
                        {sleepQualities.map(([value, label]) => (
                          <option key={value} value={value}>
                            {t(label)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t("note")}
                      <textarea
                        name="note"
                        maxLength={500}
                        defaultValue={editingEntry?.note ?? ""}
                      />
                    </label>
                  </div>
                </details>
              </>
            )}
            {kind === "mpasi" && (
              <>
                {mpasiUnderSixMonths && (
                  <p className="portal-message">{t("mpasiUnderSixMonths")}</p>
                )}
                <fieldset className="journal-food-catalog">
                  <legend>{t("foods")}</legend>
                  {foodCatalog.length === 0 && <p>{t("noFoods")}</p>}
                  {foodCatalog.map((food) => (
                    <label
                      key={food.id}
                      className={
                        food.reactionStatus === "confirmed_avoid"
                          ? "journal-food-avoid"
                          : undefined
                      }
                    >
                      <input
                        type="checkbox"
                        checked={selectedFoodIds.includes(food.id)}
                        onChange={(event) =>
                          setSelectedFoodIds((current) =>
                            event.target.checked
                              ? [...new Set([...current, food.id])]
                              : current.filter((id) => id !== food.id),
                          )
                        }
                      />
                      {food.name}
                      {food.isCommonAllergen && (
                        <span className="journal-chip">
                          {t("commonAllergen")}
                        </span>
                      )}
                      {food.reactionStatus === "confirmed_avoid" && (
                        <span className="journal-chip">
                          {t("confirmedAvoid")}
                        </span>
                      )}
                      <select
                        aria-label={t("reactionStatus")}
                        value={food.reactionStatus}
                        onChange={(event) =>
                          void updateFoodReaction(food.id, event.target.value)
                        }
                      >
                        <option value="none">{t("reactionNone")}</option>
                        <option value="suspected">
                          {t("reactionSuspected")}
                        </option>
                        <option value="confirmed_avoid">
                          {t("reactionConfirmedAvoid")}
                        </option>
                      </select>
                    </label>
                  ))}
                </fieldset>
                {!editingEntry && (
                  <label>
                    {t("newFoods")}
                    <input name="foods" placeholder={t("foodsPlaceholder")} />
                  </label>
                )}
                {foodCatalog.some(
                  (food) =>
                    selectedFoodIds.includes(food.id) &&
                    food.reactionStatus === "confirmed_avoid",
                ) && <p className="portal-message">{t("avoidWarning")}</p>}
                <label>
                  {t("mealType")}
                  <select
                    name="mealType"
                    defaultValue={String(
                      editingEntry?.details.mealType ?? "sarapan",
                    )}
                  >
                    {["sarapan", "makan_siang", "makan_malam", "selingan"].map(
                      (v) => (
                        <option key={v}>{v}</option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  {t("texture")}
                  <select
                    name="texture"
                    defaultValue={String(
                      editingEntry?.details.texture ?? "puree_halus",
                    )}
                  >
                    {[
                      "puree_halus",
                      "saring_lumat",
                      "cincang_halus",
                      "cincang_kasar",
                      "finger_food",
                      "makanan_keluarga",
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <div className="portal-form-row">
                  <label>
                    {t("portionEaten")}
                    <select
                      name="portionEaten"
                      defaultValue={String(
                        editingEntry?.details.portionEaten ?? "",
                      )}
                    >
                      <option value="">—</option>
                      {[
                        "habis",
                        "sebagian_besar",
                        "setengah",
                        "sedikit",
                        "menolak",
                      ].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("spoons")}
                    <input
                      name="spoons"
                      type="number"
                      min="0.1"
                      step="0.1"
                      defaultValue={Number(editingEntry?.details.spoons ?? "")}
                    />
                  </label>
                </div>
                <label>
                  {t("reaction")}
                  <select
                    name="reaction"
                    defaultValue={String(
                      (
                        editingEntry?.details.reaction as
                          { kind?: string } | undefined
                      )?.kind ?? "none",
                    )}
                  >
                    <option value="none">{t("none")}</option>
                    {[
                      "ruam",
                      "muntah",
                      "diare",
                      "bengkak",
                      "gatal",
                      "lainnya",
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {kind === "pumping" && (
              <>
                <fieldset className="journal-sleep-choice">
                  <legend>{t("sideMode")}</legend>
                  <div>
                    {(["combined", "separate"] as const).map((mode) => (
                      <label key={mode}>
                        <input
                          type="radio"
                          name="sideMode"
                          value={mode}
                          checked={pumpingMode === mode}
                          onChange={() => setPumpingMode(mode)}
                        />
                        <span>{t(mode)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {pumpingMode === "combined" ? (
                  <PumpingAmount
                    name="amountMl"
                    label={t("amountMl")}
                    maximum={2000}
                    initialValue={editingEntry?.amountMl ?? 0}
                  />
                ) : (
                  <div className="portal-form-row">
                    <PumpingAmount
                      name="leftMl"
                      label={t("leftMl")}
                      maximum={1000}
                      initialValue={Number(editingEntry?.details.leftMl ?? 0)}
                    />
                    <PumpingAmount
                      name="rightMl"
                      label={t("rightMl")}
                      maximum={1000}
                      initialValue={Number(editingEntry?.details.rightMl ?? 0)}
                    />
                  </div>
                )}
                {!editingEntry && (
                  <label>
                    {t("endTimeOptional")}
                    <input name="endTime" type="datetime-local" />
                  </label>
                )}
              </>
            )}
            {kind === "medicine" && (
              <>
                <label>
                  {t("medicineName")}
                  <input
                    name="medicine"
                    maxLength={60}
                    required
                    defaultValue={String(editingEntry?.details.name ?? "")}
                  />
                </label>
                <div className="portal-form-row">
                  <label>
                    {t("dose")}
                    <input
                      name="dose"
                      type="number"
                      min="0.01"
                      step="any"
                      required
                      defaultValue={Number(editingEntry?.details.dose ?? "")}
                    />
                  </label>
                  <label>
                    {t("unit")}
                    <select
                      name="unit"
                      defaultValue={String(editingEntry?.details.unit ?? "ml")}
                    >
                      {[
                        "ml",
                        "mg",
                        "tetes",
                        "tablet",
                        "sachet",
                        "puff",
                        "oles",
                        "lainnya",
                      ].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  {t("route")}
                  <select
                    name="route"
                    defaultValue={String(editingEntry?.details.route ?? "")}
                  >
                    <option value="">—</option>
                    {[
                      "oral",
                      "tetes_hidung",
                      "tetes_mata",
                      "tetes_telinga",
                      "oles",
                      "supositoria",
                      "inhalasi",
                      "lainnya",
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("reason")}
                  <input
                    name="reason"
                    maxLength={100}
                    defaultValue={String(editingEntry?.details.reason ?? "")}
                  />
                </label>
                <label>
                  {t("nextDoseHours")}
                  <input
                    name="nextDoseInHours"
                    type="number"
                    min="1"
                    max="48"
                    defaultValue={Number(
                      editingEntry?.details.nextDoseInHours ?? "",
                    )}
                  />
                </label>
              </>
            )}
            {kind !== "sleep" &&
              (noteOpen ? (
                <label>
                  {t("note")}
                  <textarea
                    className={
                      kind === "breastfeed" || kind === "pumping"
                        ? "journal-dbf-note-input"
                        : undefined
                    }
                    name="note"
                    maxLength={500}
                    defaultValue={editingEntry?.note ?? ""}
                  />
                </label>
              ) : (
                <button
                  className={
                    kind === "breastfeed" || kind === "pumping"
                      ? "portal-secondary journal-dbf-note"
                      : "portal-inline-button"
                  }
                  type="button"
                  onClick={() => setNoteOpen(true)}
                >
                  + {t("note")}
                </button>
              ))}
            <div className="portal-actions">
              <button className="portal-primary" disabled={busy} type="submit">
                {t(
                  kind === "sleep" && !editingEntry && sleepMode === "running"
                    ? "sleepStartTimer"
                    : kind === "breastfeed" &&
                        !editingEntry &&
                        breastfeedMode === "timer"
                      ? "dbfStartTimer"
                      : "save",
                )}
              </button>
              <button
                className="portal-secondary"
                type="button"
                onClick={closeSheet}
              >
                {t("cancel")}
              </button>
            </div>
          </form>
        )}
      </dialog>
      <div className="journal-summary" hidden={activeTab !== "record"}>
        <span>
          {t("bottleTotal")}: <strong>{bottleMl} ml</strong>
        </span>
        <span>
          {t("diaperCount")}:{" "}
          <strong>
            {dayEntries.filter((entry) => entry.type === "diaper").length}
          </strong>
        </span>
        <span>
          {t("sleepCount")}:{" "}
          <strong>
            {dayEntries.filter((entry) => entry.type === "sleep").length}
          </strong>
        </span>
      </div>
      <div className="journal-summary-extra" hidden={activeTab !== "record"}>
        <span>
          {t("feedCount")}:{" "}
          <strong>
            {
              dayEntries.filter((entry) =>
                ["bottle", "breastfeed"].includes(entry.type),
              ).length
            }
          </strong>
        </span>
        <span>
          {t("pumpTotal")}: <strong>{pumpTotal} ml</strong>
        </span>
        <span>
          {t("mpasiCount")}:{" "}
          <strong>
            {dayEntries.filter((entry) => entry.type === "mpasi").length}
          </strong>
        </span>
      </div>
      <div
        className="journal-filters"
        hidden={activeTab !== "history" || historyView !== "timeline"}
      >
        <div>
          {types.map((type) => (
            <button
              className="portal-inline-button"
              aria-pressed={selectedTypes.includes(type)}
              key={type}
              type="button"
              onClick={() =>
                setSelectedTypes((current) =>
                  current.includes(type)
                    ? current.filter((value) => value !== type)
                    : [...current, type],
                )
              }
            >
              <span aria-hidden="true">{actionIcons[type] ?? "✨"} </span>
              {labels[type]}
            </button>
          ))}
        </div>
        <button
          className="portal-inline-button"
          type="button"
          onClick={() => setNewestFirst((value) => !value)}
        >
          {newestFirst ? t("oldestFirst") : t("newestFirst")}
        </button>
      </div>
      <div
        className="journal-history-groups"
        hidden={activeTab !== "history" || historyView !== "timeline"}
      >
        {historyGroups.length === 0 && (
          <p className="portal-muted">{t("noEntries")}</p>
        )}
        {historyGroups.map((group) => (
          <section className="journal-history-day" key={group.date}>
            <header className="journal-history-day-heading">
              <h3>
                {new Date(`${group.date}T12:00:00`).toLocaleDateString(
                  undefined,
                  {
                    weekday: "long",
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  },
                )}
              </h3>
              <span>{t("recordsCount", { count: group.entries.length })}</span>
            </header>
            <ul className="journal-history-list">
              {group.entries.map((entry) => (
                <li key={entry.id}>
                  <button
                    className="journal-entry-card"
                    onClick={() => setSelectedEntryId(entry.id)}
                    type="button"
                  >
                    <span className="journal-entry-type">
                      <span aria-hidden="true">
                        {actionIcons[entry.type] ?? "✨"}
                      </span>
                      {labels[entry.type] ?? entry.type}
                    </span>
                    <span className="journal-entry-content">
                      <strong>
                        {detailSummary(entry) || t("recordDetails")}
                      </strong>
                      <span>
                        {entry.childId
                          ? (children.find(
                              (child) => child.id === entry.childId,
                            )?.name ?? t("familyLevel"))
                          : t("familyLevel")}
                        {" · "}
                        {t("loggedBy")} {entry.createdByDisplayName ?? ""}
                      </span>
                    </span>
                    <span className="journal-entry-time">
                      {new Date(entry.startedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span className="journal-entry-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {deletedEntries.length > 0 && (
        <div
          className="journal-deleted"
          hidden={activeTab !== "history" || historyView !== "timeline"}
        >
          <h3>{t("recentlyDeleted")}</h3>
          <ul>
            {deletedEntries.map((entry) => (
              <li key={entry.id}>
                <span>
                  <span aria-hidden="true">
                    {actionIcons[entry.type] ?? "✨"}{" "}
                  </span>
                  {labels[entry.type] ?? entry.type} ·{" "}
                  {new Date(entry.startedAt).toLocaleString()}
                </span>
                <button
                  className="portal-inline-button"
                  disabled={busy}
                  onClick={() => void restoreEntry(entry)}
                  type="button"
                >
                  {t("restoreChild")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <dialog
        aria-labelledby="journal-entry-detail-title"
        className="journal-detail-dialog"
        onClose={() => setSelectedEntryId(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setSelectedEntryId(null);
        }}
        ref={detailDialogRef}
      >
        {selectedEntry && (
          <div className="journal-detail">
            <header className="journal-detail-header">
              <div>
                <p className="portal-kicker">
                  <span aria-hidden="true">
                    {actionIcons[selectedEntry.type] ?? "✨"}{" "}
                  </span>
                  {labels[selectedEntry.type] ?? selectedEntry.type}
                </p>
                <h2 id="journal-entry-detail-title">
                  {detailSummary(selectedEntry) ||
                    labels[selectedEntry.type] ||
                    selectedEntry.type}
                </h2>
                <p>
                  {selectedEntry.childId
                    ? (children.find(
                        (child) => child.id === selectedEntry.childId,
                      )?.name ?? t("familyLevel"))
                    : t("familyLevel")}
                </p>
              </div>
              <button
                aria-label={t("close")}
                className="journal-detail-close"
                onClick={() => setSelectedEntryId(null)}
                type="button"
              >
                ×
              </button>
            </header>
            <div className="journal-detail-summary">
              <span>{t("recordedAt")}</span>
              <strong>
                {new Date(selectedEntry.startedAt).toLocaleString()}
              </strong>
            </div>
            {selectedEntry.details.autoStopped === true && (
              <p className="portal-message" role="note">
                {t("timerAutoStopped")}
              </p>
            )}
            <dl className="journal-detail-grid">
              <div>
                <dt>{t("recordedBy")}</dt>
                <dd>{selectedEntry.createdByDisplayName ?? ""}</dd>
              </div>
              <div>
                <dt>{t("entryStatus")}</dt>
                <dd>
                  {selectedEntry.status === "running"
                    ? t("timerRunning")
                    : selectedEntry.status === "paused"
                      ? t("paused")
                      : t("completed")}
                </dd>
              </div>
              {(selectedEntry.durationSec !== null ||
                selectedEntry.status === "running" ||
                selectedEntry.status === "paused") && (
                <div>
                  <dt>{t("duration")}</dt>
                  <dd>{formatElapsed(elapsed(selectedEntry))}</dd>
                </div>
              )}
              {selectedEntry.updatedBy !== selectedEntry.createdBy && (
                <div>
                  <dt>{t("lastEditedBy")}</dt>
                  <dd>{selectedEntry.updatedByDisplayName ?? ""}</dd>
                </div>
              )}
              {selectedEntry.note && (
                <div className="journal-detail-note">
                  <dt>{t("note")}</dt>
                  <dd>{selectedEntry.note}</dd>
                </div>
              )}
            </dl>
            {history?.id === selectedEntry.id && (
              <div className="journal-detail-audit">
                <h3>{t("history")}</h3>
                <ul>
                  {history.items.map((item, index) => (
                    <li key={`${item.at}-${index}`}>
                      <strong>{item.actorDisplayName}</strong> · {item.action} ·{" "}
                      {new Date(item.at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <footer className="journal-detail-actions">
              <div>
                {selectedEntry.status === "completed" &&
                  types.some((type) => type === selectedEntry.type) && (
                    <button
                      className="portal-secondary"
                      disabled={busy}
                      onClick={() => editEntry(selectedEntry)}
                      type="button"
                    >
                      {t("editChild")}
                    </button>
                  )}
                <button
                  className="portal-secondary"
                  disabled={busy}
                  onClick={() => void openHistory(selectedEntry)}
                  type="button"
                >
                  {t("history")}
                </button>
                {selectedEntry.status === "completed" && (
                  <button
                    className="portal-secondary"
                    disabled={busy}
                    onClick={() => {
                      setSelectedEntryId(null);
                      setActiveTab("record");
                      void duplicate(selectedEntry);
                    }}
                    type="button"
                  >
                    {t("duplicate")}
                  </button>
                )}
                {selectedEntry.status === "running" &&
                  selectedEntry.type === "breastfeed" && (
                    <button
                      className="portal-secondary"
                      disabled={busy}
                      onClick={() => void timerAction(selectedEntry, "switch")}
                      type="button"
                    >
                      {t("switchSide")}
                    </button>
                  )}
                {selectedEntry.status === "running" && (
                  <button
                    className="portal-secondary"
                    disabled={busy}
                    onClick={() => void timerAction(selectedEntry, "pause")}
                    type="button"
                  >
                    {t("pauseTimer")}
                  </button>
                )}
                {selectedEntry.status === "paused" && (
                  <button
                    className="portal-secondary"
                    disabled={busy}
                    onClick={() => void timerAction(selectedEntry, "resume")}
                    type="button"
                  >
                    {t("resumeTimer")}
                  </button>
                )}
                {(selectedEntry.status === "running" ||
                  selectedEntry.status === "paused") && (
                  <button
                    className="portal-secondary"
                    disabled={busy}
                    onClick={() => void stop(selectedEntry)}
                    type="button"
                  >
                    {t("stopTimer")}
                  </button>
                )}
                <button
                  className="portal-secondary journal-detail-delete"
                  disabled={busy}
                  onClick={() => {
                    setSelectedEntryId(null);
                    void remove(selectedEntry);
                  }}
                  type="button"
                >
                  {t("deleteChild")}
                </button>
              </div>
              <button
                className="portal-secondary"
                onClick={() => setSelectedEntryId(null)}
                type="button"
              >
                {t("close")}
              </button>
            </footer>
          </div>
        )}
      </dialog>
    </section>
  );
}
