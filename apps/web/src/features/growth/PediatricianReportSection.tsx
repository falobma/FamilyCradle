import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { isFeedingEnabled, isModuleEnabled } from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { DateFieldPicker } from "../../components/DateFieldPicker";

export type ReportVisitType = "auto" | "routine" | "sick";

export function PediatricianReportSection({
  reportBusy,
  reportRangeDays,
  reportVisitType,
  reportFrom,
  reportTo,
  enabledModules,
  canSharePdf,
  onApplyPreset,
  onVisitTypeChange,
  onFromChange,
  onToChange,
  onClose,
  onSubmit,
}: {
  reportBusy: boolean;
  reportRangeDays: 7 | 14 | 30 | null;
  reportVisitType: ReportVisitType;
  reportFrom: string;
  reportTo: string;
  enabledModules?: TrackableModule[] | undefined;
  canSharePdf?: boolean;
  onApplyPreset: (days: 7 | 14 | 30) => void;
  onVisitTypeChange: (value: ReportVisitType) => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (
    event: FormEvent<HTMLFormElement>,
    mode: "download" | "share",
  ) => Promise<void>;
}) {
  const { t } = useTranslation();

  function isSectionDefaultChecked(
    section:
      | "feeding"
      | "sleep"
      | "diaper"
      | "medicine"
      | "growth"
      | "vaccines",
  ) {
    if (section === "feeding") return isFeedingEnabled(enabledModules);
    if (section === "sleep") return isModuleEnabled(enabledModules, "sleep");
    if (section === "diaper") return isModuleEnabled(enabledModules, "diaper");
    if (section === "medicine")
      return isModuleEnabled(enabledModules, "illness");
    return true;
  }

  return (
    <form
      className="health-form report-form"
      onSubmit={(event) => {
        const submitter = (
          event.nativeEvent as SubmitEvent
        ).submitter as HTMLButtonElement | null;
        const mode = submitter?.value === "share" ? "share" : "download";
        void onSubmit(event, mode);
      }}
    >
      <div className="report-form-header">
        <h4>{t("doctorSummary")}</h4>
        <p className="portal-muted">{t("reportSubtitle")}</p>
      </div>
      <div
        className="report-presets"
        role="group"
        aria-label={t("reportVisitType")}
      >
        {(["auto", "routine", "sick"] as const).map((type) => (
          <button
            key={type}
            type="button"
            className="portal-inline-button"
            aria-pressed={reportVisitType === type}
            onClick={() => onVisitTypeChange(type)}
          >
            {t(`reportVisit_${type}`)}
          </button>
        ))}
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
          <DateFieldPicker
            name="from"
            title={t("reportFrom")}
            value={reportFrom}
            max={reportTo || undefined}
            onChange={(nextValue) => onFromChange(nextValue)}
            required
          />
        </label>
        <label>
          {t("reportTo")}
          <DateFieldPicker
            name="to"
            title={t("reportTo")}
            value={reportTo}
            min={reportFrom || undefined}
            onChange={(nextValue) => onToChange(nextValue)}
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
                defaultChecked={isSectionDefaultChecked(section)}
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
        <button
          className="portal-primary"
          disabled={reportBusy}
          type="submit"
          value="download"
        >
          {reportBusy ? t("loading") : t("downloadPdf")}
        </button>
        {canSharePdf && (
          <button
            className="portal-secondary"
            disabled={reportBusy}
            type="submit"
            value="share"
          >
            {t("sharePdf")}
          </button>
        )}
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
