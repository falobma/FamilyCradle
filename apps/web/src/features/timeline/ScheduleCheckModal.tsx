import { useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { OptionSelector } from "../../components/OptionSelector";
import { localDateTimeToUtcMs } from "@familycradle/shared";
import { enqueueMutation, isRetryableFailure } from "../../lib/offlineCache";
import { api, JournalApiError, uuidV7 } from "./journalHelpers";
import { PumpingAmount } from "./PumpingAmount";
import type { ActiveModal, CheckSubmitMode } from "./scheduleChecklistHelpers";

type ScheduleCheckModalProps = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  modal: ActiveModal | null;
  familyId: string;
  selectedDate: string;
  familyTimezone: string;
  quickBottleMl: number[];
  pumpingSideMode: "combined" | "separate";
  onChanged: () => Promise<void>;
  onOfflineQueued?: (() => Promise<void>) | undefined;
  onClose: () => void;
};

export function ScheduleCheckModal(props: ScheduleCheckModalProps) {
  const { dialogRef, modal, onClose } = props;

  return (
    <dialog
      aria-labelledby="schedule-check-title"
      className="journal-detail-dialog journal-form-dialog schedule-check-dialog"
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      {modal && (
        <ScheduleCheckModalInner
          key={
            modal.mode === "edit-check"
              ? `edit-${modal.check.id}`
              : `check-${modal.kind}-${modal.slotIndex}-${modal.defaultTime}`
          }
          {...props}
          modal={modal}
        />
      )}
    </dialog>
  );
}

