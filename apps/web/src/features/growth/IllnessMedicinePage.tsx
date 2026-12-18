import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  DEFAULT_ENABLED_MODULES,
  isFeedingEnabled,
  isModuleEnabled,
} from "@familycradle/shared";
import type { MedicinePlanRecord, TrackableModule } from "@familycradle/shared";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ActivityIcon } from "../../components/ActivityIcon";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { OptionSelector } from "../../components/OptionSelector";
import { formatChildLiveAge } from "../../lib/childAge";
import { EntryDetailDialog } from "../timeline/EntryDetailDialog";
import { JournalEntryFormDialog } from "../timeline/JournalEntryFormDialog";
import { MedicineChecklistCard } from "../timeline/MedicineChecklistCard";
import {
  formatBreastfeedSummary,
  formatEntryDetailSummary,
  formatEntryElapsed,
} from "../timeline/journalFormatting";
import {
  api,
  uuidV7,
} from "../timeline/journalHelpers";
import type { Child, Entry, HistoryItem } from "../timeline/journalHelpers";
import type { TimelineVaccineItem } from "./VaccineTimeline";
import {
  buildAgeAwareSafetyNotices,
  buildDoctorSummaryText,
  buildFeverChartData,
  computeFeverSummary,
  computeHydrationSummary,
  DAY_MS,
  extractMedicineDoses,
  findRecentVaccines,
  formatCountdownShort,
  groupActiveMedicines,
  HOUR_MS,
  RANGE_MS,
} from "./illnessHelpers";
import type {
  ActiveMedicineGroup,
  FeverChartPoint,
  IllnessRange,
} from "./illnessHelpers";

const QUICK_SYMPTOMS = [
  "fever",
  "cough",
  "runny_nose",
  "congestion",
  "vomiting",
  "diarrhea",
  "rash",
  "fussy",
  "ear_pain",
  "poor_appetite",
] as const;

const TEMP_SITES = ["armpit", "forehead", "ear", "rectal", "oral"] as const;

function formatMedUnitLabel(
  unit: string,
  dose: number,
  t: TFunction,
): string {
  if (unit === "tetes" && dose === 1) {
    return t("medUnit_tetes_one", {
      defaultValue: t("medUnit_tetes", { defaultValue: unit }),
    });
  }
  return t(`medUnit_${unit}`, { defaultValue: unit });
}

type LogFilter = "all" | "symptom" | "medicine";

type IllnessHealthContext = {
  today: string;
  ageDays: number;
  correctedAgeMonths: number;
  correctedAgeRemainderDays: number;
  isPremature: boolean;
  milkTarget: {
    targetMl: number | null;
    weightG: number;
    weightMeasuredAt: string | null;
    weightIsStale: boolean;
  };
};

type Props = {
  familyId: string;
  child: Child & { dateOfBirth: string; sex?: "male" | "female" };
  childrenList: Array<Child & { dateOfBirth: string }>;
  summary: IllnessHealthContext;
  vaccines: TimelineVaccineItem[];
  canManagePlans?: boolean;
  enabledModules?: TrackableModule[];
  onLogsMutated?: () => Promise<void>;
};

