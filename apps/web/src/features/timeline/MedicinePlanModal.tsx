import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  MEDICINE_MEAL_TIMINGS,
  MEDICINE_ROUTES,
  MEDICINE_UNITS,
} from "@familycradle/shared";
import type {
  MedicineMealTiming,
  MedicinePlanRecord,
  MedicineScheduleMode,
} from "@familycradle/shared";
import { OptionSelector } from "../../components/OptionSelector";
import { api } from "./journalHelpers";

const FIXED_TIME_PRESETS: Array<{ label: string; times: string[] }> = [
  { label: "1×", times: ["08:00"] },
  { label: "2×", times: ["07:00", "19:00"] },
  { label: "3×", times: ["07:00", "15:00", "23:00"] },
  { label: "4×", times: ["06:00", "12:00", "18:00", "00:00"] },
];

const INTERVAL_PRESETS = [4, 6, 8, 12] as const;
const DURATION_PRESETS = [3, 5, 7, 10] as const;

type Props = {
  open: boolean;
  familyId: string;
  childId: string;
  defaultStartDate: string;
  editingPlan: MedicinePlanRecord | null;
  onSaved: (message: string) => Promise<void>;
  onClose: () => void;
};

export function MedicinePlanModal(props: Props) {
  const { open, editingPlan, onClose } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open && typeof dialog.showModal === "function") {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      aria-labelledby="medicine-plan-modal-title"
      className="journal-detail-dialog journal-form-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      ref={dialogRef}
    >
      {open && (
        <MedicinePlanFormInner
          key={editingPlan?.id ?? "new-plan"}
          {...props}
        />
      )}
    </dialog>
  );
}

