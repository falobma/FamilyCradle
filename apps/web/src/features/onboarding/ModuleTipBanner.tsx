import { useTranslation } from "react-i18next";
import type { OnboardingModuleTipId } from "@familycradle/shared";
import { useOnboarding } from "./OnboardingContext";

type TipTone = "lilac" | "mint" | "sky" | "peach";

type ModuleTipMeta = {
  icon: string;
  tone: TipTone;
  titleKey: string;
  bodyKey: string;
};

const MODULE_TIPS: Record<
  Exclude<OnboardingModuleTipId, "settings">,
  ModuleTipMeta
> = {
  timeline: {
    icon: "🕒",
    tone: "sky",
    titleKey: "onbTipTimelineTitle",
    bodyKey: "onbTipTimelineBody",
  },
  health: {
    icon: "🩺",
    tone: "mint",
    titleKey: "onbTipHealthTitle",
    bodyKey: "onbTipHealthBody",
  },
  illness: {
    icon: "🌡️",
    tone: "lilac",
    titleKey: "onbTipIllnessTitle",
    bodyKey: "onbTipIllnessBody",
  },
  foods: {
    icon: "🥣",
    tone: "mint",
    titleKey: "onbTipFoodsTitle",
    bodyKey: "onbTipFoodsBody",
  },
  report: {
    icon: "📄",
    tone: "sky",
    titleKey: "onbTipReportTitle",
    bodyKey: "onbTipReportBody",
  },
  schedules: {
    icon: "☑️",
    tone: "mint",
    titleKey: "onbTipSchedulesTitle",
    bodyKey: "onbTipSchedulesBody",
  },
  asip: {
    icon: "🍼",
    tone: "peach",
    titleKey: "onbTipAsipTitle",
    bodyKey: "onbTipAsipBody",
  },
  handover: {
    icon: "🔄",
    tone: "sky",
    titleKey: "onbTipHandoverTitle",
    bodyKey: "onbTipHandoverBody",
  },
  curhat: {
    icon: "🎙️",
    tone: "lilac",
    titleKey: "onbTipCurhatTitle",
    bodyKey: "onbTipCurhatBody",
  },
  insights: {
    icon: "🔒",
    tone: "sky",
    titleKey: "onbTipInsightsTitle",
    bodyKey: "onbTipInsightsBody",
  },
};

export function ModuleTipBanner({
  tipId,
}: {
  tipId: Exclude<OnboardingModuleTipId, "settings">;
}) {
  const { t } = useTranslation();
  const { hydrated, isTipVisible, markTipSeen, unseeTip } = useOnboarding();
  const meta = MODULE_TIPS[tipId];

  if (!hydrated) return null;

  if (!isTipVisible(tipId)) {
    return (
      <div className="onb-tip-reopen-row">
        <button
          type="button"
          className="onb-tip-help-pill"
          onClick={() => unseeTip(tipId)}
          aria-label={t("onbShowGuideAgain")}
        >
          <span aria-hidden="true">?</span>
          <span>{t("onbQuickGuide")}</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      className={`onb-micro-tip is-${meta.tone}`}
      role="note"
      aria-label={t(meta.titleKey)}
    >
      <span className="onb-micro-tip-ico" aria-hidden="true">
        {meta.icon}
      </span>
      <div className="onb-micro-tip-body">
        <strong>{t(meta.titleKey)}</strong>
        <p>{t(meta.bodyKey)}</p>
        <button
          type="button"
          className="onb-micro-tip-btn"
          onClick={() => markTipSeen(tipId)}
        >
          {t("onbGotIt")}
        </button>
      </div>
    </aside>
  );
}
