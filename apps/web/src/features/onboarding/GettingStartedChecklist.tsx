import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { computeChecklistVisibility } from "@familycradle/shared";
import type { OnboardingChecklistItemId } from "@familycradle/shared";
import { apiRequest, isParentRole } from "../family/familyApi";
import type { FamilyDetails, FamilyInvite } from "../family/familyApi";
import { useOnboarding } from "./OnboardingContext";

type AutoSignals = {
  hasLog: boolean;
  hasGrowthOrVaccine: boolean;
  hasCurhat: boolean;
};

const EMPTY_SIGNALS: AutoSignals = {
  hasLog: false,
  hasGrowthOrVaccine: false,
  hasCurhat: false,
};

export function GettingStartedChecklist({
  familyDetails,
  invites,
  onOpenSettings,
}: {
  familyDetails: FamilyDetails;
  invites: FamilyInvite[];
  onOpenSettings?:
    | ((
        tab?: "children" | "modules" | "routines" | "members" | "account",
      ) => void)
    | undefined;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    state,
    hydrated,
    snoozeChecklist,
    dismissChecklistPermanently,
    markChecklistManualDone,
    toggleChecklistManualDone,
    markChecklistCompleted,
  } = useOnboarding();

  const [expanded, setExpanded] = useState(true);
  const [signals, setSignals] = useState<AutoSignals>(EMPTY_SIGNALS);
  const [signalsLoaded, setSignalsLoaded] = useState(false);
  const [showSecondDismiss, setShowSecondDismiss] = useState(false);
  const [comfortOpen, setComfortOpen] = useState(false);
  const [snoozeToast, setSnoozeToast] = useState<string | null>(null);
  const [isDarkPreview, setIsDarkPreview] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.dataset.theme === "dark",
  );
  const [dimActive, setDimActive] = useState(() => {
    try {
      return localStorage.getItem("familycradle.dimScreen") === "1";
    } catch {
      return false;
    }
  });

  // Only fetch lightweight progress signals when checklist isn't permanently off/completed.
  const shouldInspectSignals =
    hydrated &&
    !state.checklistPermanentlyDismissed &&
    !state.checklistCompletedAt &&
    familyDetails.children.length > 0;

  useEffect(() => {
    if (!shouldInspectSignals) return;
    let active = true;
    const fid = familyDetails.id;
    const firstChildId = familyDetails.children[0]?.id;

    const refresh = () => {
      void Promise.allSettled([
        apiRequest<{ items?: unknown[] }>(`/api/families/${fid}/logs`),
        firstChildId
          ? apiRequest<{ items?: unknown[] }>(
              `/api/children/${firstChildId}/growth`,
            )
          : Promise.resolve({ items: [] }),
        firstChildId
          ? apiRequest<{
              hasAnyEntry?: boolean;
              entries?: unknown[];
              recentSummaryDates?: unknown[];
            }>(`/api/children/${firstChildId}/curhat`)
          : Promise.resolve({
              hasAnyEntry: false,
              entries: [],
              recentSummaryDates: [],
            }),
      ]).then(([logsRes, growthRes, curhatRes]) => {
        if (!active) return;
        const hasLog =
          logsRes.status === "fulfilled" &&
          Array.isArray(logsRes.value?.items) &&
          logsRes.value.items.length > 0;
        const hasGrowthOrVaccine =
          growthRes.status === "fulfilled" &&
          Array.isArray(growthRes.value?.items) &&
          growthRes.value.items.length > 0;
        const hasCurhat =
          curhatRes.status === "fulfilled" &&
          (Boolean(curhatRes.value?.hasAnyEntry) ||
            (Array.isArray(curhatRes.value?.entries) &&
              curhatRes.value.entries.length > 0) ||
            (Array.isArray(curhatRes.value?.recentSummaryDates) &&
              curhatRes.value.recentSummaryDates.length > 0));
        setSignals({ hasLog, hasGrowthOrVaccine, hasCurhat });
        setSignalsLoaded(true);
      });
    };

    refresh();
    const onLogSaved = () => {
      setSignals((prev) => ({ ...prev, hasLog: true }));
    };
    const onCurhatSaved = () => {
      setSignals((prev) => ({ ...prev, hasCurhat: true }));
    };
    window.addEventListener("familycradle:log-saved", onLogSaved);
    window.addEventListener("familycradle:curhat-saved", onCurhatSaved);
    return () => {
      active = false;
      window.removeEventListener("familycradle:log-saved", onLogSaved);
      window.removeEventListener("familycradle:curhat-saved", onCurhatSaved);
    };
  }, [shouldInspectSignals, familyDetails.id, familyDetails.children]);

  const activeKeys = useMemo<OnboardingChecklistItemId[]>(() => {
    const base: OnboardingChecklistItemId[] = [
      "firstLog",
      "invite",
      "growth",
      "curhat",
      "comfort",
    ];
    // Skip "invite" for invited partners / caregivers who joined an existing family.
    if (state.joinedViaInvite || !isParentRole(familyDetails.role)) {
      return base.filter((k) => k !== "invite");
    }
    return base;
  }, [state.joinedViaInvite, familyDetails.role]);

  const completionMap = useMemo<Record<OnboardingChecklistItemId, boolean>>(
    () => ({
      firstLog:
        signals.hasLog || state.manualChecklistDone.includes("firstLog"),
      invite:
        familyDetails.members.length >= 2 ||
        invites.length > 0 ||
        state.manualChecklistDone.includes("invite"),
      growth:
        signals.hasGrowthOrVaccine ||
        state.manualChecklistDone.includes("growth"),
      curhat:
        signals.hasCurhat || state.manualChecklistDone.includes("curhat"),
      comfort: state.manualChecklistDone.includes("comfort"),
    }),
    [
      signals,
      state.manualChecklistDone,
      familyDetails.members.length,
      invites.length,
    ],
  );

  const remainingKeys = useMemo(
    () => activeKeys.filter((k) => !completionMap[k]),
    [activeKeys, completionMap],
  );
  const doneCount = activeKeys.length - remainingKeys.length;
  const pct =
    activeKeys.length > 0
      ? Math.round((doneCount / activeKeys.length) * 100)
      : 100;

  const visibility = useMemo(() => {
    if (!hydrated || !signalsLoaded) return "hidden" as const;
    return computeChecklistVisibility(state, remainingKeys.length);
  }, [hydrated, signalsLoaded, state, remainingKeys.length]);

  // If all items became satisfied while snoozed, mark permanently completed so it never resurfaces.
  useEffect(() => {
    if (
      signalsLoaded &&
      remainingKeys.length === 0 &&
      state.checklistSnoozedUntil &&
      !state.checklistCompletedAt
    ) {
      markChecklistCompleted();
    }
  }, [
    signalsLoaded,
    remainingKeys.length,
    state.checklistSnoozedUntil,
    state.checklistCompletedAt,
    markChecklistCompleted,
  ]);

  // Auto-hide toast after 4 seconds
  useEffect(() => {
    if (!snoozeToast) return;
    const timer = window.setTimeout(() => setSnoozeToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [snoozeToast]);

  const handleSnooze7Days = () => {
    setShowSecondDismiss(false);
    snoozeChecklist();
    setSnoozeToast(t("onbSnoozedToast"));
  };

  const handlePermanentDismiss = () => {
    setShowSecondDismiss(false);
    dismissChecklistPermanently();
    setSnoozeToast(t("onbPermanentDismissToast"));
  };

  const handleDismissClick = () => {
    if (visibility === "resurfaced") {
      setShowSecondDismiss(true);
      return;
    }
    handleSnooze7Days();
  };

  const handleItemAction = (key: OnboardingChecklistItemId) => {
    if (key === "firstLog") {
      window.dispatchEvent(new Event("familycradle:open-quick-picker"));
    } else if (key === "invite") {
      if (onOpenSettings) {
        onOpenSettings("members");
      } else {
        void navigate("/settings?tab=members");
      }
    } else if (key === "growth") {
      void navigate("/health/growth");
    } else if (key === "curhat") {
      void navigate("/curhat");
    } else if (key === "comfort") {
      setComfortOpen(true);
    }
  };

  const itemMeta: Record<
    OnboardingChecklistItemId,
    { titleKey: string; subKey: string; ctaKey: string }
  > = {
    firstLog: {
      titleKey: "onbClFirstLogTitle",
      subKey: "onbClFirstLogSub",
      ctaKey: "onbClFirstLogCta",
    },
    invite: {
      titleKey: "onbClInviteTitle",
      subKey: "onbClInviteSub",
      ctaKey: "onbClInviteCta",
    },
    growth: {
      titleKey: "onbClGrowthTitle",
      subKey: "onbClGrowthSub",
      ctaKey: "onbClGrowthCta",
    },
    curhat: {
      titleKey: "onbClCurhatTitle",
      subKey: "onbClCurhatSub",
      ctaKey: "onbClCurhatCta",
    },
    comfort: {
      titleKey: "onbClComfortTitle",
      subKey: "onbClComfortSub",
      ctaKey: "onbClComfortCta",
    },
  };

  const toggleNightMode = () => {
    const nextDark = !isDarkPreview;
    setIsDarkPreview(nextDark);
    window.dispatchEvent(
      new CustomEvent("familycradle:set-theme", {
        detail: { theme: nextDark ? "dark" : "light" },
      }),
    );
  };

  const toggleDimMode = () => {
    setDimActive((prev) => !prev);
    window.dispatchEvent(new Event("familycradle:toggle-dim"));
  };

  const renderToast = () =>
    snoozeToast ? (
      <div className="onb-toast" role="status" aria-live="polite">
        <span>{snoozeToast}</span>
      </div>
    ) : null;

  if (visibility === "hidden" || visibility === "snoozed") {
    return renderToast();
  }

  if (visibility === "completed") {
    return (
      <>
        <section className="onb-celebrate-card" aria-label={t("onbAllSetTitle")}>
          <span className="onb-celebrate-icon" aria-hidden="true">
            🎉
          </span>
          <div className="onb-celebrate-body">
            <strong>{t("onbAllSetTitle")}</strong>
            <p>{t("onbAllSetSub")}</p>
          </div>
          <button
            type="button"
            className="onb-icon-btn"
            aria-label={t("dismiss")}
            onClick={markChecklistCompleted}
          >
            ✕
          </button>
        </section>
        {renderToast()}
      </>
    );
  }

  const isResurfaced = visibility === "resurfaced";
  const displayKeys = isResurfaced ? remainingKeys : activeKeys;

  return (
    <>
      <section
        className={`onb-checklist-card ${isResurfaced ? "is-resurfaced" : ""}`}
        aria-label={t("onbClEyebrow")}
      >
        <div className="onb-cl-header">
          <div>
            <div className="onb-cl-eyebrow">
              {isResurfaced
                ? `🌿 ${t("onbClResurfacedEyebrow")}`
                : `✨ ${t("onbClEyebrow")}`}
            </div>
            <h3 className="onb-cl-title">
              {isResurfaced ? t("onbClResurfacedTitle") : t("onbClTitle")}
            </h3>
          </div>
          <div className="onb-cl-actions">
            <button
              type="button"
              className="onb-icon-btn"
              aria-expanded={expanded}
              aria-label={expanded ? t("onbCollapse") : t("onbExpand")}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "▾" : "▸"}
            </button>
            <button
              type="button"
              className="onb-icon-btn"
              aria-label={t("onbHide7Days")}
              onClick={handleDismissClick}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="onb-progress-track" aria-hidden="true">
          <div className="onb-progress-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="onb-progress-meta">
          <span>
            {t("onbClProgressCount", {
              done: doneCount,
              total: activeKeys.length,
            })}
          </span>
          <span>
            {isResurfaced
              ? t("onbClRemainingOnly")
              : t("onbClAutoChecks")}
          </span>
        </div>

        {showSecondDismiss ? (
          <div className="onb-second-dismiss" role="region">
            <strong>{t("onbSecondDismissTitle")}</strong>
            <p>{t("onbSecondDismissSub")}</p>
            <div className="onb-second-dismiss-btns">
              <button
                type="button"
                className="portal-secondary"
                onClick={handleSnooze7Days}
              >
                {t("onbRemind7Days")}
              </button>
              <button
                type="button"
                className="portal-primary"
                onClick={handlePermanentDismiss}
              >
                {t("onbDontShowAgain")}
              </button>
            </div>
          </div>
        ) : (
          expanded && (
            <>
              <ul className="onb-cl-list">
                {displayKeys.map((key) => {
                  const meta = itemMeta[key];
                  const isDone = completionMap[key];
                  const isAutoDetected =
                    (key === "firstLog" && signals.hasLog) ||
                    (key === "invite" &&
                      (familyDetails.members.length >= 2 ||
                        invites.length > 0)) ||
                    (key === "growth" && signals.hasGrowthOrVaccine) ||
                    (key === "curhat" && signals.hasCurhat);
                  return (
                    <li
                      key={key}
                      className={`onb-cl-item ${isDone ? "is-done" : ""}`}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isDone}
                        aria-label={t(meta.titleKey)}
                        className="onb-cl-check"
                        disabled={isAutoDetected}
                        title={
                          isAutoDetected
                            ? t("onbClAutoChecks")
                            : isDone
                              ? t("onbDoneLabel")
                              : t(meta.titleKey)
                        }
                        onClick={() => toggleChecklistManualDone(key)}
                      >
                        {isDone ? "✓" : ""}
                      </button>
                      <div className="onb-cl-text">
                        <strong>{t(meta.titleKey)}</strong>
                        <span>{t(meta.subKey)}</span>
                      </div>
                      {!isDone ? (
                        <button
                          type="button"
                          className="onb-cl-cta"
                          onClick={() => handleItemAction(key)}
                        >
                          {t(meta.ctaKey)}
                        </button>
                      ) : (
                        <span className="onb-cl-done-label">
                          {t("onbDoneLabel")}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>

              <div className="onb-snooze-footer">
                <span>
                  {isResurfaced ? t("onbClRemainingOnly") : t("onbNotNow")}
                </span>
                <div className="onb-snooze-links">
                  <button
                    type="button"
                    className="onb-text-link"
                    onClick={handleSnooze7Days}
                  >
                    {t("onbHide7Days")}
                  </button>
                  {isResurfaced && (
                    <button
                      type="button"
                      className="onb-text-link"
                      onClick={handlePermanentDismiss}
                    >
                      {t("onbDontShowAgain")}
                    </button>
                  )}
                </div>
              </div>
            </>
          )
        )}
      </section>

      {comfortOpen && (
        <div
          className="onb-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t("onbComfortTitle")}
          onClick={(e) => {
            if (e.target === e.currentTarget) setComfortOpen(false);
          }}
        >
          <div className="onb-modal-sheet">
            <div className="onb-cl-header" style={{ marginBottom: 10 }}>
              <h3 className="onb-cl-title">🌙 {t("onbComfortTitle")}</h3>
              <button
                type="button"
                className="onb-icon-btn"
                aria-label={t("dismiss")}
                onClick={() => setComfortOpen(false)}
              >
                ✕
              </button>
            </div>
            <p className="onb-comfort-sub">{t("onbComfortSub")}</p>

            <div className="onb-comfort-rows">
              <button
                type="button"
                className="onb-comfort-row"
                onClick={toggleNightMode}
              >
                <span>🌙 {t("onbComfortNight")}</span>
                <strong>{isDarkPreview ? t("onbOn") : t("onbOff")}</strong>
              </button>
              <button
                type="button"
                className="onb-comfort-row"
                onClick={toggleDimMode}
              >
                <span>🔅 {t("onbComfortDim")}</span>
                <strong>{dimActive ? t("onbOn") : t("onbOff")}</strong>
              </button>
              <div className="onb-comfort-note">
                <strong>📲 {t("onbComfortPwaTitle")}</strong>
                <p>{t("onbComfortPwaSub")}</p>
              </div>
            </div>

            <button
              type="button"
              className="portal-primary"
              style={{ width: "100%", marginTop: 12 }}
              onClick={() => {
                markChecklistManualDone("comfort");
                setComfortOpen(false);
              }}
            >
              {t("onbComfortDone")}
            </button>
          </div>
        </div>
      )}

      {renderToast()}
    </>
  );
}
