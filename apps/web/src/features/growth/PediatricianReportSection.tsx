import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";

export function PediatricianReportSection({
  reportBusy,
  reportRangeDays,
  reportFrom,
  reportTo,
  onApplyPreset,
  onFromChange,
  onToChange,
  onClose,
  onSubmit,
}: {
  reportBusy: boolean;
  reportRangeDays: 7 | 14 | 30 | null;
  reportFrom: string;
  reportTo: string;
  onApplyPreset: (days: 7 | 14 | 30) => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <form
      className="health-form report-form"
      onSubmit={(event) => void onSubmit(event)}
    >
      <div className="report-form-header">
        <h4>{t("doctorSummary")}</h4>
        <p className="portal-muted">{t("reportSubtitle")}</p>
      </div>
      <div
        className="report-presets"
        role="group"
        aria-label={t("doctorSummary")}
      >
        {([7, 14, 30] as const).map((days) => (
          <button
            key={days}
            type="button"
            className="portal-inline-button"
            aria-pressed={reportRangeDays === days}
            onClick={() => onApplyPreset(days)}
          >
            {t(`reportRange${days}`)}
          </button>
        ))}
      </div>
      <div className="portal-form-row">
        <label>
          {t("reportFrom")}
          <input
            name="from"
            type="date"
            value={reportFrom}
            onChange={(event) => onFromChange(event.target.value)}
            required
          />
        </label>
        <label>
          {t("reportTo")}
          <input
            name="to"
            type="date"
            value={reportTo}
            onChange={(event) => onToChange(event.target.value)}
            required
          />
        </label>
      </div>
      <fieldset className="report-sections">
        <legend>{t("reportSections")}</legend>
        <div className="report-section-chips">
          {(
            [
              "feeding",
              "sleep",
              "diaper",
              "medicine",
              "growth",
              "vaccines",
            ] as const
          ).map((section) => (
            <label className="report-section-chip" key={section}>
              <input
                defaultChecked
                name="sections"
                type="checkbox"
                value={section}
              />
              <span>{t(`reportSection_${section}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        {t("noteForDoctor")}
        <textarea maxLength={1000} name="note" />
      </label>
      <small>{t("reportNotePrivacy")}</small>
      <div className="health-actions">
        <button className="portal-primary" disabled={reportBusy} type="submit">
          {reportBusy ? t("loading") : t("downloadPdf")}
        </button>
        <button
          className="portal-secondary"
          disabled={reportBusy}
          onClick={onClose}
          type="button"
        >
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
