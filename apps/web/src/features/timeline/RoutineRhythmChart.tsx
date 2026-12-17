import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatElapsed, localDate } from "./journalHelpers";
import type { Entry } from "./journalHelpers";

function isMobileViewportOrTouch(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(
    "(hover: none), (pointer: coarse), (max-width: 760px)",
  ).matches;
}

type Block = {
  id: string;
  entryId: string;
  kind: "sleep" | "feed" | "diaper";
  leftPct: number;
  widthPct: number;
  centerPct: number;
  title: string;
  kindLabel: string;
  timeText: string;
  detailText: string;
};

export function RoutineRhythmChart({
  entries,
  timeLocale,
  nowMs,
  onSelectEntry,
}: {
  entries: Entry[];
  timeLocale: string;
  nowMs: number;
  onSelectEntry?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(true);
  const [hovered, setHovered] = useState<{
    dayKey: string;
    dayLabel: string;
    block: Block;
  } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const lastPointerTypeRef = useRef<string | null>(null);
  const wasActiveOnPointerDownRef = useRef(false);

  useEffect(() => {
    if (!hovered) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        gridRef.current &&
        event.target instanceof Node &&
        !gridRef.current.contains(event.target)
      ) {
        setHovered(null);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
    };
  }, [hovered]);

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
        const durSec = Math.max(
          0,
          Math.floor((clampedEnd - clampedStart) / 1000),
        );
        const category =
          entry.details.category === "night"
            ? t("night", "Night")
            : entry.details.category === "nap"
              ? t("nap", "Nap")
              : "";
        const timeText = `${fmtClock(clampedStart)}–${entry.endedAt ? fmtClock(clampedEnd) : t("timeNowLabel", "Now")}`;
        const detailText = [formatElapsed(durSec), category]
          .filter(Boolean)
          .join(" · ");
        blocks.push({
          id: `${entry.id}-${dateKey}`,
          entryId: entry.id,
          kind: "sleep",
          leftPct,
          widthPct,
          centerPct: Math.min(92, Math.max(8, leftPct + widthPct / 2)),
          kindLabel: t("routineRhythmSleep"),
          timeText,
          detailText,
          title: `${t("routineRhythmSleep")} · ${timeText}${detailText ? ` (${detailText})` : ""}`,
        });
      } else if (entry.type === "bottle" || entry.type === "breastfeed") {
        if (startMs < dayStartMs || startMs >= dayEndMs) continue;
        const leftPct = ((startMs - dayStartMs) / 86_400_000) * 100;
        const timeText = fmtClock(startMs);
        let detailText: string;
        if (entry.type === "bottle") {
          const leftover =
            typeof entry.details.leftoverMl === "number"
              ? entry.details.leftoverMl
              : 0;
          const netMl =
            entry.amountMl != null
              ? Math.max(0, entry.amountMl - leftover)
              : null;
          const milkType =
            entry.details.milkType === "formula"
              ? t("formula")
              : entry.details.milkType === "mixed"
                ? t("mixedMilk")
                : "ASI";
          detailText = [netMl != null ? `${netMl} ml` : "", milkType]
            .filter(Boolean)
            .join(" · ");
        } else {
          const durMin = entry.durationSec
            ? Math.max(1, Math.round(entry.durationSec / 60))
            : null;
          detailText = [t("recordBreastfeed"), durMin ? `${durMin} min` : ""]
            .filter(Boolean)
            .join(" · ");
        }
        blocks.push({
          id: `${entry.id}-${dateKey}`,
          entryId: entry.id,
          kind: "feed",
          leftPct,
          widthPct: 1.6,
          centerPct: Math.min(92, Math.max(8, leftPct + 0.8)),
          kindLabel: t("routineRhythmFeed"),
          timeText,
          detailText,
          title: `${t("routineRhythmFeed")} · ${timeText}${detailText ? ` (${detailText})` : ""}`,
        });
      } else if (entry.type === "diaper") {
        if (startMs < dayStartMs || startMs >= dayEndMs) continue;
        const leftPct = ((startMs - dayStartMs) / 86_400_000) * 100;
        const timeText = fmtClock(startMs);
        const kindVal =
          typeof entry.details.kind === "string"
            ? t(`diaperKind_${entry.details.kind}`)
            : t("routineRhythmDiaper");
        const colorVal =
          typeof entry.details.color === "string" && entry.details.color
            ? t(`diaperColor_${entry.details.color}`)
            : "";
        const consistencyVal =
          typeof entry.details.consistency === "string" &&
          entry.details.consistency
            ? t(`consistency_${entry.details.consistency}`)
            : "";
        const detailText = [kindVal, colorVal, consistencyVal]
          .filter(Boolean)
          .join(" · ");
        blocks.push({
          id: `${entry.id}-${dateKey}`,
          entryId: entry.id,
          kind: "diaper",
          leftPct,
          widthPct: 1.4,
          centerPct: Math.min(92, Math.max(8, leftPct + 0.7)),
          kindLabel: t("routineRhythmDiaper"),
          timeText,
          detailText,
          title: `${t("routineRhythmDiaper")} · ${timeText}${detailText ? ` (${detailText})` : ""}`,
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
      <div
        ref={gridRef}
        className="routine-rhythm-grid"
        onMouseLeave={() => {
          if (lastPointerTypeRef.current !== "touch") {
            setHovered(null);
          }
        }}
      >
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
        {days.map((day) => {
          const dayHovered =
            hovered?.dayKey === day.dateKey ? hovered.block : null;
          return (
            <div className="routine-rhythm-row" key={day.dateKey}>
              <span className="routine-rhythm-day">{day.label}</span>
              <div className="routine-rhythm-track">
                {day.blocks.map((block) => {
                  const isActive = hovered?.block.id === block.id;
                  return (
                    <button
                      key={block.id}
                      type="button"
                      className={`routine-rhythm-block is-${block.kind}${isActive ? " is-hovered" : ""}`}
                      style={{
                        left: `${block.leftPct.toFixed(2)}%`,
                        width: `${block.widthPct.toFixed(2)}%`,
                      }}
                      aria-label={`${day.label}: ${block.title}`}
                      onPointerDown={(event) => {
                        lastPointerTypeRef.current = event.pointerType;
                        wasActiveOnPointerDownRef.current =
                          hovered?.block.id === block.id;
                      }}
                      onPointerEnter={(event) => {
                        if (event.pointerType === "mouse") {
                          lastPointerTypeRef.current = "mouse";
                          setHovered({
                            dayKey: day.dateKey,
                            dayLabel: day.label,
                            block,
                          });
                        }
                      }}
                      onMouseEnter={() => {
                        if (lastPointerTypeRef.current === "touch") return;
                        setHovered({
                          dayKey: day.dateKey,
                          dayLabel: day.label,
                          block,
                        });
                      }}
                      onFocus={() =>
                        setHovered({
                          dayKey: day.dateKey,
                          dayLabel: day.label,
                          block,
                        })
                      }
                      onBlur={() =>
                        setHovered((cur) =>
                          cur?.block.id === block.id ? null : cur,
                        )
                      }
                      onClick={() => {
                        const isTouchOrMobile =
                          lastPointerTypeRef.current === "touch" ||
                          isMobileViewportOrTouch();
                        if (isTouchOrMobile) {
                          if (wasActiveOnPointerDownRef.current) {
                            setHovered(null);
                          } else {
                            setHovered({
                              dayKey: day.dateKey,
                              dayLabel: day.label,
                              block,
                            });
                          }
                          wasActiveOnPointerDownRef.current = false;
                          return;
                        }
                        if (onSelectEntry) {
                          onSelectEntry(block.entryId);
                        } else {
                          setHovered({
                            dayKey: day.dateKey,
                            dayLabel: day.label,
                            block,
                          });
                        }
                      }}
                    />
                  );
                })}
                {dayHovered && (
                  <div
                    className={`routine-rhythm-tooltip is-${dayHovered.kind}`}
                    style={{ left: `${dayHovered.centerPct.toFixed(1)}%` }}
                    role="tooltip"
                  >
                    <div className="routine-rhythm-tooltip-head">
                      <span
                        className={`routine-tooltip-dot is-${dayHovered.kind}`}
                      />
                      <strong>{dayHovered.kindLabel}</strong>
                      <span className="routine-rhythm-tooltip-time">
                        {dayHovered.timeText}
                      </span>
                    </div>
                    {dayHovered.detailText && (
                      <div className="routine-rhythm-tooltip-detail">
                        {dayHovered.detailText}
                      </div>
                    )}
                    <div className="routine-rhythm-tooltip-day">
                      {day.label}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}
