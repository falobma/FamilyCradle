import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { getCachedHealth, healthApi as api } from "../../lib/healthApi";
import {
  prefetchAiInsights,
  prefetchGrowthTrends,
  scheduleIdle,
} from "../../lib/prefetch";
import { FoodsAllergensTab } from "./FoodsAllergensTab";
import { GrowthMeasurements } from "./GrowthMeasurements";
import { MilestonesTab } from "./MilestonesTab";
import { VaccineTimeline } from "./VaccineTimeline";
import type { TimelineVaccineItem } from "./VaccineTimeline";

const AiInsights = lazy(() =>
  import("../insights/AiInsights").then((module) => ({
    default: module.AiInsights,
  })),
);

type Child = {
  id: string;
  name: string;
  sex: "male" | "female";
  dateOfBirth: string;
  birthWeightG: number;
  birthLengthMm: number | null;
  birthHeadCircMm: number | null;
  feedingMode: "breastmilk" | "formula" | "mixed";
  milkTargetMode: "auto" | "manual";
  milkTargetManualMl: number | null;
  version: number;
};
type GrowthItem = {
  id: string;
  measuredAt: string;
  weightG: number | null;
  lengthMm: number | null;
  headCircMm: number | null;
  note: string | null;
  version: number;
  createdByName: string;
  updatedByName: string;
  previousWeightDeltaG: number | null;
  daysSincePrevious: number | null;
  averageWeightDeltaGPerDay: number | null;
};
type VaccineItem = TimelineVaccineItem;
type Summary = {
  today: string;
  ageDays: number;
  correctedAgeMonths: number;
  correctedAgeRemainderDays: number;
  isPremature: boolean;
  milkTarget: {
    targetMl: number | null;
    mode: "auto" | "manual" | "frequency";
    feedingMode: "breastmilk" | "formula" | "mixed";
    ageMonths: number;
    weightG: number;
    weightMeasuredAt: string | null;
    weightIsStale: boolean;
    rangeMinMl: number | null;
    rangeMaxMl: number | null;
    feedsPerDay: number;
    suggestedPerFeedMl: number | null;
    consumedMlToday: number;
    feedingCountToday: number;
    progressPercent: number | null;
    disclaimer: string;
  };
  wakeWindow: {
    windowMinMinutes: number;
    windowMaxMinutes: number;
    suggestedStart: string | null;
    suggestedEnd: string | null;
    typicalNapsPerDay: string;
    typicalSleepHours: string;
  };
};
type HealthData = {
  summary: Summary;
  growth: {
    birthPoint: {
      measuredAt: string;
      weightG: number;
      lengthMm: number | null;
      headCircMm: number | null;
    };
    items: GrowthItem[];
  };
  vaccines: {
    items: VaccineItem[];
    options: Record<string, string>;
    counts: { done: number; total: number; late: number; optional: number };
    disclaimer: string;
  };
};

type Props = {
  children: Child[];
  role: "mom" | "dad" | "caregiver";
  onChildUpdated: () => Promise<void>;
  defaultChildId?: string | null;
  consentEnabled?: boolean;
  onOpenSettings?: () => void;
  initialTab?: HealthTab;
  openReportByDefault?: boolean;
};

const healthTabs = [
  "overview",
  "growth",
  "vaccines",
  "milestones",
  "foods",
  "insights",
] as const;
type HealthTab = (typeof healthTabs)[number];

function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

async function fetchHealthData(childId: string): Promise<HealthData> {
  const [summary, growth, vaccines] = await Promise.all([
    api<Summary>(`/api/children/${childId}/health-summary`),
    api<HealthData["growth"]>(`/api/children/${childId}/growth`),
    api<HealthData["vaccines"]>(`/api/children/${childId}/vaccines`),
  ]);
  return { summary, growth, vaccines };
}

