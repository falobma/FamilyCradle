import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DateFieldPicker } from "../../components/DateFieldPicker";
import { healthApi as api } from "../../lib/healthApi";

type MilestoneItem = {
  id: string;
  achieved: boolean;
  achievedOn: string | null;
  note: string | null;
  version: number;
  ageMonths: number;
  domain: string;
  textId: string;
  textEn: string;
  source: string;
  sourceUrl: string | null;
};

type MilestonesResponse = {
  ageMonths: number;
  isPremature: boolean;
  currentCheckpoint: number;
  previousCheckpoint: number | null;
  items: MilestoneItem[];
  skillLossInfo: string;
  sourceReviewRequired: boolean;
};

const domainTone: Record<string, string> = {
  cognitive: "is-cognitive",
  language_communication: "is-language",
  movement_physical: "is-movement",
  social_emotional: "is-social",
};

function todayDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function MilestonesTab({
  childId,
  childDob,
}: {
  childId: string;
  childDob: string;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage?.startsWith("id") ? "id" : "en";
  const [data, setData] = useState<MilestonesResponse | null>(null);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState<number | null>(
    null,
  );
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void api<MilestonesResponse>(`/api/children/${childId}/milestones`)
      .then((response) => {
        if (!active) return;
        setError("");
        setData(response);
        setSelectedCheckpoint(response.currentCheckpoint);
      })
      .catch((caught) => {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : t("requestError"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [childId, t]);

  async function updateMilestone(
    item: MilestoneItem,
    patch: {
      achieved: boolean;
      achievedOn?: string | null;
      note?: string | null;
    },
  ) {
    setBusyId(item.id);
    setError("");
    try {
      const updated = await api<{
        id: string;
        achieved: boolean;
        achievedOn: string | null;
        note: string | null;
        version: number;
      }>(`/api/children/${childId}/milestones/${item.id}`, "PATCH", {
        version: item.version,
        achieved: patch.achieved,
        ...(patch.achieved
          ? { achievedOn: patch.achievedOn ?? item.achievedOn ?? todayDate() }
          : { achievedOn: null }),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
      });
      setData((current) =>
        current
          ? {
              ...current,
              items: current.items.map((entry) =>
                entry.id === item.id
                  ? {
                      ...entry,
                      achieved: updated.achieved,
                      achievedOn: updated.achievedOn,
                      note: updated.note,
                      version: updated.version,
                    }
                  : entry,
              ),
            }
          : current,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("requestError"));
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !data) {
    return <p className="portal-loading">{t("loading")}</p>;
  }

  if (!data) {
    return error ? (
      <p className="portal-message portal-error" role="alert">
        {error}
      </p>
    ) : null;
  }

  const checkpoints = [
    ...new Set(data.items.map((item) => item.ageMonths)),
  ].sort((a, b) => a - b);
  const activeCheckpoint =
    selectedCheckpoint ?? data.currentCheckpoint ?? checkpoints[0] ?? 2;
  const visibleItems = data.items.filter(
    (item) => item.ageMonths === activeCheckpoint,
  );
  const doneCount = visibleItems.filter((item) => item.achieved).length;
  const progressPct =
    visibleItems.length > 0
      ? Math.round((doneCount / visibleItems.length) * 100)
      : 0;
  const progressStatus =
    progressPct >= 100 ? "complete" : progressPct >= 50 ? "amber" : "neutral";
  const domains = [...new Set(visibleItems.map((item) => item.domain))];

  return (
    <div className="health-card milestones-panel">
      <div className="milestones-header">
        <div className="milestones-header-top">
          <h3>{t("milestonesTitle")}</h3>
          <span className={`milestones-progress-badge is-${progressStatus}`}>
            {t("milestonesProgress", {
              done: doneCount,
              total: visibleItems.length,
            })}
          </span>
        </div>
        <div
          aria-label={t("milestonesTitle")}
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={progressPct}
          className={`health-progress ${progressStatus}`}
          role="meter"
        >
          <span style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}

      <div
        className="milestones-checkpoints"
        role="tablist"
        aria-label={t("milestonesTitle")}
      >
        {checkpoints.map((months) => {
          const isCurrent = months === data.currentCheckpoint;
          const cpItems = data.items.filter(
            (item) => item.ageMonths === months,
          );
          const cpDone = cpItems.filter((item) => item.achieved).length;
          const allDone = cpItems.length > 0 && cpDone === cpItems.length;
          return (
            <button
              key={months}
              type="button"
              role="tab"
              aria-selected={activeCheckpoint === months}
              className={`milestones-checkpoint-chip${
                isCurrent ? " is-current" : ""
              }${allDone ? " is-complete" : ""}`}
              onClick={() => setSelectedCheckpoint(months)}
            >
              <span>
                {isCurrent
                  ? t("milestonesCurrentCheckpoint", { months })
                  : t("milestonesMonthLabel", { months })}
              </span>
              {cpDone > 0 && (
                <span className="milestones-chip-count">
                  {allDone ? "✓" : `${cpDone}/${cpItems.length}`}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="milestones-domains">
        {domains.map((domain) => {
          const domainItems = visibleItems.filter(
            (item) => item.domain === domain,
          );
          const domainDone = domainItems.filter((item) => item.achieved).length;
          const tone = domainTone[domain] ?? "is-cognitive";
          return (
            <section
              className={`milestones-domain-group ${tone}`}
              key={domain}
            >
              <header className="milestones-domain-header">
                <span className={`milestones-domain-pill ${tone}`}>
                  {t(`milestoneDomain_${domain}`, { defaultValue: domain })}
                </span>
                <span className="milestones-domain-count">
                  {domainDone}/{domainItems.length}
                </span>
              </header>
              <ul className="milestones-list">
                {domainItems.map((item) => {
                  const noteValue =
                    noteDrafts[item.id] ?? item.note ?? "";
                  return (
                    <li
                      key={item.id}
                      className={`milestone-item${item.achieved ? " is-done" : ""}`}
                    >
                      <label className="milestone-check-row">
                        <input
                          className="milestone-checkbox"
                          type="checkbox"
                          checked={item.achieved}
                          disabled={busyId === item.id}
                          onChange={(event) =>
                            void updateMilestone(item, {
                              achieved: event.currentTarget.checked,
                            })
                          }
                        />
                        <span className="milestone-text">
                          {language === "id" ? item.textId : item.textEn}
                        </span>
                      </label>
                      {item.achieved && (
                        <div className="milestone-meta-row">
                          <label className="milestone-date-field">
                            <span>{t("milestonesAchievedOn")}</span>
                            <DateFieldPicker
                              min={childDob}
                              max={todayDate()}
                              value={item.achievedOn ?? ""}
                              title={t("milestonesAchievedOn")}
                              disabled={busyId === item.id}
                              onChange={(nextValue) =>
                                void updateMilestone(item, {
                                  achieved: true,
                                  achievedOn: nextValue || null,
                                })
                              }
                            />
                          </label>
                          <input
                            className="milestone-note-input"
                            type="text"
                            maxLength={240}
                            placeholder={t("milestonesNotePlaceholder")}
                            value={noteValue}
                            disabled={busyId === item.id}
                            onChange={(event) =>
                              setNoteDrafts((current) => ({
                                ...current,
                                [item.id]: event.currentTarget.value,
                              }))
                            }
                            onBlur={() => {
                              const trimmed = noteValue.trim() || null;
                              if (trimmed !== (item.note ?? null)) {
                                void updateMilestone(item, {
                                  achieved: true,
                                  note: trimmed,
                                });
                              }
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      {data.skillLossInfo && (
        <p className="health-warning milestones-skill-loss">
          {data.skillLossInfo}
        </p>
      )}
      <small className="portal-muted">{t("milestonesSourceNotice")}</small>
    </div>
  );
}
