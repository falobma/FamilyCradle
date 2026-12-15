import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  computeCareSchedulePlan,
  dateInTimeZone,
  localDateTimeToUtcMs,
} from "@familycradle/shared";
import type { ScheduleCompletedEvent, ScheduleSlot } from "@familycradle/shared";
import type {
  CareScheduleCheckItem,
  CareScheduleItem,
} from "../family/familyApi";
import { api, familyDateInTz, JournalApiError, uuidV7 } from "./journalHelpers";
import type { Child, Entry } from "./journalHelpers";
import { enqueueMutation, isRetryableFailure } from "../../lib/offlineCache";
import { ActivityIcon } from "../../components/ActivityIcon";

type ActiveModal =
  | {
      mode: "check";
      kind: "feeding" | "pumping";
      childId: string | null;
      slotIndex: number;
      defaultTime: string;
    }
  | {
      mode: "edit-check";
      check: CareScheduleCheckItem;
      slotIndex: number;
      defaultTime: string;
    };

type CheckSubmitMode = "time-only" | "bottle" | "breastfeed" | "pumping";

function formatClockInTz(utcMs: number, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(utcMs));
  } catch {
    return new Date(utcMs).toTimeString().slice(0, 5);
  }
}

function formatDeltaShort(
  deltaMs: number,
  t: ReturnType<typeof useTranslation>["t"],
) {
  const absMin = Math.round(Math.abs(deltaMs) / 60_000);
  if (absMin < 1) return t("scheduleDueNow");
  const hours = Math.floor(absMin / 60);
  const mins = absMin % 60;
  const duration =
    hours > 0
      ? mins > 0
        ? `${hours}h ${mins}m`
        : `${hours}h`
      : `${mins}m`;
  return deltaMs > 0
    ? t("scheduleNextIn", { duration })
    : t("scheduleOverdueBy", { duration });
}

function formatIntervalHours(minutes: number) {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}

