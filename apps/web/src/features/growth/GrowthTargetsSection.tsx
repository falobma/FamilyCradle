import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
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
    <details>
      <summary>{t("growthTargets")}</summary>
      <p>{t("growthTargetInstructions")}</p>
      <form
        className="health-form"
        onSubmit={(event) => void onSaveTarget(event)}
      >
        <label>
          {t("growthTargetDate")}
          <input
            name="targetDate"
            type="date"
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
    </details>
  );
}
