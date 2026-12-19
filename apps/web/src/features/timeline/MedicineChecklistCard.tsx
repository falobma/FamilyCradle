import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  computeMedicinePlanDay,
  localDateTimeToUtcMs,
  normalizeMedicineKey,
} from "@familycradle/shared";
import type {
  MedicineLogForPlan,
  MedicinePlanDayState,
  MedicinePlanRecord,
} from "@familycradle/shared";
import {
  api,
  familyDateInTz,
  localDateTimeInput,
  uuidV7,
} from "./journalHelpers";
import type { Child, Entry } from "./journalHelpers";
import { formatCountdownShort } from "../growth/illnessHelpers";
import { MedicinePlanModal } from "./MedicinePlanModal";

const HOUR_MS = 60 * 60 * 1000;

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

type AdHocMedicineItem = {
  id: string;
  name: string;
  normalizedName: string;
  dose: number;
  unit: string;
  route?: string | undefined;
  nextDoseInHours: number;
  lastGivenAt: string;
  lastGivenBy?: string | undefined;
  nextDueMs: number;
  remainingMs: number;
  isOverdue: boolean;
  isDueSoon: boolean;
  isTooEarly: boolean;
};

type CheckOffTarget = {
  plan?: MedicinePlanRecord | undefined;
  slotTime?: string | undefined;
  name: string;
  dose: number;
  unit: string;
  route?: string | null | undefined;
  concentration?: string | null | undefined;
  mealTiming?: string | undefined;
  instructions?: string | null | undefined;
  intervalHours?: number | null | undefined;
  lastGivenBy?: string | undefined;
  lastGivenAt?: string | undefined;
  earlyRemainingMs?: number | null | undefined;
  at24hCap?: boolean | undefined;
  dosesLast24h?: number | undefined;
  maxDosesPer24h?: number | null | undefined;
};

type Props = {
  familyId: string;
  selectedChild: Child | undefined;
  selectedDate: string;
  familyTimezone: string;
  serverNow: number;
  entries: Entry[];
  plans: MedicinePlanRecord[];
  canManagePlans: boolean;
  includeAdHoc?: boolean;
  showEmptyState?: boolean;
  showIllnessLink?: boolean;
  onChanged: (message?: string) => Promise<void>;
  onSelectEntry?: (entryId: string) => void;
};

