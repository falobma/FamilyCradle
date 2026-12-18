import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

type DateFieldPickerProps = {
  id?: string | undefined;
  name?: string | undefined;
  value?: string | undefined;
  defaultValue?: string | undefined;
  onChange?: ((value: string) => void) | undefined;
  min?: string | undefined;
  max?: string | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
  className?: string | undefined;
  title?: string | undefined;
  placeholder?: string | undefined;
  allowClear?: boolean | undefined;
  "aria-label"?: string | undefined;
  "aria-labelledby"?: string | undefined;
  "aria-describedby"?: string | undefined;
};

type PopoverPosition = {
  top: number;
  left: number;
  width: number;
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function getTodayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function getYesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

function parseIsoParts(
  iso: string | undefined,
): { year: number; month: number; day: number } | null {
  if (!iso || !ISO_DATE_RE.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  if (
    !Number.isInteger(y) ||
    !Number.isInteger(m) ||
    !Number.isInteger(d) ||
    m! < 1 ||
    m! > 12 ||
    d! < 1 ||
    d! > 31
  ) {
    return null;
  }
  return { year: y!, month: m! - 1, day: d! };
}

function buildCalendarMonthDays(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: Array<{ iso: string; day: number } | null> = [];
  for (let i = 0; i < startWeekday; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      iso: toIsoDate(year, monthIndex, d),
      day: d,
    });
  }
  return cells;
}

function isMobileSheetMode(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(
    "(max-width: 760px), (hover: none) and (pointer: coarse)",
  ).matches;
}

function isOutOfBounds(iso: string, min?: string, max?: string): boolean {
  if (min && ISO_DATE_RE.test(min) && iso < min) return true;
  if (max && ISO_DATE_RE.test(max) && iso > max) return true;
  return false;
}

function isMonthDisabled(
  year: number,
  monthIndex: number,
  min?: string,
  max?: string,
): boolean {
  const firstIso = toIsoDate(year, monthIndex, 1);
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const lastIso = toIsoDate(year, monthIndex, lastDay);
  if (min && ISO_DATE_RE.test(min) && lastIso < min) return true;
  if (max && ISO_DATE_RE.test(max) && firstIso > max) return true;
  return false;
}