function readDismissedSet(childId: string): Set<string> {
  try {
    const raw = localStorage.getItem(
      `familycradle:dismissed-med-schedules:${childId}`,
    );
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((item): item is string => typeof item === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function writeDismissedSet(childId: string, set: ReadonlySet<string>) {
  try {
    localStorage.setItem(
      `familycradle:dismissed-med-schedules:${childId}`,
      JSON.stringify([...set].slice(-30)),
    );
  } catch {
    // Ignore storage restrictions.
  }
}

function readPreferredSite(childId: string): string {
  try {
    const saved = localStorage.getItem(`familycradle:temp-site:${childId}`);
    if (saved && (TEMP_SITES as readonly string[]).includes(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage restrictions.
  }
  return "armpit";
}

function writePreferredSite(childId: string, site: string) {
  try {
    localStorage.setItem(`familycradle:temp-site:${childId}`, site);
  } catch {
    // Ignore storage restrictions.
  }
}

function FeverChartTooltip({
  active,
  payload,
  locale,
  t,
}: {
  active?: boolean;
  payload?: Array<{ payload: FeverChartPoint }>;
  locale: string;
  t: TFunction;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const timeText = new Date(point.timestampMs).toLocaleString(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div className="illness-chart-tooltip">
      <strong>{timeText}</strong>
      {point.temperatureC !== null && (
        <p className="illness-tooltip-temp">
          🌡️ {point.temperatureC.toFixed(1)}°C
          {point.measurementSite
            ? ` · ${t(`tempSite_${point.measurementSite}`, { defaultValue: point.measurementSite })}`
            : ""}
        </p>
      )}
      {point.medicineLabel && (
        <p className="illness-tooltip-med">
          💊 {point.medicineLabel}
          {point.medicineDoseLabel ? ` (${point.medicineDoseLabel})` : ""}
        </p>
      )}
      {point.symptoms.length > 0 && (
        <p className="illness-tooltip-meta">
          {point.symptoms
            .map((s) => t(`symptom_${s}`, { defaultValue: s }))
            .join(", ")}
        </p>
      )}
      {point.createdByDisplayName && (
        <small className="illness-tooltip-meta">
          {t("illnessGivenBy", { name: point.createdByDisplayName })}
        </small>
      )}
    </div>
  );
}

export function IllnessMedicinePage({
  familyId,
  child,
  childrenList,
  summary,
  vaccines,
  canManagePlans = true,
  enabledModules = [...DEFAULT_ENABLED_MODULES],
  onLogsMutated,
}: Props) {
  const { t, i18n } = useTranslation();
  const language: "id" | "en" = i18n.resolvedLanguage?.startsWith("id")
    ? "id"
    : "en";
  const dateLocale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";

  const [entries, setEntries] = useState<Entry[]>([]);
  const [medicinePlans, setMedicinePlans] = useState<MedicinePlanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [range, setRange] = useState<IllnessRange>("72h");
  const [logFilter, setLogFilter] = useState<LogFilter>("all");
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    readDismissedSet(child.id),
  );
  const [summaryPreviewOpen, setSummaryPreviewOpen] = useState(false);
  const [copiedState, setCopiedState] = useState<"idle" | "copied" | "shared">(
    "idle",
  );

  // Quick inline temp logger state
  const [quickTemp, setQuickTemp] = useState("");
  const [quickSite, setQuickSite] = useState(() => readPreferredSite(child.id));
  const [quickSymptoms, setQuickSymptoms] = useState<string[]>([]);
  const [quickSymptomsOpen, setQuickSymptomsOpen] = useState(false);
  const [quickSaving, setQuickSaving] = useState(false);

  // Dialog states
  const formDialogRef = useRef<HTMLDialogElement>(null);
  const detailDialogRef = useRef<HTMLDialogElement>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKind, setFormKind] = useState<"symptom" | "medicine" | null>(null);
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [prefillDetails, setPrefillDetails] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [prefillKey, setPrefillKey] = useState("new");
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [history, setHistory] = useState<{
    id: string;
    items: HistoryItem[];
  } | null>(null);
  const [pendingDeleteEntry, setPendingDeleteEntry] = useState<Entry | null>(
    null,
  );
  const [earlyDoseConfirm, setEarlyDoseConfirm] =
    useState<ActiveMedicineGroup | null>(null);

  // Reset per-child local preferences when child switches
  const [trackedChildId, setTrackedChildId] = useState(child.id);
  if (trackedChildId !== child.id) {
    setTrackedChildId(child.id);
    setDismissedIds(readDismissedSet(child.id));
    setQuickSite(readPreferredSite(child.id));
    setSelectedEntryId(null);
    setSummaryPreviewOpen(false);
  }

  // Keep live countdown ticking every 30s
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const fetchLogs = useCallback(async () => {
    const fromIso = new Date(Date.now() - 14 * DAY_MS).toISOString();
    const [logsRes, plansRes] = await Promise.all([
      api<{ items: Entry[] }>(
        `/api/families/${familyId}/logs?childId=${encodeURIComponent(child.id)}&types=symptom,medicine,diaper,bottle,breastfeed&from=${encodeURIComponent(fromIso)}&limit=500`,
      ),
      api<{ items?: MedicinePlanRecord[] }>(
        `/api/families/${familyId}/medicine-plans?childId=${encodeURIComponent(child.id)}`,
      ).catch(() => ({ items: [] })),
    ]);
    return {
      items: logsRes.items,
      plans: Array.isArray(plansRes?.items) ? plansRes.items : [],
    };
  }, [familyId, child.id]);

  const loadLogs = useCallback(async () => {
    if (!familyId || !child.id) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetchLogs();
      setEntries(response.items);
      setMedicinePlans(response.plans);
      setNowMs(Date.now());
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setLoading(false);
    }
  }, [familyId, child.id, fetchLogs, t]);

  useEffect(() => {
    if (!familyId || !child.id) return;
    let active = true;
    void fetchLogs()
      .then((response) => {
        if (!active) return;
        setEntries(response.items);
        setMedicinePlans(response.plans);
        setError("");
        setNowMs(Date.now());
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : t("requestError"),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [familyId, child.id, fetchLogs, t]);

  // Open/close native dialogs cleanly
  useEffect(() => {
    const dialog = formDialogRef.current;
    if (!dialog) return;
    if (formOpen && formKind) {
      if (!dialog.open && typeof dialog.showModal === "function") {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [formOpen, formKind]);

  const selectedEntry = useMemo(
    () => entries.find((item) => item.id === selectedEntryId) ?? null,
    [entries, selectedEntryId],
  );

  useEffect(() => {
    const dialog = detailDialogRef.current;
    if (!dialog) return;
    if (selectedEntry) {
      if (!dialog.open && typeof dialog.showModal === "function") {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [selectedEntry]);

  const labels = useMemo<Record<string, string>>(
    () => ({
      bottle: t("recordBottle"),
      breastfeed: t("recordBreastfeed"),
      diaper: t("recordDiaper"),
      sleep: t("sleep"),
      mpasi: t("recordMpasi"),
      pumping: t("pumping"),
      medicine: t("recordMedicine"),
      symptom: t("recordSymptom"),
    }),
    [t],
  );

  const formatTime = useCallback(
    (value: string | Date) =>
      new Date(value).toLocaleTimeString(dateLocale, {
        hour: "2-digit",
        minute: "2-digit",
      }),
    [dateLocale],
  );

  const formatDateTime = useCallback(
    (value: string | Date) =>
      new Date(value).toLocaleString(dateLocale, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
    [dateLocale],
  );

  const formatRelativeAgo = useCallback(
    (iso: string) => {
      const diffMs = Math.max(0, nowMs - Date.parse(iso));
      const mins = Math.floor(diffMs / 60_000);
      if (mins < 1) return t("justNow");
      if (mins < 60) {
        return language === "id" ? `${mins} mnt lalu` : `${mins}m ago`;
      }
      const hours = Math.floor(mins / 60);
      const remMins = mins % 60;
      if (hours < 24) {
        return language === "id"
          ? remMins > 0
            ? `${hours} j ${remMins} mnt lalu`
            : `${hours} jam lalu`
          : remMins > 0
            ? `${hours}h ${remMins}m ago`
            : `${hours}h ago`;
      }
      const days = Math.floor(hours / 24);
      return language === "id" ? `${days} hari lalu` : `${days}d ago`;
    },
    [nowMs, language, t],
  );

  const feverSummary = useMemo(
    () => computeFeverSummary(entries, nowMs),
    [entries, nowMs],
  );
  const activeMedicines = useMemo(
    () => groupActiveMedicines(entries, nowMs, dismissedIds),
    [entries, nowMs, dismissedIds],
  );
  const scheduledMedicines = useMemo(
    () => activeMedicines.filter((group) => group.nextDoseAtMs !== null),
    [activeMedicines],
  );
  const diaperTracked = isModuleEnabled(enabledModules, "diaper");
  const feedingTracked = isFeedingEnabled(enabledModules);
  const rawHydration = useMemo(
    () => computeHydrationSummary(entries, nowMs, summary.milkTarget.targetMl),
    [entries, nowMs, summary.milkTarget.targetMl],
  );
  const hydration = useMemo(
    () => ({
      ...rawHydration,
      hasDiaperData: diaperTracked && rawHydration.hasDiaperData,
      lowWetDiaperWarning: diaperTracked && rawHydration.lowWetDiaperWarning,
      hasFeedData: feedingTracked && rawHydration.hasFeedData,
    }),
    [diaperTracked, feedingTracked, rawHydration],
  );
  const recentVaccines = useMemo(
    () => findRecentVaccines(vaccines, summary.today, language),
    [vaccines, summary.today, language],
  );
  const chartPoints = useMemo(
    () => buildFeverChartData(entries, range, nowMs),
    [entries, range, nowMs],
  );
  const safetyNotices = useMemo(
    () =>
      buildAgeAwareSafetyNotices({
        ageDays: summary.ageDays,
        feverSummary,
        hydration,
      }),
    [summary.ageDays, feverSummary, hydration],
  );
  const hasUrgentSafetyNotice = safetyNotices.some(
    (item) => item.level === "urgent",
  );

  const illnessLogEntries = useMemo(() => {
    return entries
      .filter((entry) => {
        if (entry.type !== "symptom" && entry.type !== "medicine") return false;
        if (logFilter === "all") return true;
        return entry.type === logFilter;
      })
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  }, [entries, logFilter]);

  const recent72hMedicines = useMemo(() => {
    const cutoff = nowMs - 72 * HOUR_MS;
    return extractMedicineDoses(entries).filter((d) => d.timestampMs >= cutoff);
  }, [entries, nowMs]);

  const reportUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/health/report`
      : "/health/report";

  const doctorSummaryText = useMemo(() => {
    const ageLabel =
      formatChildLiveAge(child.dateOfBirth, i18n.resolvedLanguage ?? "id") ||
      `${summary.ageDays}d`;
    const correctedAgeLabel =
      summary.isPremature && summary.correctedAgeMonths < 24
        ? t("correctedAgeBadge", {
            months: summary.correctedAgeMonths,
            days: summary.correctedAgeRemainderDays,
          })
        : null;
    return buildDoctorSummaryText({
      childName: child.name,
      ageLabel,
      correctedAgeLabel,
      weightG: summary.milkTarget.weightG || null,
      weightMeasuredAt: summary.milkTarget.weightMeasuredAt,
      weightIsStale: summary.milkTarget.weightIsStale,
      feverSummary,
      hydration,
      recentVaccines,
      recentMedicines: recent72hMedicines,
      symptomLabels: (key) => t(`symptom_${key}`, { defaultValue: key }),
      formatDateTime,
      reportUrl,
      language,
    });
  }, [
    child.dateOfBirth,
    child.name,
    i18n.resolvedLanguage,
    summary,
    feverSummary,
    hydration,
    recentVaccines,
    recent72hMedicines,
    t,
    formatDateTime,
    reportUrl,
    language,
  ]);

  const activeChildPlans = useMemo(
    () =>
      medicinePlans.filter(
        (plan) => plan.childId === child.id && plan.status === "active",
      ),
    [medicinePlans, child.id],
  );

  const isAllClear =
    !feverSummary.feverEpisodeActive &&
    feverSummary.status !== "elevated" &&
    scheduledMedicines.length === 0 &&
    activeChildPlans.length === 0 &&
    illnessLogEntries.filter((e) => nowMs - Date.parse(e.startedAt) <= 7 * DAY_MS)
      .length === 0;

  function openNewForm(
    kind: "symptom" | "medicine",
    prefill?: Record<string, unknown>,
    keySuffix?: string,
  ) {
    setEditingEntry(null);
    setPrefillDetails(prefill ?? null);
    setPrefillKey(keySuffix ?? `new-${Date.now()}`);
    setFormKind(kind);
    setFormOpen(true);
  }

  function openEditForm(entry: Entry) {
    if (entry.type !== "symptom" && entry.type !== "medicine") return;
    setSelectedEntryId(null);
    setPrefillDetails(null);
    setEditingEntry(entry);
    setFormKind(entry.type);
    setFormOpen(true);
  }

  function startRepeatMedicine(group: ActiveMedicineGroup, bypassEarlyCheck = false) {
    if (group.isTooEarly && !bypassEarlyCheck) {
      setEarlyDoseConfirm(group);
      return;
    }
    const d = group.latestDose;
    openNewForm(
      "medicine",
      {
        name: d.name,
        dose: d.dose,
        unit: d.unit,
        ...(d.route ? { route: d.route } : {}),
        ...(d.reason ? { reason: d.reason } : {}),
        ...(d.nextDoseInHours != null
          ? { nextDoseInHours: d.nextDoseInHours }
          : {}),
      },
      `repeat-${d.id}-${Date.now()}`,
    );
  }

  function dismissSchedule(entryId: string) {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(entryId);
      writeDismissedSet(child.id, next);
      return next;
    });
    setNotice(t("illnessScheduleStopped"));
  }

  async function submitQuickTemp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedTemp = Number(quickTemp);
    if (
      !quickTemp.trim() ||
      !Number.isFinite(parsedTemp) ||
      parsedTemp < 34 ||
      parsedTemp > 43
    ) {
      setError(t("illnessQuickTempInvalid"));
      return;
    }
    setQuickSaving(true);
    setError("");
    setNotice("");
    try {
      const nowIso = new Date().toISOString();
      const autoSymptoms =
        parsedTemp >= 38.0 && !quickSymptoms.includes("fever")
          ? ["fever", ...quickSymptoms]
          : quickSymptoms;
      await api(`/api/families/${familyId}/logs`, "POST", {
        id: uuidV7(),
        childId: child.id,
        type: "symptom",
        startedAt: nowIso,
        source: "quick",
        details: {
          temperatureC: Math.round(parsedTemp * 10) / 10,
          ...(quickSite ? { measurementSite: quickSite } : {}),
          symptoms: autoSymptoms,
        },
      });
      writePreferredSite(child.id, quickSite);
      setQuickTemp("");
      setQuickSymptoms([]);
      setQuickSymptomsOpen(false);
      setNotice(t("illnessQuickTempSaved", { temp: parsedTemp.toFixed(1) }));
      await loadLogs();
      await onLogsMutated?.();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setQuickSaving(false);
    }
  }

  async function handleCopyOrShare(mode: "share" | "copy") {
    try {
      if (
        mode === "share" &&
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function"
      ) {
        await navigator.share({
          title: t("illnessDoctorSummaryTitle", { name: child.name }),
          text: doctorSummaryText,
        });
        setCopiedState("shared");
        window.setTimeout(() => setCopiedState("idle"), 3000);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(doctorSummaryText);
        setCopiedState("copied");
        window.setTimeout(() => setCopiedState("idle"), 3000);
      }
    } catch {
      // Fallback if user cancels native share or clipboard unavailable
    }
  }

  async function handleDeleteEntry(entry: Entry) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/logs/${entry.id}`, "DELETE", { version: entry.version });
      setPendingDeleteEntry(null);
      setSelectedEntryId(null);
      setNotice(t("entryDeleted"));
      await loadLogs();
      await onLogsMutated?.();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenHistory(entry: Entry) {
    try {
      const res = await api<{ items: HistoryItem[] }>(
        `/api/logs/${entry.id}/history`,
      );
      setHistory({ id: entry.id, items: res.items });
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    }
  }

  const chartDomainX: [number, number] = [nowMs - RANGE_MS[range], nowMs];
  const chartTemps = chartPoints
    .flatMap((p) => [p.temperatureC, p.medicineMarkerTemp])
    .filter((v): v is number => typeof v === "number");
  const chartMinY = Math.min(
    36.0,
    ...(chartTemps.length ? [Math.floor((Math.min(...chartTemps) - 0.3) * 2) / 2] : []),
  );
  const chartMaxY = Math.max(
    39.0,
    ...(chartTemps.length ? [Math.ceil((Math.max(...chartTemps) + 0.3) * 2) / 2] : []),
  );

  const hasWebShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div className="illness-page">
      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="portal-message portal-notice" role="status">
          ✓ {notice}
        </p>
      )}

      {/* Post-vaccine context banner */}
      {recentVaccines.length > 0 && (
        <div className="illness-vaccine-banner" role="note">
          <span className="illness-banner-icon" aria-hidden="true">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m18 2 4 4" />
              <path d="m17 7 3-3" />
              <path d="M19 9 8.7 19.3c-1 1-2.5 1-3.4 0l-.6-.6c-1-1-1-2.5 0-3.4L15 5" />
              <path d="m9 11 4 4" />
              <path d="m5 19-3 3" />
              <path d="m14 4 6 6" />
            </svg>
          </span>
          <div>
            <strong>
              {t("illnessPostVaccineTitle", {
                vaccine: recentVaccines[0]!.label,
                days: recentVaccines[0]!.daysAgo,
              })}
            </strong>
            <p>
              {recentVaccines[0]!.windowKind === "recent_72h"
                ? t("illnessPostVaccineBody72h")
                : t("illnessPostVaccineBodyMmr")}
            </p>
          </div>
        </div>
      )}

      {/* Unified Overview: Current Status + Primary Actions + 24h Vitals */}
      <article
        className={`health-card illness-overview-card ${
          feverSummary.status ? `is-temp-${feverSummary.status}` : "is-clear"
        }`}
      >
        <div className="illness-overview-top">
          <div className="illness-overview-status">
            <div className="illness-kicker-row">
              <span className="illness-kicker">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z" />
                </svg>
                <span>{t("illnessLatestTempTitle")}</span>
              </span>
              {feverSummary.status && (
                <span
                  className={`illness-status-pill is-${feverSummary.status}`}
                >
                  {feverSummary.status === "fever"
                    ? t("illnessStatusFever")
                    : feverSummary.status === "elevated"
                      ? t("illnessStatusElevated")
                      : t("illnessStatusNormal")}
                </span>
              )}
            </div>

            {feverSummary.latestReading ? (
              <>
                <div className="illness-temp-headline">
                  <strong className="illness-temp-value">
                    {feverSummary.latestReading.temperatureC.toFixed(1)}°C
                  </strong>
                  <div className="illness-temp-submeta">
                    {feverSummary.latestReading.measurementSite && (
                      <span className="illness-site-chip">
                        {t(
                          `tempSite_${feverSummary.latestReading.measurementSite}`,
                          {
                            defaultValue:
                              feverSummary.latestReading.measurementSite,
                          },
                        )}
                      </span>
                    )}
                    <span className="illness-time-ago">
                      {formatRelativeAgo(feverSummary.latestReading.startedAt)}{" "}
                      · {formatTime(feverSummary.latestReading.startedAt)}
                    </span>
                  </div>
                </div>

                {feverSummary.deltaC !== null &&
                  feverSummary.deltaHours !== null && (
                    <p className="illness-trend-line">
                      {feverSummary.deltaC > 0
                        ? `↑ +${feverSummary.deltaC.toFixed(1)}°C`
                        : feverSummary.deltaC < 0
                          ? `↓ ${feverSummary.deltaC.toFixed(1)}°C`
                          : "→ 0.0°C"}{" "}
                      {t("illnessDeltaSince", {
                        hours: feverSummary.deltaHours,
                      })}
                    </p>
                  )}

                {(feverSummary.feverEpisodeActive ||
                  feverSummary.feverFreeHours !== null) && (
                  <div className="illness-spell-pills">
                    {feverSummary.feverEpisodeActive &&
                      feverSummary.feverDayCount !== null && (
                        <span className="illness-spell-pill is-fever">
                          {t("illnessFeverDayPeak", {
                            day: feverSummary.feverDayCount,
                            peak: feverSummary.peakTempC?.toFixed(1) ?? "—",
                          })}
                        </span>
                      )}
                    {!feverSummary.feverEpisodeActive &&
                      feverSummary.feverFreeHours !== null && (
                        <span className="illness-spell-pill is-recovering">
                          {t("illnessFeverFreeHours", {
                            hours: feverSummary.feverFreeHours,
                          })}
                          {feverSummary.lastMedicineHours !== null
                            ? ` · ${t("illnessLastMedHours", {
                                hours: feverSummary.lastMedicineHours,
                              })}`
                            : ""}
                        </span>
                      )}
                  </div>
                )}

                {feverSummary.latestReading.measurementSite === "armpit" && (
                  <small className="illness-site-hint">
                    {t("illnessArmpitSiteNote")}
                  </small>
                )}
              </>
            ) : (
              <div className="illness-clear-state">
                <strong>
                  {isAllClear
                    ? t("illnessAllClearTitle")
                    : t("illnessNoTemp7dTitle")}
                </strong>
                <p>
                  {activeChildPlans.length > 0 && isAllClear === false
                    ? t("illnessNoFeverWithPlansBody")
                    : t("illnessAllClearBody")}
                </p>
              </div>
            )}

            {feverSummary.activeSymptoms.length > 0 && (
              <div className="illness-symptom-chips">
                {feverSummary.activeSymptoms.map((sym) => (
                  <span key={sym} className="illness-symptom-chip">
                    {t(`symptom_${sym}`, { defaultValue: sym })}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="illness-overview-actions">
            <button
              type="button"
              className="portal-primary"
              onClick={() => openNewForm("symptom")}
            >
              + {t("illnessLogTempSymptom")}
            </button>
            <button
              type="button"
              className="portal-secondary"
              onClick={() => openNewForm("medicine")}
            >
              + {t("illnessLogMedicine")}
            </button>
          </div>
        </div>

        {/* Integrated 24h Vitals & Latest Weight Strip */}
        {(diaperTracked || feedingTracked || summary.milkTarget.weightG > 0) && (
          <div
            className={`illness-vitals-strip${
              hydration.lowWetDiaperWarning ? " is-caution" : ""
            }`}
          >
            {diaperTracked && (
              <div className="illness-vital-cell">
                <div className="illness-vital-top">
                  <span className="illness-metric-label">
                    {t("illnessWetDiapers24h")}
                  </span>
                  {hydration.lowWetDiaperWarning && (
                    <span className="illness-caution-pill">
                      {t("illnessLowWetDiapersBadge")}
                    </span>
                  )}
                </div>
                <strong>
                  {hydration.wetDiapers24h}
                  {hydration.poopDiapers24h > 0 && (
                    <small>
                      {" "}
                      · {hydration.poopDiapers24h} {t("poop")}
                    </small>
                  )}
                </strong>
                <small>
                  {hydration.baselineDailyWetDiapers !== null
                    ? t("illnessWetDiaperBaseline", {
                        avg: hydration.baselineDailyWetDiapers,
                      })
                    : t("illnessNoDiaperBaseline")}
                </small>
              </div>
            )}
            {feedingTracked && (
              <div className="illness-vital-cell">
                <span className="illness-metric-label">
                  {t("illnessMilkIntake24h")}
                </span>
                <strong>
                  {hydration.intakeMl24h > 0
                    ? `${hydration.intakeMl24h} ml`
                    : `${hydration.feedCount24h}×`}
                </strong>
                <small>
                  {hydration.intakePercentOfTarget !== null &&
                  hydration.milkTargetMl !== null
                    ? t("illnessIntakeTargetPct", {
                        pct: hydration.intakePercentOfTarget,
                        target: hydration.milkTargetMl,
                      })
                    : t("illnessFeedsLogged24h", {
                        count: hydration.feedCount24h,
                      })}
                </small>
              </div>
            )}
            {summary.milkTarget.weightG > 0 && (
              <div
                className={`illness-vital-cell${
                  summary.milkTarget.weightIsStale ? " is-stale" : ""
                }`}
              >
                <span className="illness-metric-label">{t("weight")}</span>
                <strong>{(summary.milkTarget.weightG / 1000).toFixed(2)} kg</strong>
                <small>
                  {summary.milkTarget.weightMeasuredAt ?? "—"}
                  {summary.milkTarget.weightIsStale
                    ? ` · ${t("illnessWeightStaleShort")}`
                    : ""}
                </small>
              </div>
            )}
          </div>
        )}
      </article>

      {/* Synced Medicine Plans & Daily Checklist */}
      <MedicineChecklistCard
        familyId={familyId}
        selectedChild={child}
        selectedDate={summary.today}
        familyTimezone={
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta"
        }
        serverNow={nowMs}
        entries={entries}
        plans={medicinePlans}
        canManagePlans={canManagePlans}
        includeAdHoc={false}
        showEmptyState
        showIllnessLink={false}
        onChanged={async (msg) => {
          if (msg) setNotice(msg);
          await loadLogs();
          await onLogsMutated?.();
        }}
        onSelectEntry={(entryId) => {
          setHistory(null);
          setSelectedEntryId(entryId);
        }}
      />

      {/* Ad-hoc Interval Countdown Card — only rendered when active countdowns exist */}
      {scheduledMedicines.length > 0 && (
        <article className="health-card illness-countdown-card">
          <div className="illness-card-header">
            <span className="illness-kicker">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15.5 14" />
              </svg>
              <span>{t("illnessNextDoseTitle")}</span>
            </span>
            <span className="illness-count-pill">
              {scheduledMedicines.length}
            </span>
          </div>

          <ul className="illness-countdown-list">
            {scheduledMedicines.map((group) => {
              const countdownText = formatCountdownShort(
                group.remainingMs ?? 0,
                language,
              );
              return (
                <li
                  key={group.normalizedName}
                  className={`illness-countdown-item${
                    group.isOverdue
                      ? " is-overdue"
                      : group.isDueSoon
                        ? " is-soon"
                        : ""
                  }`}
                >
                  <div className="illness-countdown-info">
                    <div className="illness-countdown-top">
                      <strong>{group.displayName}</strong>
                      <span
                        className={`illness-countdown-badge${
                          group.isOverdue
                            ? " is-overdue"
                            : group.isDueSoon
                              ? " is-soon"
                              : ""
                        }`}
                      >
                        {group.isOverdue
                          ? t("illnessOverdueBy", { time: countdownText })
                          : t("illnessDueIn", { time: countdownText })}
                      </span>
                    </div>
                    <small className="illness-countdown-meta">
                      {group.latestDose.dose}{" "}
                      {formatMedUnitLabel(
                        group.latestDose.unit,
                        group.latestDose.dose,
                        t,
                      )}{" "}
                      ·{" "}
                      {t("illnessLastGivenMeta", {
                        name:
                          group.latestDose.createdByDisplayName ??
                          t("familyLevel"),
                        time: formatTime(group.latestDose.startedAt),
                      })}
                    </small>
                  </div>
                  <div className="illness-countdown-actions">
                    <button
                      type="button"
                      className="portal-primary illness-give-btn"
                      disabled={busy}
                      onClick={() => startRepeatMedicine(group)}
                    >
                      {t("illnessGiveDose")}
                    </button>
                    <button
                      type="button"
                      className="illness-ghost-btn illness-stop-btn"
                      onClick={() => dismissSchedule(group.latestDose.id)}
                      title={t("illnessStopSchedule")}
                    >
                      {t("illnessStopSchedule")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </article>
      )}

      {/* Compact 1-Row Quick Temperature Check */}
      <form
        className="health-card illness-quick-temp"
        onSubmit={submitQuickTemp}
      >
        <div className="illness-quick-temp-head">
          <div className="illness-section-title-group">
            <span className="illness-section-icon is-warm" aria-hidden="true">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
              </svg>
            </span>
            <div>
              <h3>{t("illnessQuickTempTitle")}</h3>
              <small>{t("illnessQuickTempSubtitle")}</small>
            </div>
          </div>
        </div>

        <div className="illness-quick-temp-controls">
          <label className="illness-quick-temp-input" htmlFor="illness-quick-temp">
            <span>{t("temperatureC")}</span>
            <input
              id="illness-quick-temp"
              name="quickTemp"
              type="number"
              inputMode="decimal"
              min="34"
              max="43"
              step="0.1"
              placeholder="37.8"
              value={quickTemp}
              onChange={(event) => setQuickTemp(event.target.value)}
            />
          </label>
          <label className="illness-quick-temp-site">
            <span>{t("tempSiteLabel")}</span>
            <OptionSelector
              name="quickMeasurementSite"
              title={t("tempSiteLabel")}
              value={quickSite}
              onChange={(next) => setQuickSite(next)}
            >
              {TEMP_SITES.map((site) => (
                <option key={site} value={site}>
                  {t(`tempSite_${site}`)}
                </option>
              ))}
            </OptionSelector>
          </label>
          <button
            type="submit"
            className="portal-primary illness-quick-temp-save"
            disabled={quickSaving || !quickTemp.trim()}
          >
            {quickSaving ? t("loading") : t("save")}
          </button>
        </div>

        <div className="illness-quick-symptoms-wrap">
          <button
            type="button"
            className={`illness-chip-toggle-btn${
              quickSymptomsOpen || quickSymptoms.length > 0 ? " is-active" : ""
            }`}
            aria-expanded={quickSymptomsOpen}
            onClick={() => setQuickSymptomsOpen((prev) => !prev)}
          >
            {quickSymptoms.length > 0
              ? t("illnessSymptomsSelected", { count: quickSymptoms.length })
              : `+ ${t("illnessAddSymptoms")}`}
          </button>

          {(quickSymptomsOpen || quickSymptoms.length > 0) && (
            <div className="illness-quick-symptom-row">
              {QUICK_SYMPTOMS.map((sym) => {
                const active = quickSymptoms.includes(sym);
                return (
                  <button
                    key={sym}
                    type="button"
                    aria-pressed={active}
                    className={`illness-pill-chip${active ? " is-active" : ""}`}
                    onClick={() =>
                      setQuickSymptoms((prev) =>
                        prev.includes(sym)
                          ? prev.filter((item) => item !== sym)
                          : [...prev, sym],
                      )
                    }
                  >
                    {t(`symptom_${sym}`)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </form>

      {/* Fever Curve + Medicine Overlay Chart */}
      <article className="health-card illness-chart-card">
        <div className="illness-chart-header">
          <div className="illness-section-title-group">
            <span className="illness-section-icon is-coral" aria-hidden="true">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
            </span>
            <div>
              <h3>{t("illnessChartTitle")}</h3>
              <small>{t("illnessChartSubtitle")}</small>
            </div>
          </div>
          <div
            className="illness-segmented"
            role="group"
            aria-label={t("illnessChartTitle")}
          >
            {(["24h", "72h", "7d"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={range === option}
                className={`illness-segment-btn${
                  range === option ? " is-active" : ""
                }`}
                onClick={() => setRange(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        {chartPoints.length > 0 ? (
          <div className="illness-chart-wrap">
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart
                data={chartPoints}
                margin={{ top: 14, right: 16, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" opacity={0.28} />
                <XAxis
                  dataKey="timestampMs"
                  type="number"
                  scale="time"
                  domain={chartDomainX}
                  tickFormatter={(value: number) =>
                    range === "24h"
                      ? new Date(value).toLocaleTimeString(dateLocale, {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : new Date(value).toLocaleDateString(dateLocale, {
                          day: "numeric",
                          month: "short",
                        })
                  }
                  fontSize={11}
                />
                <YAxis
                  domain={[chartMinY, chartMaxY]}
                  tickFormatter={(value: number) => `${value.toFixed(1)}°`}
                  fontSize={11}
                  width={48}
                />
                <Tooltip
                  content={<FeverChartTooltip locale={dateLocale} t={t} />}
                />
                <ReferenceLine
                  y={37.5}
                  stroke="#d97706"
                  strokeDasharray="4 4"
                  label={{
                    value: "37.5°C",
                    position: "insideTopRight",
                    fill: "#b45309",
                    fontSize: 11,
                  }}
                />
                <ReferenceLine
                  y={38.0}
                  stroke="#dc2626"
                  strokeDasharray="5 3"
                  label={{
                    value: "38.0°C",
                    position: "insideTopRight",
                    fill: "#b91c1c",
                    fontSize: 11,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="temperatureC"
                  stroke="#e05a47"
                  strokeWidth={2.5}
                  connectNulls
                  dot={{ r: 4, fill: "#e05a47", strokeWidth: 1.5, stroke: "#fff" }}
                  activeDot={{ r: 6 }}
                  isAnimationActive={false}
                />
                <Scatter
                  dataKey="medicineMarkerTemp"
                  fill="#0f766e"
                  stroke="#ffffff"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
            <div className="illness-chart-legend">
              <span>
                <i className="illness-legend-dot is-temp" />
                {t("illnessLegendTemp")}
              </span>
              <span>
                <i className="illness-legend-dot is-med" />
                {t("illnessLegendMedicine")}
              </span>
              <span>
                <i className="illness-legend-line is-elevated" />
                37.5°C {t("illnessStatusElevated")}
              </span>
              <span>
                <i className="illness-legend-line is-fever" />
                38.0°C {t("illnessStatusFever")}
              </span>
            </div>
          </div>
        ) : (
          <p className="illness-empty-chart">{t("illnessChartEmpty")}</p>
        )}
      </article>

      {/* Active Medicines & 24h Safety Summary — only rendered when medicines were logged in 7d */}
      {activeMedicines.length > 0 && (
        <article className="health-card illness-meds-card">
          <div className="illness-card-header">
            <div className="illness-section-title-group">
              <span className="illness-section-icon is-teal" aria-hidden="true">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
                </svg>
              </span>
              <div>
                <h3>{t("illnessActiveMedsTitle")}</h3>
                <small>{t("illnessActiveMedsSubtitle")}</small>
              </div>
            </div>
          </div>

          <div className="illness-meds-grid">
            {activeMedicines.map((group) => {
              const d = group.latestDose;
              const unitLabel = formatMedUnitLabel(d.unit, d.dose, t);
              const routeLabel = d.route
                ? t(`medRoute_${d.route}`, { defaultValue: d.route })
                : null;
              return (
                <div key={group.normalizedName} className="illness-med-tile">
                  <div className="illness-med-tile-top">
                    <strong>{group.displayName}</strong>
                    <span
                      className={`illness-24h-pill${
                        group.high24hCaution ? " is-caution" : ""
                      }`}
                    >
                      {t("illnessDosesIn24h", { count: group.dosesLast24h })}
                    </span>
                  </div>
                  <p className="illness-med-dose-line">
                    {d.dose} {unitLabel}
                    {routeLabel ? ` · ${routeLabel}` : ""}
                    {d.nextDoseInHours
                      ? ` · ${t("illnessEveryHours", { hours: d.nextDoseInHours })}`
                      : ""}
                  </p>
                  <small className="illness-med-last-line">
                    {t("illnessLastGivenFull", {
                      ago: formatRelativeAgo(d.startedAt),
                      name: d.createdByDisplayName ?? t("familyLevel"),
                    })}
                  </small>
                  {group.high24hCaution && (
                    <small className="illness-caution-note">
                      {t("illnessHigh24hCautionNote")}
                    </small>
                  )}
                  <div className="illness-med-tile-actions">
                    <button
                      type="button"
                      className="portal-secondary"
                      disabled={busy}
                      onClick={() => startRepeatMedicine(group)}
                    >
                      ↻ {t("illnessRepeatDose")}
                    </button>
                    {group.isTooEarly && group.remainingMs !== null && (
                      <small className="illness-early-hint">
                        {t("illnessTooEarlyHint", {
                          time: formatCountdownShort(
                            group.remainingMs,
                            language,
                          ),
                        })}
                      </small>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </article>
      )}

      {/* Filterable Chronological Illness & Medicine Log */}
      <article className="health-card illness-log-card">
        <div className="illness-card-header">
          <div className="illness-section-title-group">
            <span className="illness-section-icon" aria-hidden="true">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <line x1="3" y1="6" x2="3.01" y2="6" />
                <line x1="3" y1="12" x2="3.01" y2="12" />
                <line x1="3" y1="18" x2="3.01" y2="18" />
              </svg>
            </span>
            <h3>{t("illnessLogTitle")}</h3>
          </div>
          <div
            className="illness-segmented"
            role="group"
            aria-label={t("illnessLogTitle")}
          >
            {(["all", "symptom", "medicine"] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                aria-pressed={logFilter === filter}
                className={`illness-segment-btn${
                  logFilter === filter ? " is-active" : ""
                }`}
                onClick={() => setLogFilter(filter)}
              >
                {t(`illnessFilter_${filter}`)}
              </button>
            ))}
          </div>
        </div>

        {loading && entries.length === 0 ? (
          <p className="portal-loading">{t("loading")}</p>
        ) : illnessLogEntries.length > 0 ? (
          <ul className="illness-log-list">
            {illnessLogEntries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="illness-log-row"
                  onClick={() => {
                    setHistory(null);
                    setSelectedEntryId(entry.id);
                  }}
                >
                  <span className={`illness-log-icon is-${entry.type}`}>
                    <ActivityIcon kind={entry.type} size={16} />
                  </span>
                  <span className="illness-log-body">
                    <span className="illness-log-title">
                      {formatEntryDetailSummary(entry, nowMs, t) ||
                        labels[entry.type]}
                    </span>
                    <small className="illness-log-meta">
                      {formatDateTime(entry.startedAt)}
                      {entry.createdByDisplayName
                        ? ` · ${entry.createdByDisplayName}`
                        : ""}
                      {entry.note ? ` · “${entry.note}”` : ""}
                    </small>
                  </span>
                  <span className="illness-log-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="illness-empty-inline">{t("illnessLogEmpty")}</p>
        )}
      </article>

      {/* Doctor Summary + Age-Aware Safety Notice */}
      <div className="illness-doctor-grid">
        <article className="health-card illness-doctor-card">
          <div className="illness-section-title-group">
            <span className="illness-section-icon is-teal" aria-hidden="true">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
              </svg>
            </span>
            <div>
              <h3>{t("illnessDoctorCardTitle")}</h3>
              <small>{t("illnessDoctorCardSubtitle")}</small>
            </div>
          </div>

          <div className="illness-doctor-actions">
            <button
              type="button"
              className="portal-primary"
              onClick={() =>
                void handleCopyOrShare(hasWebShare ? "share" : "copy")
              }
            >
              {copiedState === "copied"
                ? `✓ ${t("illnessSummaryCopied")}`
                : copiedState === "shared"
                  ? `✓ ${t("illnessSummaryShared")}`
                  : hasWebShare
                    ? t("illnessShareForDoctor")
                    : t("illnessCopyForDoctor")}
            </button>
            {hasWebShare && (
              <button
                type="button"
                className="portal-secondary"
                onClick={() => void handleCopyOrShare("copy")}
              >
                {copiedState === "copied"
                  ? `✓ ${t("illnessSummaryCopied")}`
                  : t("illnessCopyText")}
              </button>
            )}
            <Link to="/health/report" className="portal-secondary">
              {t("illnessOpenPdfReport")}
            </Link>
          </div>
          <button
            type="button"
            className="illness-ghost-btn illness-preview-toggle"
            aria-expanded={summaryPreviewOpen}
            onClick={() => setSummaryPreviewOpen((prev) => !prev)}
          >
            <span>
              {summaryPreviewOpen
                ? t("illnessHidePreview")
                : t("illnessPreviewSummary")}
            </span>
            <svg
              className={`illness-chevron-icon${summaryPreviewOpen ? " is-open" : ""}`}
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          {summaryPreviewOpen && (
            <pre className="illness-summary-preview">{doctorSummaryText}</pre>
          )}
        </article>

        <article
          className={`health-card illness-safety-card${
            hasUrgentSafetyNotice ? " has-urgent" : ""
          }`}
        >
          <details className="illness-safety-details" open={hasUrgentSafetyNotice}>
            <summary className="illness-safety-summary">
              <span className="illness-safety-summary-left">
                <span
                  className={`illness-section-icon${
                    hasUrgentSafetyNotice ? " is-urgent" : ""
                  }`}
                  aria-hidden="true"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="16" x2="12" y2="12" />
                    <line x1="12" y1="8" x2="12.01" y2="8" />
                  </svg>
                </span>
                <span className="illness-safety-heading">
                  <span>{t("illnessSafetyCardTitle")}</span>
                  <small>{t("illnessSafetyNonDiagnostic")}</small>
                </span>
              </span>
              <svg
                className="illness-safety-chevron"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </summary>
            <ul className="illness-safety-list">
              {safetyNotices.map((item) => (
                <li
                  key={item.id}
                  className={`illness-safety-item is-${item.level}`}
                >
                  <strong>
                    {item.params
                      ? t(item.titleKey, item.params)
                      : t(item.titleKey)}
                  </strong>
                  <p>
                    {item.params
                      ? t(item.bodyKey, item.params)
                      : t(item.bodyKey)}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        </article>
      </div>

      {/* Existing Entry Form Dialog (with prefill support) */}
      <JournalEntryFormDialog
        dialogRef={formDialogRef}
        open={formOpen}
        kind={formKind}
        editingEntry={editingEntry}
        prefillDetails={prefillDetails}
        prefillKey={prefillKey}
        familyId={familyId}
        childrenList={childrenList}
        selectedChildren={[child.id]}
        entries={entries}
        labels={labels}
        busy={busy}
        setBusy={setBusy}
        clock={nowMs}
        onRefreshClock={() => setNowMs(Date.now())}
        quickBottleMl={[60, 90, 120, 150]}
        pumpingSideMode="combined"
        nextSide="left"
        sleepCategoryDefault="nap"
        mpasiUnderSixMonths={summary.ageDays < 180}
        breastfeedSummary={(entry) => formatBreastfeedSummary(entry, nowMs, t)}
        isRetryableApiError={(err) => {
          const status =
            typeof err === "object" && err !== null && "status" in err
              ? Number((err as { status?: unknown }).status)
              : NaN;
          return !Number.isFinite(status) || status === 0 || status >= 500;
        }}
        onSaved={async (message) => {
          setFormOpen(false);
          setFormKind(null);
          setEditingEntry(null);
          setPrefillDetails(null);
          setNotice(message);
          await loadLogs();
          await onLogsMutated?.();
        }}
        onOfflineQueued={async () => {
          setFormOpen(false);
          setFormKind(null);
          setEditingEntry(null);
          setPrefillDetails(null);
          setNotice(t("offlineQueued"));
        }}
        onClose={() => {
          setFormOpen(false);
          setFormKind(null);
          setEditingEntry(null);
          setPrefillDetails(null);
        }}
      />

      {/* Existing Entry Detail Dialog */}
      <EntryDetailDialog
        dialogRef={detailDialogRef}
        selectedEntry={selectedEntry}
        childrenList={childrenList}
        labels={labels}
        history={history}
        busy={busy}
        serverOffsetMs={0}
        detailSummary={(entry) => formatEntryDetailSummary(entry, nowMs, t)}
        elapsed={(entry) => formatEntryElapsed(entry, nowMs)}
        formatTime={formatTime}
        formatDateTime={formatDateTime}
        onClose={() => setSelectedEntryId(null)}
        onEdit={openEditForm}
        onOpenHistory={handleOpenHistory}
        onDuplicate={(entry) => {
          setSelectedEntryId(null);
          if (entry.type === "medicine" || entry.type === "symptom") {
            openNewForm(entry.type, entry.details, `dup-${entry.id}-${Date.now()}`);
          }
        }}
        onTimerAction={async () => undefined}
        onStop={async () => undefined}
        onRemove={(entry) => setPendingDeleteEntry(entry)}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        state={
          pendingDeleteEntry
            ? {
                title: t("deleteEntry"),
                message: t("confirmDeleteEntry"),
                confirmLabel: t("delete"),
                danger: true,
                onConfirm: () => handleDeleteEntry(pendingDeleteEntry),
              }
            : null
        }
        busy={busy}
        onClose={() => setPendingDeleteEntry(null)}
      />

      {/* Early-Dose Safety Override Confirmation */}
      <ConfirmDialog
        state={
          earlyDoseConfirm
            ? {
                title: t("illnessEarlyDoseTitle"),
                message: t("illnessEarlyDoseConfirm", {
                  medicine: earlyDoseConfirm.displayName,
                  remaining: formatCountdownShort(
                    earlyDoseConfirm.remainingMs ?? 0,
                    language,
                  ),
                  caregiver:
                    earlyDoseConfirm.latestDose.createdByDisplayName ??
                    t("familyLevel"),
                  time: formatTime(earlyDoseConfirm.latestDose.startedAt),
                }),
                confirmLabel: t("illnessEarlyDoseProceed"),
                danger: true,
                onConfirm: () => startRepeatMedicine(earlyDoseConfirm, true),
              }
            : null
        }
        onClose={() => setEarlyDoseConfirm(null)}
      />
    </div>
  );
}
