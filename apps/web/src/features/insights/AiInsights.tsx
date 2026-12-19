import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isFeedingEnabled, isModuleEnabled } from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { OptionSelector } from "../../components/OptionSelector";
import "./AiInsights.css";

type Child = {
  id: string;
  name: string;
};
type InsightKind =
  "pattern" | "milk_suggestion" | "sleep_suggestion" | "mpasi_suggestion";
type InsightContent = {
  headline: string;
  highlights: Array<{
    title: string;
    detail: string;
    metricRef?: string;
  }>;
  suggestions: Array<{ title: string; detail: string }>;
  askYourDoctor: string[];
  missingData?: string[];
};
type WeeklyQuota = {
  used: number;
  limit: number;
  remaining: number;
  bonusCredits?: number;
  aiPaused?: boolean;
  pauseReason?: "paused" | "expired" | "free_tier_disabled" | null;
  aiExpiresAt?: string | null;
  resetsAt: string;
};
type SavedInsight = {
  id?: string;
  kind: InsightKind;
  model?: string;
  content: InsightContent;
  createdAt: string;
  feedback: "helpful" | "not_helpful" | "unsafe" | null;
  tokenUsage?: {
    prompt: number;
    completion: number;
    thinking?: number;
    total: number;
  } | null;
};
type Dashboard = {
  childId: string;
  consentEnabled: boolean;
  weeklyQuota?: WeeklyQuota;
  populationComparison?: {
    source: string;
    status: string;
    sex: "male" | "female";
    ageYears: number;
    nearestReferenceAgeYears: number;
    weight: {
      observedKg: number;
      p3Kg: number;
      p50Kg: number;
      p97Kg: number;
      status: "below_p3" | "within_p3_p97" | "above_p97";
    } | null;
    height: {
      observedCm: number;
      p3Cm: number;
      p50Cm: number;
      p97Cm: number;
      status: "below_p3" | "within_p3_p97" | "above_p97";
    } | null;
  };
  week: {
    start: string;
    end: string;
    daysWithLogs: number;
    feeding: {
      bottleSessions: number;
      bottleMl: number;
      breastfeedingSessions: number;
      pumpingSessions: number;
      pumpingMl: number;
    };
    sleep: {
      sessions: number;
      totalMinutes: number;
      naps: number;
      nights: number;
    };
    mpasiMeals: number;
    growth: {
      measurementCount: number;
      weightChangeG: number | null;
      lengthChangeMm: number | null;
    };
  };
  insights: SavedInsight[];
};

const insightKinds: InsightKind[] = [
  "pattern",
  "milk_suggestion",
  "sleep_suggestion",
  "mpasi_suggestion",
];