function formatTriggerDisplay(iso: string, locale: string): string {
  const parts = parseIsoParts(iso);
  if (!parts) return iso;
  const date = new Date(parts.year, parts.month, parts.day);
  return date.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function DateFieldPicker({
  id,
  name,
  value,
  defaultValue,
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  className,
  title,
  placeholder,
  allowClear,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
}: DateFieldPickerProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(
    () => defaultValue ?? "",
  );
  const currentValue = isControlled ? value : uncontrolledValue;

  const todayIso = getTodayIso();
  const yesterdayIso = getYesterdayIso();

  const initialAnchor = useMemo(() => {
    const parsed =
      parseIsoParts(currentValue) ??
      parseIsoParts(
        max && ISO_DATE_RE.test(max) && todayIso > max
          ? max
          : min && ISO_DATE_RE.test(min) && todayIso < min
            ? min
            : todayIso,
      );
    return parsed
      ? { year: parsed.year, month: parsed.month }
      : { year: new Date().getFullYear(), month: new Date().getMonth() };
  }, [currentValue, min, max, todayIso]);

  const [open, setOpen] = useState(false);
  const [mobileMode, setMobileMode] = useState(false);
  const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);
  const [derivedTitle, setDerivedTitle] = useState("");
  const [viewMonth, setViewMonth] = useState(initialAnchor);
  const [pickerMode, setPickerMode] = useState<"days" | "monthYear">("days");

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const activeYearRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  // Keep uncontrolled value in sync if enclosing form is reset
  useEffect(() => {
    if (isControlled) return;
    const form = triggerRef.current?.closest("form");
    if (!form) return;
    const onReset = () => setUncontrolledValue(defaultValue ?? "");
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [isControlled, defaultValue]);

  const computePopoverPos = useCallback((): PopoverPosition | null => {
    const trigger = triggerRef.current;
    if (!trigger) return null;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 6;
    const width = Math.min(vw - margin * 2, Math.max(304, Math.min(328, rect.width)));
    const estimatedHeight = 372;
    const left = Math.max(margin, Math.min(rect.left, vw - width - margin));
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const top = openUp
      ? Math.max(margin, rect.top - estimatedHeight - gap)
      : Math.min(vh - margin - estimatedHeight, rect.bottom + gap);
    return { top: Math.max(margin, top), left, width };
  }, []);

  const close = (returnFocus = true) => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    setOpen(false);
    setPickerMode("days");
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  };

  const openPicker = () => {
    if (disabled) return;
    const mobile = isMobileSheetMode();
    setMobileMode(mobile);
    setPopoverPos(mobile ? null : computePopoverPos());

    const anchor =
      parseIsoParts(currentValue) ??
      parseIsoParts(
        max && ISO_DATE_RE.test(max) && todayIso > max
          ? max
          : min && ISO_DATE_RE.test(min) && todayIso < min
            ? min
            : todayIso,
      );
    if (anchor) {
      setViewMonth({ year: anchor.year, month: anchor.month });
    }
    setPickerMode("days");

    if (!title && !ariaLabel && triggerRef.current) {
      const parentLabel = triggerRef.current.closest("label");
      if (parentLabel) {
        let labelText = "";
        for (const node of Array.from(parentLabel.childNodes)) {
          if (node === triggerRef.current || node.contains(triggerRef.current)) {
            break;
          }
          if (
            node.nodeType === Node.TEXT_NODE ||
            node instanceof HTMLElement
          ) {
            labelText += node.textContent ?? "";
          }
        }
        setDerivedTitle(labelText.trim());
      }
    }

    setOpen(true);
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
  }, [open]);

  useEffect(() => {
    if (!open || mobileMode) return;
    const updatePosition = () => setPopoverPos(computePopoverPos());
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, mobileMode, computePopoverPos]);

  useEffect(() => {
    if (pickerMode === "monthYear") {
      activeYearRef.current?.scrollIntoView({
        block: "nearest",
        inline: "center",
      });
    }
  }, [pickerMode]);

  const commitValue = (nextIso: string) => {
    if (!isControlled) {
      setUncontrolledValue(nextIso);
    }
    onChange?.(nextIso);
    close(true);
  };

  const canClear = allowClear ?? !required;
  const calendarCells = useMemo(
    () => buildCalendarMonthDays(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month],
  );

  const weekdayHeaders = useMemo(() => {
    // Sunday (Jan 4, 2026) .. Saturday (Jan 10, 2026)
    return Array.from({ length: 7 }, (_, i) =>
      new Date(2026, 0, 4 + i).toLocaleDateString(locale, {
        weekday: "short",
      }),
    );
  }, [locale]);

  const shortMonths = useMemo(
    () =>
      Array.from({ length: 12 }, (_, m) =>
        new Date(2026, m, 1).toLocaleDateString(locale, { month: "short" }),
      ),
    [locale],
  );

  const monthYearLabel = useMemo(
    () =>
      new Date(viewMonth.year, viewMonth.month, 1).toLocaleDateString(locale, {
        month: "long",
        year: "numeric",
      }),
    [viewMonth.year, viewMonth.month, locale],
  );

  const yearChoices = useMemo(() => {
    const todayYear = new Date().getFullYear();
    const minParsed = parseIsoParts(min);
    const maxParsed = parseIsoParts(max);
    const startYear = minParsed
      ? Math.min(minParsed.year, viewMonth.year)
      : Math.min(todayYear - 10, viewMonth.year - 2);
    const endYear = maxParsed
      ? Math.max(maxParsed.year, viewMonth.year)
      : Math.max(todayYear + 5, viewMonth.year + 2);
    const years: number[] = [];
    for (let y = endYear; y >= startYear; y -= 1) {
      years.push(y);
    }
    return years;
  }, [min, max, viewMonth.year]);

  const prevMonthTarget =
    viewMonth.month === 0
      ? { year: viewMonth.year - 1, month: 11 }
      : { year: viewMonth.year, month: viewMonth.month - 1 };
  const nextMonthTarget =
    viewMonth.month === 11
      ? { year: viewMonth.year + 1, month: 0 }
      : { year: viewMonth.year, month: viewMonth.month + 1 };

  const prevMonthDisabled =
    pickerMode === "days" &&
    isMonthDisabled(prevMonthTarget.year, prevMonthTarget.month, min, max);
  const nextMonthDisabled =
    pickerMode === "days" &&
    isMonthDisabled(nextMonthTarget.year, nextMonthTarget.month, min, max);

  const todayDisabled = isOutOfBounds(todayIso, min, max);
  const yesterdayDisabled = isOutOfBounds(yesterdayIso, min, max);

  const sheetHeading =
    title || ariaLabel || derivedTitle || t("selectDate", "Select date");

  const visibleLabel = currentValue
    ? formatTriggerDisplay(currentValue, locale)
    : (placeholder ?? t("selectDate", "Select date"));

  const overlay = open
    ? createPortal(
        <dialog
          ref={dialogRef}
          className={`fc-option-dialog fc-date-dialog ${mobileMode ? "is-sheet" : "is-popover"}`}
          style={
            !mobileMode && popoverPos
              ? {
                  top: `${popoverPos.top}px`,
                  left: `${popoverPos.left}px`,
                  width: `${popoverPos.width}px`,
                }
              : undefined
          }
          aria-labelledby={mobileMode ? titleId : undefined}
          aria-label={!mobileMode ? sheetHeading : undefined}
          onCancel={(event) => {
            event.preventDefault();
            event.stopPropagation();
            close(true);
          }}
          onClick={(event) => {
            if (event.target === dialogRef.current) {
              close(true);
            }
          }}
        >
          <div className="fc-option-panel fc-date-panel">
            {mobileMode && (
              <>
                <div className="fc-option-sheet-handle" aria-hidden="true" />
                <div className="fc-option-sheet-header">
                  <strong id={titleId} className="fc-option-sheet-title">
                    {sheetHeading}
                  </strong>
                  <button
                    type="button"
                    className="fc-option-close"
                    aria-label={t("close")}
                    onClick={() => close(true)}
                  >
                    ✕
                  </button>
                </div>
              </>
            )}

            <div className="fc-date-body">
              <div className="fc-date-nav">
                <button
                  type="button"
                  className="fc-date-nav-btn"
                  disabled={prevMonthDisabled}
                  aria-label={t("previousDay", "Previous")}
                  onClick={() => {
                    if (pickerMode === "monthYear") {
                      setViewMonth((m) => ({ ...m, year: m.year - 1 }));
                    } else {
                      setViewMonth(prevMonthTarget);
                    }
                  }}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className={`fc-date-month-trigger${pickerMode === "monthYear" ? " is-active" : ""}`}
                  aria-expanded={pickerMode === "monthYear"}
                  onClick={() =>
                    setPickerMode((mode) =>
                      mode === "days" ? "monthYear" : "days",
                    )
                  }
                >
                  <span>{monthYearLabel}</span>
                  <svg
                    className="fc-date-month-caret"
                    width="13"
                    height="13"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path
                      fillRule="evenodd"
                      d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  className="fc-date-nav-btn"
                  disabled={nextMonthDisabled}
                  aria-label={t("nextDay", "Next")}
                  onClick={() => {
                    if (pickerMode === "monthYear") {
                      setViewMonth((m) => ({ ...m, year: m.year + 1 }));
                    } else {
                      setViewMonth(nextMonthTarget);
                    }
                  }}
                >
                  ›
                </button>
              </div>

              {pickerMode === "days" ? (
                <>
                  <div className="fc-date-weekdays" aria-hidden="true">
                    {weekdayHeaders.map((w, idx) => (
                      <span key={idx}>{w}</span>
                    ))}
                  </div>
                  <div className="fc-date-grid" role="grid">
                    {calendarCells.map((cell, idx) => {
                      if (!cell) {
                        return (
                          <span
                            key={`empty-${idx}`}
                            className="fc-date-empty"
                            aria-hidden="true"
                          />
                        );
                      }
                      const cellDisabled = isOutOfBounds(cell.iso, min, max);
                      const isSelected = cell.iso === currentValue;
                      const isToday = cell.iso === todayIso;
                      return (
                        <button
                          key={cell.iso}
                          type="button"
                          disabled={cellDisabled}
                          aria-pressed={isSelected}
                          aria-label={formatTriggerDisplay(cell.iso, locale)}
                          data-date={cell.iso}
                          className={`fc-date-cell${isSelected ? " is-selected" : ""}${isToday ? " is-today" : ""}`}
                          onClick={() => commitValue(cell.iso)}
                        >
                          {cell.day}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="fc-date-jump">
                  <div className="fc-date-years" role="group" aria-label="Year">
                    {yearChoices.map((yr) => {
                      const active = yr === viewMonth.year;
                      return (
                        <button
                          key={yr}
                          ref={active ? activeYearRef : undefined}
                          type="button"
                          aria-pressed={active}
                          className={`fc-date-year-pill${active ? " is-selected" : ""}`}
                          onClick={() =>
                            setViewMonth((m) => ({ ...m, year: yr }))
                          }
                        >
                          {yr}
                        </button>
                      );
                    })}
                  </div>
                  <div className="fc-date-months">
                    {shortMonths.map((label, monthIdx) => {
                      const active = monthIdx === viewMonth.month;
                      const monthDisabled = isMonthDisabled(
                        viewMonth.year,
                        monthIdx,
                        min,
                        max,
                      );
                      return (
                        <button
                          key={label}
                          type="button"
                          disabled={monthDisabled}
                          aria-pressed={active}
                          className={`fc-date-month-pill${active ? " is-selected" : ""}`}
                          onClick={() => {
                            setViewMonth((m) => ({ ...m, month: monthIdx }));
                            setPickerMode("days");
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="fc-date-footer">
                <div className="fc-date-footer-left">
                  {canClear && currentValue && (
                    <button
                      type="button"
                      className="fc-date-clear-btn"
                      onClick={() => commitValue("")}
                    >
                      {t("clear", "Clear")}
                    </button>
                  )}
                </div>
                <div className="fc-date-footer-right">
                  {!yesterdayDisabled && (
                    <button
                      type="button"
                      className="fc-date-quick-btn"
                      onClick={() => commitValue(yesterdayIso)}
                    >
                      {t("dayYesterday", "Yesterday")}
                    </button>
                  )}
                  {!todayDisabled && (
                    <button
                      type="button"
                      className="fc-date-today-btn"
                      onClick={() => commitValue(todayIso)}
                    >
                      {t("dayToday", "Today")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </dialog>,
        document.body,
      )
    : null;

  return (
    <span className="fc-date-field-wrap">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-required={required || undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        className={`fc-option-trigger fc-date-trigger${open ? " is-open" : ""}${!currentValue ? " is-placeholder" : ""}${className ? ` ${className}` : ""}`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (open) close(true);
          else openPicker();
        }}
        onKeyDown={(event) => {
          if (
            event.key === "ArrowDown" ||
            event.key === "Enter" ||
            event.key === " "
          ) {
            event.preventDefault();
            openPicker();
          }
        }}
      >
        <span className="fc-option-trigger-label">{visibleLabel}</span>
        <svg
          className="fc-date-trigger-icon"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="18" rx="4" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </button>
      {name && (
        <input
          type="text"
          className="fc-date-hidden-input"
          name={name}
          value={currentValue}
          onChange={() => {}}
          required={required}
          tabIndex={-1}
          aria-hidden="true"
          onInvalid={(event) => {
            event.preventDefault();
            openPicker();
          }}
        />
      )}
      {overlay}
    </span>
  );
}
