import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import {
  estimateServerClockOffsetMs,
  QUICK_LOG_ACTIONS,
  timerLimitsMs,
} from "@familycradle/shared";
import type { QuickLogAction } from "@familycradle/shared";
import { ActiveTimersBar } from "./ActiveTimersBar";
import { EntryDetailDialog } from "./EntryDetailDialog";
import { PumpingAmount } from "./PumpingAmount";
import { ScheduleChecklist } from "./ScheduleChecklist";
import { TimelineHistory } from "./TimelineHistory";
import { ActivityIcon } from "../../components/ActivityIcon";
import type {
  CareScheduleCheckItem,
  CareScheduleItem,
} from "../family/familyApi";
import {
  enqueueMutation,
  flushOutbox,
  isRetryableFailure,
  listPendingMutations,
  loadFamilySnapshot,
  mergeOptimisticRecords,
  saveFamilySnapshot,
} from "../../lib/offlineCache";
import type { OfflineMutation } from "../../lib/offlineCache";
import {
  api,
  breastfeedEditedStart,
  breastfeedManualDuration,
  familyDateInTz,
  formatElapsed,
  incrementBreastfeedMinutes,
  incrementPumpingAmount,
  JournalApiError,
  localDate,
  localDateTimeInput,
  sleepDurationBetween,
  sleepLocations,
  sleepMethods,
  sleepQualities,
  types,
  uuidV7,
} from "./journalHelpers";
import type { Child, Entry, HistoryItem, SyncResponse } from "./journalHelpers";

export {
  breastfeedEditedStart,
  breastfeedManualDuration,
  incrementBreastfeedMinutes,
  incrementPumpingAmount,
  sleepDurationBetween,
};

type TodayHealthSummary = {
  milkTarget: {
    targetMl: number | null;
    consumedMlToday: number;
    feedingCountToday: number;
    progressPercent: number | null;
    feedingMode: "breastmilk" | "formula" | "mixed";
  };
  wakeWindow: {
    windowMinMinutes: number;
    windowMaxMinutes: number;
    suggestedStart: string | null;
    suggestedEnd: string | null;
  };
};

