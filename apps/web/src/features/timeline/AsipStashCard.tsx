import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIcon } from "../../components/ActivityIcon";
import type { Entry } from "./journalHelpers";

const FRIDGE_WINDOW_MS = 4 * 24 * 60 * 60 * 1000;

function readBaselineMl(familyId: string): number {
  try {
    const raw = localStorage.getItem(`familycradle.asipBaseline:${familyId}`);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
  } catch {
    return 0;
  }
}

function writeBaselineMl(familyId: string, value: number) {
  try {
    localStorage.setItem(
      `familycradle.asipBaseline:${familyId}`,
      String(Math.max(0, Math.round(value))),
    );
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export function AsipStashCard({
  visible,
  familyId,
  entries,
  serverNow,
  formatDateTime,
}: {
  visible: boolean;
  familyId: string;
  entries: Entry[];
  serverNow: number;
  formatDateTime: (value: string | Date) => string;
}) {
  const { t } = useTranslation();
  const [baselineMl, setBaselineMl] = useState(() => readBaselineMl(familyId));

  if (!visible) return null;

  const pumpingEntries = entries.filter(
    (entry) => entry.type === "pumping" && (entry.amountMl ?? 0) > 0,
  );
  const asipBottles = entries.filter(
    (entry) =>
      entry.type === "bottle" &&
      String(entry.details.milkType ?? "") === "asip",
  );

  if (pumpingEntries.length === 0 && asipBottles.length === 0 && baselineMl === 0) {
    return null;
  }

  const totalPumpedMl = pumpingEntries.reduce(
    (sum, entry) => sum + (entry.amountMl ?? 0),
    0,
  );
  const totalAsipUsedMl = asipBottles.reduce(
    (sum, entry) => sum + (entry.amountMl ?? 0),
    0,
  );
  const estimatedStashMl = Math.max(
    0,
    baselineMl + totalPumpedMl - totalAsipUsedMl,
  );
  const recentBags = [...pumpingEntries]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 5);

  return (
    <details className="journal-handover asip-stash-card">
      <summary className="asip-stash-summary">
        <div className="asip-stash-title-row">
          <span className="quick-activity-icon is-pumping" aria-hidden="true">
            <ActivityIcon kind="pumping" size={18} />
          </span>
          <div className="asip-stash-title-text">
            <strong>{t("asipStashTitle")}</strong>
            <small>
              {t("asipStashAvailable")}:{" "}
              <strong className="asip-stash-metric">{estimatedStashMl} ml</strong>
            </small>
          </div>
        </div>
        <span className="disclosure-chevron" aria-hidden="true">
          ▾
        </span>
      </summary>

      <div className="asip-stash-body">
        <div className="asip-stash-stats">
          <div className="asip-stat-pill">
            <span>{t("asipStashPumped")}</span>
            <strong>+{totalPumpedMl} ml</strong>
          </div>
          <div className="asip-stat-pill">
            <span>{t("asipStashUsed")}</span>
            <strong>-{totalAsipUsedMl} ml</strong>
          </div>
          <label className="asip-baseline-field" htmlFor="asip-baseline-ml">
            <span>{t("asipStashBaseline")}</span>
            <input
              id="asip-baseline-ml"
              name="asipBaselineMl"
              type="number"
              min={0}
              max={50000}
              step={10}
              value={baselineMl}
              onChange={(event) => {
                const next = Math.max(0, Number(event.currentTarget.value) || 0);
                setBaselineMl(next);
                writeBaselineMl(familyId, next);
              }}
            />
          </label>
        </div>

        <small className="portal-muted">{t("asipStashStorageHint")}</small>

        {recentBags.length > 0 && (
          <div className="asip-recent-bags">
            <span className="today-section-label">
              {t("asipStashRecentBags")}
            </span>
            <ul>
              {recentBags.map((bag) => {
                const ageMs = serverNow - Date.parse(bag.startedAt);
                const fridgeOk = ageMs <= FRIDGE_WINDOW_MS;
                return (
                  <li key={bag.id}>
                    <span>
                      <strong>{bag.amountMl ?? 0} ml</strong> ·{" "}
                      {formatDateTime(bag.startedAt)}
                    </span>
                    <span
                      className={`asip-age-badge ${fridgeOk ? "is-fridge" : "is-freezer"}`}
                    >
                      {t(fridgeOk ? "asipStashFridgeOk" : "asipStashFreezeCheck")}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
