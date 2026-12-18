import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOnboarding } from "./OnboardingContext";

type SpotlightRect = {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
};

type StepConfig = {
  step: 1 | 2 | 3;
  titleKey: string;
  bodyKey: string;
  selectors: string[];
  radius: number;
  cardPosition: "bottom" | "top";
};

const STEPS: StepConfig[] = [
  {
    step: 1,
    titleKey: "onbSpot1Title",
    bodyKey: "onbSpot1Body",
    selectors: [".bottom-nav-fab", ".desktop-log-fab"],
    radius: 999,
    cardPosition: "bottom",
  },
  {
    step: 2,
    titleKey: "onbSpot2Title",
    bodyKey: "onbSpot2Body",
    selectors: [".bottom-nav", ".topbar-actions"],
    radius: 18,
    cardPosition: "bottom",
  },
  {
    step: 3,
    titleKey: "onbSpot3Title",
    bodyKey: "onbSpot3Body",
    selectors: [".topbar-hamburger-button"],
    radius: 14,
    cardPosition: "top",
  },
];

function measureVisibleElement(
  selectors: string[],
  radius: number,
): SpotlightRect | null {
  if (typeof document === "undefined") return null;
  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        top: Math.max(4, rect.top - 6),
        left: Math.max(4, rect.left - 6),
        width: rect.width + 12,
        height: rect.height + 12,
        radius,
      };
    }
  }
  return null;
}

export function TodaySpotlight({ active }: { active: boolean }) {
  const { t } = useTranslation();
  const { state, completeSpotlight } = useOnboarding();
  const [stepIdx, setStepIdx] = useState(0);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);

  const visible = active && state.spotlightPending;
  const current = STEPS[stepIdx] ?? STEPS[0]!;

  useEffect(() => {
    if (!visible) return;
    const updateRect = () => {
      setTargetRect(measureVisibleElement(current.selectors, current.radius));
    };
    const frameId = window.requestAnimationFrame(updateRect);
    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
    };
  }, [visible, current]);

  const handleClose = () => {
    setStepIdx(0);
    completeSpotlight();
  };

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setStepIdx(0);
        completeSpotlight();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [visible, completeSpotlight]);

  if (!visible) return null;

  const isLast = stepIdx === STEPS.length - 1;

  const handleFinishAndLog = () => {
    setStepIdx(0);
    completeSpotlight();
    window.dispatchEvent(new Event("familycradle:open-quick-picker"));
  };

  return (
    <div
      className="onb-spotlight-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t(current.titleKey)}
    >
      {targetRect && (
        <div
          className="onb-spotlight-ring"
          aria-hidden="true"
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
            borderRadius: targetRect.radius,
          }}
        />
      )}

      <div
        className={`onb-spotlight-card ${
          current.cardPosition === "top" ? "is-top" : "is-bottom"
        }`}
      >
        <div className="onb-spotlight-head">
          <span>
            {t("onbSpotStepBadge", {
              current: current.step,
              total: STEPS.length,
            })}
          </span>
          <button
            type="button"
            className="onb-link-btn"
            onClick={handleClose}
          >
            {t("onbSkip")}
          </button>
        </div>

        <h3>{t(current.titleKey)}</h3>
        <p>{t(current.bodyKey)}</p>

        <div className="onb-spotlight-foot">
          <div className="onb-step-dots" aria-hidden="true">
            {STEPS.map((s, idx) => (
              <span
                key={s.step}
                className={`onb-step-dot ${
                  idx < stepIdx
                    ? "is-done"
                    : idx === stepIdx
                      ? "is-active"
                      : ""
                }`}
              />
            ))}
          </div>

          <div className="onb-spotlight-btns">
            {!isLast ? (
              <button
                type="button"
                className="portal-primary onb-spot-cta"
                onClick={() => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))}
              >
                {t("onbNext")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="portal-secondary onb-spot-cta"
                  onClick={handleClose}
                >
                  {t("onbDone")}
                </button>
                <button
                  type="button"
                  className="portal-primary onb-spot-cta"
                  onClick={handleFinishAndLog}
                >
                  {t("onbTryFirstLog")}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