function readCachedHealthData(childId: string): HealthData | null {
  if (!childId) return null;
  const summary = getCachedHealth<Summary>(
    `/api/children/${childId}/health-summary`,
  );
  const growth = getCachedHealth<HealthData["growth"]>(
    `/api/children/${childId}/growth`,
  );
  const vaccines = getCachedHealth<HealthData["vaccines"]>(
    `/api/children/${childId}/vaccines`,
  );
  if (!summary || !growth || !vaccines) return null;
  return { summary, growth, vaccines };
}

export function HealthRecords({
  children,
  role,
  onChildUpdated,
  defaultChildId,
  consentEnabled = false,
  onOpenSettings,
  initialTab,
}: Props) {
  const { t, i18n } = useTranslation();
  const [selectedChildId, setSelectedChildId] = useState(() => {
    if (defaultChildId && children.some((item) => item.id === defaultChildId)) {
      return defaultChildId;
    }
    return children[0]?.id ?? "";
  });
  const [prevDefaultChildId, setPrevDefaultChildId] = useState(defaultChildId);
  if (defaultChildId !== prevDefaultChildId) {
    setPrevDefaultChildId(defaultChildId);
    if (defaultChildId && children.some((item) => item.id === defaultChildId)) {
      setSelectedChildId(defaultChildId);
    }
  }
  const [activeTab, setActiveTab] = useState<HealthTab>(
    initialTab ?? "overview",
  );
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  if (initialTab !== undefined && prevInitialTab !== initialTab) {
    setPrevInitialTab(initialTab);
    setActiveTab(initialTab);
  }
  const [data, setData] = useState<HealthData | null>(() =>
    readCachedHealthData(selectedChildId),
  );
  const [loading, setLoading] = useState(
    () => children.length > 0 && !readCachedHealthData(selectedChildId),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [customVaccineOpen, setCustomVaccineOpen] = useState(false);
  const [targetValue, setTargetValue] = useState("");

  const selectedChild = children.find((item) => item.id === selectedChildId);
  const canEditChild = role === "mom" || role === "dad";
  const language = i18n.resolvedLanguage?.startsWith("id") ? "id" : "en";
  const dateLocale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const milkTarget = data?.summary.milkTarget;
  const milkProgressPercent = milkTarget?.progressPercent ?? 0;
  const milkProgressStatus =
    milkProgressPercent < 50
      ? "neutral"
      : milkProgressPercent < 100
        ? "amber"
        : "complete";
  const milkCelebrationStorageKey = data
    ? `familycradle:milk-target:${selectedChildId}:${data.summary.today}`
    : null;
  const showMilkTargetCelebration = (() => {
    if (
      !milkTarget ||
      milkTarget.targetMl === null ||
      milkProgressPercent < 100 ||
      !milkCelebrationStorageKey
    ) {
      return false;
    }
    try {
      return localStorage.getItem(milkCelebrationStorageKey) !== "shown";
    } catch {
      return false;
    }
  })();

  useEffect(() => {
    if (!showMilkTargetCelebration || !milkCelebrationStorageKey) return;
    try {
      localStorage.setItem(milkCelebrationStorageKey, "shown");
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  }, [milkCelebrationStorageKey, showMilkTargetCelebration]);

  async function loadHealth(childId: string) {
    if (!childId) return;
    setLoading(true);
    setError("");
    try {
      const nextData = await fetchHealthData(childId);
      setData(nextData);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setLoading(false);
    }
  }

  const selectedChildExists = children.some(
    (item) => item.id === selectedChildId,
  );
  if (!selectedChildExists) {
    const nextChildId = children[0]?.id ?? "";
    if (selectedChildId !== nextChildId) {
      const cached = readCachedHealthData(nextChildId);
      setSelectedChildId(nextChildId);
      setData(cached);
      setLoading(Boolean(nextChildId) && !cached);
    }
  }

  useEffect(() => scheduleIdle(() => prefetchGrowthTrends(), 800), []);

  useEffect(() => {
    let cancelled = false;
    async function loadSelectedChild() {
      if (!selectedChildId) return;
      try {
        const nextData = await fetchHealthData(selectedChildId);
        if (cancelled) return;
        setData(nextData);
        setError("");
      } catch (requestError) {
        if (!cancelled) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : tRef.current("requestError"),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadSelectedChild();
    return () => {
      cancelled = true;
    };
  }, [selectedChildId]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function updateVaccine(
    vaccine: VaccineItem,
    action: string,
    extra: Record<string, unknown> = {},
  ) {
    if (!selectedChildId) return;
    await perform(async () => {
      await api(
        `/api/children/${selectedChildId}/vaccines/${vaccine.id}`,
        "PATCH",
        { action, version: vaccine.version, ...extra },
      );
      await loadHealth(selectedChildId);
    });
  }

  async function switchVaccineOption(group: string, value: string) {
    if (!selectedChildId) return;
    await perform(async () => {
      await api(`/api/children/${selectedChildId}/vaccine-options`, "PUT", {
        group,
        value,
      });
      await loadHealth(selectedChildId);
    });
  }

  async function saveCustomVaccine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedChildId) return;
    const form = new FormData(event.currentTarget);
    await perform(async () => {
      await api(`/api/children/${selectedChildId}/vaccines`, "POST", {
        name: form.get("name"),
        doseLabel: form.get("doseLabel"),
        dueDate: form.get("dueDate"),
        windowEndDate: form.get("windowEndDate"),
        note: form.get("note") || null,
      });
      setCustomVaccineOpen(false);
      setNotice(t("customVaccineSaved"));
      await loadHealth(selectedChildId);
    });
  }

  async function saveMilkTarget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedChild) return;
    const form = new FormData(event.currentTarget);
    const mode = String(form.get("milkTargetMode"));
    const target = mode === "manual" ? Number(form.get("targetMl")) : null;
    await perform(async () => {
      await api(`/api/children/${selectedChild.id}`, "PATCH", {
        version: selectedChild.version,
        milkTargetMode: mode,
        milkTargetManualMl: target,
      });
      await onChildUpdated();
      await loadHealth(selectedChild.id);
      setNotice(t("targetSaved"));
    });
  }

  function displayDateTime(value: string | null) {
    if (!value) return t("notAvailable");
    return new Intl.DateTimeFormat(dateLocale, {
      dateStyle: "medium",
      timeStyle: "short",
      hour12: false,
    }).format(new Date(value));
  }

  if (children.length === 0) return null;

  return (
    <section className="health-records" aria-labelledby="health-title">
      <div className="health-heading">
        <div>
          <p className="eyebrow">{t("healthEyebrow")}</p>
          <h2 id="health-title">{t("healthTitle")}</h2>
        </div>
        <label>
          {t("healthChild")}
          <select
            value={selectedChildId}
            onChange={(event) => {
              const nextId = event.currentTarget.value;
              const cached = readCachedHealthData(nextId);
              setData(cached);
              setLoading(!cached);
              setError("");
              setSelectedChildId(nextId);
            }}
          >
            {children.map((child) => (
              <option key={child.id} value={child.id}>
                {child.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="health-tabs" role="tablist" aria-label={t("healthTitle")}>
        {healthTabs.map((tab) => {
          const prefetchTab =
            tab === "growth"
              ? prefetchGrowthTrends
              : tab === "insights"
                ? prefetchAiInsights
                : undefined;
          return (
            <button
              key={tab}
              aria-selected={activeTab === tab}
              className="portal-secondary"
              onClick={() => setActiveTab(tab)}
              onPointerEnter={prefetchTab}
              onTouchStart={prefetchTab}
              onFocus={prefetchTab}
              role="tab"
              type="button"
            >
              {t(`healthTab_${tab}`)}
            </button>
          );
        })}
      </div>
      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p
          className="portal-message portal-notice journal-success-message"
          role="status"
        >
          <span className="journal-success-mark" aria-hidden="true">
            ✓
          </span>
          {notice}
        </p>
      )}
      {activeTab === "insights" ? (
        <Suspense fallback={<p className="portal-loading">{t("loading")}</p>}>
          <AiInsights
            key={selectedChildId}
            children={children}
            defaultChildId={selectedChildId}
            consentEnabled={consentEnabled}
            onOpenSettings={onOpenSettings ?? (() => undefined)}
            hideChildSelector
          />
        </Suspense>
      ) : (
        <>
          {loading && !data && (
            <div className="health-skeleton" role="status" aria-busy="true">
              <span className="sr-only">{t("loading")}</span>
              <div className="health-skeleton-grid">
                <div className="health-skeleton-card">
                  <div className="health-skeleton-line is-short" />
                  <div className="health-skeleton-line is-wide" />
                  <div className="health-skeleton-line is-medium" />
                </div>
                <div className="health-skeleton-card">
                  <div className="health-skeleton-line is-short" />
                  <div className="health-skeleton-line is-wide" />
                  <div className="health-skeleton-line is-medium" />
                </div>
              </div>
            </div>
          )}
          {data && (
            <>
              {data.summary.isPremature &&
                data.summary.correctedAgeMonths < 24 && (
                  <p className="health-corrected-age">
                    {t("correctedAgeBadge", {
                      months: data.summary.correctedAgeMonths,
                      days: data.summary.correctedAgeRemainderDays,
                    })}
                  </p>
                )}
              <p className="health-review-warning">
                {t("medicalReviewNeeded")}
              </p>
              {activeTab === "overview" && (
                <>
                  <div className="health-grid">
                    <article className="health-card">
                      <h3>{t("milkTargetTitle")}</h3>
                      {data.summary.milkTarget.targetMl === null ? (
                        <>
                          <p>
                            {t("feedingFrequency", {
                              count: data.summary.milkTarget.feedingCountToday,
                            })}
                          </p>
                          {data.summary.milkTarget.feedingMode ===
                            "breastmilk" &&
                            data.summary.milkTarget.ageMonths < 1 && (
                              <small>{t("feedingFrequencyReference")}</small>
                            )}
                        </>
                      ) : (
                        <>
                          <strong>
                            {t("mlPerDay", {
                              amount: data.summary.milkTarget.targetMl,
                            })}
                          </strong>
                          <p>
                            {t("milkProgress", {
                              consumed: data.summary.milkTarget.consumedMlToday,
                              target: data.summary.milkTarget.targetMl,
                              percent:
                                data.summary.milkTarget.progressPercent ?? 0,
                            })}
                          </p>
                          <div
                            aria-label={t("milkTargetTitle")}
                            aria-valuemax={100}
                            aria-valuemin={0}
                            aria-valuenow={Math.min(
                              100,
                              Math.max(0, milkProgressPercent),
                            )}
                            className={`health-progress ${milkProgressStatus}`}
                            role="meter"
                          >
                            <span
                              style={{
                                width: `${Math.min(100, Math.max(0, milkProgressPercent))}%`,
                              }}
                            />
                          </div>
                          {showMilkTargetCelebration && (
                            <p className="health-goal-reached" role="status">
                              {t("milkTargetReached")}
                            </p>
                          )}
                          {data.summary.milkTarget.rangeMinMl !== null && (
                            <p>
                              {t("milkRange", {
                                min: data.summary.milkTarget.rangeMinMl,
                                max: data.summary.milkTarget.rangeMaxMl,
                              })}
                            </p>
                          )}
                          {data.summary.milkTarget.suggestedPerFeedMl !==
                            null && (
                            <p>
                              {t("suggestedPerFeed", {
                                amount:
                                  data.summary.milkTarget.suggestedPerFeedMl,
                              })}
                            </p>
                          )}
                        </>
                      )}
                      {data.summary.milkTarget.feedingMode === "mixed" && (
                        <small>{t("mixedMilkTargetHint")}</small>
                      )}
                      {data.summary.milkTarget.weightIsStale && (
                        <p className="health-warning">{t("staleWeight")}</p>
                      )}
                      <small>{data.summary.milkTarget.disclaimer}</small>
                      {canEditChild && selectedChild && (
                        <form
                          className="health-inline-form"
                          onSubmit={saveMilkTarget}
                        >
                          <label>
                            {t("targetMode")}
                            <select
                              defaultValue={selectedChild.milkTargetMode}
                              name="milkTargetMode"
                              onChange={(event) =>
                                setTargetValue(event.currentTarget.value)
                              }
                            >
                              <option value="auto">{t("automatic")}</option>
                              <option value="manual">{t("manual")}</option>
                            </select>
                          </label>
                          {(targetValue || selectedChild.milkTargetMode) ===
                            "manual" && (
                            <label>
                              {t("manualTargetMl")}
                              <input
                                defaultValue={
                                  selectedChild.milkTargetManualMl ?? ""
                                }
                                max={1500}
                                min={100}
                                name="targetMl"
                                required
                                type="number"
                              />
                            </label>
                          )}
                          <button className="portal-secondary" disabled={busy}>
                            {t("save")}
                          </button>
                        </form>
                      )}
                    </article>
                    <article className="health-card">
                      <h3>{t("wakeWindowTitle")}</h3>
                      <p>
                        {t("wakeWindowRange", {
                          min: data.summary.wakeWindow.windowMinMinutes,
                          max: data.summary.wakeWindow.windowMaxMinutes,
                        })}
                      </p>
                      {data.summary.wakeWindow.suggestedStart && (
                        <p>
                          {t("nextSleepSuggestion", {
                            start: displayDateTime(
                              data.summary.wakeWindow.suggestedStart,
                            ),
                            end: displayDateTime(
                              data.summary.wakeWindow.suggestedEnd,
                            ),
                          })}
                        </p>
                      )}
                      <small>
                        {t("typicalSleep", {
                          naps: data.summary.wakeWindow.typicalNapsPerDay,
                          hours: data.summary.wakeWindow.typicalSleepHours,
                        })}
                      </small>
                    </article>
                    <article className="health-card">
                      <h3>{t("growthTitle")}</h3>
                      <p>
                        {t("birthPoint")}: {data.growth.birthPoint.weightG} g
                        {data.growth.birthPoint.lengthMm !== null &&
                          ` · ${data.growth.birthPoint.lengthMm / 10} cm`}
                      </p>
                      <p>
                        {t("growthCount", { count: data.growth.items.length })}
                      </p>
                    </article>
                    <article className="health-card">
                      <h3>{t("vaccineTitle")}</h3>
                      <p>
                        {t("vaccineCounts", {
                          done: data.vaccines.counts.done,
                          total: data.vaccines.counts.total,
                          late: data.vaccines.counts.late,
                        })}
                      </p>
                      <small>{data.vaccines.disclaimer}</small>
                    </article>
                  </div>
                </>
              )}
              {activeTab === "growth" && selectedChild && (
                <GrowthMeasurements
                  child={selectedChild}
                  showTrends
                  onSaved={() => loadHealth(selectedChild.id)}
                />
              )}
              {activeTab === "vaccines" && selectedChild && (
                <VaccineTimeline
                  childName={selectedChild.name}
                  childDob={selectedChild.dateOfBirth}
                  items={data.vaccines.items}
                  options={data.vaccines.options}
                  counts={data.vaccines.counts}
                  language={language}
                  dateLocale={dateLocale}
                  todayDate={localDate()}
                  busy={busy}
                  customVaccineOpen={customVaccineOpen}
                  onToggleCustomVaccine={() =>
                    setCustomVaccineOpen((prev) => !prev)
                  }
                  onSaveCustomVaccine={saveCustomVaccine}
                  onSwitchOption={switchVaccineOption}
                  onUpdateVaccine={updateVaccine}
                  onDeleteCustomVaccine={async (vaccine) => {
                    await perform(async () => {
                      await api(
                        `/api/children/${selectedChildId}/vaccines/${vaccine.id}`,
                        "DELETE",
                        { version: vaccine.version },
                      );
                      await loadHealth(selectedChildId);
                    });
                  }}
                />
              )}
              {activeTab === "milestones" && selectedChild && (
                <MilestonesTab
                  key={selectedChild.id}
                  childId={selectedChild.id}
                  childDob={selectedChild.dateOfBirth}
                />
              )}
              {activeTab === "foods" && selectedChild && (
                <FoodsAllergensTab
                  key={selectedChild.id}
                  childId={selectedChild.id}
                />
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
