import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeftIcon } from "../../components/ui/icons/chevron-left";
import { ChevronRightIcon } from "../../components/ui/icons/chevron-right";
import { localDate } from "./journalHelpers";

function formatDayPillLabel(
  isoDate: string,
  todayIso: string,
  locale: string,
  todayWord: string,
  yesterdayWord: string,
): { prefix: string | null; dateText: string } {
  const parsed = new Date(`${isoDate}T12:00:00`);
  const dateText = Number.isNaN(parsed.valueOf())
    ? isoDate
    : parsed.toLocaleDateString(locale, {
        weekday: "short",
        day: "numeric",
        month: "short",
      });
  if (isoDate === todayIso) {
    return { prefix: todayWord, dateText };
  }
  const y = new Date(`${todayIso}T12:00:00`);
  y.setDate(y.getDate() - 1);
  if (isoDate === localDate(y)) {
    return { prefix: yesterdayWord, dateText };
  }
  return { prefix: null, dateText };
}

function buildCalendarMonthDays(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: Array<{ date: string; day: number } | null> = [];
  for (let i = 0; i < startWeekday; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      date: `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      day: d,
    });
  }
  return cells;
}

export function SleekDateBar({
  selectedDate,
  todayIso,
  onSelectDate,
  hidden = false,
  allowClear = false,
  emptyLabel,
}: {
  selectedDate: string;
  todayIso: string;
  onSelectDate: (next: string | ((prev: string) => string)) => void;
  hidden?: boolean;
  allowClear?: boolean;
  emptyLabel?: string;
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const [calendarOpen, setCalendarOpen] = useState(false);
  const hasDate = Boolean(selectedDate);
  const anchorIso = selectedDate || todayIso;

  const [viewMonth, setViewMonth] = useState(() => {
    const parsed = new Date(`${anchorIso}T12:00:00`);
    return Number.isNaN(parsed.valueOf())
      ? { year: new Date().getFullYear(), month: new Date().getMonth() }
      : { year: parsed.getFullYear(), month: parsed.getMonth() };
  });
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!calendarOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        pickerRef.current &&
        !pickerRef.current.contains(event.target as Node)
      ) {
        setCalendarOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCalendarOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [calendarOpen]);

  const { prefix, dateText } = hasDate
    ? formatDayPillLabel(
        selectedDate,
        todayIso,
        locale,
        t("dayToday", "Today"),
        t("dayYesterday", "Yesterday"),
      )
    : { prefix: null, dateText: emptyLabel ?? t("allDatesLabel", "All dates") };

  const recentStrip = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(`${todayIso}T12:00:00`);
    d.setDate(d.getDate() - (6 - idx));
    const iso = localDate(d);
    return {
      iso,
      weekday: d.toLocaleDateString(locale, { weekday: "narrow" }),
      dayNum: d.getDate(),
    };
  });

  const calendarCells = buildCalendarMonthDays(viewMonth.year, viewMonth.month);
  const monthLabel = new Date(
    viewMonth.year,
    viewMonth.month,
    1,
  ).toLocaleDateString(locale, { month: "long", year: "numeric" });
  const weekdayHeaders =
    locale === "en-US"
      ? ["S", "M", "T", "W", "T", "F", "S"]
      : ["M", "S", "S", "R", "K", "J", "S"];

  return (
    <div className="sleek-date-bar-wrap" ref={pickerRef} hidden={hidden}>
      <div className="sleek-date-bar">
        {(!allowClear || hasDate) && (
          <button
            className="sleek-date-nav-btn"
            type="button"
            onClick={() =>
              onSelectDate((date) => {
                const base = date || todayIso;
                const d = new Date(`${base}T12:00:00`);
                d.setDate(d.getDate() - 1);
                return localDate(d);
              })
            }
            aria-label={t("previousDay")}
          >
            <ChevronLeftIcon size={17} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          className="sleek-date-trigger"
          aria-label={t("selectDate")}
          aria-expanded={calendarOpen}
          onClick={() => {
            const parsed = new Date(`${anchorIso}T12:00:00`);
            if (!Number.isNaN(parsed.valueOf())) {
              setViewMonth({
                year: parsed.getFullYear(),
                month: parsed.getMonth(),
              });
            }
            setCalendarOpen((prev) => !prev);
          }}
        >
          {prefix && <span className="sleek-date-prefix">{prefix}</span>}
          <span
            className={`sleek-date-text ${!hasDate ? "is-placeholder" : ""}`}
          >
            {dateText}
          </span>
          <span className="sleek-date-caret" aria-hidden="true">
            ▾
          </span>
        </button>

        {(!allowClear || hasDate) && (
          <button
            className="sleek-date-nav-btn"
            type="button"
            disabled={anchorIso >= todayIso}
            onClick={() =>
              onSelectDate((date) => {
                const base = date || todayIso;
                const d = new Date(`${base}T12:00:00`);
                d.setDate(d.getDate() + 1);
                const next = localDate(d);
                return next > todayIso ? todayIso : next;
              })
            }
            aria-label={t("nextDay")}
          >
            <ChevronRightIcon size={17} aria-hidden="true" />
          </button>
        )}

        {allowClear && hasDate && (
          <button
            className="sleek-date-clear-btn"
            type="button"
            aria-label={t("timelineClearSearch", "Clear")}
            onClick={() => {
              onSelectDate("");
              setCalendarOpen(false);
            }}
          >
            ✕
          </button>
        )}

        {!allowClear && hasDate && selectedDate !== todayIso && (
          <button
            className="sleek-today-chip"
            type="button"
            onClick={() => {
              onSelectDate(todayIso);
              setCalendarOpen(false);
            }}
          >
            {t("dayToday", "Today")}
          </button>
        )}
      </div>

      {calendarOpen && (
        <div
          className="sleek-date-popover"
          role="dialog"
          aria-label={t("selectDate")}
        >
          <div className="sleek-date-quick-strip">
            {recentStrip.map((item) => (
              <button
                key={item.iso}
                type="button"
                className={`sleek-strip-day ${item.iso === selectedDate ? "is-selected" : ""} ${item.iso === todayIso ? "is-today" : ""}`}
                onClick={() => {
                  onSelectDate(item.iso);
                  setCalendarOpen(false);
                }}
              >
                <span>{item.weekday}</span>
                <strong>{item.dayNum}</strong>
              </button>
            ))}
          </div>

          <div className="sleek-cal-header">
            <button
              type="button"
              className="sleek-cal-month-btn"
              aria-label={t("previousDay")}
              onClick={() =>
                setViewMonth((m) =>
                  m.month === 0
                    ? { year: m.year - 1, month: 11 }
                    : { year: m.year, month: m.month - 1 },
                )
              }
            >
              ‹
            </button>
            <strong>{monthLabel}</strong>
            <button
              type="button"
              className="sleek-cal-month-btn"
              aria-label={t("nextDay")}
              onClick={() =>
                setViewMonth((m) =>
                  m.month === 11
                    ? { year: m.year + 1, month: 0 }
                    : { year: m.year, month: m.month + 1 },
                )
              }
            >
              ›
            </button>
          </div>

          <div className="sleek-cal-weekdays" aria-hidden="true">
            {weekdayHeaders.map((w, i) => (
              <span key={i}>{w}</span>
            ))}
          </div>

          <div className="sleek-cal-grid">
            {calendarCells.map((cell, idx) =>
              cell ? (
                <button
                  key={cell.date}
                  type="button"
                  disabled={cell.date > todayIso}
                  className={`sleek-cal-cell ${cell.date === selectedDate ? "is-selected" : ""} ${cell.date === todayIso ? "is-today" : ""}`}
                  onClick={() => {
                    onSelectDate(cell.date);
                    setCalendarOpen(false);
                  }}
                >
                  {cell.day}
                </button>
              ) : (
                <span key={`empty-${idx}`} className="sleek-cal-empty" />
              ),
            )}
          </div>

          {allowClear && hasDate && (
            <button
              type="button"
              className="sleek-cal-clear-all"
              onClick={() => {
                onSelectDate("");
                setCalendarOpen(false);
              }}
            >
              {emptyLabel ?? t("allDatesLabel", "All dates")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
