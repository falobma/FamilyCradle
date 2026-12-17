import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { isFeedingEnabled, isModuleEnabled } from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { ActivityIcon } from "../../components/ActivityIcon";
import { LiveTimer } from "../../components/LiveTimer";
import { OptionSelector } from "../../components/OptionSelector";
import { formatElapsed } from "./journalHelpers";
import type { Child, Entry } from "./journalHelpers";
import type { TodayHealthSummary } from "./journalFormatting";

type GlanceCategory =
  "bottle" | "sleep" | "breastfeed" | "diaper" | "pumping" | "medicine";

export function TodayGlanceSummary({
  visible,
  serverNow,
  serverOffsetMs = 0,
  childrenList,
  labels,
  dayEntries,
  currentHealthSummary,
  bottleMl,
  latestBottle,
  latestSleep,
  latestCompletedSleep,
  sleepTotal,
  latestBreastfeed,
  wetCount,
  pupCount,
  latestPup,
  pumpTotal,
  pumpingCount,
  nextMedicine,
  nextMedicineAt,
  handoverEntries,
  formatTime,
  formatDateTime,
  formatTimeAgo,
  breastfeedSummary,
  detailSummary,
  onSelectEntry,
  onLogActivity,
  onLogSleep,
  onStartSleepTimer,
  onStopSleepTimer,
  busy = false,
  medianFeedIntervalMs = null,
  showHandover = false,
  handoverOnly = false,
  handoverFeverLine = null,
  handoverMedicineLines = [],
  enabledModules,
}: {
  visible: boolean;
  serverNow: number;
  serverOffsetMs?: number;
  childrenList: Child[];
  labels: Record<string, string>;
  dayEntries: Entry[];
  currentHealthSummary: TodayHealthSummary | null;
  bottleMl: number;
  latestBottle: Entry | undefined;
  latestSleep: Entry | undefined;
  latestCompletedSleep: Entry | undefined;
  sleepTotal: number;
  latestBreastfeed: Entry | undefined;
  wetCount: number;
  pupCount: number;
  latestPup: Entry | undefined;
  pumpTotal: number;
  pumpingCount: number;
  nextMedicine: Entry | undefined;
  nextMedicineAt: Date | null;
  handoverEntries: Entry[];
  formatTime: (value: string | Date) => string;
  formatDateTime?: (value: string | Date) => string;
  formatTimeAgo: (value: string | Date) => string;
  breastfeedSummary: (entry: Entry) => string;
  detailSummary: (entry: Entry) => string;
  onSelectEntry: (entryId: string) => void;
  onLogActivity?: (category: GlanceCategory) => void;
  onLogSleep?: () => void;
  onStartSleepTimer?: (offsetMinutes?: number) => Promise<void>;
  onStopSleepTimer?: (entry: Entry, offsetMinutes?: number) => Promise<void>;
  busy?: boolean;
  medianFeedIntervalMs?: number | null;
  showHandover?: boolean;
  handoverOnly?: boolean;
  handoverFeverLine?: string | null;
  handoverMedicineLines?: string[];
  enabledModules?: TrackableModule[] | undefined;
}) {
  const { t } = useTranslation();
  const [activeCategory, setActiveCategory] = useState<GlanceCategory | null>(
    null,
  );
  const [renderedCategory, setRenderedCategory] =
    useState<GlanceCategory | null>(null);
  const [handoverCopied, setHandoverCopied] = useState(false);
  const historyDialogRef = useRef<HTMLDialogElement>(null);

  const latestDiaper = dayEntries
    .filter((entry) => entry.type === "diaper")
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];

  function formatHandoverTimestamp(iso: string): string {
    const entryDate = new Date(iso);
    const nowDate = new Date(serverNow);
    const sameLocalDay =
      entryDate.getFullYear() === nowDate.getFullYear() &&
      entryDate.getMonth() === nowDate.getMonth() &&
      entryDate.getDate() === nowDate.getDate();
    if (sameLocalDay || !formatDateTime) return formatTime(iso);
    return formatDateTime(iso);
  }

  const latestFeed = (() => {
    const candidates = [latestBottle, latestBreastfeed].filter(
      (entry): entry is Entry => Boolean(entry),
    );
    if (candidates.length === 0) return null;
    return candidates.sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    )[0]!;
  })();

  const nextFeedEstimateTime =
    latestFeed && medianFeedIntervalMs !== null
      ? new Date(Date.parse(latestFeed.startedAt) + medianFeedIntervalMs)
      : null;

  const STALE_AWAKE_MS = 12 * 60 * 60 * 1000;
  const awakeMs =
    latestCompletedSleep?.endedAt && latestSleep?.status !== "running"
      ? Math.max(0, serverNow - Date.parse(latestCompletedSleep.endedAt))
      : null;
  const isSleepStale = awakeMs !== null && awakeMs > STALE_AWAKE_MS;

  function formatAwakeDuration(ms: number): string {
    const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
    if (totalMinutes < 1) return t("justNow");
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h === 0) return `${m}m`;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  const wakeStatus = (() => {
    if (latestSleep?.status === "running") return "sleeping" as const;
    if (isSleepStale) return "stale" as const;
    const start = currentHealthSummary?.wakeWindow.suggestedStart;
    const end = currentHealthSummary?.wakeWindow.suggestedEnd;
    if (start && end) {
      if (serverNow > Date.parse(end)) return "past" as const;
      if (serverNow >= Date.parse(start)) return "now" as const;
    }
    return "awake" as const;
  })();

  async function shareHandoverSummary() {
    if (
      handoverEntries.length === 0 &&
      !handoverFeverLine &&
      handoverMedicineLines.length === 0
    )
      return;
    const lines = [
      `FamilyCradle — ${t("handoverShareTitle")}`,
      ...(handoverFeverLine ? [`🌡️ ${handoverFeverLine}`] : []),
      ...handoverMedicineLines.map((line) => `💊 ${line}`),
      ...handoverEntries.map((entry) => {
        const childSuffix =
          entry.childId && childrenList.length > 1
            ? ` (${childrenList.find((child) => child.id === entry.childId)?.name ?? ""})`
            : "";
        return `• ${labels[entry.type] ?? entry.type}${childSuffix}: ${detailSummary(entry) || t("recordDetails")} @ ${formatTime(entry.startedAt)}`;
      }),
    ];
    const text = lines.join("\n");
    try {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function"
      ) {
        await navigator.share({
          title: t("handoverShareTitle"),
          text,
        });
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setHandoverCopied(true);
        window.setTimeout(() => setHandoverCopied(false), 3000);
      }
    } catch {
      // Ignore cancelled share sheets or clipboard denials.
    }
  }

  const openCategory = (category: GlanceCategory) => {
    setRenderedCategory(category);
    setActiveCategory(category);
  };

  useEffect(() => {
    const dialog = historyDialogRef.current;
    if (!dialog) return;
    if (activeCategory && !dialog.open) dialog.showModal();
    else if (!activeCategory && dialog.open) dialog.close();
  }, [activeCategory]);

  const displayedCategory = activeCategory ?? renderedCategory;

  const categoryEntries = displayedCategory
    ? [...dayEntries]
        .filter((entry) => entry.type === displayedCategory)
        .sort(
          (a, b) =>
            new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
        )
    : [];

  function getCategoryTitle(category: GlanceCategory): string {
    switch (category) {
      case "bottle":
        return currentHealthSummary ? t("milkTargetTitle") : t("bottleTotal");
      case "sleep":
        return currentHealthSummary ? t("wakeWindowTitle") : t("sleep");
      case "breastfeed":
        return t("recordBreastfeed");
      case "diaper":
        return t("diaperKind");
      case "pumping":
        return t("pumping");
      case "medicine":
        return t("medicineName");
    }
  }

  function handleSelectFromHistory(entryId: string) {
    setActiveCategory(null);
    onSelectEntry(entryId);
  }

  return (
    <>
      {visible && !handoverOnly && (
        <section className="today-bento" aria-label={t("todayAtAGlance")}>
          {(latestFeed || latestSleep || latestCompletedSleep) && (
            <div
              className="today-right-now-strip"
              aria-label={t("statusRightNow")}
            >
              {latestFeed && (
                <button
                  type="button"
                  className="today-right-now-pill"
                  onClick={() =>
                    openCategory(
                      latestFeed.type === "breastfeed"
                        ? "breastfeed"
                        : "bottle",
                    )
                  }
                >
                  <ActivityIcon
                    kind={
                      latestFeed.type === "breastfeed" ? "breastfeed" : "bottle"
                    }
                    size={16}
                  />
                  <span className="today-right-now-text">
                    <span className="today-right-now-primary">
                      {t("lastFedLabel")}:{" "}
                      <strong>{formatTimeAgo(latestFeed.startedAt)}</strong>
                    </span>
                    {nextFeedEstimateTime &&
                      nextFeedEstimateTime.valueOf() > serverNow && (
                        <span className="today-right-now-sub">
                          {t("nextFeedEstimate", {
                            time: formatTime(nextFeedEstimateTime),
                          })}
                        </span>
                      )}
                  </span>
                </button>
              )}
              {(latestSleep?.status === "running" ||
                latestCompletedSleep?.endedAt) &&
                (wakeStatus === "sleeping" && latestSleep ? (
                  <div className="today-right-now-pill is-sleeping is-sleeping-live">
                    <button
                      type="button"
                      className="today-sleeping-pill-main"
                      onClick={() => openCategory("sleep")}
                    >
                      <ActivityIcon kind="sleep" size={16} />
                      <span className="today-right-now-text">
                        <span className="today-right-now-primary">
                          <strong>{t("sleepingNow")}</strong> ·{" "}
                          <LiveTimer
                            startedAt={latestSleep.startedAt}
                            status={latestSleep.status}
                            pauses={
                              Array.isArray(latestSleep.details.pauses)
                                ? (latestSleep.details.pauses as Array<{
                                    startedAt: string;
                                    endedAt?: string;
                                  }>)
                                : undefined
                            }
                            serverOffsetMs={serverOffsetMs}
                            label={t("sleep")}
                          />
                          {latestSleep.createdByDisplayName
                            ? ` · ${latestSleep.createdByDisplayName}`
                            : ""}
                        </span>
                      </span>
                    </button>
                    {onStopSleepTimer && (
                      <button
                        type="button"
                        className="today-sleeping-stop-btn"
                        disabled={busy}
                        onClick={() => void onStopSleepTimer(latestSleep, 0)}
                      >
                        {t("sleepWakeStop")}
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    className={`today-right-now-pill${
                      wakeStatus === "now"
                        ? " is-attention"
                        : wakeStatus === "past"
                          ? " is-overdue"
                          : ""
                    }`}
                    onClick={() => {
                      if (wakeStatus === "stale" && onLogSleep) {
                        onLogSleep();
                      } else {
                        openCategory("sleep");
                      }
                    }}
                  >
                    <ActivityIcon kind="sleep" size={16} />
                    <span className="today-right-now-text">
                      {wakeStatus === "stale" ? (
                        <>
                          <span className="today-right-now-sub">
                            {t("sleepNotLoggedRecently")}
                          </span>
                          <span className="today-right-now-primary">
                            <strong>{t("logMissedSleep")}</strong>
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="today-right-now-primary">
                            {t("awakeFor")}{" "}
                            <strong>
                              {awakeMs !== null
                                ? formatAwakeDuration(awakeMs)
                                : ""}
                            </strong>
                          </span>
                          {(wakeStatus === "now" || wakeStatus === "past") && (
                            <span className="today-right-now-sub">
                              {wakeStatus === "now"
                                ? t("napWindowNow")
                                : t("napWindowPast")}
                            </span>
                          )}
                        </>
                      )}
                    </span>
                  </button>
                ))}
            </div>
          )}
          <span className="today-section-label">{t("todayAtAGlance")}</span>
          {(isFeedingEnabled(enabledModules) ||
            isModuleEnabled(enabledModules, "sleep")) && (
            <div className="today-bento-primary">
              {isFeedingEnabled(enabledModules) && (
                <div className="today-bento-card is-milk-card">
              <div className="today-bento-head-row">
                <button
                  type="button"
                  className="today-bento-head today-bento-head-btn"
                  onClick={() => openCategory("bottle")}
                >
                  <span
                    className="quick-activity-icon is-bottle"
                    aria-hidden="true"
                  >
                    <ActivityIcon kind="bottle" size={18} />
                  </span>
                  <div className="today-bento-head-text">
                    <h3>
                      {currentHealthSummary
                        ? t("milkTargetTitle")
                        : t("bottleTotal")}
                    </h3>
                    <small>
                      {latestBottle
                        ? `${formatTime(latestBottle.startedAt)} · ${formatTimeAgo(latestBottle.startedAt)}`
                        : t("noEntries")}
                    </small>
                  </div>
                </button>
                <Link
                  to="/insights?kind=milk_suggestion"
                  className="today-ai-chip"
                  title={t("milkAiInsightShortcut", "Milk AI Insight")}
                >
                  ✨ AI
                </Link>
              </div>
              <div className="today-bento-milk-body">
                {currentHealthSummary ? (
                  currentHealthSummary.milkTarget.targetMl === null ? (
                    <strong className="today-bento-metric">
                      {t("feedingFrequency", {
                        count:
                          currentHealthSummary.milkTarget.feedingCountToday,
                      })}
                    </strong>
                  ) : (
                    <>
                      <strong className="today-bento-metric">
                        {currentHealthSummary.milkTarget.consumedMlToday} /{" "}
                        {currentHealthSummary.milkTarget.targetMl} ml
                      </strong>
                      <div
                        aria-label={t("milkTargetTitle")}
                        aria-valuemax={100}
                        aria-valuemin={0}
                        aria-valuenow={Math.min(
                          100,
                          Math.max(
                            0,
                            currentHealthSummary.milkTarget.progressPercent ??
                              0,
                          ),
                        )}
                        aria-valuetext={`${Math.min(
                          100,
                          Math.max(
                            0,
                            currentHealthSummary.milkTarget.progressPercent ??
                              0,
                          ),
                        )}%`}
                        className={`health-progress ${
                          (currentHealthSummary.milkTarget.progressPercent ??
                            0) < 50
                            ? "neutral"
                            : (currentHealthSummary.milkTarget
                                  .progressPercent ?? 0) < 100
                              ? "amber"
                              : "complete"
                        }`}
                        role="meter"
                      >
                        <span
                          style={{
                            width: `${Math.min(100, Math.max(0, currentHealthSummary.milkTarget.progressPercent ?? 0))}%`,
                          }}
                        />
                      </div>
                    </>
                  )
                ) : (
                  <strong className="today-bento-metric">{bottleMl} ml</strong>
                )}
              </div>
                </div>
              )}

              {isModuleEnabled(enabledModules, "sleep") && (
                <div className="today-bento-card is-sleep-card">
              <button
                type="button"
                className="today-bento-head today-bento-head-btn"
                onClick={() => openCategory("sleep")}
              >
                <span
                  className="quick-activity-icon is-sleep"
                  aria-hidden="true"
                >
                  <ActivityIcon kind="sleep" size={20} />
                </span>
                <div className="today-bento-head-text">
                  <h3>
                    {currentHealthSummary ? t("wakeWindowTitle") : t("sleep")}
                  </h3>
                  <small>
                    {latestSleep?.status === "running"
                      ? `${t("sleepingSince", "Tidur sejak")} ${formatTime(latestSleep.startedAt)}`
                      : latestCompletedSleep?.endedAt
                        ? `${t("wokeAt", "Bangun")} ${formatTime(latestCompletedSleep.endedAt)}${sleepTotal > 0 ? ` · ${formatElapsed(sleepTotal)}` : ""}`
                        : sleepTotal === 0 && (awakeMs === null || isSleepStale)
                          ? t("sleepNotLoggedRecently")
                          : `${t("sleep")}: ${formatElapsed(sleepTotal)}`}
                  </small>
                </div>
                <span className="today-card-chevron" aria-hidden="true">
                  ›
                </span>
              </button>
              {latestSleep?.status === "running" ? (
                <strong className="today-bento-metric">
                  {formatElapsed(
                    Math.max(
                      0,
                      Math.floor(
                        (serverNow - Date.parse(latestSleep.startedAt)) / 1000,
                      ),
                    ),
                  )}
                </strong>
              ) : currentHealthSummary ? (
                <>
                  {!isSleepStale &&
                  currentHealthSummary.wakeWindow.suggestedStart &&
                  currentHealthSummary.wakeWindow.suggestedEnd ? (
                    <strong className="today-bento-metric">
                      {formatTime(
                        currentHealthSummary.wakeWindow.suggestedStart,
                      )}{" "}
                      –{" "}
                      {formatTime(currentHealthSummary.wakeWindow.suggestedEnd)}
                    </strong>
                  ) : (
                    <strong className="today-bento-metric">
                      {currentHealthSummary.wakeWindow.windowMinMinutes}–
                      {currentHealthSummary.wakeWindow.windowMaxMinutes} min
                    </strong>
                  )}
                  <span className="today-bento-sub">
                    {!isSleepStale &&
                      currentHealthSummary.wakeWindow.suggestedStart &&
                      currentHealthSummary.wakeWindow.suggestedEnd &&
                      `${t(
                        serverNow <
                          Date.parse(
                            currentHealthSummary.wakeWindow.suggestedStart,
                          )
                          ? "wakeWindowUpcoming"
                          : serverNow <=
                              Date.parse(
                                currentHealthSummary.wakeWindow.suggestedEnd,
                              )
                            ? "wakeWindowNow"
                            : "wakeWindowPast",
                      )} · `}
                    {t("wakeWindowRange", {
                      min: currentHealthSummary.wakeWindow.windowMinMinutes,
                      max: currentHealthSummary.wakeWindow.windowMaxMinutes,
                    })}
                  </span>
                </>
              ) : (
                <strong className="today-bento-metric">
                  {formatElapsed(sleepTotal)}
                </strong>
              )}
              {(onStartSleepTimer || onStopSleepTimer) && (
                <div className="sleep-card-quick-actions">
                  {latestSleep?.status === "running" && onStopSleepTimer ? (
                    <>
                      <button
                        type="button"
                        className="sleep-card-primary-btn is-wake"
                        disabled={busy}
                        onClick={() => void onStopSleepTimer(latestSleep, 0)}
                      >
                        ☀️ {t("alreadyAwakeBtn", "Sudah bangun")}
                      </button>
                      <OptionSelector
                        aria-label={t(
                          "wakeEarlierSelect",
                          "Bangun lebih awal",
                        )}
                        title={t("wakeEarlierSelect", "Bangun lebih awal")}
                        className="sleep-card-offset-trigger"
                        disabled={busy}
                        actionMenu
                        value=""
                        onChange={(val) => {
                          if (val === "manual") {
                            onLogSleep?.();
                          } else if (val) {
                            void onStopSleepTimer(latestSleep, Number(val));
                          }
                        }}
                        renderTriggerContent={() => (
                          <span
                            className="sleep-card-offset-visual"
                            aria-hidden="true"
                          >
                            <svg
                              className="sleep-card-offset-icon"
                              width="13"
                              height="13"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <circle cx="12" cy="12" r="9" />
                              <path d="M12 7v5l3 2" />
                            </svg>
                            <span className="sleep-card-offset-text">
                              {t("otherTimeLink", "jam lain")}
                            </span>
                            <span className="sleep-card-offset-caret">▾</span>
                          </span>
                        )}
                      >
                        <option value="5">5 mnt lalu</option>
                        <option value="15">15 mnt lalu</option>
                        <option value="30">30 mnt lalu</option>
                        <option value="manual">
                          {t("pickExactTime", "Pilih jam...")}
                        </option>
                      </OptionSelector>
                    </>
                  ) : (
                    onStartSleepTimer && (
                      <>
                        <button
                          type="button"
                          className="sleep-card-primary-btn is-sleep"
                          disabled={busy}
                          onClick={() => void onStartSleepTimer(0)}
                        >
                          🌙 {t("startSleepBtn", "Mulai tidur")}
                        </button>
                        <OptionSelector
                          aria-label={t(
                            "sleepEarlierSelect",
                            "Mulai tidur lebih awal",
                          )}
                          title={t(
                            "sleepEarlierSelect",
                            "Mulai tidur lebih awal",
                          )}
                          className="sleep-card-offset-trigger"
                          disabled={busy}
                          actionMenu
                          value=""
                          onChange={(val) => {
                            if (val === "manual") {
                              onLogSleep?.();
                            } else if (val) {
                              void onStartSleepTimer(Number(val));
                            }
                          }}
                          renderTriggerContent={() => (
                            <span
                              className="sleep-card-offset-visual"
                              aria-hidden="true"
                            >
                              <svg
                                className="sleep-card-offset-icon"
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 7v5l3 2" />
                              </svg>
                              <span className="sleep-card-offset-text">
                                {t("otherTimeLink", "jam lain")}
                              </span>
                              <span className="sleep-card-offset-caret">▾</span>
                            </span>
                          )}
                        >
                          <option value="5">5 mnt lalu</option>
                          <option value="15">15 mnt lalu</option>
                          <option value="30">30 mnt lalu</option>
                          <option value="manual">
                            {t("pickExactTime", "Pilih jam...")}
                          </option>
                        </OptionSelector>
                      </>
                    )
                  )}
                </div>
              )}
                </div>
              )}
            </div>
          )}

          {(isModuleEnabled(enabledModules, "breastfeed") ||
            isModuleEnabled(enabledModules, "diaper") ||
            isModuleEnabled(enabledModules, "pumping") ||
            (Boolean(nextMedicine) &&
              isModuleEnabled(enabledModules, "illness"))) && (
            <div className="today-mini-stats">
              {isModuleEnabled(enabledModules, "breastfeed") && (
                <button
                  className="today-mini-stat"
                  onClick={() => openCategory("breastfeed")}
                  type="button"
                >
                  <span className="today-mini-label">
                    <span>
                      <ActivityIcon kind="breastfeed" size={14} />{" "}
                      {t("recordBreastfeed")}
                    </span>
                    <span className="today-card-chevron" aria-hidden="true">
                      ›
                    </span>
                  </span>
                  <strong>
                    {latestBreastfeed ? breastfeedSummary(latestBreastfeed) : "—"}
                  </strong>
                  <small>
                    {latestBreastfeed
                      ? `${formatTime(latestBreastfeed.startedAt)} · ${formatTimeAgo(latestBreastfeed.startedAt)}`
                      : t("noEntries")}
                  </small>
                </button>
              )}
              {isModuleEnabled(enabledModules, "diaper") && (
                <button
                  className="today-mini-stat"
                  onClick={() => openCategory("diaper")}
                  type="button"
                >
                  <span className="today-mini-label">
                    <span>
                      <ActivityIcon kind="diaper" size={14} /> {t("diaperKind")}
                    </span>
                    <span className="today-card-chevron" aria-hidden="true">
                      ›
                    </span>
                  </span>
                  <strong>
                    {t("wet")}: {wetCount} · {t("pup")}: {pupCount}
                  </strong>
                  <small>
                    {latestPup
                      ? `${t("lastPup")}: ${formatTime(latestPup.startedAt)} · ${formatTimeAgo(latestPup.startedAt)}`
                      : latestDiaper
                        ? `${t("lastEntry")}: ${formatTime(latestDiaper.startedAt)} · ${formatTimeAgo(latestDiaper.startedAt)}`
                        : wetCount > 0 || pupCount > 0
                          ? `${wetCount + pupCount} ${t("sessions")}`
                          : t("noEntries")}
                  </small>
                </button>
              )}
              {isModuleEnabled(enabledModules, "pumping") && (
                <button
                  className="today-mini-stat"
                  onClick={() => openCategory("pumping")}
                  type="button"
                >
                  <span className="today-mini-label">
                    <span>
                      <ActivityIcon kind="pumping" size={14} /> {t("pumping")}
                    </span>
                    <span className="today-card-chevron" aria-hidden="true">
                      ›
                    </span>
                  </span>
                  <strong>{pumpTotal} ml</strong>
                  <small>
                    {pumpingCount} {t("sessions")}
                  </small>
                </button>
              )}
              {nextMedicine && isModuleEnabled(enabledModules, "illness") && (
                <button
                  className="today-mini-stat"
                  onClick={() => openCategory("medicine")}
                  type="button"
                >
                  <span className="today-mini-label">
                    <span>
                      <ActivityIcon kind="medicine" size={14} />{" "}
                      {t("medicineName")}
                    </span>
                    <span className="today-card-chevron" aria-hidden="true">
                      ›
                    </span>
                  </span>
                  <strong>{String(nextMedicine.details.name)}</strong>
                  <small>
                    {t("nextDoseAt")}:{" "}
                    {nextMedicineAt ? formatTime(nextMedicineAt) : "—"}
                  </small>
                </button>
              )}
            </div>
          )}
          <Link to="/curhat" className="today-curhat-banner">
            <span className="today-curhat-banner-icon" aria-hidden="true">
              🎙️
            </span>
            <span className="today-curhat-banner-text">
              <strong>
                {t("curhatBannerTitle", "Curhat hari si kecil ke AI")}
              </strong>
              <small>
                {t(
                  "curhatBannerSubtitle",
                  "Rekam suara atau tulis ceritamu — disimpan jadi ringkasan harian",
                )}
              </small>
            </span>
            <span className="today-card-chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        </section>
      )}

      <dialog
        aria-labelledby="glance-history-dialog-title"
        className="journal-detail-dialog glance-history-dialog"
        onClose={() => setActiveCategory(null)}
        onTransitionEnd={(event) => {
          if (
            event.target === event.currentTarget &&
            !event.currentTarget.open
          ) {
            setRenderedCategory(null);
          }
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setActiveCategory(null);
        }}
        ref={historyDialogRef}
      >
        {displayedCategory && (
          <div className="journal-detail">
            <header className="journal-detail-header">
              <div>
                <p className="portal-kicker">
                  <ActivityIcon kind={displayedCategory} size={15} />{" "}
                  {t("todayAtAGlance")}
                </p>
                <h2 id="glance-history-dialog-title">
                  {getCategoryTitle(displayedCategory)}
                </h2>
                <p>
                  {categoryEntries.length} {t("sessions")}
                </p>
              </div>
              <button
                aria-label={t("close")}
                className="journal-detail-close"
                onClick={() => setActiveCategory(null)}
                type="button"
              >
                ×
              </button>
            </header>

            <div className="glance-history-body">
              {categoryEntries.length > 0 ? (
                <ul className="journal-history-list">
                  {categoryEntries.map((entry) => (
                    <li key={entry.id}>
                      <button
                        className="journal-entry-card"
                        onClick={() => handleSelectFromHistory(entry.id)}
                        type="button"
                      >
                        <span
                          className="journal-entry-type"
                          data-type={entry.type}
                        >
                          <ActivityIcon kind={entry.type} size={15} />
                          {labels[entry.type] ?? entry.type}
                        </span>
                        <span className="journal-entry-content">
                          <strong>
                            {detailSummary(entry) || t("recordDetails")}
                          </strong>
                          <span>
                            {entry.childId
                              ? (childrenList.find(
                                  (child) => child.id === entry.childId,
                                )?.name ?? t("familyLevel"))
                              : t("familyLevel")}
                            {" · "}
                            {t("loggedBy")} {entry.createdByDisplayName ?? ""}
                          </span>
                        </span>
                        <span className="journal-entry-time">
                          {formatTime(entry.startedAt)}
                        </span>
                        <span
                          className="journal-entry-chevron"
                          aria-hidden="true"
                        >
                          ›
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="portal-muted glance-history-empty">
                  {t("noEntries")}
                </p>
              )}
            </div>

            <footer className="journal-detail-actions">
              <Link
                className="portal-inline-button"
                onClick={() => setActiveCategory(null)}
                to="/timeline"
              >
                {t("viewAllTimeline")} →
              </Link>
              {onLogActivity && (
                <button
                  className="portal-primary"
                  disabled={busy}
                  onClick={() => {
                    const category = displayedCategory;
                    setActiveCategory(null);
                    onLogActivity(category);
                  }}
                  type="button"
                >
                  + {labels[displayedCategory] ?? displayedCategory}
                </button>
              )}
              <button
                className="portal-secondary"
                onClick={() => setActiveCategory(null)}
                type="button"
              >
                {t("close")}
              </button>
            </footer>
          </div>
        )}
      </dialog>

      {(showHandover || handoverOnly) && (
        <details
          className="journal-handover"
          hidden={!visible}
          open={handoverOnly || undefined}
        >
          <summary className="handover-summary">
            <div className="asip-stash-title-row">
              <span
                className="quick-activity-icon is-handover"
                aria-hidden="true"
              >
                <ActivityIcon kind="sparkle" size={18} />
              </span>
              <div className="asip-stash-title-text">
                <strong>{t("handoverTitle")}</strong>
                <span>{t("handoverHelp")}</span>
              </div>
            </div>
            <span className="disclosure-chevron" aria-hidden="true">
              ▾
            </span>
          </summary>
          {handoverEntries.length > 0 ||
          handoverFeverLine ||
          handoverMedicineLines.length > 0 ? (
            <>
              {(handoverFeverLine || handoverMedicineLines.length > 0) && (
                <div className="handover-illness-box">
                  {handoverFeverLine && (
                    <p className="handover-fever-line">
                      🌡️ {handoverFeverLine}
                    </p>
                  )}
                  {handoverMedicineLines.map((line, index) => (
                    <p key={index} className="handover-med-line">
                      💊 {line}
                    </p>
                  ))}
                </div>
              )}
              {handoverEntries.length > 0 && (
                <ul>
                  {handoverEntries.map((entry) => (
                    <li key={entry.id}>
                      <span>
                        <strong>{labels[entry.type] ?? entry.type}</strong>
                        {entry.childId && childrenList.length > 1
                          ? ` · ${childrenList.find((child) => child.id === entry.childId)?.name ?? ""}`
                          : ""}
                        {`: ${detailSummary(entry) || t("recordDetails")}`}
                      </span>
                      <small>
                        {formatHandoverTimestamp(entry.startedAt)}
                        {` · ${t("loggedBy")} ${entry.createdByDisplayName ?? ""}`}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
              <div className="handover-share-row">
                <button
                  className="portal-secondary handover-share-button"
                  onClick={() => void shareHandoverSummary()}
                  type="button"
                >
                  {handoverCopied ? t("handoverCopied") : t("shareHandover")}
                </button>
              </div>
            </>
          ) : (
            <p className="portal-muted">{t("noEntries")}</p>
          )}
        </details>
      )}
    </>
  );
}
