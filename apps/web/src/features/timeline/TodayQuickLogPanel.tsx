import { useTranslation } from "react-i18next";
import type { QuickLogAction } from "@familycradle/shared";
import { ActivityIcon } from "../../components/ActivityIcon";
import type { types } from "./journalHelpers";

export function TodayQuickLogPanel({
  quickLogActions,
  quickBottleMl,
  labels,
  busy,
  hasRunningSleep,
  hasRunningBreastfeed,
  hasLastSideUsed,
  nextSide,
  onQuickLog,
  onOpenPoopSheet,
  onStartQuickTimer,
  onOpenSheet,
}: {
  quickLogActions: QuickLogAction[];
  quickBottleMl: number[];
  labels: Record<string, string>;
  busy: boolean;
  hasRunningSleep: boolean;
  hasRunningBreastfeed: boolean;
  hasLastSideUsed: boolean;
  nextSide: "left" | "right";
  onQuickLog: (type: "bottle" | "diaper", amountMl?: number) => Promise<void>;
  onOpenPoopSheet?: () => void;
  onStartQuickTimer: (type: "sleep" | "breastfeed") => Promise<void>;
  onOpenSheet: (type: (typeof types)[number]) => void;
}) {
  const { t } = useTranslation();

  return (
    <section className="today-quick-panel" aria-label={t("quickStartTitle")}>
      {(quickLogActions.includes("bottle_shortcuts") ||
        quickLogActions.includes("quick_wet") ||
        quickLogActions.includes("quick_pup")) && (
        <div className="quick-instant-block">
          <span className="today-section-label">{t("quickInstantTitle")}</span>
          <div className="quick-instant-row">
            {quickLogActions.includes("bottle_shortcuts") &&
              quickBottleMl.map((ml) => (
                <button
                  key={ml}
                  className="quick-instant-pill is-milk"
                  disabled={busy}
                  onClick={() => void onQuickLog("bottle", ml)}
                  type="button"
                >
                  <ActivityIcon kind="bottle" size={16} />
                  {t("quickBottleAmount", { amount: ml })}
                </button>
              ))}
            {quickLogActions.includes("quick_wet") && (
              <button
                className="quick-instant-pill is-diaper"
                disabled={busy}
                onClick={() => void onQuickLog("diaper")}
                type="button"
              >
                <ActivityIcon kind="wet" size={16} />
                {t("quickWet")}
              </button>
            )}
            {quickLogActions.includes("quick_pup") && (
              <button
                className="quick-instant-pill is-diaper"
                disabled={busy}
                onClick={() => {
                  if (onOpenPoopSheet) {
                    onOpenPoopSheet();
                  } else {
                    void onQuickLog("diaper", 1);
                  }
                }}
                type="button"
              >
                <ActivityIcon kind="pup" size={16} />
                {t("quickPup")}
              </button>
            )}
            {quickLogActions.includes("sleep") && !hasRunningSleep && (
              <button
                className="quick-instant-pill is-timer"
                disabled={busy}
                onClick={() => void onStartQuickTimer("sleep")}
                type="button"
              >
                <ActivityIcon kind="sleep" size={16} />
                {t("quickStartSleep")}
              </button>
            )}
            {quickLogActions.includes("breastfeed") &&
              !hasRunningBreastfeed && (
                <button
                  className="quick-instant-pill is-timer"
                  disabled={busy}
                  onClick={() => void onStartQuickTimer("breastfeed")}
                  type="button"
                >
                  <ActivityIcon kind="breastfeed" size={16} />
                  {t("quickStartNursing", { side: t(nextSide) })}
                </button>
              )}
          </div>
        </div>
      )}

      {(quickLogActions.includes("sleep") ||
        quickLogActions.includes("breastfeed") ||
        quickLogActions.includes("bottle") ||
        quickLogActions.includes("diaper") ||
        quickLogActions.includes("pumping") ||
        quickLogActions.includes("mpasi") ||
        quickLogActions.includes("medicine") ||
        quickLogActions.includes("symptom")) && (
        <div className="quick-activity-block">
          <span className="today-section-label">
            {t("quickActivitiesTitle")}
          </span>
          <div className="quick-activity-grid">
            {quickLogActions.includes("sleep") && (
              <button
                className="quick-activity-tile"
                onClick={() => onOpenSheet("sleep")}
                type="button"
              >
                <span
                  className="quick-activity-icon is-sleep"
                  aria-hidden="true"
                >
                  <ActivityIcon kind="sleep" size={20} />
                </span>
                <span>{labels.sleep}</span>
              </button>
            )}
            {quickLogActions.includes("breastfeed") && (
              <button
                className="quick-activity-tile"
                onClick={() => onOpenSheet("breastfeed")}
                type="button"
              >
                <span className="quick-activity-icon is-dbf" aria-hidden="true">
                  <ActivityIcon kind="breastfeed" size={20} />
                </span>
                <span>{labels.breastfeed}</span>
                {hasLastSideUsed && (
                  <small className="quick-tile-hint">
                    {t("nextSideShort", { side: t(nextSide) })}
                  </small>
                )}
              </button>
            )}
            {quickLogActions.includes("bottle") && (
              <button
                className="quick-activity-tile"
                onClick={() => onOpenSheet("bottle")}
                type="button"
              >
                <span
                  className="quick-activity-icon is-bottle"
                  aria-hidden="true"
                >
                  <ActivityIcon kind="bottle" size={20} />
                </span>
                <span>{labels.bottle}</span>
              </button>
            )}
            {quickLogActions.includes("diaper") && (
              <button
                className="quick-activity-tile"
                onClick={() => onOpenSheet("diaper")}
                type="button"
              >
                <span
                  className="quick-activity-icon is-diaper"
                  aria-hidden="true"
                >
                  <ActivityIcon kind="diaper" size={20} />
                </span>
                <span>{labels.diaper}</span>
              </button>
            )}
            {quickLogActions.includes("pumping") && (
              <button
                className="quick-activity-tile"
                onClick={() => onOpenSheet("pumping")}
                type="button"
              >
                <span
                  className="quick-activity-icon is-pumping"
                  aria-hidden="true"
                >
                  <ActivityIcon kind="pumping" size={20} />
                </span>
                <span>{labels.pumping}</span>
              </button>
            )}
            {quickLogActions.includes("mpasi") && (
              <button
                className="quick-activity-tile"
                onClick={() => onOpenSheet("mpasi")}
                type="button"
              >
                <span
                  className="quick-activity-icon is-mpasi"
                  aria-hidden="true"
                >
                  <ActivityIcon kind="mpasi" size={20} />
                </span>
                <span>{labels.mpasi}</span>
              </button>
            )}
            {quickLogActions.includes("medicine") && (
              <button
                className="quick-activity-tile"
                onClick={() => onOpenSheet("medicine")}
                type="button"
              >
                <span
                  className="quick-activity-icon is-medicine"
                  aria-hidden="true"
                >
                  <ActivityIcon kind="medicine" size={20} />
                </span>
                <span>{labels.medicine}</span>
              </button>
            )}
            {quickLogActions.includes("symptom") && (
              <button
                className="quick-activity-tile"
                onClick={() => onOpenSheet("symptom")}
                type="button"
              >
                <span
                  className="quick-activity-icon is-symptom"
                  aria-hidden="true"
                >
                  <ActivityIcon kind="symptom" size={20} />
                </span>
                <span>{labels.symptom}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
