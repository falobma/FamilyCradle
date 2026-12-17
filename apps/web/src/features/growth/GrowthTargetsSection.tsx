import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { DateFieldPicker } from "../../components/DateFieldPicker";
import type { GrowthTarget } from "../../lib/growth-trends";
import type { Child } from "./growthHelpers";

export function GrowthTargetsSection({
  child,
  targets,
  busy,
  onSaveTarget,
  onRemoveTarget,
}: {
  child: Child;
  targets: GrowthTarget[];
  busy: boolean;
  onSaveTarget: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  onRemoveTarget: (target: GrowthTarget) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <details className="growth-accordion-card">
      <summary className="growth-accordion-summary">
        <span className="growth-accordion-title-group">
          <span className="growth-accordion-icon" aria-hidden="true">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="5" />
              <circle cx="12" cy="12" r="1.5" fill="currentColor" />
            </svg>
          </span>
          <span className="growth-accordion-title">{t("growthTargets")}</span>
          {targets.length > 0 && (
            <span className="growth-accordion-count">{targets.length}</span>
          )}
        </span>
        <span className="growth-accordion-chevron" aria-hidden="true">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>
      <div className="growth-accordion-body">
        <p>{t("growthTargetInstructions")}</p>
        <form
          className="health-form"
          onSubmit={(event) => void onSaveTarget(event)}
        >
          <label>
            {t("growthTargetDate")}
            <DateFieldPicker
              name="targetDate"
              title={t("growthTargetDate")}
              min={child.dateOfBirth}
              required
            />
          </label>
          <label>
            {t("growthWeightMin")}
            <input
              name="weightMin"
              type="text"
              inputMode="decimal"
              placeholder="5,0"
            />
          </label>
          <label>
            {t("growthWeightMax")}
            <input
              name="weightMax"
              type="text"
              inputMode="decimal"
              placeholder="6,0"
            />
          </label>
          <label>
            {t("growthLengthMin")}
            <input
              name="lengthMin"
              type="text"
              inputMode="decimal"
              placeholder="55,0"
            />
          </label>
          <label>
            {t("growthLengthMax")}
            <input
              name="lengthMax"
              type="text"
              inputMode="decimal"
              placeholder="60,0"
            />
          </label>
          <button className="portal-primary" disabled={busy}>
            {t("growthTargetSave")}
          </button>
        </form>
        {targets.length > 0 && (
          <ul className="health-list">
            {targets.map((target) => (
              <li key={target.id}>
                <strong>{target.targetDate}</strong>
                {target.weightMinG !== null && target.weightMaxG !== null && (
                  <span>
                    {t("weightKg")}: {target.weightMinG / 1000}–
                    {target.weightMaxG / 1000}
                  </span>
                )}
                {target.lengthMinMm !== null && target.lengthMaxMm !== null && (
                  <span>
                    {t("lengthCm")}: {target.lengthMinMm / 10}–
                    {target.lengthMaxMm / 10}
                  </span>
                )}
                <button
                  className="portal-secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => void onRemoveTarget(target)}
                >
                  {t("growthTargetRemove")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
