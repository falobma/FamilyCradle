import { useTranslation } from "react-i18next";
import { actionIcons, types } from "./journalHelpers";
import type { Child, Entry } from "./journalHelpers";

export function TimelineHistory({
  visible,
  selectedTypes,
  onToggleType,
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
}: {
  visible: boolean;
  selectedTypes: string[];
  onToggleType: (type: string) => void;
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
}) {
  const { t } = useTranslation();

  return (
    <>
      <div className="journal-filters" hidden={!visible}>
        <div>
          {types.map((type) => (
            <button
              className="portal-inline-button"
              aria-pressed={selectedTypes.includes(type)}
              key={type}
              type="button"
              onClick={() => onToggleType(type)}
            >
              <span aria-hidden="true">{actionIcons[type] ?? "✨"} </span>
              {labels[type]}
            </button>
          ))}
        </div>
        <button
          className="portal-inline-button"
          type="button"
          onClick={onToggleOrder}
        >
          {newestFirst ? t("oldestFirst") : t("newestFirst")}
        </button>
      </div>
      <div className="journal-history-groups" hidden={!visible}>
        {historyGroups.length === 0 && (
          <p className="portal-muted">{t("noEntries")}</p>
        )}
        {historyGroups.map((group) => (
          <section className="journal-history-day" key={group.date}>
            <header className="journal-history-day-heading">
              <h3>
                {new Date(`${group.date}T12:00:00`).toLocaleDateString(
                  timeLocale,
                  {
                    weekday: "long",
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  },
                )}
              </h3>
              <span>{t("recordsCount", { count: group.entries.length })}</span>
            </header>
            <ul className="journal-history-list">
              {group.entries.map((entry) => (
                <li key={entry.id}>
                  <button
                    className="journal-entry-card"
                    onClick={() => onSelectEntry(entry.id)}
                    type="button"
                  >
                    <span className="journal-entry-type" data-type={entry.type}>
                      <span aria-hidden="true">
                        {actionIcons[entry.type] ?? "✨"}
                      </span>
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
                    <span className="journal-entry-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {deletedEntries.length > 0 && (
        <div className="journal-deleted" hidden={!visible}>
          <h3>{t("recentlyDeleted")}</h3>
          <ul>
            {deletedEntries.map((entry) => (
              <li key={entry.id}>
                <span>
                  <span aria-hidden="true">
                    {actionIcons[entry.type] ?? "✨"}{" "}
                  </span>
                  {labels[entry.type] ?? entry.type} ·{" "}
                  {formatDateTime(entry.startedAt)}
                </span>
                <button
                  className="portal-inline-button"
                  disabled={busy}
                  onClick={() => void onRestoreEntry(entry)}
                  type="button"
                >
                  {t("restoreEntry")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
