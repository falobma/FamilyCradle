import { useState } from "react";
import { useTranslation } from "react-i18next";
import { OptionSelector } from "../../components/OptionSelector";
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

function recentDayOptions(
  t: (key: string, fallback?: string) => string,
  locale: string,
) {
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
      label = d.toLocaleDateString(locale, {
        weekday: "short",
        day: "numeric",
        month: "short",
      });
    }
    options.push({ value: val, label });
  }
  return options;
}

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
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const parts = parseDateTimeParts(value);
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const days = recentDayOptions(
    (key, fallback) => t(key, fallback ?? key),
    locale,
  );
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
            <strong>{t("timeNowLabel", "Sekarang")}</strong> ({parts.hour}:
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
            <OptionSelector
              aria-label={t("selectDate", "Tanggal")}
              title={t("selectDate", "Tanggal")}
              value={parts.date}
              onChange={(nextDate) => update({ date: nextDate })}
            >
              {!hasSelectedDay && (
                <option value={parts.date}>{parts.date}</option>
              )}
              {days.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </OptionSelector>
            <input
              type="time"
              className="clean-time-input"
              aria-label={label ?? t("time")}
              value={`${parts.hour}:${parts.minute}`}
              onChange={(e) => {
                const nextTime = e.currentTarget.value;
                if (/^\d{2}:\d{2}/.test(nextTime)) {
                  const [h, m] = nextTime.split(":");
                  update({
                    hour: pad2(Number(h ?? 0)),
                    minute: pad2(Number(m ?? 0)),
                  });
                }
              }}
              required
            />
          </div>
        </div>
      )}
    </div>
  );
}
