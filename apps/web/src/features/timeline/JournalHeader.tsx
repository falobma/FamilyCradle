import { useTranslation } from "react-i18next";
import { ChildAvatar } from "../../components/ChildAvatar";
import { familyDateInTz } from "./journalHelpers";
import type { Child } from "./journalHelpers";
import { SleekDateBar } from "./SleekDateBar";

export function JournalHeader({
  activeTab,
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
  selectedChild?: Child | undefined;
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
  const todayIso = familyDateInTz(familyTimezone);

  return (
    <div
      className={`journal-heading ${activeTab === "record" ? "is-compact-today" : ""}`}
    >
      {activeTab === "timeline" && (
        <div>
          <h1>{t("timeline")}</h1>
          {(syncOffline || pendingCount > 0) && (
            <p className="journal-sync-pill" role="status">
              {pendingCount > 0
                ? t("offlinePendingSync", { count: pendingCount })
                : t("offlineReconnecting")}
            </p>
          )}
        </div>
      )}

      {activeTab === "record" && (syncOffline || pendingCount > 0) && (
        <p className="journal-sync-pill" role="status">
          {pendingCount > 0
            ? t("offlinePendingSync", { count: pendingCount })
            : t("offlineReconnecting")}
        </p>
      )}

      <SleekDateBar
        selectedDate={selectedDate}
        todayIso={todayIso}
        onSelectDate={onSelectDate}
        hidden={activeTab !== "record"}
      />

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
                  <ChildAvatar child={child} size={22} />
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
