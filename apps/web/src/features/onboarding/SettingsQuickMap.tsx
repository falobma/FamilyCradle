import { useTranslation } from "react-i18next";
import { useOnboarding } from "./OnboardingContext";

export type SettingsTabId =
  | "children"
  | "modules"
  | "routines"
  | "members"
  | "account";

const SETTINGS_MAP_ITEMS: Array<{
  id: SettingsTabId;
  icon: string;
  labelKey: string;
  descKey: string;
}> = [
  {
    id: "children",
    icon: "👶",
    labelKey: "settingsTabChildren",
    descKey: "onbSettingsMapChildren",
  },
  {
    id: "modules",
    icon: "🎛️",
    labelKey: "settingsTabModules",
    descKey: "onbSettingsMapModules",
  },
  {
    id: "routines",
    icon: "⚡",
    labelKey: "settingsTabRoutines",
    descKey: "onbSettingsMapRoutines",
  },
  {
    id: "members",
    icon: "💌",
    labelKey: "settingsTabMembers",
    descKey: "onbSettingsMapMembers",
  },
  {
    id: "account",
    icon: "⚙️",
    labelKey: "settingsTabAccount",
    descKey: "onbSettingsMapAccount",
  },
];

export function SettingsQuickMap({
  activeTab,
  onSelectTab,
}: {
  activeTab: SettingsTabId;
  onSelectTab: (tab: SettingsTabId) => void;
}) {
  const { t } = useTranslation();
  const { hydrated, isTipVisible, markTipSeen, unseeTip } = useOnboarding();

  if (!hydrated) return null;

  if (!isTipVisible("settings")) {
    return (
      <div className="onb-tip-reopen-row">
        <button
          type="button"
          className="onb-tip-help-pill"
          onClick={() => unseeTip("settings")}
          aria-label={t("onbSettingsGuideShow")}
        >
          <span aria-hidden="true">?</span>
          <span>{t("onbSettingsGuideLabel")}</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      className="onb-settings-map"
      role="note"
      aria-label={t("onbSettingsMapTitle")}
    >
      <div className="onb-cl-header">
        <div>
          <div className="onb-cl-eyebrow is-sky">
            🗺️ {t("onbSettingsMapEyebrow")}
          </div>
          <h3 className="onb-cl-title">{t("onbSettingsMapTitle")}</h3>
        </div>
        <button
          type="button"
          className="onb-icon-btn"
          aria-label={t("dismiss")}
          onClick={() => markTipSeen("settings")}
        >
          ✕
        </button>
      </div>
      <p className="onb-settings-map-sub">{t("onbSettingsMapSub")}</p>

      <div className="onb-settings-map-list">
        {SETTINGS_MAP_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`onb-settings-map-row ${
              activeTab === item.id ? "is-active" : ""
            }`}
            onClick={() => onSelectTab(item.id)}
          >
            <span className="onb-settings-map-ico" aria-hidden="true">
              {item.icon}
            </span>
            <span className="onb-settings-map-text">
              <strong>{t(item.labelKey)}</strong>
              <span>{t(item.descKey)}</span>
            </span>
            <span className="onb-settings-map-arrow" aria-hidden="true">
              →
            </span>
          </button>
        ))}
      </div>

      <div className="onb-snooze-footer">
        <span>{t("onbSettingsMapReopenHint")}</span>
        <button
          type="button"
          className="onb-text-link"
          onClick={() => markTipSeen("settings")}
        >
          {t("onbGotIt")}
        </button>
      </div>
    </aside>
  );
}
