import { useTranslation } from "react-i18next";
import { LiveTimer } from "../../components/LiveTimer";
import type { Child, Entry } from "./journalHelpers";

export function ActiveTimersBar({
  runningTimers,
  visible,
  labels,
  childrenList,
  serverOffsetMs,
  busy,
  onStop,
  onTimerAction,
}: {
  runningTimers: Entry[];
  visible: boolean;
  labels: Record<string, string>;
  childrenList: Child[];
  serverOffsetMs: number;
  busy: boolean;
  onStop: (entry: Entry) => Promise<void>;
  onTimerAction: (
    entry: Entry,
    action: "pause" | "resume" | "switch",
  ) => Promise<void>;
}) {
  const { t } = useTranslation();
  if (runningTimers.length === 0) return null;

  return (
    <div className="journal-sticky-timers" hidden={!visible}>
      {runningTimers.map((entry) => {
        if (entry.type !== "breastfeed") {
          const pauses = Array.isArray(entry.details.pauses)
            ? (entry.details.pauses as Array<{
                startedAt: string;
                endedAt?: string;
              }>)
            : undefined;
          return (
            <div key={entry.id}>
              <strong>{labels[entry.type] ?? entry.type}</strong> ·{" "}
              <LiveTimer
                startedAt={entry.startedAt}
                status={entry.status}
                pauses={pauses}
                serverOffsetMs={serverOffsetMs}
                label={labels[entry.type] ?? entry.type}
              />{" "}
              · {entry.createdByDisplayName ?? ""}
              <button
                className="portal-inline-button"
                disabled={busy}
                onClick={() => void onStop(entry)}
                type="button"
              >
                {t(entry.type === "sleep" ? "sleepWakeStop" : "stopTimer")}
              </button>
            </div>
          );
        }
        const childName =
          childrenList.find((child) => child.id === entry.childId)?.name ??
          t("familyLevel");
        const side =
          entry.details.lastSide === "right" ||
          entry.details.lastSide === "left"
            ? entry.details.lastSide
            : null;
        const switchLabel = t("dbfSwitchTo", {
          side: t(side === "left" ? "right" : "left"),
        });
        const segments = Array.isArray(entry.details.segments)
          ? (entry.details.segments as Array<{
              startedAt: string;
              endedAt?: string;
            }>)
          : undefined;
        const pauses = Array.isArray(entry.details.pauses)
          ? (entry.details.pauses as Array<{
              startedAt: string;
              endedAt?: string;
            }>)
          : undefined;
        return (
          <div className="journal-dbf-timer" key={entry.id}>
            <div className="journal-dbf-timer-heading">
              <strong>DBF · {childName}</strong>
              <span>
                {t(entry.status === "paused" ? "paused" : "timerRunning")} ·{" "}
                {t(entry.status === "paused" ? "lastSide" : "dbfCurrentSide")}:{" "}
                {side ? t(side) : t("dbfSideUnavailable")}
              </span>
              <span>
                {t("duration")}:{" "}
                <LiveTimer
                  startedAt={entry.startedAt}
                  status={entry.status}
                  segments={segments}
                  pauses={pauses}
                  serverOffsetMs={serverOffsetMs}
                  label={`DBF ${childName}`}
                />
              </span>
            </div>
            <div className="journal-dbf-timer-actions">
              {entry.status === "running" && side && (
                <button
                  className="portal-secondary"
                  disabled={busy}
                  type="button"
                  aria-label={t("dbfActionFor", {
                    action: switchLabel,
                    child: childName,
                  })}
                  onClick={() => void onTimerAction(entry, "switch")}
                >
                  {switchLabel}
                </button>
              )}
              <button
                className="portal-secondary"
                disabled={busy}
                type="button"
                aria-label={t("dbfActionFor", {
                  action: t(
                    entry.status === "paused" ? "resumeTimer" : "pauseTimer",
                  ),
                  child: childName,
                })}
                onClick={() =>
                  void onTimerAction(
                    entry,
                    entry.status === "paused" ? "resume" : "pause",
                  )
                }
              >
                {t(entry.status === "paused" ? "resumeTimer" : "pauseTimer")}
              </button>
              <button
                className="portal-secondary"
                disabled={busy}
                type="button"
                aria-label={t("dbfActionFor", {
                  action: t("dbfFinish"),
                  child: childName,
                })}
                onClick={() => void onStop(entry)}
              >
                {t("dbfFinish")}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