function ScheduleCheckModalInner({
  modal,
  familyId,
  selectedDate,
  familyTimezone,
  quickBottleMl,
  pumpingSideMode,
  onChanged,
  onOfflineQueued,
  onClose,
}: Omit<ScheduleCheckModalProps, "dialogRef" | "modal"> & {
  modal: ActiveModal;
}) {
  const { t } = useTranslation();

  const [timeInput, setTimeInput] = useState(modal.defaultTime);
  const [submitMode, setSubmitMode] = useState<CheckSubmitMode>(() =>
    modal.mode === "check" && modal.kind === "pumping"
      ? "pumping"
      : "time-only",
  );
  const [bottleType, setBottleType] = useState<"formula" | "asip" | "mixed">(
    "asip",
  );
  const [bottleMl, setBottleMl] = useState(() =>
    String(quickBottleMl[0] ?? 90),
  );
  const [bfSide, setBfSide] = useState<"both" | "left" | "right">("both");
  const [bfMinutes, setBfMinutes] = useState("15");
  const [pumpCombinedMl, setPumpCombinedMl] = useState(60);
  const [pumpLeftMl, setPumpLeftMl] = useState(30);
  const [pumpRightMl, setPumpRightMl] = useState(30);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const isPumpingTimer =
      modal.mode === "check" && submitMode === "pumping-timer";
    if (!isPumpingTimer && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeInput)) {
      setModalError(t("requestError"));
      return;
    }
    const utcMs = isPumpingTimer
      ? Date.now()
      : localDateTimeToUtcMs(selectedDate, timeInput, familyTimezone);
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
      onClose();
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
        const leftMin =
          bfSide === "both"
            ? Math.ceil(minutes / 2)
            : bfSide === "left"
              ? minutes
              : 0;
        const rightMin =
          bfSide === "both"
            ? Math.floor(minutes / 2)
            : bfSide === "right"
              ? minutes
              : 0;
        const leftSec = leftMin * 60;
        const rightSec = rightMin * 60;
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
      } else if (submitMode === "pumping-timer") {
        const id = uuidV7();
        const details = { sideMode: pumpingSideMode };
        const body = {
          id,
          type: "pumping" as const,
          startedAt: actualIso,
          amountMl: 0,
          details,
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
                endedAt: null,
                status: "running",
                amountMl: 0,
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
      } else if (submitMode === "pumping") {
        const leftMl = pumpLeftMl;
        const rightMl = pumpRightMl;
        const total =
          pumpingSideMode === "separate" ? leftMl + rightMl : pumpCombinedMl;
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
          endedAt: actualIso,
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
      onClose();
      await onChanged();
    } catch (error) {
      setModalError(error instanceof Error ? error.message : t("requestError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUncheck(checkId: string) {
    setSubmitting(true);
    setModalError("");
    try {
      await api(`/api/schedule-checks/${checkId}`, "DELETE");
      onClose();
      await onChanged();
    } catch (error) {
      setModalError(error instanceof Error ? error.message : t("requestError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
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
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>

      {modal.mode === "check" && modal.kind === "feeding" && (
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
      )}

      {modal.mode === "check" && modal.kind === "pumping" && (
        <div
          className="schedule-mode-tabs"
          role="tablist"
          aria-label={t("scheduleCheckMode")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={submitMode === "pumping"}
            className={`schedule-mode-tab${submitMode === "pumping" ? " is-active" : ""}`}
            onClick={() => setSubmitMode("pumping")}
          >
            {t("pumping")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={submitMode === "pumping-timer"}
            className={`schedule-mode-tab${submitMode === "pumping-timer" ? " is-active" : ""}`}
            onClick={() => setSubmitMode("pumping-timer")}
          >
            {t("pumpModeTimer")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={submitMode === "time-only"}
            className={`schedule-mode-tab${submitMode === "time-only" ? " is-active" : ""}`}
            onClick={() => setSubmitMode("time-only")}
          >
            {t("scheduleCheckedTag")}
          </button>
        </div>
      )}

      {modal.mode === "check" && submitMode === "pumping-timer" ? (
        <p className="journal-sleep-hint">{t("pumpTimerHint")}</p>
      ) : (
        <>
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
        </>
      )}

      {modal.mode === "check" && modal.kind === "feeding" && (
        <>
          {submitMode === "bottle" && (
            <div className="schedule-log-fields">
              <label>
                {t("milkType")}
                <OptionSelector
                  value={bottleType}
                  title={t("milkType")}
                  onChange={(next) =>
                    setBottleType(next as "formula" | "asip" | "mixed")
                  }
                >
                  <option value="asip">ASI</option>
                  <option value="formula">{t("formula")}</option>
                  <option value="mixed">{t("mixedMilk")}</option>
                </OptionSelector>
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
                <OptionSelector
                  value={bfSide}
                  title={t("scheduleSideLabel")}
                  onChange={(next) =>
                    setBfSide(next as "both" | "left" | "right")
                  }
                >
                  <option value="both">{t("bothSides")}</option>
                  <option value="left">{t("left")}</option>
                  <option value="right">{t("right")}</option>
                </OptionSelector>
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

      {modal.mode === "check" &&
        modal.kind === "pumping" &&
        submitMode === "pumping" && (
          <div className="schedule-log-fields">
            {pumpingSideMode === "separate" ? (
              <div className="pump-separate-wrap">
                <div className="pump-separate-grid">
                  <PumpingAmount
                    name="leftMl"
                    label={t("leftMl")}
                    maximum={1000}
                    initialValue={pumpLeftMl}
                    compact
                    onValueChange={setPumpLeftMl}
                  />
                  <PumpingAmount
                    name="rightMl"
                    label={t("rightMl")}
                    maximum={1000}
                    initialValue={pumpRightMl}
                    compact
                    onValueChange={setPumpRightMl}
                  />
                </div>
                <div className="pump-total-pill">
                  <span>{t("total")}</span>
                  <strong>{pumpLeftMl + pumpRightMl} ml</strong>
                </div>
              </div>
            ) : (
              <PumpingAmount
                name="amountMl"
                label={t("amountMl")}
                maximum={2000}
                initialValue={pumpCombinedMl}
                onValueChange={setPumpCombinedMl}
              />
            )}
          </div>
        )}

      {modalError && (
        <p className="portal-message portal-error" role="alert">
          {modalError}
        </p>
      )}

      <div className="portal-actions">
        <button className="portal-primary" disabled={submitting} type="submit">
          {modal.mode === "edit-check"
            ? t("save")
            : submitMode === "pumping-timer"
              ? t("pumpStartCta")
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
  );
}
