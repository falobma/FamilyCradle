import { useTranslation } from "react-i18next";
import { ActivityIcon } from "./ActivityIcon";
import { LiveTimer } from "./LiveTimer";
import type { Entry } from "../features/timeline/journalHelpers";
import type { Child } from "../features/family/familyApi";

export function PersistentTimersBanner({
  timers,
  childrenList,
  serverOffsetMs,
  busy,
  onStop,
  onOpenToday,
}: {
  timers: Entry[];
  childrenList: Child[];
  serverOffsetMs: number;
  busy: boolean;
  onStop: (entry: Entry) => Promise<void>;
  onOpenToday?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  if (timers.length === 0) return null;

  const labels: Record<string, string> = {
    sleep: t("sleep"),
    breastfeed: t("recordBreastfeed"),
  };

  return (
    <aside
      className="persistent-timers-bar"
      aria-label={t("runningTimersLabel")}
    >
      {timers.map((entry) => {
        const childName =
          childrenList.find((child) => child.id === entry.childId)?.name ?? "";
        const label = labels[entry.type] ?? entry.type;
        const pauses = Array.isArray(entry.details.pauses)
          ? (entry.details.pauses as Array<{
              startedAt: string;
              endedAt?: string;
            }>)
          : undefined;
        const segments = Array.isArray(entry.details.segments)
          ? (entry.details.segments as Array<{
              startedAt: string;
              endedAt?: string;
            }>)
          : undefined;
        return (
          <div className="persistent-timer-pill" key={entry.id}>
            <span className="persistent-timer-pulse" aria-hidden="true" />
            <ActivityIcon kind={entry.type} size={16} />
            <span className="persistent-timer-info">
              <strong>
                {label}
                {childName ? ` · ${childName}` : ""}
              </strong>
              <span className="persistent-timer-clock">
                <LiveTimer
                  startedAt={entry.startedAt}
                  status={entry.status}
                  pauses={pauses}
                  segments={segments}
                  serverOffsetMs={serverOffsetMs}
                  label={label}
                />
              </span>
            </span>
            <div className="persistent-timer-actions">
              {onOpenToday && (
                <button
                  className="portal-inline-button"
                  onClick={onOpenToday}
                  type="button"
                >
                  {t("viewTimer")}
                </button>
              )}
              <button
                className="persistent-timer-stop"
                disabled={busy}
                onClick={() => void onStop(entry)}
                type="button"
              >
                {t(entry.type === "sleep" ? "sleepWakeStop" : "stopTimer")}
              </button>
            </div>
          </div>
        );
      })}
    </aside>
  );
}