function MedicinePlanFormInner({
  familyId,
  childId,
  defaultStartDate,
  editingPlan,
  onSaved,
  onClose,
}: Props) {
  const { t } = useTranslation();

  const [name, setName] = useState(editingPlan?.name ?? "");
  const [dose, setDose] = useState(
    editingPlan?.dose != null ? String(editingPlan.dose) : "",
  );
  const [unit, setUnit] = useState<(typeof MEDICINE_UNITS)[number]>(
    editingPlan?.unit ?? "ml",
  );
  const [route, setRoute] = useState<string>(editingPlan?.route ?? "oral");
  const [concentration, setConcentration] = useState(
    editingPlan?.concentration ?? "",
  );
  const [mealTiming, setMealTiming] = useState<MedicineMealTiming>(
    editingPlan?.mealTiming ?? "anytime",
  );
  const [scheduleMode, setScheduleMode] = useState<MedicineScheduleMode>(
    editingPlan?.scheduleMode ?? "fixed_times",
  );
  const [timesOfDay, setTimesOfDay] = useState<string[]>(
    editingPlan?.timesOfDay.length
      ? editingPlan.timesOfDay
      : ["07:00", "15:00", "23:00"],
  );
  const [intervalHours, setIntervalHours] = useState(
    editingPlan?.intervalHours != null ? String(editingPlan.intervalHours) : "4",
  );
  const [maxDosesPer24h, setMaxDosesPer24h] = useState(
    editingPlan?.maxDosesPer24h != null
      ? String(editingPlan.maxDosesPer24h)
      : "",
  );
  const [startDate, setStartDate] = useState(
    editingPlan?.startDate ?? defaultStartDate,
  );
  const [durationDays, setDurationDays] = useState(
    editingPlan?.durationDays != null ? String(editingPlan.durationDays) : "",
  );
  const [instructions, setInstructions] = useState(
    editingPlan?.instructions ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function updateSlotTime(index: number, value: string) {
    setTimesOfDay((prev) =>
      prev.map((item, idx) => (idx === index ? value : item)),
    );
  }

  function addSlotTime() {
    if (timesOfDay.length >= 8) return;
    setTimesOfDay((prev) => [...prev, "12:00"]);
  }

  function removeSlotTime(index: number) {
    if (timesOfDay.length <= 1) return;
    setTimesOfDay((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedDose = Number(dose);
    if (!name.trim() || !Number.isFinite(parsedDose) || parsedDose <= 0) {
      setError(t("medPlanValidationError"));
      return;
    }

    const cleanedTimes = [...new Set(timesOfDay.map((s) => s.trim()).filter(Boolean))].sort();
    if (scheduleMode === "fixed_times" && cleanedTimes.length === 0) {
      setError(t("medPlanTimeRequiredError"));
      return;
    }

    const parsedInterval =
      scheduleMode === "interval" ? Number(intervalHours) : null;
    if (
      scheduleMode === "interval" &&
      (!Number.isInteger(parsedInterval) ||
        (parsedInterval ?? 0) < 1 ||
        (parsedInterval ?? 0) > 48)
    ) {
      setError(t("medPlanIntervalRequiredError"));
      return;
    }

    const parsedMax = maxDosesPer24h.trim() ? Number(maxDosesPer24h) : null;
    const parsedDuration = durationDays.trim() ? Number(durationDays) : null;

    setSaving(true);
    setError("");
    try {
      const payload = {
        name: name.trim(),
        dose: parsedDose,
        unit,
        route: route ? (route as (typeof MEDICINE_ROUTES)[number]) : null,
        concentration: concentration.trim() || null,
        mealTiming,
        scheduleMode,
        timesOfDay: scheduleMode === "fixed_times" ? cleanedTimes : [],
        intervalHours: parsedInterval,
        maxDosesPer24h:
          parsedMax !== null && Number.isInteger(parsedMax) ? parsedMax : null,
        startDate,
        durationDays:
          parsedDuration !== null && Number.isInteger(parsedDuration)
            ? parsedDuration
            : null,
        instructions: instructions.trim() || null,
      };

      if (editingPlan) {
        await api(`/api/medicine-plans/${editingPlan.id}`, "PATCH", {
          version: editingPlan.version,
          ...payload,
        });
        await onSaved(t("medPlanUpdated"));
      } else {
        await api(`/api/families/${familyId}/medicine-plans`, "POST", {
          childId,
          ...payload,
        });
        await onSaved(t("medPlanCreated"));
      }
      onClose();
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

  async function handleStatusChange(status: "active" | "paused" | "completed") {
    if (!editingPlan) return;
    setSaving(true);
    setError("");
    try {
      await api(`/api/medicine-plans/${editingPlan.id}`, "PATCH", {
        version: editingPlan.version,
        status,
      });
      await onSaved(
        status === "completed"
          ? t("medPlanCompletedNotice")
          : status === "paused"
            ? t("medPlanPausedNotice")
            : t("medPlanResumedNotice"),
      );
      onClose();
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

  async function handleDelete() {
    if (!editingPlan) return;
    setSaving(true);
    setError("");
    try {
      await api(`/api/medicine-plans/${editingPlan.id}`, "DELETE", {
        version: editingPlan.version,
      });
      await onSaved(t("medPlanDeletedNotice"));
      onClose();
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
    <form className="journal-detail med-plan-form" onSubmit={handleSubmit}>
      <div className="journal-detail-header">
        <div>
          <p className="portal-kicker">💊 {t("medPlanKicker")}</p>
          <h2 id="medicine-plan-modal-title">
            {editingPlan ? t("medPlanEditTitle") : t("medPlanAddTitle")}
          </h2>
        </div>
        <button
          className="journal-detail-close is-labeled"
          onClick={onClose}
          type="button"
        >
          <span className="journal-detail-close-icon" aria-hidden="true">
            ×
          </span>
          <span>{t("close")}</span>
        </button>
      </div>

      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}

      <label>
        {t("medicineName")}
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t("medPlanNamePlaceholder")}
          maxLength={60}
          required
        />
      </label>

      <div className="portal-form-row">
        <label>
          {t("dose")}
          <input
            type="number"
            inputMode="decimal"
            min="0.01"
            step="any"
            value={dose}
            onChange={(event) => setDose(event.target.value)}
            placeholder="2.5"
            required
          />
        </label>
        <label>
          {t("unit")}
          <OptionSelector
            name="medPlanUnit"
            title={t("unit")}
            value={unit}
            onChange={(next) =>
              setUnit(next as (typeof MEDICINE_UNITS)[number])
            }
          >
            {MEDICINE_UNITS.map((item) => (
              <option key={item} value={item}>
                {t(`medUnit_${item}`)}
              </option>
            ))}
          </OptionSelector>
        </label>
      </div>

      <div className="portal-form-row">
        <label>
          {t("route")}
          <OptionSelector
            name="medPlanRoute"
            title={t("route")}
            value={route}
            onChange={(next) => setRoute(next)}
          >
            <option value="">—</option>
            {MEDICINE_ROUTES.map((item) => (
              <option key={item} value={item}>
                {t(`medRoute_${item}`)}
              </option>
            ))}
          </OptionSelector>
        </label>
        <label>
          {t("medPlanConcentration")}
          <input
            value={concentration}
            onChange={(event) => setConcentration(event.target.value)}
            placeholder="120mg/5ml"
            maxLength={60}
          />
        </label>
      </div>

      <div className="med-plan-chip-group">
        <span className="today-section-label">{t("medPlanMealTiming")}</span>
        <div className="journal-time-chips">
          {MEDICINE_MEAL_TIMINGS.map((timing) => (
            <button
              key={timing}
              type="button"
              aria-pressed={mealTiming === timing}
              className={`portal-inline-button symptom-chip${
                mealTiming === timing ? " is-active" : ""
              }`}
              onClick={() => setMealTiming(timing)}
            >
              {t(`medMeal_${timing}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="med-plan-chip-group">
        <span className="today-section-label">{t("medPlanScheduleMode")}</span>
        <div className="med-plan-mode-toggle" role="group">
          <button
            type="button"
            aria-pressed={scheduleMode === "fixed_times"}
            className={`portal-inline-button${
              scheduleMode === "fixed_times" ? " is-active" : ""
            }`}
            onClick={() => setScheduleMode("fixed_times")}
          >
            🕒 {t("medModeFixedTimes")}
          </button>
          <button
            type="button"
            aria-pressed={scheduleMode === "interval"}
            className={`portal-inline-button${
              scheduleMode === "interval" ? " is-active" : ""
            }`}
            onClick={() => setScheduleMode("interval")}
          >
            ⏱️ {t("medModeInterval")}
          </button>
        </div>
      </div>

      {scheduleMode === "fixed_times" ? (
        <div className="med-plan-times-section">
          <div className="med-plan-presets">
            {FIXED_TIME_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="portal-inline-button"
                onClick={() => setTimesOfDay(preset.times)}
              >
                {preset.label}/{t("medPlanPerDay")}
              </button>
            ))}
          </div>
          <div className="med-plan-time-inputs">
            {timesOfDay.map((slot, index) => (
              <div key={`${index}-${slot}`} className="med-plan-time-row">
                <input
                  type="time"
                  value={slot}
                  aria-label={`${t("medPlanSlotTime")} ${index + 1}`}
                  onChange={(event) => updateSlotTime(index, event.target.value)}
                  required
                />
                {timesOfDay.length > 1 && (
                  <button
                    type="button"
                    className="portal-inline-button"
                    onClick={() => removeSlotTime(index)}
                    aria-label={t("delete")}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {timesOfDay.length < 8 && (
              <button
                type="button"
                className="portal-inline-button"
                onClick={addSlotTime}
              >
                + {t("medPlanAddTime")}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="med-plan-interval-section">
          <div className="med-plan-presets">
            {INTERVAL_PRESETS.map((hours) => (
              <button
                key={hours}
                type="button"
                aria-pressed={intervalHours === String(hours)}
                className={`portal-inline-button${
                  intervalHours === String(hours) ? " is-active" : ""
                }`}
                onClick={() => setIntervalHours(String(hours))}
              >
                {t("illnessEveryHours", { hours })}
              </button>
            ))}
          </div>
          <div className="portal-form-row">
            <label>
              {t("medPlanIntervalHours")}
              <input
                type="number"
                min="1"
                max="48"
                value={intervalHours}
                onChange={(event) => setIntervalHours(event.target.value)}
                required
              />
            </label>
            <label>
              {t("medPlanMax24h")}
              <input
                type="number"
                min="1"
                max="12"
                value={maxDosesPer24h}
                onChange={(event) => setMaxDosesPer24h(event.target.value)}
                placeholder="5"
              />
            </label>
          </div>
        </div>
      )}

      <div className="portal-form-row">
        <label>
          {t("medPlanStartDate")}
          <input
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            required
          />
        </label>
        <label>
          {t("medPlanDurationDays")}
          <input
            type="number"
            min="1"
            max="365"
            value={durationDays}
            onChange={(event) => setDurationDays(event.target.value)}
            placeholder={t("medPlanOngoingPlaceholder")}
          />
        </label>
      </div>
      <div className="med-plan-presets">
        {DURATION_PRESETS.map((days) => (
          <button
            key={days}
            type="button"
            aria-pressed={durationDays === String(days)}
            className={`portal-inline-button${
              durationDays === String(days) ? " is-active" : ""
            }`}
            onClick={() => setDurationDays(String(days))}
          >
            {days} {t("medPlanDaysUnit")}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={durationDays === ""}
          className={`portal-inline-button${
            durationDays === "" ? " is-active" : ""
          }`}
          onClick={() => setDurationDays("")}
        >
          {t("medPlanOngoing")}
        </button>
      </div>

      <label>
        {t("medPlanInstructions")}
        <input
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          placeholder={t("medPlanInstructionsPlaceholder")}
          maxLength={200}
        />
      </label>

      <div className="med-plan-footer-actions">
        <button className="portal-primary" disabled={saving} type="submit">
          {saving ? t("loading") : t("save")}
        </button>
        <button
          className="portal-secondary"
          disabled={saving}
          onClick={onClose}
          type="button"
        >
          {t("cancel")}
        </button>
      </div>

      {editingPlan && (
        <div className="med-plan-manage-bar">
          {editingPlan.status === "active" ? (
            <>
              <button
                type="button"
                className="portal-inline-button"
                disabled={saving}
                onClick={() => void handleStatusChange("completed")}
              >
                ✓ {t("medPlanMarkCompleted")}
              </button>
              <button
                type="button"
                className="portal-inline-button"
                disabled={saving}
                onClick={() => void handleStatusChange("paused")}
              >
                ⏸ {t("medPlanPause")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="portal-inline-button"
              disabled={saving}
              onClick={() => void handleStatusChange("active")}
            >
              ▶ {t("medPlanResume")}
            </button>
          )}
          <button
            type="button"
            className="portal-inline-button med-plan-delete-btn"
            disabled={saving}
            onClick={() => void handleDelete()}
          >
            {t("delete")}
          </button>
        </div>
      )}
    </form>
  );
}
