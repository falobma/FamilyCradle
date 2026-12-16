import { useState } from "react";
import { useTranslation } from "react-i18next";
import { localDate, localDateTimeInput } from "./journalHelpers";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseDateTimeParts(value: string) {
  const fallback = localDateTimeInput(new Date());
  const source = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)
    ? value
    : fallback;
  const [datePart, timePart] = source.split("T");
  const [hourStr, minStr] = (timePart ?? "00:00").split(":");
  return {
    date: datePart ?? localDate(new Date()),
    hour: pad2(Number(hourStr ?? 0)),
    minute: pad2(Number(minStr ?? 0)),
  };
}

function recentDayOptions(t: (key: string, fallback?: string) => string) {
  const now = new Date();
  const options: Array<{ value: string; label: string }> = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const d = new Date(now);
    d.setDate(now.getDate() - offset);
    const val = localDate(d);
    let label: string;
    if (offset === 0) label = t("dayToday", "Hari ini");
    else if (offset === 1) label = t("dayYesterday", "Kemarin");
    else {
      label = d.toLocaleDateString("id-ID", {
        weekday: "short",
        day: "numeric",
        month: "short",
      });
    }
    options.push({ value: val, label });
  }
  return options;
}

const HOURS = Array.from({ length: 24 }, (_, i) => pad2(i));
const MINUTES = Array.from({ length: 60 }, (_, i) => pad2(i));

export function TimeFieldPicker({
  name,
  label,
  value,
  onChange,
  defaultExpanded = false,
  compactToggleLabel,
}: {
  name: string;
  label?: string;
  value: string;
  onChange: (next: string) => void;
  defaultExpanded?: boolean;
  compactToggleLabel?: string;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const parts = parseDateTimeParts(value);
  const days = recentDayOptions((key, fallback) => t(key, fallback ?? key));
  const hasSelectedDay = days.some((d) => d.value === parts.date);

  function update(
    next: Partial<{ date: string; hour: string; minute: string }>,
  ) {
    const d = next.date ?? parts.date;
    const h = next.hour ?? parts.hour;
    const m = next.minute ?? parts.minute;
    onChange(`${d}T${h}:${m}`);
  }

  return (
    <div className="clean-time-picker">
      <input
        type="hidden"
        name={name}
        value={`${parts.date}T${parts.hour}:${parts.minute}`}
      />
      {!expanded ? (
        <div className="clean-time-collapsed">
          <span className="clean-time-summary">
            {label ? `${label}: ` : ""}
            <strong>{t("timeNowLabel", "Sekarang")}</strong> ({parts.hour}.
            {parts.minute})
          </span>
          <button
            type="button"
            className="clean-time-toggle-link"
            onClick={() => setExpanded(true)}
          >
            {compactToggleLabel ?? t("otherTimeLink", "jam lain")}
          </button>
        </div>
      ) : (
        <div className="clean-time-expanded">
          <div className="clean-time-expanded-head">
            <span className="clean-time-label">{label ?? t("time")}</span>
            <button
              type="button"
              className="clean-time-toggle-link"
              onClick={() => {
                onChange(localDateTimeInput(new Date()));
                if (!defaultExpanded) setExpanded(false);
              }}
            >
              {t("timeChipNow", "Sekarang")}
            </button>
          </div>
          <div className="clean-time-select-row">
            <select
              aria-label={t("selectDate", "Tanggal")}
              value={parts.date}
              onChange={(e) => update({ date: e.currentTarget.value })}
            >
              {!hasSelectedDay && (
                <option value={parts.date}>{parts.date}</option>
              )}
              {days.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
            <div className="clean-time-hm">
              <select
                aria-label={t("hourLabel", "Jam")}
                value={parts.hour}
                onChange={(e) => update({ hour: e.currentTarget.value })}
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
              <span className="clean-time-colon" aria-hidden="true">
                :
              </span>
              <select
                aria-label={t("minuteLabel", "Menit")}
                value={parts.minute}
                onChange={(e) => update({ minute: e.currentTarget.value })}
              >
                {MINUTES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
