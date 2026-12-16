import { useTranslation } from "react-i18next";
import { ChevronLeftIcon } from "../../components/ui/icons/chevron-left";
import { ChevronRightIcon } from "../../components/ui/icons/chevron-right";
import { familyDateInTz, localDate } from "./journalHelpers";
import type { Child } from "./journalHelpers";

export function JournalHeader({
  activeTab,
  selectedChild,
  childrenList,
  selectedChildren,
  onSelectChildren,
  selectedDate,
  onSelectDate,
  familyTimezone,
  syncOffline,
  pendingCount,
}: {
  activeTab: "record" | "timeline";
  selectedChild: Child | undefined;
  childrenList: Child[];
  selectedChildren: string[];
  onSelectChildren: (next: string[]) => void;
  selectedDate: string;
  onSelectDate: (next: string | ((prev: string) => string)) => void;
  familyTimezone: string;
  syncOffline: boolean;
  pendingCount: number;
}) {
  const { t } = useTranslation();

  return (
    <div className="journal-heading">
      <div>
        {activeTab === "record" ? (
          <>
            <h1>{t("today")}</h1>
            {selectedChild && (
              <p className="journal-heading-child">{selectedChild.name}</p>
            )}
          </>
        ) : (
          <h1>{t("timeline")}</h1>
        )}
        {(syncOffline || pendingCount > 0) && (
          <p className="journal-sync-pill" role="status">
            {pendingCount > 0
              ? t("offlinePendingSync", { count: pendingCount })
              : t("offlineReconnecting")}
          </p>
        )}
      </div>
      <div className="journal-day-picker" hidden={activeTab !== "record"}>
        {selectedDate !== familyDateInTz(familyTimezone) && (
          <button
            className="journal-today-jump"
            type="button"
            onClick={() => onSelectDate(familyDateInTz(familyTimezone))}
          >
            {t("backToToday")}
          </button>
        )}
        <button
          className="journal-day-button"
          type="button"
          onClick={() =>
            onSelectDate((date) => {
              const d = new Date(`${date}T12:00:00`);
              d.setDate(d.getDate() - 1);
              return localDate(d);
            })
          }
          aria-label={t("previousDay")}
        >
          <ChevronLeftIcon size={18} aria-hidden="true" />
        </button>
        <input
          id="journal-selected-date"
          name="selectedDate"
          type="date"
          aria-label={t("selectDate")}
          value={selectedDate}
          onChange={(event) => {
            if (event.target.value) onSelectDate(event.target.value);
          }}
          required
        />
        <button
          className="journal-day-button"
          type="button"
          onClick={() =>
            onSelectDate((date) => {
              const d = new Date(`${date}T12:00:00`);
              d.setDate(d.getDate() + 1);
              return localDate(d);
            })
          }
          aria-label={t("nextDay")}
        >
          <ChevronRightIcon size={18} aria-hidden="true" />
        </button>
      </div>
      {childrenList.length > 1 &&
        (activeTab === "record" || activeTab === "timeline") && (
          <div
            className="journal-child-pills"
            role="group"
            aria-label={t("logForChildren")}
          >
            {childrenList.map((child) => {
              const isSelected =
                selectedChildren.length === 1 &&
                selectedChildren[0] === child.id;
              return (
                <button
                  key={child.id}
                  type="button"
                  className="journal-child-pill"
                  aria-pressed={isSelected}
                  onClick={() => onSelectChildren([child.id])}
                >
                  <span className="journal-child-pill-dot" aria-hidden="true">
                    {child.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span>{child.name}</span>
                </button>
              );
            })}
            <button
              type="button"
              className="journal-child-pill"
              aria-pressed={selectedChildren.length === childrenList.length}
              onClick={() =>
                onSelectChildren(childrenList.map((child) => child.id))
              }
            >
              <span className="journal-child-pill-dot" aria-hidden="true">
                ✦
              </span>
              <span>{t("allChildren")}</span>
            </button>
          </div>
        )}
    </div>
  );
}
