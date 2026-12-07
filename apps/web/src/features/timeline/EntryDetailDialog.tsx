import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { LiveTimer } from "../../components/LiveTimer";
import { actionIcons, formatElapsed, types } from "./journalHelpers";
import type { Child, Entry, HistoryItem } from "./journalHelpers";

export function EntryDetailDialog({
  dialogRef,
  selectedEntry,
  childrenList,
  labels,
  history,
  busy,
  serverOffsetMs,
  detailSummary,
  elapsed,
  formatTime,
  formatDateTime,
  onClose,
  onEdit,
  onOpenHistory,
  onDuplicate,
  onTimerAction,
  onStop,
  onRemove,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  selectedEntry: Entry | null;
  childrenList: Child[];
  labels: Record<string, string>;
  history: { id: string; items: HistoryItem[] } | null;
  busy: boolean;
  serverOffsetMs: number;
  detailSummary: (entry: Entry) => string;
  elapsed: (entry: Entry) => number;
  formatTime: (value: string | Date) => string;
  formatDateTime: (value: string | Date) => string;
  onClose: () => void;
  onEdit: (entry: Entry) => void;
  onOpenHistory: (entry: Entry) => Promise<void>;
  onDuplicate: (entry: Entry) => void;
  onTimerAction: (
    entry: Entry,
    action: "pause" | "resume" | "switch",
  ) => Promise<void>;
  onStop: (entry: Entry) => Promise<void>;
  onRemove: (entry: Entry) => void;
}) {
  const { t } = useTranslation();

  return (
    <dialog
      aria-labelledby="journal-entry-detail-title"
      className="journal-detail-dialog"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      ref={dialogRef}
    >
      {selectedEntry && (
        <div className="journal-detail">
          <header className="journal-detail-header">
            <div>
              <p className="portal-kicker">
                <span aria-hidden="true">
                  {actionIcons[selectedEntry.type] ?? "✨"}{" "}
                </span>
                {labels[selectedEntry.type] ?? selectedEntry.type}
              </p>
              <h2 id="journal-entry-detail-title">
                {detailSummary(selectedEntry) ||
                  labels[selectedEntry.type] ||
                  selectedEntry.type}
              </h2>
              <p>
                {selectedEntry.childId
                  ? (childrenList.find(
                      (child) => child.id === selectedEntry.childId,
                    )?.name ?? t("familyLevel"))
                  : t("familyLevel")}
              </p>
            </div>
            <button
              aria-label={t("close")}
              className="journal-detail-close"
              onClick={onClose}
              type="button"
            >
              ×
            </button>
          </header>
          <div className="journal-detail-summary">
            <span>{t("recordedAt")}</span>
            <strong>{formatDateTime(selectedEntry.startedAt)}</strong>
          </div>
          {selectedEntry.details.autoStopped === true && (
            <p className="portal-message" role="note">
              {t("timerAutoStopped")}
            </p>
          )}
          <dl className="journal-detail-grid">
            <div>
              <dt>{t("recordedBy")}</dt>
              <dd>{selectedEntry.createdByDisplayName ?? ""}</dd>
            </div>
            <div>
              <dt>{t("entryStatus")}</dt>
              <dd>
                {selectedEntry.status === "running"
                  ? t("timerRunning")
                  : selectedEntry.status === "paused"
                    ? t("paused")
                    : t("completed")}
              </dd>
            </div>
            {(selectedEntry.durationSec !== null ||
              selectedEntry.status === "running" ||
              selectedEntry.status === "paused") && (
              <div>
                <dt>{t("duration")}</dt>
                <dd>
                  {selectedEntry.status === "running" ||
                  selectedEntry.status === "paused" ? (
                    <LiveTimer
                      startedAt={selectedEntry.startedAt}
                      status={selectedEntry.status}
                      pauses={
                        Array.isArray(selectedEntry.details.pauses)
                          ? (selectedEntry.details.pauses as Array<{
                              startedAt: string;
                              endedAt?: string;
                            }>)
                          : undefined
                      }
                      segments={
                        Array.isArray(selectedEntry.details.segments)
                          ? (selectedEntry.details.segments as Array<{
                              startedAt: string;
                              endedAt?: string;
                            }>)
                          : undefined
                      }
                      serverOffsetMs={serverOffsetMs}
                      label={labels[selectedEntry.type] ?? selectedEntry.type}
                    />
                  ) : (
                    formatElapsed(elapsed(selectedEntry))
                  )}
                </dd>
              </div>
            )}
            {selectedEntry.updatedBy !== selectedEntry.createdBy && (
              <div>
                <dt>{t("lastEditedBy")}</dt>
                <dd>{selectedEntry.updatedByDisplayName ?? ""}</dd>
              </div>
            )}
            {selectedEntry.note && (
              <div className="journal-detail-note">
                <dt>{t("note")}</dt>
                <dd>{selectedEntry.note}</dd>
              </div>
            )}
          </dl>
          {history?.id === selectedEntry.id && (
            <div className="journal-detail-audit">
              <h3>{t("history")}</h3>
              <ul>
                {history.items.map((item, index) => (
                  <li key={`${item.at}-${index}`}>
                    <strong>{item.actorDisplayName}</strong> · {item.action} ·{" "}
                    {formatTime(item.at)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <footer className="journal-detail-actions">
            <div>
              {selectedEntry.status === "completed" &&
                types.some((type) => type === selectedEntry.type) && (
                  <button
                    className="portal-secondary"
                    disabled={busy}
                    onClick={() => onEdit(selectedEntry)}
                    type="button"
                  >
                    {t("editEntry")}
                  </button>
                )}
              <button
                className="portal-secondary"
                disabled={busy}
                onClick={() => void onOpenHistory(selectedEntry)}
                type="button"
              >
                {t("history")}
              </button>
              {selectedEntry.status === "completed" && (
                <button
                  className="portal-secondary"
                  disabled={busy}
                  onClick={() => onDuplicate(selectedEntry)}
                  type="button"
                >
                  {t("duplicate")}
                </button>
              )}
              {selectedEntry.status === "running" &&
                selectedEntry.type === "breastfeed" && (
                  <button
                    className="portal-secondary"
                    disabled={busy}
                    onClick={() => void onTimerAction(selectedEntry, "switch")}
                    type="button"
                  >
                    {t("switchSide")}
                  </button>
                )}
              {selectedEntry.status === "running" && (
                <button
                  className="portal-secondary"
                  disabled={busy}
                  onClick={() => void onTimerAction(selectedEntry, "pause")}
                  type="button"
                >
                  {t("pauseTimer")}
                </button>
              )}
              {selectedEntry.status === "paused" && (
                <button
                  className="portal-secondary"
                  disabled={busy}
                  onClick={() => void onTimerAction(selectedEntry, "resume")}
                  type="button"
                >
                  {t("resumeTimer")}
                </button>
              )}
              {(selectedEntry.status === "running" ||
                selectedEntry.status === "paused") && (
                <button
                  className="portal-secondary"
                  disabled={busy}
                  onClick={() => void onStop(selectedEntry)}
                  type="button"
                >
                  {t("stopTimer")}
                </button>
              )}
              <button
                className="portal-secondary journal-detail-delete"
                disabled={busy}
                onClick={() => onRemove(selectedEntry)}
                type="button"
              >
                {t("delete")}
              </button>
            </div>
            <button
              className="portal-secondary"
              onClick={onClose}
              type="button"
            >
              {t("close")}
            </button>
          </footer>
        </div>
      )}
    </dialog>
  );
}
