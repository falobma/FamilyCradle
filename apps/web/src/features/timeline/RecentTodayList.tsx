import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ActivityIcon } from "../../components/ActivityIcon";
import type { Child, Entry } from "./journalHelpers";

export function RecentTodayList({
  visible,
  entries,
  childrenList,
  labels,
  detailSummary,
  formatTime,
  onSelectEntry,
}: {
  visible: boolean;
  entries: Entry[];
  childrenList: Child[];
  labels: Record<string, string>;
  detailSummary: (entry: Entry) => string;
  formatTime: (value: string | Date) => string;
  onSelectEntry: (entryId: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <section className="journal-recent-today" hidden={!visible}>
      <div className="journal-recent-header">
        <h3>{t("recentTodayTitle")}</h3>
        <Link className="portal-inline-button" to="/timeline">
          {t("viewAllTimeline")} →
        </Link>
      </div>
      {entries.length > 0 ? (
        <ul className="journal-history-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                className="journal-entry-card"
                onClick={() => onSelectEntry(entry.id)}
                type="button"
              >
                <span className="journal-entry-type" data-type={entry.type}>
                  <ActivityIcon kind={entry.type} size={15} />
                  {labels[entry.type] ?? entry.type}
                </span>
                <span className="journal-entry-content">
                  <strong>{detailSummary(entry) || t("recordDetails")}</strong>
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
      ) : (
        <p className="portal-muted">{t("noEntries")}</p>
      )}
    </section>
  );
}
