import type { FormEvent, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { DateFieldPicker } from "../../components/DateFieldPicker";
import { OptionSelector } from "../../components/OptionSelector";
import { localDate } from "./growthHelpers";
import type { Child, GrowthData } from "./growthHelpers";

export function GrowthEditMeasurementForm({
  child,
  editing,
  busy,
  error,
  conflict,
  onDiscardConflict,
  onCancel,
  onSubmit,
}: {
  child: Child;
  editing: GrowthData["items"][number];
  busy: boolean;
  error: string;
  conflict: boolean;
  onDiscardConflict: () => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <form className="health-form" onSubmit={(event) => void onSubmit(event)}>
      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}
      {conflict && (
        <button
          className="portal-secondary"
          type="button"
          onClick={onDiscardConflict}
        >
          {t("growthReloadDiscard")}
        </button>
      )}
      <label>
        {t("measurementDate")}
        <DateFieldPicker
          name="measuredAt"
          title={t("measurementDate")}
          defaultValue={editing.measuredAt}
          min={child.dateOfBirth}
          max={localDate()}
          required
        />
      </label>
      <label>
        {t("weightKg")}
        <input
          name="weightKg"
          type="text"
          inputMode="decimal"
          defaultValue={editing.weightG === null ? "" : editing.weightG / 1000}
        />
      </label>
      <label>
        {t("lengthCm")}
        <input
          name="lengthCm"
          type="text"
          inputMode="decimal"
          defaultValue={editing.lengthMm === null ? "" : editing.lengthMm / 10}
        />
      </label>
      <label>
        {t("headCircumference")}
        <input
          name="headCm"
          type="text"
          inputMode="decimal"
          defaultValue={
            editing.headCircMm === null ? "" : editing.headCircMm / 10
          }
        />
      </label>
      <label>
        {t("measurementPlace")}
        <OptionSelector
          name="place"
          defaultValue={editing.place ?? ""}
          title={t("measurementPlace")}
        >
          <option value="">{t("growthPlaceUnspecified")}</option>
          <option value="home">{t("home")}</option>
          <option value="posyandu">Posyandu</option>
          <option value="clinic_doctor">{t("clinic")}</option>
          <option value="hospital">{t("hospital")}</option>
          <option value="other">{t("other")}</option>
        </OptionSelector>
      </label>
      <label>
        {t("note")}
        <textarea
          name="note"
          maxLength={500}
          defaultValue={editing.note ?? ""}
        />
      </label>
      <div className="health-actions">
        <button className="portal-primary" disabled={busy || conflict}>
          {t("save")}
        </button>
        <button
          className="portal-secondary"
          type="button"
          disabled={busy}
          onClick={onCancel}
        >
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

export function GrowthPhotoDialog({
  dialogRef,
  titleId,
  openPhotoId,
  photoPath,
  photoError,
  onPhotoError,
  onClose,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  titleId: string;
  openPhotoId: string | null;
  photoPath: string;
  photoError: boolean;
  onPhotoError: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  return (
    <dialog
      ref={dialogRef}
      className="journal-detail-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
    >
      {openPhotoId && (
        <div className="growth-photo-dialog">
          <h3 id={titleId}>{t("growthPhotoTitle")}</h3>
          {photoError ? (
            <p role="alert">{t("growthPhotoLoadError")}</p>
          ) : (
            <img
              src={`${photoPath}/${openPhotoId}/photo`}
              alt={t("growthPhotoAlt")}
              onError={onPhotoError}
            />
          )}
          <button type="button" className="portal-secondary" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      )}
    </dialog>
  );
}
