import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import {
  computeMedicinePlanDay,
  DEFAULT_ENABLED_MODULES,
  estimateServerClockOffsetMs,
  filterQuickLogActionsByModules,
  isLogTypeEnabled,
  isModuleEnabled,
  QUICK_LOG_ACTIONS,
  timerLimitsMs,
} from "@familycradle/shared";
import type {
  MedicineLogForPlan,
  MedicinePlanRecord,
  QuickLogAction,
  TrackableModule,
} from "@familycradle/shared";
import { formatCountdownShort } from "../growth/illnessHelpers";
import { ActiveTimersBar } from "./ActiveTimersBar";
import { AsipStashCard } from "./AsipStashCard";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import type { ConfirmDialogState } from "../../components/ConfirmDialog";
import { ActivityPickerDialog } from "./ActivityPickerDialog";
import { EntryDetailDialog } from "./EntryDetailDialog";
import { JournalEntryFormDialog } from "./JournalEntryFormDialog";
import { JournalHeader } from "./JournalHeader";
import { MedicineChecklistCard } from "./MedicineChecklistCard";
import { PoopQuickSheet } from "./PoopQuickSheet";
import { RecentTodayList } from "./RecentTodayList";
import { ScheduleChecklist } from "./ScheduleChecklist";
import { TimelineHistory } from "./TimelineHistory";
import { TodayGlanceSummary } from "./TodayGlanceSummary";
import { TodayQuickLogPanel } from "./TodayQuickLogPanel";
import { computeMedianFeedIntervalMs } from "./WeeklyTrendsStrip";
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
  incrementBreastfeedMinutes,
  incrementPumpingAmount,
  JournalApiError,
  localDate,
  sleepDurationBetween,
  types,
  uuidV7,
} from "./journalHelpers";
import type { Child, Entry, HistoryItem, SyncResponse } from "./journalHelpers";
import {
  computeSleepDurationForDay,
  formatBreastfeedSummary,
  formatClockTime,
  formatEntryDateTime,
  formatEntryDetailSummary,
  formatEntryElapsed,
  formatRelativeTimeAgo,
} from "./journalFormatting";
import type { TodayHealthSummary } from "./journalFormatting";

export {
  breastfeedEditedStart,
  breastfeedManualDuration,
  incrementBreastfeedMinutes,
  incrementPumpingAmount,
  sleepDurationBetween,
};

