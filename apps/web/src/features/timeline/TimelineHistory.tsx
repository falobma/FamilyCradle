import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { isLogTypeEnabled } from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { api, localDate, types } from "./journalHelpers";
import { ActivityIcon } from "../../components/ActivityIcon";
import type { CurhatDailySummaryItem } from "../curhat/CurhatPage";
import { RoutineRhythmChart } from "./RoutineRhythmChart";
import { SleekDateBar } from "./SleekDateBar";
import { WeeklyTrendsStrip } from "./WeeklyTrendsStrip";
import type { Child, Entry } from "./journalHelpers";

const iconToneByType: Record<string, string> = {
  bottle: "is-bottle",
  breastfeed: "is-dbf",
  diaper: "is-diaper",
  sleep: "is-sleep",
  mpasi: "is-mpasi",
  pumping: "is-pumping",
  medicine: "is-medicine",
};

function computeDayQuickTotals(entries: Entry[]) {
  let bottleMl = 0;
  let pumpMl = 0;
  let diaperCount = 0;
  let dbfCount = 0;
  for (const entry of entries) {
    if (entry.type === "bottle") {
      bottleMl += Math.max(
        0,
        (entry.amountMl ?? 0) - Number(entry.details.leftoverMl ?? 0),
      );
    } else if (entry.type === "pumping") {
      pumpMl += entry.amountMl ?? 0;
    } else if (entry.type === "diaper") {
      diaperCount += 1;
    } else if (entry.type === "breastfeed") {
      dbfCount += 1;
    }
  }
  return { bottleMl, pumpMl, diaperCount, dbfCount };
}

