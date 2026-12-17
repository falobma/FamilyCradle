import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  computeCareSchedulePlan,
  dateInTimeZone,
  isFeedingEnabled,
  isModuleEnabled,
} from "@familycradle/shared";
import type {
  ScheduleCompletedEvent,
  ScheduleSlot,
  TrackableModule,
} from "@familycradle/shared";
import type {
  CareScheduleCheckItem,
  CareScheduleItem,
} from "../family/familyApi";
import { familyDateInTz } from "./journalHelpers";
import type { Child, Entry } from "./journalHelpers";
import { ActivityIcon } from "../../components/ActivityIcon";
import { ScheduleCheckModal } from "./ScheduleCheckModal";
import {
  formatClockInTz,
  formatDeltaShort,
  formatIntervalHours,
} from "./scheduleChecklistHelpers";
import type { ActiveModal } from "./scheduleChecklistHelpers";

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
  enabledModules,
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
  enabledModules?: TrackableModule[] | undefined;
  busy: boolean;
  onChanged: () => Promise<void>;
  onOfflineQueued?: (() => Promise<void>) | undefined;
  onOpenSettings?: (() => void) | undefined;
  onSelectEntry: (entryId: string) => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [modal, setModal] = useState<ActiveModal | null>(null);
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

  const feedingSchedule =
    selectedChild && isFeedingEnabled(enabledModules)
      ? schedules.find(
          (item) =>
            item.kind === "feeding" &&
            item.childId === selectedChild.id &&
            item.enabled,
        )
      : undefined;
  const pumpingSchedule = isModuleEnabled(enabledModules, "pumping")
    ? schedules.find((item) => item.kind === "pumping" && item.enabled)
    : undefined;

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
            entry.type === "bottle" ? `${entry.amountMl ?? 0} ml` : "DBF",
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
  }, [
    pumpingSchedule,
    entries,
    checks,
    familyTimezone,
    selectedDate,
    serverNow,
  ]);

  function openCheckModal(
    kind: "feeding" | "pumping",
    childId: string | null,
    slot: ScheduleSlot,
  ) {
    const defaultClock = isViewingToday
      ? formatClockInTz(serverNow, familyTimezone)
      : formatClockInTz(slot.timeMs, familyTimezone);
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
    setModal({
      mode: "edit-check",
      check: found,
      slotIndex,
      defaultTime: clock,
    });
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
    priority: boolean,
  ) => {
    const baseTitle =
      kind === "feeding"
        ? t("feedingScheduleTitle")
        : t("pumpingScheduleTitle");
    const title =
      kind === "feeding" && selectedChild
        ? `${baseTitle} · ${selectedChild.name}`
        : baseTitle;
    const isExpanded = expandedCards[kind];
    const renderSlotRow = (slot: ScheduleSlot) => {
      const clock = formatClockInTz(slot.timeMs, familyTimezone);
      const isDone = slot.status === "done" && slot.event !== null;
      return (
        <li key={slot.index} className={`schedule-slot is-${slot.status}`}>
          <button
            type="button"
            className="schedule-slot-button"
            disabled={busy}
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
        className={`schedule-card schedule-card-${kind}${priority ? " is-priority" : ""}${statusPill ? ` is-${statusPill.tone}` : ""}`}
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
                size={kind === "pumping" ? 20 : 17}
              />
            </span>
            <h3 className="schedule-card-title">
              <span>{baseTitle}</span>
              {kind === "feeding" && selectedChild && (
                <span className="schedule-card-child">
                  {selectedChild.name}
                </span>
              )}
            </h3>
          </div>
          <div className="schedule-card-badges">
            <button
              type="button"
              className={`schedule-progress-toggle${isExpanded ? " is-expanded" : ""}`}
              aria-expanded={isExpanded}
              aria-label={
                isExpanded
                  ? t("scheduleHideAll")
                  : t("scheduleShowAll", {
                      done: Math.min(plan.completedCount, plan.targetCount),
                      total: plan.targetCount,
                    })
              }
              onClick={() =>
                setExpandedCards((prev) => ({ ...prev, [kind]: !prev[kind] }))
              }
            >
              <span>
                {Math.min(plan.completedCount, plan.targetCount)}/
                {plan.targetCount}
                {plan.extraEvents.length > 0
                  ? ` (+${plan.extraEvents.length})`
                  : ""}
              </span>
              <span className="schedule-expand-chevron" aria-hidden="true">
                {isExpanded ? "▴" : "▾"}
              </span>
            </button>
          </div>
        </div>

        {!isExpanded && plan.nextSlot ? (
          <button
            type="button"
            className={`schedule-next-hero is-${plan.nextSlot.status}`}
            disabled={busy}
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
                  <span className="schedule-status-dot" aria-hidden="true">
                    ·
                  </span>
                  {statusPill.text}
                </span>
              )}
            </div>
            <span className={`schedule-check-cta is-${plan.nextSlot.status}`}>
              {t("scheduleCheckAction")} <span aria-hidden="true">→</span>
            </span>
          </button>
        ) : !isExpanded && plan.isComplete ? (
          <div className="schedule-status-banner is-complete">
            ✓ {t("scheduleAllDone")}
          </div>
        ) : null}

        {isExpanded && (
          <div className="schedule-expanded-body">
            <p className="schedule-card-meta">
              {t("scheduleRuleSummary", {
                count: config.dailyCount,
                hours: formatIntervalHours(config.intervalMinutes),
              })}
              {plan.anchoredFromOvernight
                ? ` · ${t("scheduleFromOvernight")}`
                : ""}
            </p>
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
          </div>
        )}
      </article>
    );
  };

  const cards = [
    ...(feedingSchedule && feedingPlan
      ? [
          {
            kind: "feeding" as const,
            config: feedingSchedule,
            plan: feedingPlan,
          },
        ]
      : []),
    ...(pumpingSchedule && pumpingPlan
      ? [
          {
            kind: "pumping" as const,
            config: pumpingSchedule,
            plan: pumpingPlan,
          },
        ]
      : []),
  ];
  if (isViewingToday) {
    cards.sort(
      (a, b) =>
        (a.plan.nextSlot?.timeMs ?? Infinity) -
        (b.plan.nextSlot?.timeMs ?? Infinity),
    );
  }

  return (
    <section
      className="schedule-checklist-section"
      aria-label={t("schedulesTitle")}
    >
      <div className="schedule-section-bar">
        <span className="today-section-label">
          {t("schedulesSectionLabel")}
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
      <div className="schedule-checklist-grid">
        {cards.map(({ kind, config, plan }, index) =>
          renderCard(
            kind,
            config,
            plan,
            isViewingToday && index === 0 && !!plan.nextSlot,
          ),
        )}
      </div>

      <ScheduleCheckModal
        dialogRef={dialogRef}
        modal={modal}
        familyId={familyId}
        selectedDate={selectedDate}
        familyTimezone={familyTimezone}
        quickBottleMl={quickBottleMl}
        pumpingSideMode={pumpingSideMode}
        onChanged={onChanged}
        onOfflineQueued={onOfflineQueued}
        onClose={() => setModal(null)}
      />
    </section>
  );
}