export function Journal({
  familyId,
  role = "mom",
  children,
  pumpingSideMode,
  quickBottleMl,
  quickLogActions = [...QUICK_LOG_ACTIONS],
  enabledModules = [...DEFAULT_ENABLED_MODULES],
  onEnableModule,
  defaultChildId,
  familyTimezone,
  initialTab,
  dailySection,
  onSelectActiveChild,
  onOpenSettings,
  onRunningTimersChange,
}: {
  familyId: string;
  role?: "mom" | "dad" | "caregiver";
  children: Child[];
  pumpingSideMode: "combined" | "separate";
  quickBottleMl: number[];
  quickLogActions?: QuickLogAction[];
  enabledModules?: TrackableModule[];
  onEnableModule?: (mod: TrackableModule) => Promise<void>;
  defaultChildId: string | null;
  familyTimezone: string;
  initialTab?: "record" | "timeline";
  dailySection?: "schedules" | "asip-stash" | "handover" | undefined;
  onSelectActiveChild?: ((childId: string) => void) | undefined;
  onOpenSettings?: (
    tab?: "children" | "modules" | "routines" | "members" | "account",
  ) => void;
  onRunningTimersChange?: (timers: Entry[], serverOffsetMs: number) => void;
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
    symptom: t("recordSymptom"),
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
  const [olderEntries, setOlderEntries] = useState<Entry[]>([]);
  const [hasMoreEntries, setHasMoreEntries] = useState(false);
  const [nextBeforeCursor, setNextBeforeCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const hasLoadedOlderRef = useRef(false);
  const hasActiveTimersRef = useRef(false);
  const [deletedEntries, setDeletedEntries] = useState<Entry[]>([]);
  const [schedules, setSchedules] = useState<CareScheduleItem[]>([]);
  const [scheduleChecks, setScheduleChecks] = useState<CareScheduleCheckItem[]>(
    [],
  );
  const [medicinePlans, setMedicinePlans] = useState<MedicinePlanRecord[]>([]);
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
  const [prevDefaultChildId, setPrevDefaultChildId] = useState(defaultChildId);
  if (defaultChildId !== prevDefaultChildId) {
    setPrevDefaultChildId(defaultChildId);
    if (defaultChildId && children.some((c) => c.id === defaultChildId)) {
      setSelectedChildren([defaultChildId]);
    }
  }
  const handleSelectChildren = (next: string[]) => {
    setSelectedChildren(next);
    if (next.length === 1 && next[0]) {
      onSelectActiveChild?.(next[0]);
    }
  };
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
  const [poopSheetOpen, setPoopSheetOpen] = useState(false);
  const [healthSummary, setHealthSummary] = useState<{
    childId: string;
    data: TodayHealthSummary;
  } | null>(null);
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(
    null,
  );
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
  const [selectedDate, setSelectedDate] = useState(() =>
    familyDateInTz(familyTimezone),
  );
  const [selectedTypes, setSelectedTypes] = useState<string[]>(() =>
    searchParams.get("filter") === "health"
      ? ["medicine", "symptom"]
      : [...types],
  );
  const filterParam = searchParams.get("filter");
  const [prevFilterParam, setPrevFilterParam] = useState(filterParam);
  if (filterParam !== prevFilterParam) {
    setPrevFilterParam(filterParam);
    if (filterParam === "health") {
      setSelectedTypes(["medicine", "symptom"]);
    } else if (!filterParam) {
      setSelectedTypes([...types]);
    }
  }
  const [newestFirst, setNewestFirst] = useState(true);
  const [timelineSearch, setTimelineSearch] = useState("");
  const [timelineDate, setTimelineDate] = useState("");
  const syncRevision = useRef(0);
  const syncInFlightRef = useRef(false);
  const undoTimeoutRef = useRef<number | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);
  const pickerDialogRef = useRef<HTMLDialogElement>(null);
  const detailDialogRef = useRef<HTMLDialogElement>(null);
  const formDialogRef = useRef<HTMLDialogElement>(null);

  function scheduleUndoClear(
    action:
      { kind: "deleted"; entry: Entry } | { kind: "quick"; ids: string[] },
  ) {
    if (undoTimeoutRef.current !== null) {
      window.clearTimeout(undoTimeoutRef.current);
    }
    undoTimeoutRef.current = window.setTimeout(() => {
      undoTimeoutRef.current = null;
      setRecentAction((current) => (current === action ? null : current));
    }, 5000);
  }

  useEffect(() => {
    return () => {
      if (undoTimeoutRef.current !== null) {
        window.clearTimeout(undoTimeoutRef.current);
      }
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
      toastTimeoutRef.current = null;
    }
    if (!message) return;
    toastTimeoutRef.current = window.setTimeout(() => {
      toastTimeoutRef.current = null;
      setMessage("");
    }, 5500);
  }, [message]);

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

  useEffect(() => {
    if (entries.length > 0) {
      window.dispatchEvent(new Event("familycradle:log-saved"));
    }
  }, [entries.length]);

  const refresh = useCallback(async () => {
    const expired = await api<{ stopped: number }>(
      `/api/families/${familyId}/timers/expire`,
      "POST",
      {},
      observeServerDate,
    );
    if (expired.stopped > 0) setMessage(tRef.current("timersAutoStopped"));
    const [response, deleted, schedulesRes, plansRes, pending] =
      await Promise.all([
        api<{
          items: Entry[];
          hasMore?: boolean;
          nextBefore?: string | null;
        }>(`/api/families/${familyId}/logs`, "GET", undefined, observeServerDate),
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
        api<{ items?: MedicinePlanRecord[] }>(
          `/api/families/${familyId}/medicine-plans`,
          "GET",
          undefined,
          observeServerDate,
        ).catch(() => ({ items: [] })),
        listPendingMutations(familyId),
      ]);
    const nextSchedules = Array.isArray(schedulesRes?.schedules)
      ? schedulesRes.schedules
      : [];
    const nextChecks = Array.isArray(schedulesRes?.checks)
      ? schedulesRes.checks
      : [];
    const nextPlans = Array.isArray(plansRes?.items) ? plansRes.items : [];
    setEntries(response.items);
    if (!hasLoadedOlderRef.current) {
      setHasMoreEntries(Boolean(response.hasMore));
      setNextBeforeCursor(response.nextBefore ?? null);
    }
    setDeletedEntries(deleted.items);
    setSchedules(nextSchedules);
    setScheduleChecks(nextChecks);
    setMedicinePlans(nextPlans);
    setPendingMutations(pending);
    setSyncOffline(false);
    hydratedCacheRef.current = true;
    void saveFamilySnapshot(familyId, {
      entries: response.items,
      deletedEntries: deleted.items,
      schedules: nextSchedules,
      checks: nextChecks,
      medicinePlans: nextPlans,
      rev: syncRevision.current,
    });
  }, [familyId, observeServerDate, setMessage, setSyncOffline]);
  const sync = useCallback(async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    let hasMore = true;
    let changed = false;
    const wasInitial = syncRevision.current === 0;
    const deltaItems: Array<{
      table: string;
      id: string;
      rev: number;
      row: unknown;
    }> = [];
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
        if (response.items.length > 0) {
          changed = true;
          deltaItems.push(
            ...(response.items as Array<{
              table: string;
              id: string;
              rev: number;
              row: unknown;
            }>),
          );
        }
        if (response.hasMore && response.rev <= previousRevision) {
          throw new Error("Family sync pagination did not advance.");
        }
        hasMore = response.hasMore;
      }
      setSyncOffline(false);
    } finally {
      syncInFlightRef.current = false;
      if (changed) {
        const canMergeDelta =
          !wasInitial &&
          deltaItems.length > 0 &&
          deltaItems.every(
            (item) =>
              item.table === "log_entry" ||
              item.table === "care_schedule" ||
              item.table === "care_schedule_check",
          );
        if (canMergeDelta) {
          const logDeltas = deltaItems.filter((i) => i.table === "log_entry");
          const scheduleDeltas = deltaItems.filter(
            (i) => i.table === "care_schedule",
          );
          const checkDeltas = deltaItems.filter(
            (i) => i.table === "care_schedule_check",
          );
          if (logDeltas.length > 0) {
            setEntries((current) => {
              const map = new Map(current.map((e) => [e.id, e]));
              for (const item of logDeltas) {
                const raw = item.row as Record<string, unknown> | null;
                if (!raw || typeof raw.id !== "string") continue;
                if (raw.deletedAt) {
                  map.delete(raw.id);
                  continue;
                }
                const existing = map.get(raw.id);
                let parsedDetails: Record<string, unknown> = {};
                if (typeof raw.details === "string") {
                  try {
                    parsedDetails = JSON.parse(raw.details) as Record<
                      string,
                      unknown
                    >;
                  } catch {
                    parsedDetails = existing?.details ?? {};
                  }
                } else if (raw.details && typeof raw.details === "object") {
                  parsedDetails = raw.details as Record<string, unknown>;
                }
                const createdByDisplayName =
                  existing?.createdByDisplayName ??
                  (typeof raw.createdByDisplayName === "string"
                    ? raw.createdByDisplayName
                    : undefined);
                const updatedByDisplayName =
                  existing?.updatedByDisplayName ??
                  (typeof raw.updatedByDisplayName === "string"
                    ? raw.updatedByDisplayName
                    : undefined);
                map.set(raw.id, {
                  ...(existing ?? {}),
                  ...(raw as unknown as Entry),
                  details: parsedDetails,
                  ...(createdByDisplayName ? { createdByDisplayName } : {}),
                  ...(updatedByDisplayName ? { updatedByDisplayName } : {}),
                });
              }
              return [...map.values()].sort((a, b) =>
                b.startedAt.localeCompare(a.startedAt),
              );
            });
          }
          if (scheduleDeltas.length > 0) {
            setSchedules((current) => {
              const map = new Map(current.map((s) => [s.id, s]));
              for (const item of scheduleDeltas) {
                const raw = item.row as
                  (CareScheduleItem & { deletedAt?: string | null }) | null;
                if (!raw?.id) continue;
                if (raw.deletedAt) map.delete(raw.id);
                else map.set(raw.id, raw);
              }
              return [...map.values()];
            });
          }
          if (checkDeltas.length > 0) {
            setScheduleChecks((current) => {
              const map = new Map(current.map((c) => [c.id, c]));
              for (const item of checkDeltas) {
                const raw = item.row as CareScheduleCheckItem | null;
                if (!raw?.id) continue;
                map.set(raw.id, raw);
              }
              return [...map.values()];
            });
          }
          void saveFamilySnapshot(familyId, { rev: syncRevision.current });
        } else {
          await refresh();
        }
      }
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
    let pollTimeout: number | null = null;
    const scheduleNextPoll = () => {
      const intervalMs = hasActiveTimersRef.current ? 5000 : 15000;
      pollTimeout = window.setTimeout(() => {
        poll();
        scheduleNextPoll();
      }, intervalMs);
    };
    scheduleNextPoll();
    window.addEventListener("focus", poll);
    window.addEventListener("online", poll);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(initial);
      if (pollTimeout !== null) window.clearTimeout(pollTimeout);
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
  async function stop(entry: Entry, offsetMinutes = 0) {
    setBusy(true);
    const rawEndMs = Date.now() + serverOffsetMs - offsetMinutes * 60_000;
    const minEndMs = Date.parse(entry.startedAt);
    const endedAt = new Date(Math.max(rawEndMs, minEndMs)).toISOString();
    try {
      await api(`/api/logs/${entry.id}/timer/stop`, "POST", { endedAt });
      await refresh();
      setMessage("");
    } catch (error) {
      if (isRetryableApiError(error)) {
        await enqueueMutation({
          id: uuidV7(),
          familyId,
          url: `/api/logs/${entry.id}/timer/stop`,
          method: "POST",
          body: { endedAt },
        });
        setEntries((current) =>
          current.map((item) =>
            item.id === entry.id
              ? { ...item, status: "completed", endedAt }
              : item,
          ),
        );
        await refreshPending();
        setSyncOffline(true);
        setMessage(t("savedOfflineQueued"));
      } else {
        await reportTimerError(error);
      }
    } finally {
      setBusy(false);
    }
  }
  async function timerAction(
    entry: Entry,
    action: "pause" | "resume" | "switch",
  ) {
    setBusy(true);
    const at = new Date(Date.now() + serverOffsetMs).toISOString();
    try {
      await api(`/api/logs/${entry.id}/timer/action`, "POST", { action, at });
      await refresh();
      setMessage("");
    } catch (error) {
      if (isRetryableApiError(error)) {
        await enqueueMutation({
          id: uuidV7(),
          familyId,
          url: `/api/logs/${entry.id}/timer/action`,
          method: "POST",
          body: { action, at },
        });
        setEntries((current) =>
          current.map((item) => {
            if (item.id !== entry.id) return item;
            const nextStatus = action === "pause" ? "paused" : "running";
            const nextDetails = { ...item.details };
            if (action === "switch" && item.type === "breastfeed") {
              nextDetails.lastSide =
                item.details.lastSide === "left" ? "right" : "left";
            }
            return { ...item, status: nextStatus, details: nextDetails };
          }),
        );
        await refreshPending();
        setSyncOffline(true);
        setMessage(t("savedOfflineQueued"));
      } else {
        await reportTimerError(error);
      }
    } finally {
      setBusy(false);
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
  const elapsed = (entry: Entry) => formatEntryElapsed(entry, serverNow);
  const sleepDurationForDay = (entry: Entry) =>
    computeSleepDurationForDay(entry, selectedDate, serverNow);
  const formatTime = (value: string | Date) =>
    formatClockTime(value, timeLocale);
  const formatTimeAgo = (value: string | Date) =>
    formatRelativeTimeAgo(value, serverNow, t);
  const formatDateTime = (value: string | Date) =>
    formatEntryDateTime(value, timeLocale);
  const detailSummary = (entry: Entry) =>
    formatEntryDetailSummary(entry, serverNow, t);
  const breastfeedSummary = (entry: Entry) =>
    formatBreastfeedSummary(entry, serverNow, t);
  async function duplicate(entry: Entry) {
    setBusy(true);
    try {
      const details: Record<string, unknown> = { ...entry.details };
      delete details.pauses;
      delete details.segments;
      delete details.autoStopped;
      if (entry.type === "mpasi") details.newFoodIds = [];
      if (entry.type === "medicine") delete details.slotTime;

      const isTimed =
        entry.type === "sleep" ||
        entry.type === "breastfeed" ||
        entry.type === "pumping";
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const origDurationMs = entry.endedAt
        ? Math.max(0, Date.parse(entry.endedAt) - Date.parse(entry.startedAt))
        : entry.durationSec != null
          ? Math.max(0, entry.durationSec * 1000)
          : 0;
      const startedAt =
        isTimed && origDurationMs > 0
          ? new Date(nowMs - origDurationMs).toISOString()
          : nowIso;
      const amountField =
        entry.type === "pumping"
          ? { amountMl: entry.amountMl ?? 0 }
          : entry.type === "bottle"
            ? { amountMl: entry.amountMl ?? 90 }
            : entry.type === "mpasi" && entry.amountMl !== null
              ? { amountMl: entry.amountMl }
              : {};

      await api(`/api/families/${familyId}/logs`, "POST", {
        id: uuidV7(),
        ...(entry.type !== "pumping" && entry.childId
          ? { childId: entry.childId }
          : {}),
        type: entry.type,
        startedAt,
        ...(isTimed ? { endedAt: nowIso } : {}),
        ...amountField,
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
  async function saveQuickPoop(payload: {
    color?: string;
    consistency?: string;
    startedAt: string;
  }) {
    if (selectedChildren.length === 0) {
      setMessage(t("selectChild"));
      return;
    }
    setBusy(true);
    const id = uuidV7();
    const body = {
      id,
      childId: selectedChildren[0],
      ...(selectedChildren.length > 1
        ? { childIds: selectedChildren, batchId: id }
        : {}),
      type: "diaper" as const,
      startedAt: payload.startedAt,
      details: {
        kind: "pup",
        ...(payload.color ? { color: payload.color } : {}),
        ...(payload.consistency ? { consistency: payload.consistency } : {}),
      },
      source: "quick" as const,
    };
    try {
      const result = await api<{ items: Entry[] }>(
        `/api/families/${familyId}/logs`,
        "POST",
        body,
      );
      const action = {
        kind: "quick" as const,
        ids: result.items.map((entry) => entry.id),
      };
      setPoopSheetOpen(false);
      setRecentAction(action);
      setMessage(t("quickSaved"));
      await refresh();
      scheduleUndoClear(action);
    } catch (error) {
      if (isRetryableApiError(error)) {
        await enqueueMutation({
          id: uuidV7(),
          familyId,
          url: `/api/families/${familyId}/logs`,
          method: "POST",
          body,
        });
        setPoopSheetOpen(false);
        await refreshPending();
        setSyncOffline(true);
        setMessage(t("savedOfflineQueued"));
      } else {
        setMessage(error instanceof Error ? error.message : t("requestError"));
      }
    } finally {
      setBusy(false);
    }
  }

  async function startSleepWithOffset(offsetMinutes = 0) {
    if (offsetMinutes <= 0) {
      await startQuickTimer("sleep");
      return;
    }
    if (selectedChildren.length === 0) {
      setMessage(t("selectChild"));
      return;
    }
    setBusy(true);
    setMessage("");
    const id = uuidV7();
    const backdatedStart = new Date(
      serverNow - offsetMinutes * 60_000,
    ).toISOString();
    const payload = {
      id,
      childId: selectedChildren[0],
      ...(selectedChildren.length > 1
        ? { childIds: selectedChildren, batchId: id }
        : {}),
      type: "sleep" as const,
      startedAt: backdatedStart,
      details: { category: sleepCategoryDefault },
      source: "quick" as const,
    };
    try {
      const created = await api<{ items: Entry[] }>(
        `/api/families/${familyId}/logs`,
        "POST",
        payload,
      );
      for (const entry of created.items) {
        await api(`/api/logs/${entry.id}`, "PATCH", {
          version: entry.version,
          startedAt: backdatedStart,
        });
      }
      setMessage(t("timerStarted"));
      await refresh();
    } catch (error) {
      await reportTimerError(error);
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
    setConfirmState({
      title: t("deletePermanently"),
      message: t("confirmPermanentDelete"),
      confirmLabel: t("deletePermanently"),
      danger: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          await api(`/api/logs/${entry.id}/permanent`, "DELETE");
          await refresh();
        } catch {
          setMessage(t("requestError"));
        } finally {
          setBusy(false);
        }
      },
    });
  }

  async function loadOlderEntries() {
    if (!nextBeforeCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const response = await api<{
        items: Entry[];
        hasMore?: boolean;
        nextBefore?: string | null;
      }>(
        `/api/families/${familyId}/logs?before=${encodeURIComponent(nextBeforeCursor)}&limit=200`,
        "GET",
        undefined,
        observeServerDate,
      );
      hasLoadedOlderRef.current = true;
      setOlderEntries((current) => {
        const seen = new Set(current.map((item) => item.id));
        const additions = response.items.filter((item) => !seen.has(item.id));
        return [...current, ...additions];
      });
      setHasMoreEntries(Boolean(response.hasMore));
      setNextBeforeCursor(response.nextBefore ?? null);
    } catch {
      setMessage(t("requestError"));
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    if (!timelineDate) return;
    let active = true;
    const dayStart = new Date(`${timelineDate}T00:00:00`);
    if (Number.isNaN(dayStart.valueOf())) return;
    const from = new Date(dayStart.valueOf() - 24 * 3600_000).toISOString();
    const to = new Date(dayStart.valueOf() + 48 * 3600_000).toISOString();
    void api<{ items: Entry[] }>(
      `/api/families/${familyId}/logs?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=300`,
      "GET",
      undefined,
      observeServerDate,
    )
      .then((response) => {
        if (!active || !Array.isArray(response.items)) return;
        setOlderEntries((current) => {
          const seen = new Set(current.map((item) => item.id));
          const additions = response.items.filter((item) => !seen.has(item.id));
          return additions.length ? [...current, ...additions] : current;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [familyId, observeServerDate, timelineDate]);

  async function adjustQuickEntryMinus15m() {
    if (
      !recentAction ||
      recentAction.kind !== "quick" ||
      recentAction.ids.length !== 1
    )
      return;
    const targetId = recentAction.ids[0];
    const target = entries.find((item) => item.id === targetId);
    if (!target) return;
    const shiftedStart = new Date(
      Date.parse(target.startedAt) - 15 * 60_000,
    ).toISOString();
    setBusy(true);
    try {
      await api(`/api/logs/${target.id}`, "PATCH", {
        version: target.version,
        startedAt: shiftedStart,
        ...(target.endedAt
          ? {
              endedAt: new Date(
                Date.parse(target.endedAt) - 15 * 60_000,
              ).toISOString(),
            }
          : {}),
        note: target.note,
        details: target.details,
        ...(target.amountMl !== null ? { amountMl: target.amountMl } : {}),
      });
      setRecentAction(null);
      setMessage(t("timeAdjusted"));
      await refresh();
    } catch {
      setMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  const combinedEntries = (() => {
    if (olderEntries.length === 0) return entries;
    const seen = new Set(entries.map((entry) => entry.id));
    const extras = olderEntries.filter((entry) => !seen.has(entry.id));
    return extras.length ? [...entries, ...extras] : entries;
  })();

  const displayedEntries = mergeOptimisticRecords(
    combinedEntries,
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
  const handoverTypes = [
    "bottle",
    "breastfeed",
    "sleep",
    "diaper",
    "medicine",
    "symptom",
  ] as const;
  const illnessEnabled = isModuleEnabled(enabledModules, "illness");
  const pumpingEnabled = isModuleEnabled(enabledModules, "pumping");
  const canManageFamily = role === "mom" || role === "dad";
  const effectiveQuickLogActions = filterQuickLogActionsByModules(
    quickLogActions,
    enabledModules,
  );
  const allDailyModulesDisabled = enabledModules.length === 0;
  const handoverEntries = handoverTypes
    .filter((type) => isLogTypeEnabled(enabledModules, type))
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
  const latestSleep = latestOf("sleep");
  const latestPup = dayEntries.find(
    (entry) =>
      entry.type === "diaper" &&
      ["pup", "mixed"].includes(String(entry.details.kind)),
  );
  const selectedChild = children.find(
    (child) => child.id === selectedChildren[0],
  );
  const recentMedicineCutoffMs = serverNow - 48 * 3600_000;
  const nextMedicine = entries.find(
    (entry) =>
      entry.type === "medicine" &&
      (selectedChild ? entry.childId === selectedChild.id : true) &&
      typeof entry.details.nextDoseInHours === "number" &&
      Date.parse(entry.startedAt) >= recentMedicineCutoffMs,
  );
  const nextMedicineAt = nextMedicine
    ? new Date(
        new Date(nextMedicine.startedAt).valueOf() +
          Number(nextMedicine.details.nextDoseInHours) * 3600_000,
      )
    : null;
  const feverCutoffMs = serverNow - 24 * 3600_000;
  const recentFeverEntry = selectedChild
    ? entries.find(
        (entry) =>
          entry.childId === selectedChild.id &&
          (entry.type === "symptom" || entry.type === "medicine") &&
          typeof entry.details.temperatureC === "number" &&
          entry.details.temperatureC >= 38.0 &&
          Date.parse(entry.startedAt) >= feverCutoffMs,
      )
    : undefined;
  const latestTempEntry24h = selectedChild
    ? entries.find(
        (entry) =>
          entry.childId === selectedChild.id &&
          (entry.type === "symptom" || entry.type === "medicine") &&
          typeof entry.details.temperatureC === "number" &&
          Date.parse(entry.startedAt) >= feverCutoffMs,
      )
    : undefined;
  const handoverFeverLine =
    illnessEnabled && recentFeverEntry && latestTempEntry24h
      ? `${t("illnessLatestTempTitle")}: ${Number(latestTempEntry24h.details.temperatureC).toFixed(1)}°C @ ${formatTime(latestTempEntry24h.startedAt)}`
      : null;
  const handoverMedicineLines = (() => {
    if (!selectedChild || !illnessEnabled) return [];
    const langShort: "id" | "en" = i18n.resolvedLanguage?.startsWith("id")
      ? "id"
      : "en";
    const childLogs: MedicineLogForPlan[] = entries
      .filter(
        (entry) =>
          entry.type === "medicine" && entry.childId === selectedChild.id,
      )
      .map((entry) => ({
        id: entry.id,
        childId: entry.childId,
        startedAt: entry.startedAt,
        name:
          typeof entry.details.name === "string" ? entry.details.name : "",
        planId:
          typeof entry.details.planId === "string"
            ? entry.details.planId
            : undefined,
        slotTime:
          typeof entry.details.slotTime === "string"
            ? entry.details.slotTime
            : undefined,
        createdByDisplayName: entry.createdByDisplayName,
      }));
    const activeChildPlans = medicinePlans.filter(
      (plan) => plan.childId === selectedChild.id && plan.status === "active",
    );
    return activeChildPlans.flatMap((plan) => {
      const state = computeMedicinePlanDay({
        plan,
        dayDate: selectedDate,
        familyTimezone,
        logs: childLogs,
        nowMs: serverNow,
      });
      if (state.isCourseFinished) return [];
      const unitLabel = t(`medUnit_${plan.unit}`, { defaultValue: plan.unit });
      if (plan.scheduleMode === "fixed_times") {
        const remainingSlots = state.slots
          .filter((slot) => slot.status !== "done")
          .map((slot) => slot.time);
        const remainingPart =
          remainingSlots.length > 0
            ? `${t("handoverMedRemaining")}: ${remainingSlots.join(", ")}`
            : t("handoverMedAllDone");
        const lastBy = state.latestLog
          ? ` (${t("illnessLastGivenMeta", {
              name: state.latestLog.createdByDisplayName ?? t("familyLevel"),
              time: formatTime(state.latestLog.startedAt),
            })})`
          : "";
        return [
          `${plan.name} ${plan.dose} ${unitLabel} (${state.completedTodayCount}/${state.slots.length}) · ${remainingPart}${lastBy}`,
        ];
      }
      const nextPart =
        state.remainingMs === null
          ? t("medIntervalReady")
          : state.isOverdue
            ? t("illnessOverdueBy", {
                time: formatCountdownShort(state.remainingMs, langShort),
              })
            : t("illnessDueIn", {
                time: formatCountdownShort(state.remainingMs, langShort),
              });
      return [
        `${plan.name} ${plan.dose} ${unitLabel} · ${nextPart} (${state.dosesLast24h}${plan.maxDosesPer24h ? `/${plan.maxDosesPer24h}` : ""} / 24h)`,
      ];
    });
  })();
  const runningTimers = entries.filter(
    (entry) => entry.status === "running" || entry.status === "paused",
  );
  useEffect(() => {
    hasActiveTimersRef.current = runningTimers.length > 0;
    onRunningTimersChange?.(runningTimers, serverOffsetMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, serverOffsetMs, onRunningTimersChange]);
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
  const visibleEntries = combinedEntries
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
    ? (combinedEntries.find((entry) => entry.id === selectedEntryId) ?? null)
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

  const isDailyView = Boolean(dailySection);
  const isTodayHome = activeTab === "record" && !isDailyView;

  return (
    <section
      className={`journal ${activeTab === "record" ? "journal-record" : "journal-timeline"}`}
      aria-label={t(activeTab === "timeline" ? "timeline" : "newRecord")}
    >
      {!isDailyView && (
        <JournalHeader
          activeTab={activeTab}
          selectedChild={selectedChild}
          childrenList={children}
          selectedChildren={selectedChildren}
          onSelectChildren={handleSelectChildren}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          familyTimezone={familyTimezone}
          syncOffline={syncOffline}
          pendingCount={pendingMutations.length}
        />
      )}
      {isDailyView && (
        <div className="daily-tool-header">
          <h1>
            {dailySection === "schedules"
              ? t("drawerCaregiverTasks", "Tugas & jadwal pengasuh")
              : dailySection === "asip-stash"
                ? t("drawerAsipStash", "Stok ASIP & pompa")
                : t("drawerHandover", "Ritme harian & serah terima")}
          </h1>
          {selectedChild && (
            <p className="portal-muted">{selectedChild.name}</p>
          )}
        </div>
      )}
      {isTodayHome && children.length === 0 && (
        <div className="journal-empty-child">
          <p className="portal-muted">{t("insightsNoChild")}</p>
          {onOpenSettings && (
            <button
              className="portal-primary"
              onClick={() => onOpenSettings("children")}
              type="button"
            >
              {t("addFirstChildCta")}
            </button>
          )}
        </div>
      )}
      <ActiveTimersBar
        runningTimers={runningTimers.filter((entry) => entry.type !== "sleep")}
        visible={isTodayHome}
        labels={labels}
        childrenList={children}
        serverOffsetMs={serverOffsetMs}
        busy={busy}
        onStop={stop}
        onTimerAction={timerAction}
      />

      {isTodayHome && illnessEnabled && recentFeverEntry && latestTempEntry24h && (
        <Link to="/health/illness" className="today-sick-banner">
          <span className="today-sick-banner-icon" aria-hidden="true">
            🌡️
          </span>
          <span className="today-sick-banner-text">
            <strong>
              {t("todaySickBannerTitle", {
                temp: Number(latestTempEntry24h.details.temperatureC).toFixed(1),
                ago: formatTimeAgo(latestTempEntry24h.startedAt),
              })}
            </strong>
            <small>
              {nextMedicine && nextMedicineAt
                ? t("todaySickBannerNextMed", {
                    medicine: String(nextMedicine.details.name ?? ""),
                    time: formatTime(nextMedicineAt),
                  })
                : t("todaySickBannerCta")}
            </small>
          </span>
          <span className="today-sick-banner-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      )}

      {isTodayHome && children.length > 0 && allDailyModulesDisabled && (
        <section className="module-disabled-card">
          <h3>🎛️ {t("trackedAllDisabledTitle")}</h3>
          <p className="portal-muted">{t("trackedAllDisabledBody")}</p>
          <div className="module-disabled-actions">
            <Link to="/health" className="portal-primary">
              🩺 {t("healthTitle")}
            </Link>
            {canManageFamily && onOpenSettings && (
              <button
                type="button"
                className="portal-secondary"
                onClick={() => onOpenSettings("modules")}
              >
                🎛️ {t("trackedCustomizeBtn")}
              </button>
            )}
          </div>
        </section>
      )}

      {(isTodayHome || dailySection === "schedules") && children.length > 0 && (
        <>
          {illnessEnabled && (
            <MedicineChecklistCard
              familyId={familyId}
              selectedChild={selectedChild}
              selectedDate={selectedDate}
              familyTimezone={familyTimezone}
              serverNow={serverNow}
              entries={displayedEntries}
              plans={medicinePlans}
              canManagePlans={canManageFamily}
              showEmptyState={dailySection === "schedules"}
              showIllnessLink
              onChanged={async (msg) => {
                if (msg) setMessage(msg);
                await refresh();
              }}
              onSelectEntry={(entryId) => setSelectedEntryId(entryId)}
            />
          )}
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
            enabledModules={enabledModules}
            busy={busy}
            onChanged={refresh}
            onOfflineQueued={async () => {
              await refreshPending();
              setSyncOffline(true);
              setMessage(t("savedOfflineQueued"));
            }}
            onOpenSettings={
              onOpenSettings ? () => onOpenSettings("routines") : undefined
            }
            onSelectEntry={(entryId) => setSelectedEntryId(entryId)}
          />
        </>
      )}

      {isTodayHome &&
        children.length > 0 &&
        effectiveQuickLogActions.length > 0 && (
          <TodayQuickLogPanel
            quickLogActions={effectiveQuickLogActions}
            quickBottleMl={quickBottleMl}
            labels={labels}
            busy={busy}
            hasRunningSleep={hasRunningSleep}
            hasRunningBreastfeed={hasRunningBreastfeed}
            hasLastSideUsed={Boolean(lastSideUsed)}
            nextSide={nextSide}
            onQuickLog={quickLog}
            onOpenPoopSheet={() => setPoopSheetOpen(true)}
            onStartQuickTimer={startQuickTimer}
            onOpenSheet={(type) => openSheet(type, null)}
          />
        )}

      <TodayGlanceSummary
        visible={
          (isTodayHome || dailySection === "handover") &&
          children.length > 0 &&
          (!allDailyModulesDisabled || dailySection === "handover")
        }
        enabledModules={enabledModules}
        handoverOnly={dailySection === "handover"}
        showHandover={dailySection === "handover"}
        serverNow={serverNow}
        serverOffsetMs={serverOffsetMs}
        childrenList={children}
        labels={labels}
        dayEntries={dayEntries}
        currentHealthSummary={currentHealthSummary}
        bottleMl={bottleMl}
        latestBottle={latestOf("bottle")}
        latestSleep={latestSleep}
        latestCompletedSleep={latestCompletedSleep}
        sleepTotal={sleepTotal}
        latestBreastfeed={latestBreastfeed}
        wetCount={wetCount}
        pupCount={pupCount}
        latestPup={latestPup}
        pumpTotal={pumpTotal}
        pumpingCount={
          dayEntries.filter((entry) => entry.type === "pumping").length
        }
        nextMedicine={nextMedicine}
        nextMedicineAt={nextMedicineAt}
        handoverEntries={handoverEntries}
        handoverFeverLine={handoverFeverLine}
        handoverMedicineLines={handoverMedicineLines}
        formatTime={formatTime}
        formatDateTime={formatDateTime}
        formatTimeAgo={formatTimeAgo}
        breastfeedSummary={breastfeedSummary}
        detailSummary={detailSummary}
        onSelectEntry={setSelectedEntryId}
        onLogActivity={(category) => openSheet(category, null)}
        onLogSleep={() => openSheet("sleep", null)}
        onStartSleepTimer={startSleepWithOffset}
        onStopSleepTimer={stop}
        busy={busy}
        medianFeedIntervalMs={computeMedianFeedIntervalMs(
          combinedEntries.filter(
            (entry) =>
              selectedChildren.length === 0 ||
              entry.childId === null ||
              selectedChildren.includes(entry.childId),
          ),
          serverNow,
        )}
      />
      {dailySection === "asip-stash" && children.length > 0 && !pumpingEnabled ? (
        <section className="module-disabled-card">
          <h3>🫙 {t("trackedModuleDisabledTitle", { module: t("trackedModule_pumping") })}</h3>
          <p className="portal-muted">
            {canManageFamily
              ? t("trackedModuleDisabledParentBody")
              : t("trackedModuleDisabledCaregiverBody")}
          </p>
          <div className="module-disabled-actions">
            {canManageFamily && onEnableModule && (
              <button
                type="button"
                className="portal-primary"
                disabled={busy}
                onClick={() => void onEnableModule("pumping")}
              >
                {t("trackedTurnBackOn")}
              </button>
            )}
            <Link to="/today" className="portal-secondary">
              ← {t("today")}
            </Link>
          </div>
        </section>
      ) : (
        <AsipStashCard
          key={familyId}
          visible={
            dailySection === "asip-stash" &&
            children.length > 0 &&
            pumpingEnabled
          }
          familyId={familyId}
          entries={combinedEntries}
          serverNow={serverNow}
          formatDateTime={formatDateTime}
        />
      )}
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
        <div
          role="status"
          aria-live="polite"
          className={`journal-toast portal-message${
            message === t("recordSaved") ||
            message === t("quickSaved") ||
            message === t("timerStarted")
              ? " journal-success-message"
              : ""
          }`}
        >
          {(message === t("recordSaved") ||
            message === t("quickSaved") ||
            message === t("timerStarted")) && (
            <span className="journal-success-mark" aria-hidden="true">
              ✓
            </span>
          )}
          <span className="journal-toast-text">{message}</span>
          {recentAction && (
            <>
              {recentAction.kind === "quick" &&
                recentAction.ids.length === 1 && (
                  <button
                    className="journal-toast-undo"
                    type="button"
                    disabled={busy}
                    onClick={() => void adjustQuickEntryMinus15m()}
                  >
                    {t("adjustMinus15m")}
                  </button>
                )}
              <button
                className="journal-toast-undo"
                type="button"
                disabled={busy}
                onClick={() => void undoDelete()}
              >
                {t("undo")}
              </button>
            </>
          )}
          <button
            className="journal-toast-close"
            type="button"
            aria-label={t("dismiss")}
            onClick={() => {
              setMessage("");
              setRecentAction(null);
            }}
          >
            ×
          </button>
        </div>
      )}
      <ConfirmDialog
        state={confirmState}
        busy={busy}
        onClose={() => setConfirmState(null)}
      />
      <JournalEntryFormDialog
        dialogRef={formDialogRef}
        open={activeTab === "record"}
        kind={kind}
        editingEntry={editingEntry}
        familyId={familyId}
        childrenList={children}
        selectedChildren={selectedChildren}
        entries={entries}
        labels={labels}
        busy={busy}
        setBusy={setBusy}
        clock={clock}
        onRefreshClock={() => setClock(Date.now())}
        quickBottleMl={quickBottleMl}
        pumpingSideMode={pumpingSideMode}
        nextSide={nextSide}
        sleepCategoryDefault={sleepCategoryDefault}
        mpasiUnderSixMonths={mpasiUnderSixMonths}
        breastfeedSummary={breastfeedSummary}
        isRetryableApiError={isRetryableApiError}
        onSaved={async (savedMessage) => {
          setKind(null);
          setEditingEntry(null);
          setMessage(savedMessage);
          await refresh();
        }}
        onOfflineQueued={async () => {
          await refreshPending();
          setSyncOffline(true);
          setKind(null);
          setEditingEntry(null);
          setMessage(t("savedOfflineQueued"));
        }}
        onClose={closeSheet}
      />
      <ActivityPickerDialog
        dialogRef={pickerDialogRef}
        open={pickerOpen && activeTab === "record"}
        labels={labels}
        enabledModules={enabledModules}
        onClose={() => setPickerOpen(false)}
        onPick={(type) => openSheet(type, null)}
      />
      <PoopQuickSheet
        open={poopSheetOpen}
        child={selectedChild}
        busy={busy}
        onClose={() => setPoopSheetOpen(false)}
        onSave={saveQuickPoop}
      />
      <RecentTodayList
        visible={isTodayHome && children.length > 0}
        entries={recentTodayEntries}
        childrenList={children}
        labels={labels}
        detailSummary={detailSummary}
        formatTime={formatTime}
        onSelectEntry={setSelectedEntryId}
      />
      <TimelineHistory
        visible={activeTab === "timeline"}
        enabledModules={enabledModules}
        selectedChildId={selectedChild?.id}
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
        hasMoreEntries={hasMoreEntries}
        loadingMore={loadingMore}
        onLoadOlder={loadOlderEntries}
        rhythmEntries={combinedEntries.filter(
          (entry) =>
            selectedChildren.length === 0 ||
            entry.childId === null ||
            selectedChildren.includes(entry.childId),
        )}
        serverNow={serverNow}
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