export function Journal({
  familyId,
  children,
  pumpingSideMode,
  quickBottleMl,
  quickLogActions = [...QUICK_LOG_ACTIONS],
  defaultChildId,
  familyTimezone,
  initialTab,
  onOpenSettings,
}: {
  familyId: string;
  children: Child[];
  pumpingSideMode: "combined" | "separate";
  quickBottleMl: number[];
  quickLogActions?: QuickLogAction[];
  defaultChildId: string | null;
  familyTimezone: string;
  members: Array<{
    userId: string;
    displayName: string;
    role: "mom" | "dad" | "caregiver";
  }>;
  initialTab?: "record" | "timeline";
  onOpenSettings?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const timeLocale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const [searchParams, setSearchParams] = useSearchParams();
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
  const [activeTab, setActiveTab] = useState<"record" | "timeline">(
    initialTab ?? "record",
  );
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  if (initialTab !== undefined && prevInitialTab !== initialTab) {
    setPrevInitialTab(initialTab);
    setActiveTab(initialTab);
  }
  const [entries, setEntries] = useState<Entry[]>([]);
  const [deletedEntries, setDeletedEntries] = useState<Entry[]>([]);
  const [schedules, setSchedules] = useState<CareScheduleItem[]>([]);
  const [scheduleChecks, setScheduleChecks] = useState<CareScheduleCheckItem[]>(
    [],
  );
  const [pendingMutations, setPendingMutations] = useState<OfflineMutation[]>(
    [],
  );
  const [syncOffline, setSyncOffline] = useState(false);
  const hydratedCacheRef = useRef(false);
  const [selectedChildrenState, setSelectedChildren] = useState<string[]>(
    () => {
      return defaultChild ? [defaultChild.id] : [];
    },
  );
  const validSelectedChildren = selectedChildrenState.filter((id) =>
    children.some((child) => child.id === id),
  );
  const selectedChildren =
    validSelectedChildren.length > 0
      ? validSelectedChildren
      : defaultChild
        ? [defaultChild.id]
        : [];
  const [kind, setKind] = useState<(typeof types)[number] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [healthSummary, setHealthSummary] = useState<{
    childId: string;
    data: TodayHealthSummary;
  } | null>(null);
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
  const [selectedDate, setSelectedDate] = useState(() =>
    familyDateInTz(familyTimezone),
  );
  const [selectedTypes, setSelectedTypes] = useState<string[]>([...types]);
  const [newestFirst, setNewestFirst] = useState(true);
  const [timelineSearch, setTimelineSearch] = useState("");
  const [timelineDate, setTimelineDate] = useState("");
  const syncRevision = useRef(0);
  const syncInFlightRef = useRef(false);
  const undoTimeoutRef = useRef<number | null>(null);
  const pickerDialogRef = useRef<HTMLDialogElement>(null);
  const detailDialogRef = useRef<HTMLDialogElement>(null);
  const formDialogRef = useRef<HTMLDialogElement>(null);

  const scheduleUndoClear = useCallback(
    (
      action:
        { kind: "deleted"; entry: Entry } | { kind: "quick"; ids: string[] },
    ) => {
      if (undoTimeoutRef.current !== null) {
        window.clearTimeout(undoTimeoutRef.current);
      }
      undoTimeoutRef.current = window.setTimeout(() => {
        undoTimeoutRef.current = null;
        setRecentAction((current) => (current === action ? null : current));
      }, 5000);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (undoTimeoutRef.current !== null) {
        window.clearTimeout(undoTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onOpenQuickPicker = () => {
      setActiveTab("record");
      setPickerOpen(true);
    };
    window.addEventListener(
      "familycradle:open-quick-picker",
      onOpenQuickPicker,
    );
    return () => {
      window.removeEventListener(
        "familycradle:open-quick-picker",
        onOpenQuickPicker,
      );
    };
  }, []);

  const quickParam = searchParams.get("quick");
  useEffect(() => {
    if (!quickParam) return;
    const timer = window.setTimeout(() => {
      setActiveTab("record");
      if (
        quickParam === "bottle" ||
        quickParam === "diaper" ||
        quickParam === "sleep"
      ) {
        setEditingEntry(null);
        setKind(quickParam);
        setNoteOpen(false);
        setSelectedFoodIds([]);
        setDiaperColor("");
        const nextTime = localDateTimeInput();
        setDefaultTime(nextTime);
        setTimeValue(nextTime);
        if (quickParam === "sleep") {
          setSleepMode("running");
          setSleepEndTime("");
          setSleepEndError(false);
          setSleepDetailsOpen(false);
        }
      } else {
        setPickerOpen(true);
      }
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("quick");
          return next;
        },
        { replace: true },
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [quickParam, setSearchParams]);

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

  const isRetryableApiError = useCallback((error: unknown) => {
    if (error instanceof JournalApiError) {
      return isRetryableFailure(error.status);
    }
    return true;
  }, []);

  const refreshPending = useCallback(async () => {
    const items = await listPendingMutations(familyId);
    setPendingMutations(items);
  }, [familyId]);

  useEffect(() => {
    let active = true;
    hydratedCacheRef.current = false;
    void Promise.all([
      loadFamilySnapshot(familyId),
      listPendingMutations(familyId),
    ]).then(([snapshot, pending]) => {
      if (!active) return;
      setPendingMutations(pending);
      if (!snapshot) return;
      hydratedCacheRef.current = true;
      if (Array.isArray(snapshot.entries)) {
        setEntries(snapshot.entries as Entry[]);
      }
      if (Array.isArray(snapshot.deletedEntries)) {
        setDeletedEntries(snapshot.deletedEntries as Entry[]);
      }
      if (Array.isArray(snapshot.schedules)) {
        setSchedules(snapshot.schedules as CareScheduleItem[]);
      }
      if (Array.isArray(snapshot.checks)) {
        setScheduleChecks(snapshot.checks as CareScheduleCheckItem[]);
      }
    });
    return () => {
      active = false;
    };
  }, [familyId]);

  const refresh = useCallback(async () => {
    const expired = await api<{ stopped: number }>(
      `/api/families/${familyId}/timers/expire`,
      "POST",
      {},
      observeServerDate,
    );
    if (expired.stopped > 0) setMessage(tRef.current("timersAutoStopped"));
    const [response, deleted, schedulesRes, pending] = await Promise.all([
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
      api<{
        schedules?: CareScheduleItem[];
        checks?: CareScheduleCheckItem[];
      }>(
        `/api/families/${familyId}/schedules`,
        "GET",
        undefined,
        observeServerDate,
      ).catch(() => ({ schedules: [], checks: [] })),
      listPendingMutations(familyId),
    ]);
    const nextSchedules = Array.isArray(schedulesRes?.schedules)
      ? schedulesRes.schedules
      : [];
    const nextChecks = Array.isArray(schedulesRes?.checks)
      ? schedulesRes.checks
      : [];
    setEntries(response.items);
    setDeletedEntries(deleted.items);
    setSchedules(nextSchedules);
    setScheduleChecks(nextChecks);
    setPendingMutations(pending);
    setSyncOffline(false);
    hydratedCacheRef.current = true;
    void saveFamilySnapshot(familyId, {
      entries: response.items,
      deletedEntries: deleted.items,
      schedules: nextSchedules,
      checks: nextChecks,
      rev: syncRevision.current,
    });
  }, [familyId, observeServerDate]);
  const sync = useCallback(async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    let hasMore = true;
    let changed = false;
    try {
      const queued = await listPendingMutations(familyId);
      if (queued.length > 0) {
        const flushed = await flushOutbox({ familyId });
        if (flushed.flushed > 0) changed = true;
        if (flushed.dropped.length > 0) {
          setMessage(flushed.dropped[0]!.message);
        }
        await refreshPending();
        if (flushed.networkError) {
          setSyncOffline(true);
          return;
        }
      }
      while (hasMore) {
        const previousRevision = syncRevision.current;
        const response = await api<SyncResponse>(
          `/api/families/${familyId}/sync?since=${previousRevision}`,
          "GET",
          undefined,
          observeServerDate,
        );
        syncRevision.current = Math.max(previousRevision, response.rev);
        changed ||= response.items.length > 0;
        if (response.hasMore && response.rev <= previousRevision) {
          throw new Error("Family sync pagination did not advance.");
        }
        hasMore = response.hasMore;
      }
      setSyncOffline(false);
    } finally {
      syncInFlightRef.current = false;
      if (changed) await refresh();
    }
  }, [familyId, observeServerDate, refresh, refreshPending]);
  useEffect(() => {
    syncRevision.current = 0;
    const handleSyncError = (error: unknown) => {
      if (isRetryableApiError(error)) {
        setSyncOffline(true);
        if (!hydratedCacheRef.current) {
          setMessage(tRef.current("requestError"));
        }
      } else {
        setMessage(tRef.current("requestError"));
      }
    };
    const poll = () => {
      if (!document.hidden) void sync().catch(handleSyncError);
    };
    const onVisibility = () => {
      if (!document.hidden) void sync().catch(handleSyncError);
    };
    const initial = window.setTimeout(poll, 0);
    const timer = window.setInterval(poll, 5000);
    window.addEventListener("focus", poll);
    window.addEventListener("online", poll);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
      window.removeEventListener("online", poll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isRetryableApiError, sync]);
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
        void refresh().catch(() => setMessage(tRef.current("requestError")));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [entries, refresh, serverOffsetMs]);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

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
      const chosenLastSide =
        manual && (leftSec === 0 || rightSec === 0)
          ? leftSec > 0
            ? "left"
            : "right"
          : data("lastSide");
      details = {
        ...(chosenLastSide ? { lastSide: chosenLastSide } : {}),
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
      const medicineName = String(details.name ?? "")
        .trim()
        .toLocaleLowerCase();
      const medicineChildIds = selectedChildren;
      const duplicate = entries.some((entry) => {
        if (
          entry.type !== "medicine" ||
          !medicineChildIds.includes(entry.childId ?? "") ||
          String(entry.details.name ?? "")
            .trim()
            .toLocaleLowerCase() !== medicineName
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
      const payload = {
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
      };
      try {
        const result = await api<{
          allergyWatch?: boolean;
          commonAllergenNames?: string[];
          diaperDoctorNote?: boolean;
        }>(`/api/families/${familyId}/logs`, "POST", payload);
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
      } catch (postError) {
        if (isRetryableApiError(postError)) {
          const optimisticEntry: Entry = {
            id: baseId,
            type: kind,
            childId: kind === "pumping" ? null : (targets[0] ?? null),
            startedAt,
            endedAt: endedAt ?? null,
            status:
              kind === "sleep" && sleepMode === "running"
                ? "running"
                : "completed",
            amountMl: amountMl ?? null,
            details: payload.details,
            note: payload.note,
            createdBy: "local",
            updatedBy: "local",
            version: 1,
            durationSec: endedAt
              ? Math.max(
                  0,
                  Math.floor(
                    (Date.parse(endedAt) - Date.parse(startedAt)) / 1000,
                  ),
                )
              : null,
          };
          await enqueueMutation({
            id: baseId,
            familyId,
            url: `/api/families/${familyId}/logs`,
            method: "POST",
            body: payload,
            optimistic: {
              kind: "log",
              record: optimisticEntry as unknown as Record<string, unknown>,
            },
          });
          await refreshPending();
          setSyncOffline(true);
          setKind(null);
          setMessage(t("savedOfflineQueued"));
          return;
        }
        throw postError;
      }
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
  const formatTime = (value: string | Date) =>
    new Date(value).toLocaleTimeString(timeLocale, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  const formatTimeAgo = (value: string | Date) => {
    const ms = typeof value === "string" ? Date.parse(value) : value.valueOf();
    if (!Number.isFinite(ms)) return "";
    const diffMin = Math.max(0, Math.floor((serverNow - ms) / 60_000));
    if (diffMin < 1) return t("justNow");
    if (diffMin < 60) return t("timeAgoMinutes", { minutes: diffMin });
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    const duration = m > 0 ? `${h}h ${m}m` : `${h}h`;
    return t("timeAgoHours", { duration });
  };
  const formatDateTime = (value: string | Date) =>
    new Date(value).toLocaleString(timeLocale, {
      dateStyle: "medium",
      timeStyle: "short",
      hour12: false,
    });
  function detailSummary(entry: Entry) {
    const d = entry.details;
    if (entry.type === "bottle")
      return `${entry.amountMl ?? 0} ml · ${d.milkType === "asip" ? "ASI" : d.milkType === "formula" ? t("formula") : d.milkType === "mixed" ? t("mixedMilk") : ""}`;
    if (entry.type === "breastfeed") return breastfeedSummary(entry);
    if (entry.type === "diaper")
      return [
        typeof d.kind === "string"
          ? t(`diaperKind_${d.kind}`, { defaultValue: d.kind })
          : "",
        typeof d.color === "string" && d.color
          ? t(`diaperColor_${d.color}`, { defaultValue: d.color })
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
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
      return [
        typeof d.mealType === "string"
          ? t(`mealType_${d.mealType}`, { defaultValue: d.mealType })
          : "",
        typeof d.texture === "string"
          ? t(`texture_${d.texture}`, { defaultValue: d.texture })
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
    if (entry.type === "pumping") return `${entry.amountMl ?? 0} ml`;
    if (entry.type === "medicine") {
      const unitLabel =
        typeof d.unit === "string"
          ? t(`medUnit_${d.unit}`, { defaultValue: d.unit })
          : "";
      return `${String(d.name ?? "")} · ${String(d.dose ?? "")} ${unitLabel}`;
    }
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
    const id = uuidV7();
    const startedAt = new Date().toISOString();
    const details =
      type === "bottle"
        ? { milkType: "asip" }
        : { kind: amountMl === undefined ? "wet" : "pup" };
    const payload = {
      id,
      childId: selectedChildren[0],
      ...(selectedChildren.length > 1
        ? { childIds: selectedChildren, batchId: id }
        : {}),
      type,
      startedAt,
      ...(type === "bottle" ? { amountMl } : {}),
      details,
      source: "quick" as const,
    };
    try {
      const result = await api<{ items: Entry[] }>(
        `/api/families/${familyId}/logs`,
        "POST",
        payload,
      );
      const action = {
        kind: "quick" as const,
        ids: result.items.map((entry) => entry.id),
      };
      setRecentAction(action);
      setMessage(t("quickSaved"));
      await refresh();
      scheduleUndoClear(action);
    } catch (error) {
      if (isRetryableApiError(error)) {
        const optimisticEntry: Entry = {
          id,
          type,
          childId: selectedChildren[0] ?? null,
          startedAt,
          endedAt: startedAt,
          status: "completed",
          amountMl: type === "bottle" ? (amountMl ?? null) : null,
          details,
          note: null,
          createdBy: "local",
          updatedBy: "local",
          version: 1,
          durationSec: null,
        };
        await enqueueMutation({
          id,
          familyId,
          url: `/api/families/${familyId}/logs`,
          method: "POST",
          body: payload,
          optimistic: {
            kind: "log",
            record: optimisticEntry as unknown as Record<string, unknown>,
          },
        });
        await refreshPending();
        setSyncOffline(true);
        setMessage(t("savedOfflineQueued"));
      } else {
        setMessage(t("requestError"));
      }
    } finally {
      setBusy(false);
    }
  }
  async function startQuickTimer(type: "sleep" | "breastfeed") {
    if (selectedChildren.length === 0) {
      setMessage(t("selectChild"));
      return;
    }
    setBusy(true);
    setMessage("");
    const id = uuidV7();
    const startedAt = new Date().toISOString();
    const payload = {
      id,
      childId: selectedChildren[0],
      ...(selectedChildren.length > 1
        ? { childIds: selectedChildren, batchId: id }
        : {}),
      type,
      startedAt,
      details:
        type === "sleep"
          ? { category: sleepCategoryDefault }
          : { lastSide: nextSide },
      source: "quick" as const,
    };
    try {
      await api(`/api/families/${familyId}/logs`, "POST", payload);
      setMessage(t("timerStarted"));
      await refresh();
    } catch (error) {
      if (isRetryableApiError(error)) {
        const optimisticEntry: Entry = {
          id,
          type,
          childId: selectedChildren[0] ?? null,
          startedAt,
          endedAt: null,
          status: "running",
          amountMl: null,
          details: payload.details,
          note: null,
          createdBy: "local",
          updatedBy: "local",
          version: 1,
          durationSec: null,
        };
        await enqueueMutation({
          id,
          familyId,
          url: `/api/families/${familyId}/logs`,
          method: "POST",
          body: payload,
          optimistic: {
            kind: "log",
            record: optimisticEntry as unknown as Record<string, unknown>,
          },
        });
        await refreshPending();
        setSyncOffline(true);
        setMessage(t("savedOfflineQueued"));
      } else {
        setMessage(t("requestError"));
      }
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
      scheduleUndoClear(action);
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
  async function permanentDeleteEntry(entry: Entry) {
    if (!window.confirm(t("confirmPermanentDelete"))) return;
    setBusy(true);
    try {
      await api(`/api/logs/${entry.id}/permanent`, "DELETE");
      await refresh();
    } catch {
      setMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  const displayedEntries = mergeOptimisticRecords(
    entries,
    pendingMutations,
    "log",
  );
  const displayedChecks = mergeOptimisticRecords(
    scheduleChecks,
    pendingMutations,
    "schedule-check",
  );

  const dayEntries = displayedEntries.filter((entry) => {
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
        : familyDateInTz(familyTimezone, startedAt) === selectedDate;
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
  const hasRunningSleep = runningTimers.some(
    (entry) =>
      entry.type === "sleep" &&
      (selectedChildren.length === 0 ||
        (entry.childId !== null && selectedChildren.includes(entry.childId))),
  );
  const hasRunningBreastfeed = runningTimers.some(
    (entry) =>
      entry.type === "breastfeed" &&
      (selectedChildren.length === 0 ||
        (entry.childId !== null && selectedChildren.includes(entry.childId))),
  );
  const latestCompletedSleep = entries.find(
    (entry) =>
      entry.type === "sleep" &&
      entry.status === "completed" &&
      entry.endedAt &&
      (selectedChildren.length === 0 ||
        (entry.childId !== null && selectedChildren.includes(entry.childId))),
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
  const selectedChildId = selectedChild?.id;
  const mpasiUnderSixMonths = (() => {
    if (!selectedChild) return false;
    const dob = new Date(`${selectedChild.dateOfBirth}T00:00:00`);
    const months = (clock - dob.valueOf()) / (30.44 * 24 * 3600 * 1000);
    return months < 6;
  })();
  const currentHealthSummary =
    healthSummary && healthSummary.childId === selectedChildId
      ? healthSummary.data
      : null;
  const recentTodayEntries = [...dayEntries]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 5);
  const normalizedSearch = timelineSearch.trim().toLocaleLowerCase();
  const visibleEntries = entries
    .filter((entry) => {
      if (!selectedTypes.includes(entry.type)) return false;
      if (
        selectedChildren.length > 0 &&
        entry.childId !== null &&
        !selectedChildren.includes(entry.childId)
      ) {
        return false;
      }
      if (
        timelineDate &&
        localDate(new Date(entry.startedAt)) !== timelineDate
      ) {
        return false;
      }
      if (normalizedSearch) {
        const childName = entry.childId
          ? (children.find((c) => c.id === entry.childId)?.name ?? "")
          : "";
        const haystack = [
          labels[entry.type] ?? entry.type,
          detailSummary(entry),
          entry.note ?? "",
          childName,
          entry.createdByDisplayName ?? "",
        ]
          .join(" ")
          .toLocaleLowerCase();
        if (!haystack.includes(normalizedSearch)) return false;
      }
      return true;
    })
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
    const dialog = pickerDialogRef.current;
    if (!dialog) return;
    if (pickerOpen && activeTab === "record" && !dialog.open)
      dialog.showModal();
    else if ((!pickerOpen || activeTab !== "record") && dialog.open)
      dialog.close();
  }, [pickerOpen, activeTab]);

  useEffect(() => {
    if (activeTab !== "record" || !selectedChildId) return;
    let active = true;
    void fetch(`/api/children/${selectedChildId}/health-summary`, {
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: Partial<TodayHealthSummary> | null) => {
        if (!active) return;
        if (payload?.milkTarget && payload?.wakeWindow) {
          setHealthSummary({
            childId: selectedChildId,
            data: payload as TodayHealthSummary,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [activeTab, selectedChildId, entries]);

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
      aria-label={t(activeTab === "timeline" ? "timeline" : "newRecord")}
    >
      <div className="journal-heading">
        <div>
          <p className="portal-kicker">
            {t(activeTab === "record" ? "today" : "timelineNav")}
          </p>
          <h2>
            {activeTab === "record"
              ? selectedChild
                ? selectedChild.name
                : t("today")
              : t("timeline")}
          </h2>
          {(syncOffline || pendingMutations.length > 0) && (
            <p className="journal-sync-pill" role="status">
              {pendingMutations.length > 0
                ? t("offlinePendingSync", { count: pendingMutations.length })
                : t("offlineReconnecting")}
            </p>
          )}
        </div>
        <div className="journal-day-picker" hidden={activeTab !== "record"}>
          {selectedDate !== familyDateInTz(familyTimezone) && (
            <button
              className="journal-today-jump"
              type="button"
              onClick={() => setSelectedDate(familyDateInTz(familyTimezone))}
            >
              {t("backToToday")}
            </button>
          )}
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
          (activeTab === "record" || activeTab === "timeline") && (
            <div
              className="journal-child-pills"
              role="group"
              aria-label={t("logForChildren")}
            >
              {children.map((child) => {
                const isSelected =
                  selectedChildren.length === 1 &&
                  selectedChildren[0] === child.id;
                return (
                  <button
                    key={child.id}
                    type="button"
                    className="journal-child-pill"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedChildren([child.id])}
                  >
                    <span className="journal-child-pill-dot" aria-hidden="true">
                      {child.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span>{child.name}</span>
                  </button>
                );
              })}
              <button
                type="button"
                className="journal-child-pill"
                aria-pressed={selectedChildren.length === children.length}
                onClick={() =>
                  setSelectedChildren(children.map((child) => child.id))
                }
              >
                <span className="journal-child-pill-dot" aria-hidden="true">
                  ✦
                </span>
                <span>{t("allChildren")}</span>
              </button>
            </div>
          )}
      </div>
      {activeTab === "record" && children.length === 0 && (
        <div className="journal-empty-child">
          <p className="portal-muted">{t("insightsNoChild")}</p>
          {onOpenSettings && (
            <button
              className="portal-primary"
              onClick={onOpenSettings}
              type="button"
            >
              {t("addFirstChildCta")}
            </button>
          )}
        </div>
      )}
      <ActiveTimersBar
        runningTimers={runningTimers}
        visible={activeTab === "record"}
        labels={labels}
        childrenList={children}
        serverOffsetMs={serverOffsetMs}
        busy={busy}
        onStop={stop}
        onTimerAction={timerAction}
      />

      {activeTab === "record" && children.length > 0 && (
        <ScheduleChecklist
          familyId={familyId}
          selectedChild={selectedChild}
          selectedDate={selectedDate}
          familyTimezone={familyTimezone}
          serverNow={serverNow}
          entries={displayedEntries}
          schedules={schedules}
          checks={displayedChecks}
          quickBottleMl={quickBottleMl}
          pumpingSideMode={pumpingSideMode}
          busy={busy}
          onChanged={refresh}
          onOfflineQueued={async () => {
            await refreshPending();
            setSyncOffline(true);
            setMessage(t("savedOfflineQueued"));
          }}
          onOpenSettings={onOpenSettings}
          onSelectEntry={(entryId) => setSelectedEntryId(entryId)}
        />
      )}

      {activeTab === "record" &&
        children.length > 0 &&
        quickLogActions.length > 0 && (
          <section
            className="today-quick-panel"
            aria-label={t("quickStartTitle")}
          >
            {(quickLogActions.includes("bottle_shortcuts") ||
              quickLogActions.includes("quick_wet") ||
              quickLogActions.includes("quick_pup")) && (
              <div className="quick-instant-block">
                <span className="today-section-label">
                  <span aria-hidden="true">⚡</span> {t("quickInstantTitle")}
                </span>
                <div className="quick-instant-row">
                  {quickLogActions.includes("bottle_shortcuts") &&
                    quickBottleMl.map((ml) => (
                      <button
                        key={ml}
                        className="quick-instant-pill is-milk"
                        disabled={busy}
                        onClick={() => void quickLog("bottle", ml)}
                        type="button"
                      >
                        <ActivityIcon kind="bottle" size={16} />
                        {t("quickBottleAmount", { amount: ml })}
                      </button>
                    ))}
                  {quickLogActions.includes("quick_wet") && (
                    <button
                      className="quick-instant-pill is-diaper"
                      disabled={busy}
                      onClick={() => void quickLog("diaper")}
                      type="button"
                    >
                      <ActivityIcon kind="wet" size={16} />
                      {t("quickWet")}
                    </button>
                  )}
                  {quickLogActions.includes("quick_pup") && (
                    <button
                      className="quick-instant-pill is-diaper"
                      disabled={busy}
                      onClick={() => void quickLog("diaper", 1)}
                      type="button"
                    >
                      <ActivityIcon kind="pup" size={16} />
                      {t("quickPup")}
                    </button>
                  )}
                  {quickLogActions.includes("sleep") && !hasRunningSleep && (
                    <button
                      className="quick-instant-pill is-timer"
                      disabled={busy}
                      onClick={() => void startQuickTimer("sleep")}
                      type="button"
                    >
                      <ActivityIcon kind="sleep" size={16} />
                      {t("quickStartSleep")}
                    </button>
                  )}
                  {quickLogActions.includes("breastfeed") &&
                    !hasRunningBreastfeed && (
                      <button
                        className="quick-instant-pill is-timer"
                        disabled={busy}
                        onClick={() => void startQuickTimer("breastfeed")}
                        type="button"
                      >
                        <ActivityIcon kind="breastfeed" size={16} />
                        {t("quickStartNursing", { side: t(nextSide) })}
                      </button>
                    )}
                </div>
              </div>
            )}

            {(quickLogActions.includes("sleep") ||
              quickLogActions.includes("breastfeed") ||
              quickLogActions.includes("bottle") ||
              quickLogActions.includes("diaper") ||
              quickLogActions.includes("pumping") ||
              quickLogActions.includes("mpasi") ||
              quickLogActions.includes("medicine")) && (
              <div className="quick-activity-block">
                <span className="today-section-label">
                  {t("quickActivitiesTitle")}
                </span>
                <div className="quick-activity-grid">
                  {quickLogActions.includes("sleep") && (
                    <button
                      className="quick-activity-tile"
                      onClick={() => openSheet("sleep", null)}
                      type="button"
                    >
                      <span
                        className="quick-activity-icon is-sleep"
                        aria-hidden="true"
                      >
                        <ActivityIcon kind="sleep" size={20} />
                      </span>
                      <span>{labels.sleep}</span>
                    </button>
                  )}
                  {quickLogActions.includes("breastfeed") && (
                    <button
                      className="quick-activity-tile"
                      onClick={() => openSheet("breastfeed", null)}
                      type="button"
                    >
                      <span
                        className="quick-activity-icon is-dbf"
                        aria-hidden="true"
                      >
                        <ActivityIcon kind="breastfeed" size={20} />
                      </span>
                      <span>{labels.breastfeed}</span>
                      {lastSideUsed && (
                        <small className="quick-tile-hint">
                          {t("nextSideShort", { side: t(nextSide) })}
                        </small>
                      )}
                    </button>
                  )}
                  {quickLogActions.includes("bottle") && (
                    <button
                      className="quick-activity-tile"
                      onClick={() => openSheet("bottle", null)}
                      type="button"
                    >
                      <span
                        className="quick-activity-icon is-bottle"
                        aria-hidden="true"
                      >
                        <ActivityIcon kind="bottle" size={20} />
                      </span>
                      <span>{labels.bottle}</span>
                    </button>
                  )}
                  {quickLogActions.includes("diaper") && (
                    <button
                      className="quick-activity-tile"
                      onClick={() => openSheet("diaper", null)}
                      type="button"
                    >
                      <span
                        className="quick-activity-icon is-diaper"
                        aria-hidden="true"
                      >
                        <ActivityIcon kind="diaper" size={20} />
                      </span>
                      <span>{labels.diaper}</span>
                    </button>
                  )}
                  {quickLogActions.includes("pumping") && (
                    <button
                      className="quick-activity-tile"
                      onClick={() => openSheet("pumping", null)}
                      type="button"
                    >
                      <span
                        className="quick-activity-icon is-pumping"
                        aria-hidden="true"
                      >
                        <ActivityIcon kind="pumping" size={20} />
                      </span>
                      <span>{labels.pumping}</span>
                    </button>
                  )}
                  {quickLogActions.includes("mpasi") && (
                    <button
                      className="quick-activity-tile"
                      onClick={() => openSheet("mpasi", null)}
                      type="button"
                    >
                      <span
                        className="quick-activity-icon is-mpasi"
                        aria-hidden="true"
                      >
                        <ActivityIcon kind="mpasi" size={20} />
                      </span>
                      <span>{labels.mpasi}</span>
                    </button>
                  )}
                  {quickLogActions.includes("medicine") && (
                    <button
                      className="quick-activity-tile"
                      onClick={() => openSheet("medicine", null)}
                      type="button"
                    >
                      <span
                        className="quick-activity-icon is-medicine"
                        aria-hidden="true"
                      >
                        <ActivityIcon kind="medicine" size={20} />
                      </span>
                      <span>{labels.medicine}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

      {activeTab === "record" && children.length > 0 && (
        <section
          className="today-bento"
          aria-label={t("todayAtAGlance")}
        >
          <span className="today-section-label">{t("todayAtAGlance")}</span>
          <div className="today-bento-primary">
            <article className="today-bento-card">
              <div className="today-bento-head">
                <span className="quick-activity-icon is-bottle" aria-hidden="true">
                  <ActivityIcon kind="bottle" size={20} />
                </span>
                <div>
                  <h3>
                    {currentHealthSummary
                      ? t("milkTargetTitle")
                      : t("bottleTotal")}
                  </h3>
                  <small>
                    {latestOf("bottle")
                      ? `${t("lastEntry")}: ${formatTime(latestOf("bottle")!.startedAt)} · ${formatTimeAgo(latestOf("bottle")!.startedAt)}`
                      : t("noEntries")}
                  </small>
                </div>
              </div>
              {currentHealthSummary ? (
                currentHealthSummary.milkTarget.targetMl === null ? (
                  <strong className="today-bento-metric">
                    {t("feedingFrequency", {
                      count: currentHealthSummary.milkTarget.feedingCountToday,
                    })}
                  </strong>
                ) : (
                  <>
                    <strong className="today-bento-metric">
                      {currentHealthSummary.milkTarget.consumedMlToday} /{" "}
                      {currentHealthSummary.milkTarget.targetMl} ml
                    </strong>
                    <div
                      aria-label={t("milkTargetTitle")}
                      aria-valuemax={100}
                      aria-valuemin={0}
                      aria-valuenow={Math.min(
                        100,
                        Math.max(
                          0,
                          currentHealthSummary.milkTarget.progressPercent ?? 0,
                        ),
                      )}
                      className={`health-progress ${
                        (currentHealthSummary.milkTarget.progressPercent ?? 0) <
                        50
                          ? "neutral"
                          : (currentHealthSummary.milkTarget.progressPercent ??
                                0) < 100
                            ? "amber"
                            : "complete"
                      }`}
                      role="meter"
                    >
                      <span
                        style={{
                          width: `${Math.min(100, Math.max(0, currentHealthSummary.milkTarget.progressPercent ?? 0))}%`,
                        }}
                      />
                    </div>
                  </>
                )
              ) : (
                <strong className="today-bento-metric">{bottleMl} ml</strong>
              )}
            </article>

            <article className="today-bento-card">
              <div className="today-bento-head">
                <span className="quick-activity-icon is-sleep" aria-hidden="true">
                  <ActivityIcon kind="sleep" size={20} />
                </span>
                <div>
                  <h3>
                    {currentHealthSummary ? t("wakeWindowTitle") : t("sleep")}
                  </h3>
                  <small>
                    {latestSleep?.status === "running"
                      ? t("timerRunning")
                      : `${latestCompletedSleep?.endedAt ? `${t("awakeFor")} ${formatTimeAgo(latestCompletedSleep.endedAt)} · ` : ""}${t("sleep")}: ${formatElapsed(sleepTotal)}`}
                  </small>
                </div>
              </div>
              {currentHealthSummary ? (
                <>
                  {currentHealthSummary.wakeWindow.suggestedStart &&
                  currentHealthSummary.wakeWindow.suggestedEnd ? (
                    <strong className="today-bento-metric">
                      {formatTime(
                        currentHealthSummary.wakeWindow.suggestedStart,
                      )}{" "}
                      –{" "}
                      {formatTime(currentHealthSummary.wakeWindow.suggestedEnd)}
                    </strong>
                  ) : (
                    <strong className="today-bento-metric">
                      {currentHealthSummary.wakeWindow.windowMinMinutes}–
                      {currentHealthSummary.wakeWindow.windowMaxMinutes} min
                    </strong>
                  )}
                  <span className="today-bento-sub">
                    {t("wakeWindowRange", {
                      min: currentHealthSummary.wakeWindow.windowMinMinutes,
                      max: currentHealthSummary.wakeWindow.windowMaxMinutes,
                    })}
                  </span>
                </>
              ) : (
                <strong className="today-bento-metric">
                  {formatElapsed(sleepTotal)}
                </strong>
              )}
            </article>
          </div>

          <div className="today-mini-stats">
            <article className="today-mini-stat">
              <span className="today-mini-label">
                <ActivityIcon kind="breastfeed" size={14} /> DBF
              </span>
              <strong>
                {latestBreastfeed ? breastfeedSummary(latestBreastfeed) : "—"}
              </strong>
              <small>
                {latestBreastfeed
                  ? `${formatTime(latestBreastfeed.startedAt)} · ${formatTimeAgo(latestBreastfeed.startedAt)}`
                  : t("noEntries")}
              </small>
            </article>
            <article className="today-mini-stat">
              <span className="today-mini-label">
                <ActivityIcon kind="diaper" size={14} /> {t("diaperKind")}
              </span>
              <strong>
                {t("wet")}: {wetCount} · {t("pup")}: {pupCount}
              </strong>
              <small>
                {latestPup
                  ? `${t("lastPup")}: ${formatTime(latestPup.startedAt)} · ${formatTimeAgo(latestPup.startedAt)}`
                  : t("noEntries")}
              </small>
            </article>
            <article className="today-mini-stat">
              <span className="today-mini-label">
                <ActivityIcon kind="pumping" size={14} /> {t("pumping")}
              </span>
              <strong>{pumpTotal} ml</strong>
              <small>
                {dayEntries.filter((entry) => entry.type === "pumping").length}{" "}
                {t("sessions")}
              </small>
            </article>
            {nextMedicine && (
              <article className="today-mini-stat">
                <span className="today-mini-label">
                  <ActivityIcon kind="medicine" size={14} /> {t("medicineName")}
                </span>
                <strong>{String(nextMedicine.details.name)}</strong>
                <small>
                  {t("nextDoseAt")}:{" "}
                  {nextMedicineAt ? formatTime(nextMedicineAt) : "—"}
                </small>
              </article>
            )}
          </div>
        </section>
      )}

      <details
        className="journal-handover"
        hidden={activeTab !== "record" || children.length === 0}
      >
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
                  {formatTime(entry.startedAt)}
                  {` · ${t("loggedBy")} ${entry.createdByDisplayName ?? ""}`}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="portal-muted">{t("noEntries")}</p>
        )}
      </details>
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
      {message && !kind && (
        <p
          role="status"
          className={`portal-message${
            message === t("recordSaved") || message === t("quickSaved")
              ? " journal-success-message"
              : ""
          }`}
        >
          {(message === t("recordSaved") || message === t("quickSaved")) && (
            <span className="journal-success-mark" aria-hidden="true">
              ✓
            </span>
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
                    defaultValue={
                      editingEntry?.details.leftoverMl != null
                        ? String(editingEntry.details.leftoverMl)
                        : ""
                    }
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
                              {t("lastSideOptional")}
                              <select
                                name="lastSide"
                                value={lastSide}
                                onChange={(event) =>
                                  setLastSide(event.target.value)
                                }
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
                      <option key={v} value={v}>
                        {t(`diaperKind_${v}`)}
                      </option>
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
                        <option key={v} value={v}>
                          {t(`pupAmount_${v}`)}
                        </option>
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
                          <option key={v} value={v}>
                            {t(`consistency_${v}`)}
                          </option>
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
                      <option key={v} value={v}>
                        {t(`diaperColor_${v}`)}
                      </option>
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
                    <div
                      key={food.id}
                      className={`journal-food-row${
                        food.reactionStatus === "confirmed_avoid"
                          ? " journal-food-avoid"
                          : ""
                      }`}
                    >
                      <label>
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
                        <span>{food.name}</span>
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
                      </label>
                      <select
                        aria-label={`${food.name} — ${t("reactionStatus")}`}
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
                    </div>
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
                        <option key={v} value={v}>
                          {t(`mealType_${v}`)}
                        </option>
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
                      <option key={v} value={v}>
                        {t(`texture_${v}`)}
                      </option>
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
                        <option key={v} value={v}>
                          {t(`portion_${v}`)}
                        </option>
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
                      defaultValue={
                        editingEntry?.details.spoons != null
                          ? String(editingEntry.details.spoons)
                          : ""
                      }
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
                    <option value="none">{t("reactionKind_none")}</option>
                    {[
                      "ruam",
                      "muntah",
                      "diare",
                      "bengkak",
                      "gatal",
                      "lainnya",
                    ].map((v) => (
                      <option key={v} value={v}>
                        {t(`reactionKind_${v}`)}
                      </option>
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
                      defaultValue={
                        editingEntry?.details.dose != null
                          ? String(editingEntry.details.dose)
                          : ""
                      }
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
                        <option key={v} value={v}>
                          {t(`medUnit_${v}`)}
                        </option>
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
                      <option key={v} value={v}>
                        {t(`medRoute_${v}`)}
                      </option>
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
                    defaultValue={
                      editingEntry?.details.nextDoseInHours != null
                        ? String(editingEntry.details.nextDoseInHours)
                        : ""
                    }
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
      <dialog
        aria-labelledby="journal-picker-title"
        className="journal-detail-dialog journal-picker-dialog"
        onCancel={(event) => {
          event.preventDefault();
          setPickerOpen(false);
        }}
        ref={pickerDialogRef}
      >
        {pickerOpen && activeTab === "record" && (
          <div className="journal-sheet">
            <div className="journal-form-header">
              <h3 id="journal-picker-title">{t("pickActivityTitle")}</h3>
              <button
                aria-label={t("close")}
                className="journal-detail-close"
                onClick={() => setPickerOpen(false)}
                type="button"
              >
                ×
              </button>
            </div>
            <div className="journal-picker-grid">
              {types.map((type) => (
                <button
                  className={`portal-secondary journal-action-${type}`}
                  key={type}
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    openSheet(type, null);
                  }}
                >
                  <span className="journal-action-icon" aria-hidden="true">
                    <ActivityIcon kind={type} size={18} />
                  </span>
                  {labels[type]}
                </button>
              ))}
            </div>
          </div>
        )}
      </dialog>
      <section
        className="journal-recent-today"
        hidden={activeTab !== "record" || children.length === 0}
      >
        <div className="journal-recent-header">
          <h3>{t("recentTodayTitle")}</h3>
          <Link className="portal-inline-button" to="/timeline">
            {t("viewAllTimeline")} →
          </Link>
        </div>
        {recentTodayEntries.length > 0 ? (
          <ul className="journal-history-list">
            {recentTodayEntries.map((entry) => (
              <li key={entry.id}>
                <button
                  className="journal-entry-card"
                  onClick={() => setSelectedEntryId(entry.id)}
                  type="button"
                >
                  <span className="journal-entry-type" data-type={entry.type}>
                    <ActivityIcon kind={entry.type} size={15} />
                    {labels[entry.type] ?? entry.type}
                  </span>
                  <span className="journal-entry-content">
                    <strong>
                      {detailSummary(entry) || t("recordDetails")}
                    </strong>
                    <span>
                      {entry.childId
                        ? (children.find((child) => child.id === entry.childId)
                            ?.name ?? t("familyLevel"))
                        : t("familyLevel")}
                      {" · "}
                      {t("loggedBy")} {entry.createdByDisplayName ?? ""}
                    </span>
                  </span>
                  <span className="journal-entry-time">
                    {formatTime(entry.startedAt)}
                  </span>
                  <span className="journal-entry-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="portal-muted">{t("noEntries")}</p>
        )}
      </section>
      <TimelineHistory
        visible={activeTab === "timeline"}
        selectedTypes={selectedTypes}
        onToggleType={(type) =>
          setSelectedTypes((current) => {
            if (current.length === types.length) return [type];
            if (current.includes(type)) {
              const next = current.filter((value) => value !== type);
              return next.length === 0 ? [...types] : next;
            }
            return [...current, type];
          })
        }
        onSelectAllTypes={() => setSelectedTypes([...types])}
        searchQuery={timelineSearch}
        onSearchChange={setTimelineSearch}
        dateFilter={timelineDate}
        onDateFilterChange={setTimelineDate}
        newestFirst={newestFirst}
        onToggleOrder={() => setNewestFirst((value) => !value)}
        historyGroups={historyGroups}
        deletedEntries={deletedEntries}
        childrenList={children}
        labels={labels}
        timeLocale={timeLocale}
        busy={busy}
        detailSummary={detailSummary}
        formatTime={formatTime}
        formatDateTime={formatDateTime}
        onSelectEntry={setSelectedEntryId}
        onRestoreEntry={restoreEntry}
        onPermanentDeleteEntry={permanentDeleteEntry}
      />
      <EntryDetailDialog
        dialogRef={detailDialogRef}
        selectedEntry={selectedEntry}
        childrenList={children}
        labels={labels}
        history={history}
        busy={busy}
        serverOffsetMs={serverOffsetMs}
        detailSummary={detailSummary}
        elapsed={elapsed}
        formatTime={formatTime}
        formatDateTime={formatDateTime}
        onClose={() => setSelectedEntryId(null)}
        onEdit={editEntry}
        onOpenHistory={openHistory}
        onDuplicate={(entry) => {
          setSelectedEntryId(null);
          setActiveTab("record");
          void duplicate(entry);
        }}
        onTimerAction={timerAction}
        onStop={stop}
        onRemove={(entry) => {
          setSelectedEntryId(null);
          void remove(entry);
        }}
      />
    </section>
  );
}