export function TimelineHistory({
  visible,
  enabledModules,
  selectedTypes,
  onToggleType,
  onSelectAllTypes,
  searchQuery = "",
  onSearchChange,
  dateFilter = "",
  onDateFilterChange,
  newestFirst,
  onToggleOrder,
  historyGroups,
  deletedEntries,
  childrenList,
  labels,
  timeLocale,
  busy,
  detailSummary,
  formatTime,
  formatDateTime,
  onSelectEntry,
  onRestoreEntry,
  onPermanentDeleteEntry,
  hasMoreEntries = false,
  loadingMore = false,
  onLoadOlder,
  rhythmEntries = [],
  serverNow = 0,
  selectedChildId,
}: {
  visible: boolean;
  enabledModules?: TrackableModule[] | undefined;
  selectedTypes: string[];
  onToggleType: (type: string) => void;
  onSelectAllTypes?: () => void;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  dateFilter?: string;
  onDateFilterChange?: (value: string) => void;
  newestFirst: boolean;
  onToggleOrder: () => void;
  historyGroups: Array<{ date: string; entries: Entry[] }>;
  deletedEntries: Entry[];
  childrenList: Child[];
  labels: Record<string, string>;
  timeLocale: string;
  busy: boolean;
  detailSummary: (entry: Entry) => string;
  formatTime: (value: string | Date) => string;
  formatDateTime: (value: string | Date) => string;
  onSelectEntry: (id: string) => void;
  onRestoreEntry: (entry: Entry) => Promise<void>;
  onPermanentDeleteEntry: (entry: Entry) => Promise<void>;
  hasMoreEntries?: boolean;
  loadingMore?: boolean;
  onLoadOlder?: () => Promise<void>;
  rhythmEntries?: Entry[];
  serverNow?: number;
  selectedChildId?: string | undefined;
}) {
  const { t } = useTranslation();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [summariesByDate, setSummariesByDate] = useState<
    Record<string, CurhatDailySummaryItem>
  >({});

  useEffect(() => {
    if (!visible || !selectedChildId) return;
    let active = true;
    void api<{ items: CurhatDailySummaryItem[] }>(
      `/api/children/${selectedChildId}/curhat/summaries`,
    )
      .then((res) => {
        if (!active) return;
        const next: Record<string, CurhatDailySummaryItem> = {};
        for (const item of res.items) {
          next[item.summaryDate] = item;
        }
        setSummariesByDate(next);
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      active = false;
    };
  }, [visible, selectedChildId]);
  const allSelected = selectedTypes.length === types.length;
  const todayDate = localDate();
  const yesterdayObj = new Date();
  yesterdayObj.setDate(yesterdayObj.getDate() - 1);
  const yesterdayDate = localDate(yesterdayObj);

  const dayBadge = (dateStr: string) => {
    if (dateStr === todayDate) return t("today");
    if (dateStr === yesterdayDate) return t("timelineYesterday");
    return null;
  };

  const activeFilterCount =
    (searchQuery ? 1 : 0) + (dateFilter ? 1 : 0) + (!allSelected ? 1 : 0);

  return (
    <>
      <div
        className={`journal-filters timeline-filters ${filtersOpen ? "is-expanded" : "is-collapsed"}`}
        hidden={!visible}
      >
        <div className="timeline-filter-toggle-bar">
          <button
            type="button"
            className={`timeline-filter-toggle-btn ${filtersOpen ? "is-open" : ""}`}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((prev) => !prev)}
          >
            <span aria-hidden="true">🔍</span>
            <span>{t("timelineSearchFilterToggle", "Search & filter")}</span>
            {activeFilterCount > 0 && (
              <span className="timeline-filter-badge">{activeFilterCount}</span>
            )}
            <span className="timeline-filter-caret" aria-hidden="true">
              {filtersOpen ? "▴" : "▾"}
            </span>
          </button>

          <div className="timeline-filter-toggle-right">
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="portal-inline-button"
                onClick={() => {
                  onSearchChange?.("");
                  onDateFilterChange?.("");
                  onSelectAllTypes?.();
                }}
              >
                {t("timelineClearSearch")}
              </button>
            )}
            <button
              className="portal-inline-button timeline-sort-button"
              type="button"
              onClick={onToggleOrder}
            >
              <span aria-hidden="true">↕ </span>
              {newestFirst ? t("newestFirst") : t("oldestFirst")}
            </button>
          </div>
        </div>

        {filtersOpen && (
          <div className="timeline-filters-collapsible-body">
            <div className="timeline-search-row">
              {onSearchChange && (
                <input
                  id="timeline-search"
                  name="timelineSearch"
                  type="search"
                  className="timeline-search-input"
                  aria-label={t("timelineSearchLabel")}
                  placeholder={t("timelineSearchPlaceholder")}
                  value={searchQuery}
                  onChange={(event) => onSearchChange(event.target.value)}
                />
              )}
              {onDateFilterChange && (
                <div className="timeline-sleek-date-slot">
                  <SleekDateBar
                    selectedDate={dateFilter}
                    todayIso={todayDate}
                    allowClear
                    emptyLabel={t("allDatesLabel", "All dates")}
                    onSelectDate={(next) => {
                      const resolved =
                        typeof next === "function" ? next(dateFilter) : next;
                      onDateFilterChange(resolved);
                    }}
                  />
                </div>
              )}
            </div>
            <div className="timeline-filter-chips-wrap">
              <div className="timeline-filter-chips">
                {onSelectAllTypes && (
                  <button
                    className="portal-inline-button timeline-all-chip"
                    aria-pressed={allSelected}
                    type="button"
                    onClick={onSelectAllTypes}
                  >
                    {t("growthFilterAll")}
                  </button>
                )}
                {types
                  .filter(
                    (type) =>
                      isLogTypeEnabled(enabledModules, type) ||
                      historyGroups.some((group) =>
                        group.entries.some((entry) => entry.type === type),
                      ),
                  )
                  .map((type) => (
                  <button
                    className="portal-inline-button"
                    aria-pressed={!allSelected && selectedTypes.includes(type)}
                    key={type}
                    type="button"
                    onClick={() => onToggleType(type)}
                  >
                    <ActivityIcon kind={type} size={16} />
                    {labels[type]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {visible &&
        rhythmEntries.length > 0 &&
        serverNow > 0 &&
        !dateFilter &&
        !searchQuery && (
          <>
            <WeeklyTrendsStrip entries={rhythmEntries} nowMs={serverNow} />
            <RoutineRhythmChart
              entries={rhythmEntries}
              timeLocale={timeLocale}
              nowMs={serverNow}
              onSelectEntry={onSelectEntry}
            />
          </>
        )}

      <div className="journal-history-groups timeline-groups" hidden={!visible}>
        {historyGroups.length === 0 && (
          <div className="timeline-empty">
            <p className="portal-muted">{t("noEntries")}</p>
          </div>
        )}
        {historyGroups.map((group) => {
          const totals = computeDayQuickTotals(group.entries);
          const badge = dayBadge(group.date);
          return (
            <section
              className="journal-history-day timeline-day-card"
              key={group.date}
            >
              <header className="journal-history-day-heading timeline-day-header">
                <div className="timeline-day-title-row">
                  {badge && <span className="timeline-day-badge">{badge}</span>}
                  <h2 className="timeline-day-heading">
                    {new Date(`${group.date}T12:00:00`).toLocaleDateString(
                      timeLocale,
                      {
                        weekday: "long",
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      },
                    )}
                  </h2>
                </div>
                <div className="timeline-day-stats">
                  {totals.bottleMl > 0 && (
                    <span className="timeline-stat-chip">
                      <ActivityIcon kind="bottle" size={14} />
                      <span className="sr-only">
                        {labels.bottle ?? t("bottle")}:{" "}
                      </span>
                      {totals.bottleMl} ml
                    </span>
                  )}
                  {totals.dbfCount > 0 && (
                    <span className="timeline-stat-chip">
                      <ActivityIcon kind="breastfeed" size={14} />
                      <span className="sr-only">
                        {labels.breastfeed ?? t("recordBreastfeed")}:{" "}
                      </span>
                      {totals.dbfCount}x
                    </span>
                  )}
                  {totals.diaperCount > 0 && (
                    <span className="timeline-stat-chip">
                      <ActivityIcon kind="diaper" size={14} />
                      <span className="sr-only">
                        {labels.diaper ?? t("diaperKind")}:{" "}
                      </span>
                      {totals.diaperCount}
                    </span>
                  )}
                  {totals.pumpMl > 0 && (
                    <span className="timeline-stat-chip">
                      <ActivityIcon kind="pumping" size={14} />
                      <span className="sr-only">
                        {labels.pumping ?? t("pumping")}:{" "}
                      </span>
                      {totals.pumpMl} ml
                    </span>
                  )}
                  <span className="timeline-day-count">
                    {t("recordsCount", { count: group.entries.length })}
                  </span>
                </div>
              </header>

              {summariesByDate[group.date] && (
                <div className="timeline-curhat-summary">
                  <div className="timeline-curhat-summary-head">
                    <strong>🌙 {summariesByDate[group.date]!.headline}</strong>
                    <Link to="/curhat" className="timeline-curhat-link">
                      {t("curhatViewDayLink", "Buka curhat →")}
                    </Link>
                  </div>
                  <p>{summariesByDate[group.date]!.story}</p>
                </div>
              )}

              <ol className="journal-history-list timeline-rail-list">
                {group.entries.map((entry) => {
                  const tone = iconToneByType[entry.type] ?? "";
                  const childName = entry.childId
                    ? (childrenList.find((child) => child.id === entry.childId)
                        ?.name ?? t("familyLevel"))
                    : t("familyLevel");
                  return (
                    <li className="timeline-rail-item" key={entry.id}>
                      <button
                        className="journal-entry-card timeline-entry-row"
                        onClick={() => onSelectEntry(entry.id)}
                        type="button"
                      >
                        <span className="timeline-entry-clock">
                          {formatTime(entry.startedAt)}
                        </span>
                        <span className="timeline-rail-node" aria-hidden="true">
                          <span className={`quick-activity-icon ${tone}`}>
                            <ActivityIcon kind={entry.type} size={18} />
                          </span>
                        </span>
                        <span className="timeline-entry-body">
                          <span className="timeline-entry-headline">
                            <span className="timeline-entry-kind">
                              {labels[entry.type] ?? entry.type}
                            </span>
                            <strong>
                              {detailSummary(entry) || t("recordDetails")}
                            </strong>
                          </span>
                          <span className="timeline-entry-meta">
                            {childName}
                            {" · "}
                            {t("loggedBy")} {entry.createdByDisplayName ?? ""}
                          </span>
                          {entry.note && (
                            <span className="timeline-entry-note">
                              “{entry.note}”
                            </span>
                          )}
                        </span>
                        <span
                          className="journal-entry-chevron"
                          aria-hidden="true"
                        >
                          ›
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
        {hasMoreEntries && onLoadOlder && (
          <div className="timeline-load-more">
            <button
              className="portal-secondary"
              disabled={loadingMore || busy}
              onClick={() => void onLoadOlder()}
              type="button"
            >
              {loadingMore ? t("loadingOlderEntries") : t("loadOlderEntries")}
            </button>
          </div>
        )}
      </div>

      {deletedEntries.length > 0 && (
        <details
          className="journal-deleted timeline-deleted-drawer"
          hidden={!visible}
        >
          <summary>
            <span className="timeline-deleted-summary-left">
              <strong>{t("recentlyDeleted")}</strong>
              <span className="schedule-progress-pill">
                {deletedEntries.length}
              </span>
            </span>
            <span className="disclosure-chevron" aria-hidden="true">
              ▾
            </span>
          </summary>
          <ul>
            {deletedEntries.map((entry) => (
              <li key={entry.id}>
                <span className="timeline-deleted-label">
                  <ActivityIcon kind={entry.type} size={16} />{" "}
                  {labels[entry.type] ?? entry.type} ·{" "}
                  {formatDateTime(entry.startedAt)}
                </span>
                <div className="journal-deleted-actions">
                  <button
                    className="portal-inline-button"
                    disabled={busy}
                    onClick={() => void onRestoreEntry(entry)}
                    type="button"
                  >
                    {t("restoreEntry")}
                  </button>
                  <button
                    className="portal-inline-button portal-danger-inline"
                    disabled={busy}
                    onClick={() => void onPermanentDeleteEntry(entry)}
                    type="button"
                  >
                    {t("deletePermanently")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
