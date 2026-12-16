import { useState } from "react";
import { useTranslation } from "react-i18next";
import { localDate } from "./journalHelpers";
import type { Entry } from "./journalHelpers";

type Block = {
  id: string;
  kind: "sleep" | "feed" | "diaper";
  leftPct: number;
  widthPct: number;
  title: string;
};

export function RoutineRhythmChart({
  entries,
  timeLocale,
  nowMs,
}: {
  entries: Entry[];
  timeLocale: string;
  nowMs: number;
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(true);

  const fmtClock = (ms: number) =>
    new Date(ms).toLocaleTimeString(timeLocale, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

  const days = Array.from({ length: 7 }, (_, index) => {
    const dateObj = new Date(nowMs);
    dateObj.setHours(0, 0, 0, 0);
    dateObj.setDate(dateObj.getDate() - index);
    const dayStartMs = dateObj.getTime();
    const dayEndMs = dayStartMs + 24 * 60 * 60 * 1000;
    const dateKey = localDate(dateObj);
    const label = dateObj.toLocaleDateString(timeLocale, {
      weekday: "short",
      day: "numeric",
    });

    const blocks: Block[] = [];
    for (const entry of entries) {
      const startMs = Date.parse(entry.startedAt);
      if (Number.isNaN(startMs)) continue;

      if (entry.type === "sleep") {
        const endMs = entry.endedAt ? Date.parse(entry.endedAt) : nowMs;
        if (Number.isNaN(endMs)) continue;
        if (startMs >= dayEndMs || endMs <= dayStartMs) continue;
        const clampedStart = Math.max(dayStartMs, startMs);
        const clampedEnd = Math.min(dayEndMs, endMs);
        const leftPct = ((clampedStart - dayStartMs) / 86_400_000) * 100;
        const widthPct = Math.max(
          1.4,
          ((clampedEnd - clampedStart) / 86_400_000) * 100,
        );
        blocks.push({
          id: `${entry.id}-${dateKey}`,
          kind: "sleep",
          leftPct,
          widthPct,
          title: `${t("routineRhythmSleep")} · ${fmtClock(clampedStart)}–${fmtClock(clampedEnd)}`,
        });
      } else if (entry.type === "bottle" || entry.type === "breastfeed") {
        if (startMs < dayStartMs || startMs >= dayEndMs) continue;
        const leftPct = ((startMs - dayStartMs) / 86_400_000) * 100;
        const amountSuffix = entry.amountMl ? ` (${entry.amountMl} ml)` : "";
        blocks.push({
          id: `${entry.id}-${dateKey}`,
          kind: "feed",
          leftPct,
          widthPct: 1.6,
          title: `${t("routineRhythmFeed")} · ${fmtClock(startMs)}${amountSuffix}`,
        });
      } else if (entry.type === "diaper") {
        if (startMs < dayStartMs || startMs >= dayEndMs) continue;
        const leftPct = ((startMs - dayStartMs) / 86_400_000) * 100;
        blocks.push({
          id: `${entry.id}-${dateKey}`,
          kind: "diaper",
          leftPct,
          widthPct: 1.2,
          title: `${t("routineRhythmDiaper")} · ${fmtClock(startMs)}`,
        });
      }
    }

    return { dateKey, label, blocks };
  });

  const hasAnyBlocks = days.some((day) => day.blocks.length > 0);
  if (!hasAnyBlocks) return null;

  return (
    <details
      className="routine-rhythm-card"
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary className="routine-rhythm-summary">
        <div>
          <strong>{t("routineRhythmTitle")}</strong>
          <small>{t("routineRhythmHint")}</small>
        </div>
        <div className="routine-rhythm-summary-right">
          <div className="routine-rhythm-legend" aria-hidden="true">
            <span className="routine-legend-item is-sleep">
              <i /> {t("routineRhythmSleep")}
            </span>
            <span className="routine-legend-item is-feed">
              <i /> {t("routineRhythmFeed")}
            </span>
            <span className="routine-legend-item is-diaper">
              <i /> {t("routineRhythmDiaper")}
            </span>
          </div>
          <span className="disclosure-chevron" aria-hidden="true">
            ▾
          </span>
        </div>
      </summary>
      <div className="routine-rhythm-grid">
        <div className="routine-rhythm-axis" aria-hidden="true">
          <span />
          <div className="routine-rhythm-hours">
            <span>00</span>
            <span>06</span>
            <span>12</span>
            <span>18</span>
            <span>24</span>
          </div>
        </div>
        {days.map((day) => (
          <div className="routine-rhythm-row" key={day.dateKey}>
            <span className="routine-rhythm-day">{day.label}</span>
            <div className="routine-rhythm-track">
              {day.blocks.map((block) => (
                <span
                  key={block.id}
                  className={`routine-rhythm-block is-${block.kind}`}
                  style={{
                    left: `${block.leftPct.toFixed(2)}%`,
                    width: `${block.widthPct.toFixed(2)}%`,
                  }}
                  title={block.title}
                  aria-label={`${day.label}: ${block.title}`}
                  tabIndex={0}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
