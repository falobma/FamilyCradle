import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { DateFieldPicker } from "../../components/DateFieldPicker";
import { OptionSelector } from "../../components/OptionSelector";
import { localDate } from "./growthHelpers";
import type { Child } from "./growthHelpers";

export function GrowthMeasurementForm({
  child,
  showTrends,
  measurementDialogTitleId,
  busy,
  error,
  selectedPhoto,
  onSelectPhoto,
  onClose,
  onSubmit,
}: {
  child: Child;
  showTrends: boolean;
  measurementDialogTitleId: string;
  busy: boolean;
  error: string;
  selectedPhoto: File | null;
  onSelectPhoto: (file: File | null) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <form className="health-form" onSubmit={(event) => void onSubmit(event)}>
      {showTrends && (
        <>
          <div className="journal-form-header">
            <h3 id={measurementDialogTitleId}>{t("addMeasurement")}</h3>
            <button
              aria-label={t("close")}
              className="journal-detail-close"
              disabled={busy}
              onClick={onClose}
              type="button"
            >
              ×
            </button>
          </div>
          {error && (
            <p className="portal-message portal-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
      <label>
        {t("measurementDate")}
        <DateFieldPicker
          defaultValue={localDate()}
          max={localDate()}
          min={child.dateOfBirth}
          name="measuredAt"
          title={t("measurementDate")}
          required
        />
      </label>
      <label>
        {t("weightKg")}
        <input
          inputMode="decimal"
          name="weightKg"
          placeholder="7,45"
          type="text"
        />
      </label>
      <label>
        {t("lengthCm")}
        <input
          inputMode="decimal"
          name="lengthCm"
          placeholder="65,0"
          type="text"
        />
      </label>
      <label>
        {t("headCircumference")}
        <input
          inputMode="decimal"
          name="headCm"
          placeholder="42,0"
          type="text"
        />
      </label>
      <label>
        {t("measurementPlace")}
        <OptionSelector defaultValue="home" name="place" title={t("measurementPlace")}>
          <option value="home">{t("home")}</option>
          <option value="posyandu">Posyandu</option>
          <option value="clinic_doctor">{t("clinic")}</option>
          <option value="hospital">{t("hospital")}</option>
          <option value="other">{t("other")}</option>
        </OptionSelector>
      </label>
      <label>
        {t("note")}
        <textarea maxLength={500} name="note" />
      </label>
      <label>
        {t("growthPhotoChoose")}
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(event) => {
            onSelectPhoto(event.currentTarget.files?.[0] ?? null);
          }}
        />
      </label>
      <small>{t("growthPhotoHint")}</small>
      {selectedPhoto && (
        <small>{t("growthPhotoSelected", { name: selectedPhoto.name })}</small>
      )}
      <div className="health-actions">
        <button className="portal-primary" disabled={busy}>
          {t("saveMeasurement")}
        </button>
        {showTrends && (
          <button
            className="portal-secondary"
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            {t("cancel")}
          </button>
        )}
      </div>
    </form>
  );
}