export function ScheduleChecklist({
  familyId,
  selectedChild,
  selectedDate,
  familyTimezone,
  serverNow,
  entries,
  schedules,
  checks,
  quickBottleMl,
  pumpingSideMode,
  busy,
  onChanged,
  onOfflineQueued,
  onOpenSettings,
  onSelectEntry,
}: {
  familyId: string;
  selectedChild: Child | undefined;
  selectedDate: string;
  familyTimezone: string;
  serverNow: number;
  entries: Entry[];
  schedules: CareScheduleItem[];
  checks: CareScheduleCheckItem[];
  quickBottleMl: number[];
  pumpingSideMode: "combined" | "separate";
  busy: boolean;
  onChanged: () => Promise<void>;
  onOfflineQueued?: (() => Promise<void>) | undefined;
  onOpenSettings?: (() => void) | undefined;
  onSelectEntry: (entryId: string) => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [modal, setModal] = useState<ActiveModal | null>(null);
  const [timeInput, setTimeInput] = useState("06:00");
  const [submitMode, setSubmitMode] = useState<CheckSubmitMode>("time-only");
  const [bottleType, setBottleType] = useState<"formula" | "asip" | "mixed">(
    "asip",
  );
  const [bottleMl, setBottleMl] = useState(() =>
    String(quickBottleMl[0] ?? 90),
  );
  const [bfSide, setBfSide] = useState<"both" | "left" | "right">("both");
  const [bfMinutes, setBfMinutes] = useState("15");
  const [pumpCombinedMl, setPumpCombinedMl] = useState("60");
  const [pumpLeftMl, setPumpLeftMl] = useState("30");
  const [pumpRightMl, setPumpRightMl] = useState("30");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");
  const [expandedCards, setExpandedCards] = useState<
    Record<"feeding" | "pumping", boolean>
  >({ feeding: false, pumping: false });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (modal && !dialog.open) dialog.showModal();
    else if (!modal && dialog.open) dialog.close();
  }, [modal]);

  const todayInFamilyTz = familyDateInTz(familyTimezone, new Date(serverNow));
  const isViewingToday = selectedDate === todayInFamilyTz;

  const feedingSchedule = selectedChild
    ? schedules.find(
        (item) =>
          item.kind === "feeding" &&
          item.childId === selectedChild.id &&
          item.enabled,
      )
    : undefined;
  const pumpingSchedule = schedules.find(
    (item) => item.kind === "pumping" && item.enabled,
  );

  const feedingPlan = useMemo(() => {
    if (!feedingSchedule || !selectedChild) return null;
    const allEvents: ScheduleCompletedEvent[] = [
      ...entries
        .filter(
          (entry) =>
            entry.childId === selectedChild.id &&
            (entry.type === "bottle" || entry.type === "breastfeed") &&
            entry.status === "completed",
        )
        .map((entry) => ({
          id: entry.id,
          source: "log" as const,
          actualAt: entry.startedAt,
          logType: entry.type as "bottle" | "breastfeed",
          summary:
            entry.type === "bottle"
              ? `${entry.amountMl ?? 0} ml`
              : "DBF",
          version: entry.version,
        })),
      ...checks
        .filter(
          (check) =>
            check.kind === "feeding" && check.childId === selectedChild.id,
        )
        .map((check) => ({
          id: check.id,
          source: "check" as const,
          actualAt: check.checkedAt,
          version: check.version,
        })),
    ];
    const todayEvents = allEvents.filter(
      (event) =>
        dateInTimeZone(Date.parse(event.actualAt), familyTimezone) ===
        selectedDate,
    );
    const previousEvents = allEvents
      .filter(
        (event) =>
          dateInTimeZone(Date.parse(event.actualAt), familyTimezone) <
          selectedDate,
      )
      .sort((a, b) => Date.parse(b.actualAt) - Date.parse(a.actualAt));
    return computeCareSchedulePlan({
      config: feedingSchedule,
      dayDate: selectedDate,
      familyTimezone,
      todayEvents,
      previousDayLastEventAt: previousEvents[0]?.actualAt ?? null,
      nowMs: serverNow,
    });
  }, [
    feedingSchedule,
    selectedChild,
    entries,
    checks,
    familyTimezone,
    selectedDate,
    serverNow,
  ]);

  const pumpingPlan = useMemo(() => {
    if (!pumpingSchedule) return null;
    const allEvents: ScheduleCompletedEvent[] = [
      ...entries
        .filter(
          (entry) => entry.type === "pumping" && entry.status === "completed",
        )
        .map((entry) => ({
          id: entry.id,
          source: "log" as const,
          actualAt: entry.startedAt,
          logType: "pumping" as const,
          summary: `${entry.amountMl ?? 0} ml`,
          version: entry.version,
        })),
      ...checks
        .filter((check) => check.kind === "pumping")
        .map((check) => ({
          id: check.id,
          source: "check" as const,
          actualAt: check.checkedAt,
          version: check.version,
        })),
    ];
    const todayEvents = allEvents.filter(
      (event) =>
        dateInTimeZone(Date.parse(event.actualAt), familyTimezone) ===
        selectedDate,
    );
    const previousEvents = allEvents
      .filter(
        (event) =>
          dateInTimeZone(Date.parse(event.actualAt), familyTimezone) <
          selectedDate,
      )
      .sort((a, b) => Date.parse(b.actualAt) - Date.parse(a.actualAt));
    return computeCareSchedulePlan({
      config: pumpingSchedule,
      dayDate: selectedDate,
      familyTimezone,
      todayEvents,
      previousDayLastEventAt: previousEvents[0]?.actualAt ?? null,
      nowMs: serverNow,
    });
  }, [pumpingSchedule, entries, checks, familyTimezone, selectedDate, serverNow]);

  function openCheckModal(
    kind: "feeding" | "pumping",
    childId: string | null,
    slot: ScheduleSlot,
  ) {
    const defaultClock = isViewingToday
      ? formatClockInTz(serverNow, familyTimezone)
      : formatClockInTz(slot.timeMs, familyTimezone);
    setTimeInput(defaultClock);
    setSubmitMode("time-only");
    setBottleMl(String(quickBottleMl[0] ?? 90));
    setModalError("");
    setModal({
      mode: "check",
      kind,
      childId,
      slotIndex: slot.index,
      defaultTime: defaultClock,
    });
  }

  function openEditCheckModal(checkId: string, slotIndex: number) {
    const found = checks.find((item) => item.id === checkId);
    if (!found) return;
    const clock = formatClockInTz(Date.parse(found.checkedAt), familyTimezone);
    setTimeInput(clock);
    setModalError("");
    setModal({
      mode: "edit-check",
      check: found,
      slotIndex,
      defaultTime: clock,
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!modal || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeInput)) {
      setModalError(t("requestError"));
      return;
    }
    const utcMs = localDateTimeToUtcMs(selectedDate, timeInput, familyTimezone);
    const actualIso = new Date(utcMs).toISOString();
    setSubmitting(true);
    setModalError("");
    const queueIfRetryable = async (
      error: unknown,
      mutation: Parameters<typeof enqueueMutation>[0],
    ) => {
      const retryable =
        error instanceof JournalApiError
          ? isRetryableFailure(error.status)
          : true;
      if (!retryable) throw error;
      await enqueueMutation(mutation);
      setModal(null);
      await onOfflineQueued?.();
    };
    try {
      if (modal.mode === "edit-check") {
        await api(`/api/schedule-checks/${modal.check.id}`, "PATCH", {
          version: modal.check.version,
          checkedAt: actualIso,
        });
      } else if (submitMode === "time-only") {
        const id = uuidV7();
        const body = {
          id,
          ...(modal.kind === "feeding" ? { childId: modal.childId } : {}),
          kind: modal.kind,
          checkedAt: actualIso,
        };
        try {
          await api(`/api/families/${familyId}/schedule-checks`, "POST", body);
        } catch (error) {
          await queueIfRetryable(error, {
            id,
            familyId,
            url: `/api/families/${familyId}/schedule-checks`,
            method: "POST",
            body,
            optimistic: {
              kind: "schedule-check",
              record: {
                id,
                familyId,
                childId: modal.kind === "feeding" ? modal.childId : null,
                kind: modal.kind,
                checkedAt: actualIso,
                note: null,
                createdBy: "local",
                version: 1,
              },
            },
          });
          return;
        }
      } else if (submitMode === "bottle" && modal.childId) {
        const ml = Number(bottleMl);
        if (!Number.isInteger(ml) || ml < 1 || ml > 400) {
          setModalError(t("scheduleInvalidAmount"));
          setSubmitting(false);
          return;
        }
        const id = uuidV7();
        const body = {
          id,
          childId: modal.childId,
          type: "bottle" as const,
          startedAt: actualIso,
          amountMl: ml,
          details: { milkType: bottleType },
          source: "quick" as const,
        };
        try {
          await api(`/api/families/${familyId}/logs`, "POST", body);
        } catch (error) {
          await queueIfRetryable(error, {
            id,
            familyId,
            url: `/api/families/${familyId}/logs`,
            method: "POST",
            body,
            optimistic: {
              kind: "log",
              record: {
                id,
                type: "bottle",
                childId: modal.childId,
                startedAt: actualIso,
                endedAt: actualIso,
                status: "completed",
                amountMl: ml,
                details: { milkType: bottleType },
                note: null,
                createdBy: "local",
                updatedBy: "local",
                version: 1,
                durationSec: null,
              },
            },
          });
          return;
        }
      } else if (submitMode === "breastfeed" && modal.childId) {
        const minutes = Number(bfMinutes);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) {
          setModalError(t("breastfeedDurationError"));
          setSubmitting(false);
          return;
        }
        const sec = minutes * 60;
        const endedAt = new Date(utcMs + sec * 1000).toISOString();
        const leftSec =
          bfSide === "both"
            ? Math.ceil(sec / 2)
            : bfSide === "left"
              ? sec
              : 0;
        const rightSec =
          bfSide === "both"
            ? Math.floor(sec / 2)
            : bfSide === "right"
              ? sec
              : 0;
        const id = uuidV7();
        const details = {
          ...(bfSide !== "both" ? { lastSide: bfSide } : {}),
          leftSec,
          rightSec,
        };
        const body = {
          id,
          childId: modal.childId,
          type: "breastfeed" as const,
          startedAt: actualIso,
          endedAt,
          details,
          source: "quick" as const,
        };
        try {
          await api(`/api/families/${familyId}/logs`, "POST", body);
        } catch (error) {
          await queueIfRetryable(error, {
            id,
            familyId,
            url: `/api/families/${familyId}/logs`,
            method: "POST",
            body,
            optimistic: {
              kind: "log",
              record: {
                id,
                type: "breastfeed",
                childId: modal.childId,
                startedAt: actualIso,
                endedAt,
                status: "completed",
                amountMl: null,
                details,
                note: null,
                createdBy: "local",
                updatedBy: "local",
                version: 1,
                durationSec: sec,
              },
            },
          });
          return;
        }
      } else if (submitMode === "pumping") {
        const leftMl = Number(pumpLeftMl || 0);
        const rightMl = Number(pumpRightMl || 0);
        const total =
          pumpingSideMode === "separate"
            ? leftMl + rightMl
            : Number(pumpCombinedMl || 0);
        if (!Number.isInteger(total) || total < 0 || total > 2000) {
          setModalError(t("scheduleInvalidAmount"));
          setSubmitting(false);
          return;
        }
        const id = uuidV7();
        const details = {
          sideMode: pumpingSideMode,
          ...(pumpingSideMode === "separate" ? { leftMl, rightMl } : {}),
        };
        const body = {
          id,
          type: "pumping" as const,
          startedAt: actualIso,
          amountMl: total,
          details,
          source: "quick" as const,
        };
        try {
          await api(`/api/families/${familyId}/logs`, "POST", body);
        } catch (error) {
          await queueIfRetryable(error, {
            id,
            familyId,
            url: `/api/families/${familyId}/logs`,
            method: "POST",
            body,
            optimistic: {
              kind: "log",
              record: {
                id,
                type: "pumping",
                childId: null,
                startedAt: actualIso,
                endedAt: actualIso,
                status: "completed",
                amountMl: total,
                details,
                note: null,
                createdBy: "local",
                updatedBy: "local",
                version: 1,
                durationSec: null,
              },
            },
          });
          return;
        }
      }
      setModal(null);
      await onChanged();
    } catch (error) {
      setModalError(
        error instanceof Error ? error.message : t("requestError"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUncheck(checkId: string) {
    setSubmitting(true);
    setModalError("");
    try {
      await api(`/api/schedule-checks/${checkId}`, "DELETE");
      setModal(null);
      await onChanged();
    } catch (error) {
      setModalError(
        error instanceof Error ? error.message : t("requestError"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!feedingPlan && !pumpingPlan) {
    if (!onOpenSettings) return null;
    return (
      <div className="schedule-setup-banner">
        <div>
          <strong>{t("schedulesTitle")}</strong>
          <p className="portal-muted">{t("scheduleSetupPrompt")}</p>
        </div>
        <button
          className="portal-secondary"
          onClick={onOpenSettings}
          type="button"
        >
          {t("configureSchedules")}
        </button>
      </div>
    );
  }

  const renderCard = (
    kind: "feeding" | "pumping",
    config: CareScheduleItem,
    plan: NonNullable<typeof feedingPlan>,
  ) => {
    const title =
      kind === "feeding"
        ? `${t("feedingScheduleTitle")}${selectedChild ? ` · ${selectedChild.name}` : ""}`
        : t("pumpingScheduleTitle");
    const isExpanded = expandedCards[kind];
    const renderSlotRow = (slot: ScheduleSlot) => {
      const clock = formatClockInTz(slot.timeMs, familyTimezone);
      const isDone = slot.status === "done" && slot.event !== null;
      return (
        <li key={slot.index} className={`schedule-slot is-${slot.status}`}>
          <button
            type="button"
            className="schedule-slot-button"
            disabled={busy || submitting}
            onClick={() => {
              if (isDone && slot.event) {
                if (slot.event.source === "check") {
                  openEditCheckModal(slot.event.id, slot.index);
                } else {
                  onSelectEntry(slot.event.id);
                }
              } else {
                openCheckModal(
                  kind,
                  kind === "feeding" ? (selectedChild?.id ?? null) : null,
                  slot,
                );
              }
            }}
          >
            <span
              className={`schedule-checkbox${isDone ? " is-checked" : ""}`}
              aria-hidden="true"
            >
              {isDone ? "✓" : ""}
            </span>
            <span className="schedule-slot-index">#{slot.index}</span>
            <strong className="schedule-slot-time">
              {clock}
              {slot.rollsToNextDay && (
                <small className="schedule-next-day-badge">
                  {" "}
                  {t("scheduleNextDayShort")}
                </small>
              )}
            </strong>
            <span className="schedule-slot-tag">
              {isDone && slot.event
                ? slot.event.source === "log"
                  ? (slot.event.summary ?? t("scheduleLoggedTag"))
                  : t("scheduleCheckedTag")
                : slot.status === "overdue"
                  ? t("scheduleCheckNow")
                  : slot.status === "next"
                    ? t("scheduleNextTag")
                    : t("schedulePlannedTag")}
            </span>
          </button>
        </li>
      );
    };

    const statusPill = !isViewingToday
      ? null
      : plan.isComplete
        ? { tone: "complete", text: t("scheduleAllDone") }
        : plan.nextSlot && plan.nextDueDeltaMs !== null
          ? {
              tone: plan.nextSlot.status === "overdue" ? "overdue" : "next",
              text: formatDeltaShort(plan.nextDueDeltaMs, t),
            }
          : null;

    return (
      <article
        className={`schedule-card schedule-card-${kind}${statusPill ? ` is-${statusPill.tone}` : ""}`}
        key={kind}
        aria-label={title}
      >
        <div className="schedule-card-header">
          <div className="schedule-card-title-group">
            <span
              className={`schedule-icon-badge is-${kind}`}
              aria-hidden="true"
            >
              <ActivityIcon
                kind={kind === "feeding" ? "bottle" : "pumping"}
                size={20}
              />
            </span>
            <div>
              <h3>{title}</h3>
              <p className="schedule-card-meta">
                {t("scheduleRuleSummary", {
                  count: config.dailyCount,
                  hours: formatIntervalHours(config.intervalMinutes),
                })}
                {plan.anchoredFromOvernight
                  ? ` · ${t("scheduleFromOvernight")}`
                  : ""}
              </p>
            </div>
          </div>
          <div className="schedule-card-badges">
            <span className="schedule-progress-pill">
              {Math.min(plan.completedCount, plan.targetCount)}/
              {plan.targetCount}
              {plan.extraEvents.length > 0
                ? ` (+${plan.extraEvents.length})`
                : ""}
            </span>
            {onOpenSettings && (
              <button
                className="schedule-gear-button"
                type="button"
                aria-label={t("configureSchedules")}
                title={t("configureSchedules")}
                onClick={onOpenSettings}
              >
                <ActivityIcon kind="settings" size={16} />
              </button>
            )}
          </div>
        </div>

        {!isExpanded && plan.nextSlot ? (
          <button
            type="button"
            className={`schedule-next-hero is-${plan.nextSlot.status}`}
            disabled={busy || submitting}
            onClick={() =>
              openCheckModal(
                kind,
                kind === "feeding" ? (selectedChild?.id ?? null) : null,
                plan.nextSlot!,
              )
            }
          >
            <div className="schedule-next-hero-info">
              <div className="schedule-next-hero-time-row">
                <span className="schedule-slot-index">
                  #{plan.nextSlot.index}
                </span>
                <strong className="schedule-next-hero-clock">
                  {formatClockInTz(plan.nextSlot.timeMs, familyTimezone)}
                </strong>
                {plan.nextSlot.rollsToNextDay && (
                  <small className="schedule-next-day-badge">
                    {t("scheduleNextDayShort")}
                  </small>
                )}
              </div>
              {statusPill && (
                <span className={`schedule-status-pill is-${statusPill.tone}`}>
                  {statusPill.text}
                </span>
              )}
            </div>
            <span
              className={`schedule-check-cta is-${plan.nextSlot.status}`}
              aria-hidden="true"
            >
              ✓ {t("scheduleCheckAction")}
            </span>
          </button>
        ) : !isExpanded && plan.isComplete ? (
          <div className="schedule-status-banner is-complete">
            ✓ {t("scheduleAllDone")}
          </div>
        ) : null}

        {isExpanded && (
          <>
            {statusPill && (
              <div className={`schedule-status-banner is-${statusPill.tone}`}>
                {statusPill.text}
                {plan.nextSlot
                  ? ` · ${formatClockInTz(plan.nextSlot.timeMs, familyTimezone)}`
                  : ""}
              </div>
            )}
            <ol className="schedule-slot-list">
              {plan.slots.map((slot) => renderSlotRow(slot))}
            </ol>
            {plan.extraEvents.length > 0 && (
              <div className="schedule-extra-row">
                <span>{t("scheduleExtraToday")}:</span>
                <div className="schedule-extra-chips">
                  {plan.extraEvents.map((extra) => (
                    <button
                      key={extra.id}
                      type="button"
                      className="schedule-extra-chip"
                      onClick={() => {
                        if (extra.source === "check") {
                          openEditCheckModal(extra.id, plan.targetCount + 1);
                        } else {
                          onSelectEntry(extra.id);
                        }
                      }}
                    >
                      {formatClockInTz(
                        Date.parse(extra.actualAt),
                        familyTimezone,
                      )}
                      {extra.summary ? ` · ${extra.summary}` : ""}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        <button
          type="button"
          className="schedule-expand-button"
          aria-expanded={isExpanded}
          onClick={() =>
            setExpandedCards((prev) => ({ ...prev, [kind]: !prev[kind] }))
          }
        >
          {isExpanded
            ? `${t("scheduleHideAll")} ▴`
            : `${t("scheduleShowAll", {
                done: Math.min(plan.completedCount, plan.targetCount),
                total: plan.targetCount,
              })} ▾`}
        </button>
      </article>
    );
  };

  return (
    <section
      className="schedule-checklist-section"
      aria-label={t("schedulesTitle")}
    >
      <div className="schedule-checklist-grid">
        {feedingSchedule &&
          feedingPlan &&
          renderCard("feeding", feedingSchedule, feedingPlan)}
        {pumpingSchedule &&
          pumpingPlan &&
          renderCard("pumping", pumpingSchedule, pumpingPlan)}
      </div>

      <dialog
        aria-labelledby="schedule-check-title"
        className="journal-detail-dialog journal-form-dialog schedule-check-dialog"
        ref={dialogRef}
        onCancel={(event) => {
          event.preventDefault();
          setModal(null);
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) setModal(null);
        }}
      >
        {modal && (
          <form
            className="portal-form journal-sheet"
            onSubmit={(e) => void handleSubmit(e)}
          >
            <div className="journal-form-header">
              <h3 id="schedule-check-title">
                {modal.mode === "edit-check"
                  ? t("scheduleEditSlotTitle", { index: modal.slotIndex })
                  : modal.kind === "feeding"
                    ? t("scheduleCheckFeedingTitle", { index: modal.slotIndex })
                    : t("scheduleCheckPumpingTitle", { index: modal.slotIndex })}
              </h3>
              <button
                aria-label={t("close")}
                className="journal-detail-close"
                onClick={() => setModal(null)}
                type="button"
              >
                ×
              </button>
            </div>

            <label>
              {t("scheduleActualTime")}
              <input
                type="time"
                value={timeInput}
                onChange={(event) => setTimeInput(event.target.value)}
                required
              />
            </label>
            <p className="portal-muted schedule-cascade-hint">
              {t("scheduleCascadeHint")}
            </p>

            {modal.mode === "check" && modal.kind === "feeding" && (
              <>
                <div
                  className="schedule-mode-tabs"
                  role="tablist"
                  aria-label={t("scheduleCheckMode")}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={submitMode === "time-only"}
                    className={`schedule-mode-tab${submitMode === "time-only" ? " is-active" : ""}`}
                    onClick={() => setSubmitMode("time-only")}
                  >
                    {t("scheduleModeTimeOnly")}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={submitMode === "bottle"}
                    className={`schedule-mode-tab${submitMode === "bottle" ? " is-active" : ""}`}
                    onClick={() => setSubmitMode("bottle")}
                  >
                    {t("recordBottle")}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={submitMode === "breastfeed"}
                    className={`schedule-mode-tab${submitMode === "breastfeed" ? " is-active" : ""}`}
                    onClick={() => setSubmitMode("breastfeed")}
                  >
                    {t("recordBreastfeed")}
                  </button>
                </div>

                {submitMode === "bottle" && (
                  <div className="schedule-log-fields">
                    <label>
                      {t("milkType")}
                      <select
                        value={bottleType}
                        onChange={(event) =>
                          setBottleType(
                            event.target.value as "formula" | "asip" | "mixed",
                          )
                        }
                      >
                        <option value="asip">ASI</option>
                        <option value="formula">{t("formula")}</option>
                        <option value="mixed">{t("mixedMilk")}</option>
                      </select>
                    </label>
                    <div className="schedule-quick-chips">
                      {quickBottleMl.map((ml) => (
                        <button
                          key={ml}
                          type="button"
                          className={`portal-inline-button${bottleMl === String(ml) ? " is-selected" : ""}`}
                          onClick={() => setBottleMl(String(ml))}
                        >
                          {ml} ml
                        </button>
                      ))}
                    </div>
                    <label>
                      {t("amountMl")}
                      <input
                        type="number"
                        min={1}
                        max={400}
                        value={bottleMl}
                        onChange={(event) => setBottleMl(event.target.value)}
                        required
                      />
                    </label>
                  </div>
                )}

                {submitMode === "breastfeed" && (
                  <div className="schedule-log-fields">
                    <label>
                      {t("scheduleSideLabel")}
                      <select
                        value={bfSide}
                        onChange={(event) =>
                          setBfSide(
                            event.target.value as "both" | "left" | "right",
                          )
                        }
                      >
                        <option value="both">{t("bothSides")}</option>
                        <option value="left">{t("left")}</option>
                        <option value="right">{t("right")}</option>
                      </select>
                    </label>
                    <div className="schedule-quick-chips">
                      {[5, 10, 15, 20].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          className={`portal-inline-button${bfMinutes === String(mins) ? " is-selected" : ""}`}
                          onClick={() => setBfMinutes(String(mins))}
                        >
                          {mins} min
                        </button>
                      ))}
                    </div>
                    <label>
                      {t("scheduleDurationMinutes")}
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={bfMinutes}
                        onChange={(event) => setBfMinutes(event.target.value)}
                        required
                      />
                    </label>
                  </div>
                )}
              </>
            )}

            {modal.mode === "check" && modal.kind === "pumping" && (
              <>
                <div
                  className="schedule-mode-tabs"
                  role="tablist"
                  aria-label={t("scheduleCheckMode")}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={submitMode === "time-only"}
                    className={`schedule-mode-tab${submitMode === "time-only" ? " is-active" : ""}`}
                    onClick={() => setSubmitMode("time-only")}
                  >
                    {t("scheduleModeTimeOnly")}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={submitMode === "pumping"}
                    className={`schedule-mode-tab${submitMode === "pumping" ? " is-active" : ""}`}
                    onClick={() => setSubmitMode("pumping")}
                  >
                    {t("pumping")}
                  </button>
                </div>

                {submitMode === "pumping" && (
                  <div className="schedule-log-fields">
                    {pumpingSideMode === "separate" ? (
                      <div className="portal-form-row">
                        <label>
                          {t("left")} (ml)
                          <input
                            type="number"
                            min={0}
                            max={1000}
                            value={pumpLeftMl}
                            onChange={(event) =>
                              setPumpLeftMl(event.target.value)
                            }
                            required
                          />
                        </label>
                        <label>
                          {t("right")} (ml)
                          <input
                            type="number"
                            min={0}
                            max={1000}
                            value={pumpRightMl}
                            onChange={(event) =>
                              setPumpRightMl(event.target.value)
                            }
                            required
                          />
                        </label>
                      </div>
                    ) : (
                      <label>
                        {t("amountMl")}
                        <input
                          type="number"
                          min={0}
                          max={2000}
                          value={pumpCombinedMl}
                          onChange={(event) =>
                            setPumpCombinedMl(event.target.value)
                          }
                          required
                        />
                      </label>
                    )}
                  </div>
                )}
              </>
            )}

            {modalError && (
              <p className="portal-message portal-error" role="alert">
                {modalError}
              </p>
            )}

            <div className="portal-actions">
              <button
                className="portal-primary"
                disabled={submitting}
                type="submit"
              >
                {modal.mode === "edit-check"
                  ? t("save")
                  : t("scheduleConfirmCheck")}
              </button>
              {modal.mode === "edit-check" && (
                <button
                  className="portal-danger-button"
                  disabled={submitting}
                  onClick={() => void handleUncheck(modal.check.id)}
                  type="button"
                >
                  {t("scheduleUncheck")}
                </button>
              )}
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