async function request<T>(
  path: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    ...(body
      ? {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload &&
      typeof payload.error === "object" &&
      payload.error !== null &&
      "message" in payload.error &&
      typeof payload.error.message === "string"
        ? payload.error.message
        : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}

function InsightCard({
  insight,
  onFeedback,
}: {
  insight: SavedInsight;
  onFeedback: (
    id: string,
    feedback: "helpful" | "not_helpful" | "unsafe",
  ) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const numberFormat = new Intl.NumberFormat(locale);
  const insightId = insight.id;
  return (
    <article className="ai-insight-card">
      <div className="ai-insight-meta">
        <span>{t(`aiKind_${insight.kind}`)}</span>
        <time dateTime={insight.createdAt}>
          {date.format(new Date(insight.createdAt))}
        </time>
      </div>
      <h3>{insight.content.headline}</h3>
      {insight.content.highlights.length > 0 && (
        <ul className="ai-insight-list">
          {insight.content.highlights.map((item, index) => (
            <li key={`${item.title}-${index}`}>
              <strong>{item.title}</strong>
              <span>{item.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {insight.content.suggestions.length > 0 && (
        <div className="ai-insight-suggestions">
          <h4>{t("aiSuggestions")}</h4>
          {insight.content.suggestions.map((item, index) => (
            <p key={`${item.title}-${index}`}>
              <strong>{item.title}</strong>
              <span>{item.detail}</span>
            </p>
          ))}
        </div>
      )}
      {insight.content.askYourDoctor.length > 0 && (
        <div className="ai-doctor-note">
          <h4>{t("aiDoctorDiscussion")}</h4>
          <ul>
            {insight.content.askYourDoctor.map((item, index) => (
              <li key={`${item}-${index}`}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {insight.content.missingData &&
        insight.content.missingData.length > 0 && (
          <div className="ai-doctor-note">
            <h4>{t("aiMissingData")}</h4>
            <ul>
              {insight.content.missingData.map((item, index) => (
                <li key={`${item}-${index}`}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      <div className="ai-feedback" aria-label={t("aiFeedback")}>
        {insightId &&
          (
            [
              ["helpful", "👍"],
              ["not_helpful", "👎"],
              ["unsafe", "⚠️"],
            ] as const
          ).map(([feedback, icon]) => (
            <button
              key={feedback}
              type="button"
              className="ai-feedback-button"
              aria-pressed={insight.feedback === feedback}
              onClick={() => void onFeedback(insightId, feedback)}
            >
              <span aria-hidden="true">{icon}</span>
              {t(`aiFeedback_${feedback}`)}
            </button>
          ))}
      </div>
      {(insight.model || insight.tokenUsage) && (
        <footer className="ai-insight-footer">
          {insight.model && (
            <span className="ai-model-tag">
              {t("aiModelLabel", { model: insight.model })}
            </span>
          )}
          {insight.tokenUsage && (
            <span className="ai-token-usage">
              {t("aiTokenUsage", {
                input: numberFormat.format(insight.tokenUsage.prompt),
                output: numberFormat.format(insight.tokenUsage.completion),
                thinking: numberFormat.format(insight.tokenUsage.thinking ?? 0),
              })}
            </span>
          )}
        </footer>
      )}
    </article>
  );
}

export function AiInsights({
  children,
  defaultChildId,
  consentEnabled,
  enabledModules,
  onOpenSettings,
  hideChildSelector = false,
}: {
  children: Child[];
  defaultChildId: string | null;
  consentEnabled: boolean;
  enabledModules?: TrackableModule[] | undefined;
  onOpenSettings: () => void;
  hideChildSelector?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const defaultChild =
    children.find((child) => child.id === defaultChildId) ?? children[0];
  const [selectedChildId, setSelectedChildId] = useState(
    defaultChild?.id ?? "",
  );
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [pendingKind, setPendingKind] = useState<InsightKind | null>(null);
  const [latestResult, setLatestResult] = useState<{
    childId: string;
    insight: SavedInsight;
  } | null>(null);
  const [error, setError] = useState<{
    childId: string;
    message: string;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const childId = children.some((child) => child.id === selectedChildId)
    ? selectedChildId
    : (defaultChild?.id ?? "");

  useEffect(() => {
    if (!childId) return;
    let active = true;
    void request<Dashboard>(`/api/children/${childId}/insights`)
      .then((result) => {
        if (active) {
          setDashboard({ ...result, childId });
          setError((current) =>
            current?.childId === childId ? null : current,
          );
        }
      })
      .catch((requestError: unknown) => {
        if (active)
          setError({
            childId,
            message:
              requestError instanceof Error
                ? requestError.message
                : tRef.current("requestError"),
          });
      });
    return () => {
      active = false;
    };
  }, [childId]);

  async function generate(kind: InsightKind) {
    if (!childId) return;
    setPendingKind(kind);
    setError(null);
    setNotice("");
    try {
      const selectedLanguage =
        i18n.resolvedLanguage === "id" || i18n.resolvedLanguage === "mixed"
          ? i18n.resolvedLanguage
          : "en";
      const result = await request<{
        id?: string;
        kind: InsightKind;
        model?: string;
        content: InsightContent;
        createdAt: string;
        feedback?: SavedInsight["feedback"];
        cached?: boolean;
        fallback?: boolean;
        rejectionReason?: string;
        rejectionDetail?: string;
        tokenUsage?: SavedInsight["tokenUsage"];
        weeklyQuota?: WeeklyQuota;
      }>(`/api/children/${childId}/insights`, "POST", {
        kind,
        language: selectedLanguage,
      });
      if (result.fallback)
        setNotice(
          result.rejectionReason === "unsupported_number" &&
            result.rejectionDetail
            ? t("aiRejectUnsupportedNumber", {
                number: result.rejectionDetail,
              })
            : t(`aiReject_${result.rejectionReason ?? "unknown"}`, {
                defaultValue: t("aiSafetyFallback"),
              }),
        );
      const generated: SavedInsight = {
        ...result,
        feedback: result.feedback ?? null,
        tokenUsage: result.tokenUsage ?? null,
      };
      setLatestResult({ childId, insight: generated });
      setDashboard((current) =>
        current?.childId === childId
          ? {
              ...current,
              ...(result.weeklyQuota
                ? { weeklyQuota: result.weeklyQuota }
                : {}),
              ...(result.id
                ? {
                    insights: [
                      generated,
                      ...current.insights.filter(
                        (insight) => insight.id !== result.id,
                      ),
                    ].slice(0, 10),
                  }
                : {}),
            }
          : current,
      );
    } catch (requestError) {
      setError({
        childId,
        message:
          requestError instanceof Error
            ? requestError.message
            : t("requestError"),
      });
    } finally {
      setPendingKind(null);
    }
  }

  async function sendFeedback(
    id: string,
    feedback: "helpful" | "not_helpful" | "unsafe",
  ) {
    try {
      await request(`/api/insights/${id}/feedback`, "POST", { feedback });
      setDashboard((current) =>
        current
          ? {
              ...current,
              insights: current.insights.map((insight) =>
                insight.id === id ? { ...insight, feedback } : insight,
              ),
            }
          : current,
      );
      setLatestResult((current) =>
        current && current.insight.id === id
          ? { ...current, insight: { ...current.insight, feedback } }
          : current,
      );
    } catch (requestError) {
      setError({
        childId,
        message:
          requestError instanceof Error
            ? requestError.message
            : t("requestError"),
      });
    }
  }

  const currentDashboard = dashboard?.childId === childId ? dashboard : null;
  const currentLatestResult =
    latestResult?.childId === childId ? latestResult.insight : null;
  const currentError = error?.childId === childId ? error.message : "";
  const loading = Boolean(childId) && !currentDashboard && !currentError;
  const week = currentDashboard?.week;
  const weeklyQuota = currentDashboard?.weeklyQuota;
  const weeklyQuotaReached = Boolean(
    weeklyQuota && weeklyQuota.remaining === 0,
  );
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const quotaResetLabel = weeklyQuota
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
      }).format(new Date(weeklyQuota.resetsAt))
    : "";
  const weekLabel = week
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).formatRange(
        new Date(`${week.start}T00:00:00Z`),
        new Date(`${week.end}T00:00:00Z`),
      )
    : "";
  const daysLabel =
    week?.daysWithLogs === 1
      ? t("aiLoggedDays_one", { count: week.daysWithLogs })
      : t("aiLoggedDays_other", { count: week?.daysWithLogs ?? 0 });

  return (
    <section className="ai-page" aria-labelledby="ai-page-title">
      <header className="ai-page-heading">
        <div>
          <p className="portal-kicker">{t("aiPageKicker")}</p>
          <h1 id="ai-page-title">{t("aiPageTitle")}</h1>
          <p>{t("aiPageIntro")}</p>
        </div>
        {!hideChildSelector && (
          <label className="insights-child">
            {t("healthChild")}
            <OptionSelector
              title={t("healthChild")}
              value={childId}
              onChange={(next) => setSelectedChildId(next)}
              disabled={children.length === 0}
            >
              {children.map((child) => (
                <option key={child.id} value={child.id}>
                  {child.name}
                </option>
              ))}
            </OptionSelector>
          </label>
        )}
      </header>

      {children.length === 0 ? (
        <p className="portal-muted">{t("insightsNoChild")}</p>
      ) : (
        <>
          <section className="ai-section" aria-labelledby="ai-week-heading">
            <div className="ai-section-heading">
              <div>
                <h2 id="ai-week-heading">{t("aiWeeklySummary")}</h2>
                <p>{t("aiWeeklySummaryDescription")}</p>
              </div>
              {week && <span className="ai-date-range">{weekLabel}</span>}
            </div>
            {loading ? (
              <p className="portal-muted">{t("loading")}</p>
            ) : week ? (
              <div className="ai-metric-grid">
                <article className="ai-metric-card">
                  <span>{t("aiLoggedDaysLabel")}</span>
                  <strong>{daysLabel}</strong>
                </article>
                {isModuleEnabled(enabledModules, "bottle") && (
                  <article className="ai-metric-card">
                    <span>{t("aiBottleFeeds")}</span>
                    <strong>
                      {week.feeding.bottleSessions} · {week.feeding.bottleMl} ml
                    </strong>
                  </article>
                )}
                {isModuleEnabled(enabledModules, "breastfeed") && (
                  <article className="ai-metric-card">
                    <span>{t("aiBreastfeeds")}</span>
                    <strong>{week.feeding.breastfeedingSessions}</strong>
                  </article>
                )}
                {isModuleEnabled(enabledModules, "pumping") && (
                  <article className="ai-metric-card">
                    <span>{t("aiPumping")}</span>
                    <strong>
                      {week.feeding.pumpingSessions} · {week.feeding.pumpingMl} ml
                    </strong>
                  </article>
                )}
                {isModuleEnabled(enabledModules, "sleep") && (
                  <article className="ai-metric-card">
                    <span>{t("aiSleepLogged")}</span>
                    <strong>
                      {week.sleep.sessions} ·{" "}
                      {t("aiMinutes", { count: week.sleep.totalMinutes })}
                    </strong>
                  </article>
                )}
                {isModuleEnabled(enabledModules, "mpasi") && (
                  <article className="ai-metric-card">
                    <span>{t("aiMpasiMeals")}</span>
                    <strong>{week.mpasiMeals}</strong>
                  </article>
                )}
                <article className="ai-metric-card">
                  <span>{t("aiGrowthRecords")}</span>
                  <strong>{week.growth.measurementCount}</strong>
                  {week.growth.weightChangeG !== null && (
                    <small>
                      {t("aiWeightChangeObserved", {
                        value: new Intl.NumberFormat(locale, {
                          maximumFractionDigits: 0,
                          signDisplay: "always",
                        }).format(week.growth.weightChangeG),
                      })}
                    </small>
                  )}
                  {week.growth.lengthChangeMm !== null && (
                    <small>
                      {t("aiLengthChangeObserved", {
                        value: new Intl.NumberFormat(locale, {
                          maximumFractionDigits: 1,
                          signDisplay: "always",
                        }).format(week.growth.lengthChangeMm / 10),
                      })}
                    </small>
                  )}
                  {(week.growth.weightChangeG !== null ||
                    week.growth.lengthChangeMm !== null) && (
                    <small>{t("aiGrowthChangeObserved")}</small>
                  )}
                </article>
              </div>
            ) : null}
            {currentDashboard?.populationComparison &&
              (currentDashboard.populationComparison.weight ||
                currentDashboard.populationComparison.height) && (
                <div className="ai-population-note">
                  <strong>{t("aiPopulationComparison")}</strong>
                  {currentDashboard.populationComparison.weight && (
                    <span>
                      {t("aiPopulationWeight", {
                        observed:
                          currentDashboard.populationComparison.weight
                            .observedKg,
                        p50: currentDashboard.populationComparison.weight.p50Kg,
                      })}{" "}
                      {t(
                        `aiPopulationStatus_${currentDashboard.populationComparison.weight.status}`,
                      )}
                    </span>
                  )}
                  {currentDashboard.populationComparison.height && (
                    <span>
                      {t("aiPopulationHeight", {
                        observed:
                          currentDashboard.populationComparison.height
                            .observedCm,
                        p50: currentDashboard.populationComparison.height.p50Cm,
                      })}{" "}
                      {t(
                        `aiPopulationStatus_${currentDashboard.populationComparison.height.status}`,
                      )}
                    </span>
                  )}
                  <small>{t("aiPopulationDisclaimer")}</small>
                </div>
              )}
          </section>

          <section className="ai-section" aria-labelledby="ai-tools-heading">
            <div className="ai-section-heading">
              <div>
                <h2 id="ai-tools-heading">{t("aiToolsTitle")}</h2>
                <p>{t("aiToolsDescription")}</p>
              </div>
              {weeklyQuota && (
                <div className="ai-quota-summary">
                  <span
                    className="ai-quota-badge"
                    data-exhausted={
                      weeklyQuotaReached || weeklyQuota.aiPaused
                        ? "true"
                        : "false"
                    }
                  >
                    {weeklyQuota.aiPaused
                      ? weeklyQuota.pauseReason === "expired"
                        ? t("aiAccessExpiredBadge", "AI access expired")
                        : t("aiPausedBadge", "AI paused")
                      : t("aiWeeklyQuotaBadge", {
                          remaining: weeklyQuota.remaining,
                          limit: weeklyQuota.limit,
                        })}
                  </span>
                  <small className="ai-quota-detail">
                    {weeklyQuota.aiPaused && weeklyQuota.pauseReason === "expired"
                      ? t(
                          "aiAccessExpiredDetail",
                          "Your AI capabilities have expired. Please contact the admin at Falobma36@gmail.com to renew your AI access.",
                        )
                      : (
                          <>
                            {t("aiWeeklyQuotaDetail", {
                              used: weeklyQuota.used,
                              resetDate: quotaResetLabel,
                            })}
                            {weeklyQuota.bonusCredits &&
                            weeklyQuota.bonusCredits > 0
                              ? ` · +${weeklyQuota.bonusCredits} bonus`
                              : ""}
                          </>
                        )}
                  </small>
                </div>
              )}
            </div>
            {!consentEnabled && (
              <div className="ai-consent-prompt">
                <p>{t("aiConsentRequired")}</p>
                <button
                  className="portal-secondary"
                  type="button"
                  onClick={onOpenSettings}
                >
                  {t("aiOpenSettings")}
                </button>
              </div>
            )}
            {weeklyQuota?.aiPaused && (
              <div className="ai-quota-notice" role="status">
                <p>
                  {weeklyQuota.pauseReason === "expired"
                    ? t(
                        "aiAccessExpiredDetail",
                        "Your AI capabilities have expired. Please contact the admin at Falobma36@gmail.com to renew your AI access.",
                      )
                    : t(
                        "aiDisabledByAdminDetail",
                        "Your AI capabilities are currently disabled. Please contact the admin at Falobma36@gmail.com to enable AI access.",
                      )}
                </p>
              </div>
            )}
            {weeklyQuota && !weeklyQuota.aiPaused && weeklyQuotaReached && (
              <div className="ai-quota-notice" role="status">
                <p>
                  {t("aiWeeklyQuotaExhausted", {
                    limit: weeklyQuota.limit,
                    resetDate: quotaResetLabel,
                  })}
                </p>
              </div>
            )}
            <div className="ai-action-grid">
              {insightKinds
                .filter((kind) => {
                  if (kind === "milk_suggestion") {
                    return (
                      isFeedingEnabled(enabledModules) ||
                      isModuleEnabled(enabledModules, "pumping")
                    );
                  }
                  if (kind === "sleep_suggestion") {
                    return isModuleEnabled(enabledModules, "sleep");
                  }
                  if (kind === "mpasi_suggestion") {
                    return isModuleEnabled(enabledModules, "mpasi");
                  }
                  return true;
                })
                .map((kind) => (
                <article className="ai-action-card" key={kind}>
                  <h3>{t(`aiKind_${kind}`)}</h3>
                  <p>{t(`aiDescription_${kind}`)}</p>
                  <button
                    className="portal-primary"
                    type="button"
                    disabled={
                      !consentEnabled ||
                      Boolean(weeklyQuota?.aiPaused) ||
                      loading ||
                      !currentDashboard ||
                      pendingKind !== null ||
                      weeklyQuotaReached ||
                      !childId
                    }
                    onClick={() => void generate(kind)}
                  >
                    {pendingKind === kind ? t("aiGenerating") : t("aiGenerate")}
                  </button>
                </article>
              ))}
            </div>
          </section>

          <p className="ai-disclaimer">{t("aiDisclaimer")}</p>
          {currentError && (
            <p className="portal-error" role="alert">
              {currentError}
            </p>
          )}
          {notice && (
            <p className="portal-notice" role="status">
              {notice}
            </p>
          )}

          {currentDashboard && currentDashboard.insights.length > 0 && (
            <section
              className="ai-section"
              aria-labelledby="ai-history-heading"
            >
              <h2 id="ai-history-heading">{t("aiPreviousInsights")}</h2>
              <div className="ai-insight-list">
                {currentLatestResult && (
                  <InsightCard
                    key={currentLatestResult.id ?? "generated-preview"}
                    insight={currentLatestResult}
                    onFeedback={sendFeedback}
                  />
                )}
                {currentDashboard.insights.map((insight) =>
                  insight.id === currentLatestResult?.id ? null : (
                    <InsightCard
                      key={insight.id}
                      insight={insight}
                      onFeedback={sendFeedback}
                    />
                  ),
                )}
              </div>
            </section>
          )}
          {currentLatestResult && currentDashboard?.insights.length === 0 && (
            <section
              className="ai-section"
              aria-label={t("aiGeneratedInsight")}
            >
              <InsightCard
                insight={currentLatestResult}
                onFeedback={sendFeedback}
              />
            </section>
          )}
        </>
      )}
    </section>
  );
}