export function MedicineChecklistCard({
  familyId,
  selectedChild,
  selectedDate,
  familyTimezone,
  serverNow,
  entries,
  plans,
  canManagePlans,
  includeAdHoc = true,
  showEmptyState = false,
  showIllnessLink = true,
  onChanged,
  onSelectEntry,
}: Props) {
  const { t, i18n } = useTranslation();
  const language: "id" | "en" = i18n.resolvedLanguage?.startsWith("id")
    ? "id"
    : "en";
  const dateLocale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<MedicinePlanRecord | null>(
    null,
  );
  const [checkOffTarget, setCheckOffTarget] = useState<CheckOffTarget | null>(
    null,
  );

  const checkDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = checkDialogRef.current;
    if (!dialog) return;
    if (checkOffTarget) {
      if (!dialog.open && typeof dialog.showModal === "function") {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [checkOffTarget]);

  const childPlans = useMemo(() => {
    if (!selectedChild) return [];
    return plans.filter(
      (plan) => plan.childId === selectedChild.id && plan.status === "active",
    );
  }, [plans, selectedChild]);

  const medicineLogsForChild = useMemo<MedicineLogForPlan[]>(() => {
    if (!selectedChild) return [];
    return entries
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
  }, [entries, selectedChild]);

  const planStates = useMemo<MedicinePlanDayState[]>(() => {
    if (!selectedChild) return [];
    return childPlans
      .map((plan) =>
        computeMedicinePlanDay({
          plan,
          dayDate: selectedDate,
          familyTimezone,
          logs: medicineLogsForChild,
          nowMs: serverNow,
        }),
      )
      .filter((state) => !state.isCourseFinished)
      .sort((a, b) => {
        if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
        if (a.isDueNow !== b.isDueNow) return a.isDueNow ? -1 : 1;
        return a.plan.name.localeCompare(b.plan.name);
      });
  }, [
    childPlans,
    selectedChild,
    selectedDate,
    familyTimezone,
    medicineLogsForChild,
    serverNow,
  ]);

  // Ad-hoc interval medicines from last 48h (works across midnight!) not covered by a plan
  const adHocItems = useMemo<AdHocMedicineItem[]>(() => {
    if (!selectedChild || !includeAdHoc) return [];
    const coveredNames = new Set(
      childPlans.map((plan) => normalizeMedicineKey(plan.name)),
    );
    const cutoffMs = serverNow - 48 * HOUR_MS;
    const seen = new Set<string>();
    const results: AdHocMedicineItem[] = [];

    const sortedMeds = entries
      .filter(
        (entry) =>
          entry.type === "medicine" &&
          entry.childId === selectedChild.id &&
          Date.parse(entry.startedAt) >= cutoffMs,
      )
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));

    for (const entry of sortedMeds) {
      const name =
        typeof entry.details.name === "string"
          ? entry.details.name.trim()
          : "";
      if (!name) continue;
      const key = normalizeMedicineKey(name);
      if (coveredNames.has(key) || seen.has(key)) continue;
      seen.add(key);

      const nextHours = entry.details.nextDoseInHours;
      if (typeof nextHours !== "number" || !Number.isFinite(nextHours)) {
        continue;
      }
      const nextDueMs = Date.parse(entry.startedAt) + nextHours * HOUR_MS;
      const remainingMs = nextDueMs - serverNow;
      results.push({
        id: entry.id,
        name,
        normalizedName: key,
        dose: typeof entry.details.dose === "number" ? entry.details.dose : 1,
        unit: typeof entry.details.unit === "string" ? entry.details.unit : "ml",
        route:
          typeof entry.details.route === "string"
            ? entry.details.route
            : undefined,
        nextDoseInHours: nextHours,
        lastGivenAt: entry.startedAt,
        lastGivenBy: entry.createdByDisplayName,
        nextDueMs,
        remainingMs,
        isOverdue: remainingMs <= 0,
        isDueSoon: remainingMs > 0 && remainingMs <= 30 * 60_000,
        isTooEarly: remainingMs > 15 * 60_000,
      });
    }
    return results.sort((a, b) => a.remainingMs - b.remainingMs);
  }, [childPlans, entries, includeAdHoc, selectedChild, serverNow]);

  if (!selectedChild) return null;

  const hasItems = planStates.length > 0 || adHocItems.length > 0;
  if (!hasItems && !showEmptyState) return null;

  const formatClock = (iso: string) =>
    new Date(iso).toLocaleTimeString(dateLocale, {
      hour: "2-digit",
      minute: "2-digit",
    });

  const totalFixedSlots = planStates.reduce(
    (acc, s) => acc + (s.plan.scheduleMode === "fixed_times" ? s.slots.length : 0),
    0,
  );
  const doneFixedSlots = planStates.reduce(
    (acc, s) =>
      acc +
      (s.plan.scheduleMode === "fixed_times" ? s.completedTodayCount : 0),
    0,
  );
  const overdueCount =
    planStates.filter((s) => s.isOverdue).length +
    adHocItems.filter((i) => i.isOverdue).length;

  return (
    <section
      className={`med-checklist-card${overdueCount > 0 ? " has-overdue" : ""}`}
      aria-label={t("medChecklistTitle")}
    >
      <div className="med-checklist-header">
        <div className="med-checklist-title-group">
          <span className="med-checklist-icon" aria-hidden="true">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z" />
              <path d="m8.5 8.5 7 7" />
            </svg>
          </span>
          <h3>{t("medChecklistTitle")}</h3>
          {totalFixedSlots > 0 && (
            <span className="med-checklist-progress">
              {doneFixedSlots}/{totalFixedSlots} {t("medChecklistDoneToday")}
            </span>
          )}
          {overdueCount > 0 && (
            <span className="med-checklist-overdue-pill">
              {t("medChecklistOverdueCount", { count: overdueCount })}
            </span>
          )}
        </div>
        <div className="med-checklist-header-actions">
          {showIllnessLink && (
            <Link to="/health/illness" className="med-checklist-link-btn">
              {t("medChecklistOpenIllness")}
            </Link>
          )}
          {canManagePlans && !showIllnessLink && (
            <button
              type="button"
              className="med-checklist-add-btn"
              onClick={() => {
                setEditingPlan(null);
                setPlanModalOpen(true);
              }}
            >
              + {t("medPlanAddShort")}
            </button>
          )}
        </div>
      </div>

      {!hasItems ? (
        <div className="med-checklist-empty">
          <p>{t("medChecklistEmptyBody")}</p>
          {canManagePlans && (
            <button
              type="button"
              className="portal-secondary"
              onClick={() => {
                setEditingPlan(null);
                setPlanModalOpen(true);
              }}
            >
              + {t("medPlanAddTitle")}
            </button>
          )}
        </div>
      ) : (
        <div className="med-checklist-list">
          {planStates.map((state) => {
            const { plan } = state;
            const unitLabel = formatMedUnitLabel(plan.unit, plan.dose, t);
            const isFixed = plan.scheduleMode === "fixed_times";
            return (
              <div
                key={plan.id}
                className={`med-plan-row${isFixed ? " is-fixed" : ""}${
                  state.isOverdue
                    ? " is-overdue"
                    : state.isDueNow
                      ? " is-due"
                      : ""
                }`}
              >
                <div className="med-plan-row-top">
                  <div className="med-plan-identity">
                    <div className="med-plan-name-line">
                      <strong>{plan.name}</strong>
                      <span className="med-plan-dose-badge">
                        {plan.dose} {unitLabel}
                        {plan.concentration ? ` · ${plan.concentration}` : ""}
                      </span>
                      {plan.mealTiming !== "anytime" && (
                        <span className="med-plan-meal-badge">
                          {t(`medMeal_${plan.mealTiming}`)}
                        </span>
                      )}
                      {state.dayNumber !== null && plan.durationDays !== null && (
                        <span className="med-plan-course-badge">
                          {t("medPlanDayOf", {
                            day: state.dayNumber,
                            total: plan.durationDays,
                          })}
                          {state.totalCourseDoses !== null
                            ? ` · ${state.completedCourseDoses}/${state.totalCourseDoses}`
                            : ""}
                        </span>
                      )}
                    </div>
                    {plan.instructions && (
                      <small className="med-plan-instructions">
                        {plan.instructions}
                      </small>
                    )}
                  </div>
                  {!isFixed && canManagePlans && (
                    <button
                      type="button"
                      className="med-plan-edit-btn"
                      onClick={() => {
                        setEditingPlan(plan);
                        setPlanModalOpen(true);
                      }}
                    >
                      {t("edit")}
                    </button>
                  )}
                </div>

                {isFixed ? (
                  <div className="med-fixed-actions">
                    <div className="med-slot-strip">
                      {state.slots.map((slot) => {
                        if (slot.status === "done" && slot.matchedLog) {
                          const matched = slot.matchedLog;
                          return (
                            <button
                              key={slot.time}
                              type="button"
                              className="med-slot-pill is-done"
                              onClick={() => onSelectEntry?.(matched.id)}
                              title={t("medChecklistViewLog")}
                            >
                              <span className="med-slot-check" aria-hidden="true">
                                ✓
                              </span>
                              <span className="med-slot-time">{slot.time}</span>
                              <small className="med-slot-who">
                                {matched.createdByDisplayName ?? t("done")} ·{" "}
                                {formatClock(matched.startedAt)}
                              </small>
                            </button>
                          );
                        }

                        const earlyRemaining =
                          slot.timeMs - serverNow > 15 * 60_000
                            ? slot.timeMs - serverNow
                            : null;

                        return (
                          <button
                            key={slot.time}
                            type="button"
                            className={`med-slot-pill is-${slot.status}`}
                            onClick={() =>
                              setCheckOffTarget({
                                plan,
                                slotTime: slot.time,
                                name: plan.name,
                                dose: plan.dose,
                                unit: plan.unit,
                                route: plan.route,
                                concentration: plan.concentration,
                                mealTiming: plan.mealTiming,
                                instructions: plan.instructions,
                                lastGivenBy: state.latestLog?.createdByDisplayName,
                                lastGivenAt: state.latestLog?.startedAt,
                                earlyRemainingMs: earlyRemaining,
                                at24hCap: state.at24hCap,
                                dosesLast24h: state.dosesLast24h,
                                maxDosesPer24h: plan.maxDosesPer24h,
                              })
                            }
                          >
                            <span className="med-slot-check" aria-hidden="true">
                              {slot.status === "overdue"
                                ? "!"
                                : slot.status === "due"
                                  ? "⏰"
                                  : "○"}
                            </span>
                            <span className="med-slot-time">{slot.time}</span>
                            <small className="med-slot-status-text">
                              {slot.status === "overdue"
                                ? t("medSlotOverdue")
                                : slot.status === "due"
                                  ? t("medSlotDueNow")
                                  : t("medSlotCheckOff")}
                            </small>
                          </button>
                        );
                      })}
                    </div>
                    {canManagePlans && (
                      <button
                        type="button"
                        className="med-plan-edit-btn"
                        onClick={() => {
                          setEditingPlan(plan);
                          setPlanModalOpen(true);
                        }}
                      >
                        {t("edit")}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="med-interval-bar">
                    <div className="med-interval-info">
                      <span
                        className={`med-interval-status${
                          state.isOverdue
                            ? " is-overdue"
                            : state.isDueNow
                              ? " is-due"
                              : ""
                        }`}
                      >
                        {state.remainingMs === null
                          ? t("medIntervalReady")
                          : state.isOverdue
                            ? t("illnessOverdueBy", {
                                time: formatCountdownShort(
                                  state.remainingMs,
                                  language,
                                ),
                              })
                            : t("illnessDueIn", {
                                time: formatCountdownShort(
                                  state.remainingMs,
                                  language,
                                ),
                              })}
                      </span>
                      <small className="med-interval-meta">
                        {t("illnessEveryHours", {
                          hours: plan.intervalHours ?? 4,
                        })}
                        {plan.maxDosesPer24h
                          ? ` · ${state.dosesLast24h}/${plan.maxDosesPer24h} (24h)`
                          : state.dosesLast24h > 0
                            ? ` · ${t("illnessDosesIn24h", { count: state.dosesLast24h })}`
                            : ""}
                        {state.latestLog
                          ? ` · ${t("illnessLastGivenMeta", {
                              name:
                                state.latestLog.createdByDisplayName ??
                                t("familyLevel"),
                              time: formatClock(state.latestLog.startedAt),
                            })}`
                          : ""}
                      </small>
                    </div>
                    <button
                      type="button"
                      className={
                        state.isOverdue || state.isDueNow
                          ? "portal-primary med-give-now-btn"
                          : "portal-secondary med-give-now-btn"
                      }
                      onClick={() =>
                        setCheckOffTarget({
                          plan,
                          name: plan.name,
                          dose: plan.dose,
                          unit: plan.unit,
                          route: plan.route,
                          concentration: plan.concentration,
                          mealTiming: plan.mealTiming,
                          instructions: plan.instructions,
                          intervalHours: plan.intervalHours,
                          lastGivenBy: state.latestLog?.createdByDisplayName,
                          lastGivenAt: state.latestLog?.startedAt,
                          earlyRemainingMs: state.isTooEarly
                            ? state.remainingMs
                            : null,
                          at24hCap: state.at24hCap,
                          dosesLast24h: state.dosesLast24h,
                          maxDosesPer24h: plan.maxDosesPer24h,
                        })
                      }
                    >
                      ✓ {t("illnessGiveDose")}
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {/* Ad-hoc interval medicines logged with nextDoseInHours (works across midnight) */}
          {adHocItems.map((item) => {
            const unitLabel = formatMedUnitLabel(item.unit, item.dose, t);
            return (
              <div
                key={item.id}
                className={`med-plan-row is-adhoc${
                  item.isOverdue
                    ? " is-overdue"
                    : item.isDueSoon
                      ? " is-due"
                      : ""
                }`}
              >
                <div className="med-interval-bar">
                  <div className="med-interval-info">
                    <div className="med-plan-name-line">
                      <strong>{item.name}</strong>
                      <span className="med-plan-dose-badge">
                        {item.dose} {unitLabel}
                      </span>
                      <span
                        className={`med-interval-status${
                          item.isOverdue
                            ? " is-overdue"
                            : item.isDueSoon
                              ? " is-due"
                              : ""
                        }`}
                      >
                        {item.isOverdue
                          ? t("illnessOverdueBy", {
                              time: formatCountdownShort(
                                item.remainingMs,
                                language,
                              ),
                            })
                          : t("illnessDueIn", {
                              time: formatCountdownShort(
                                item.remainingMs,
                                language,
                              ),
                            })}
                      </span>
                    </div>
                    <small className="med-interval-meta">
                      {t("illnessLastGivenMeta", {
                        name: item.lastGivenBy ?? t("familyLevel"),
                        time: formatClock(item.lastGivenAt),
                      })}
                    </small>
                  </div>
                  <button
                    type="button"
                    className={
                      item.isOverdue || item.isDueSoon
                        ? "portal-primary med-give-now-btn"
                        : "portal-secondary med-give-now-btn"
                    }
                    onClick={() =>
                      setCheckOffTarget({
                        name: item.name,
                        dose: item.dose,
                        unit: item.unit,
                        route: item.route,
                        intervalHours: item.nextDoseInHours,
                        lastGivenBy: item.lastGivenBy,
                        lastGivenAt: item.lastGivenAt,
                        earlyRemainingMs: item.isTooEarly
                          ? item.remainingMs
                          : null,
                      })
                    }
                  >
                    ✓ {t("illnessGiveDose")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Fast 1-Tap Check-Off Confirmation Sheet */}
      <dialog
        aria-labelledby="med-checkoff-title"
        className="journal-detail-dialog journal-form-dialog med-plan-dialog"
        onCancel={(event) => {
          event.preventDefault();
          setCheckOffTarget(null);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setCheckOffTarget(null);
        }}
        ref={checkDialogRef}
      >
        {checkOffTarget && (
          <MedicineCheckOffForm
            key={`${checkOffTarget.name}-${checkOffTarget.slotTime ?? "int"}-${selectedDate}`}
            familyId={familyId}
            childId={selectedChild.id}
            selectedDate={selectedDate}
            familyTimezone={familyTimezone}
            target={checkOffTarget}
            language={language}
            formatClock={formatClock}
            onSaved={async (msg) => {
              setCheckOffTarget(null);
              await onChanged(msg);
            }}
            onClose={() => setCheckOffTarget(null)}
          />
        )}
      </dialog>

      {/* Plan Create / Edit Modal */}
      {canManagePlans && (
        <MedicinePlanModal
          open={planModalOpen}
          familyId={familyId}
          childId={selectedChild.id}
          defaultStartDate={selectedDate}
          editingPlan={editingPlan}
          onSaved={async (msg) => {
            await onChanged(msg);
          }}
          onClose={() => {
            setPlanModalOpen(false);
            setEditingPlan(null);
          }}
        />
      )}
    </section>
  );
}

function MedicineCheckOffForm({
  familyId,
  childId,
  selectedDate,
  familyTimezone,
  target,
  language,
  formatClock,
  onSaved,
  onClose,
}: {
  familyId: string;
  childId: string;
  selectedDate: string;
  familyTimezone: string;
  target: CheckOffTarget;
  language: "id" | "en";
  formatClock: (iso: string) => string;
  onSaved: (message: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [dose, setDose] = useState(String(target.dose));
  const [givenAt, setGivenAt] = useState(() => {
    const todayInTz = familyDateInTz(familyTimezone);
    if (selectedDate < todayInTz && target.slotTime) {
      const slotMs = localDateTimeToUtcMs(
        selectedDate,
        target.slotTime,
        familyTimezone,
      );
      if (Number.isFinite(slotMs)) {
        return localDateTimeInput(new Date(slotMs));
      }
    }
    return localDateTimeInput();
  });
  const [tempC, setTempC] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedDose = Number(dose);
    if (!Number.isFinite(parsedDose) || parsedDose <= 0) {
      setError(t("medPlanValidationError"));
      return;
    }
    const parsedTemp = tempC.trim() ? Number(tempC) : undefined;
    if (
      parsedTemp !== undefined &&
      (!Number.isFinite(parsedTemp) || parsedTemp < 34 || parsedTemp > 43)
    ) {
      setError(t("illnessQuickTempInvalid"));
      return;
    }
    const startedIso = new Date(givenAt).toISOString();

    setSaving(true);
    setError("");
    try {
      await api(`/api/families/${familyId}/logs`, "POST", {
        id: uuidV7(),
        childId,
        type: "medicine",
        startedAt: startedIso,
        source: "quick",
        note: note.trim() || undefined,
        details: {
          name: target.name,
          dose: parsedDose,
          unit: target.unit,
          ...(target.route ? { route: target.route } : {}),
          ...(target.intervalHours
            ? { nextDoseInHours: target.intervalHours }
            : {}),
          ...(parsedTemp !== undefined ? { temperatureC: parsedTemp } : {}),
          ...(target.plan ? { planId: target.plan.id } : {}),
          ...(target.slotTime ? { slotTime: target.slotTime } : {}),
        },
      });
      await onSaved(t("medChecklistLoggedNotice", { name: target.name }));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="portal-form med-plan-form med-checkoff-form"
      onSubmit={handleSubmit}
    >
      <div className="med-plan-header">
        <div>
          <p className="portal-kicker med-plan-kicker">
            {target.slotTime
              ? `${t("medPlanSlotTime")} ${target.slotTime}`
              : t("illnessGiveDose")}
          </p>
          <h2 id="med-checkoff-title">{target.name}</h2>
          <p className="med-checkoff-subtitle">
            {target.dose} {formatMedUnitLabel(target.unit, target.dose, t)}
            {target.concentration ? ` · ${target.concentration}` : ""}
            {target.mealTiming && target.mealTiming !== "anytime"
              ? ` · ${t(`medMeal_${target.mealTiming}`)}`
              : ""}
          </p>
        </div>
        <button
          aria-label={t("close")}
          className="journal-detail-close"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>

      <div className="med-plan-body">
        {target.instructions && (
          <p className="med-checkoff-instructions">{target.instructions}</p>
        )}

        {target.at24hCap && (
          <p className="portal-message portal-error" role="alert">
            {t("medCheckOffCapWarning", {
              count: target.dosesLast24h ?? 0,
              max: target.maxDosesPer24h ?? 0,
            })}
          </p>
        )}

        {target.earlyRemainingMs != null && target.earlyRemainingMs > 0 && (
          <p className="med-checkoff-early-warning" role="alert">
            {t("medCheckOffEarlyWarning", {
              remaining: formatCountdownShort(target.earlyRemainingMs, language),
              caregiver: target.lastGivenBy ?? t("familyLevel"),
              time: target.lastGivenAt ? formatClock(target.lastGivenAt) : "—",
            })}
          </p>
        )}

        {error && (
          <p className="portal-message portal-error" role="alert">
            {error}
          </p>
        )}

        <div className="portal-form-row">
          <label>
            {t("dose")} ({formatMedUnitLabel(target.unit, Number(dose) || target.dose, t)})
            <input
              name="checkOffDose"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="any"
              value={dose}
              onChange={(event) => setDose(event.target.value)}
              required
            />
          </label>
          <label>
            {t("temperatureC")} ({t("optional")})
            <input
              name="checkOffTempC"
              type="number"
              inputMode="decimal"
              min="34"
              max="43"
              step="0.1"
              placeholder="37.8"
              value={tempC}
              onChange={(event) => setTempC(event.target.value)}
            />
          </label>
        </div>

        <label>
          {t("recordedAt")}
          <input
            name="checkOffGivenAt"
            type="datetime-local"
            value={givenAt}
            onChange={(event) => setGivenAt(event.target.value)}
            required
          />
        </label>

        <label>
          {t("note")} ({t("optional")})
          <input
            name="checkOffNote"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={200}
          />
        </label>
      </div>

      <div className="med-plan-footer">
        <button
          className="portal-secondary"
          disabled={saving}
          onClick={onClose}
          type="button"
        >
          {t("cancel")}
        </button>
        <button className="portal-primary" disabled={saving} type="submit">
          {saving ? t("loading") : `✓ ${t("medCheckOffConfirmBtn")}`}
        </button>
      </div>
    </form>
  );
}
