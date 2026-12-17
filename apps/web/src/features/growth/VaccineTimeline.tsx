import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { DateFieldPicker } from "../../components/DateFieldPicker";
import { OptionSelector } from "../../components/OptionSelector";

export type TimelineVaccineItem = {
  id: string;
  definitionId: string | null;
  vaccineCode: string;
  customName: string | null;
  doseLabelId: string;
  doseLabelEn: string;
  category: "core" | "annual" | "optional_endemic" | "custom";
  dueDate: string;
  windowEndDate: string;
  givenDate: string | null;
  givenPlace: string | null;
  batchNumber: string | null;
  note: string | null;
  statusOverride: "skipped" | null;
  followOptional: boolean;
  isCustom: boolean;
  version: number;
  status: "skipped" | "done" | "upcoming" | "due_soon" | "due" | "late";
  dueOffset?: string | null;
  windowEndOffset?: string | null;
  notesId: string | null;
  notesEn: string | null;
  comboHintId: string | null;
  comboHintEn: string | null;
};

type StatusFilter = "all" | "done" | "late" | "soon" | "upcoming";

type AgeGroup = {
  key: string;
  sortOrder: number;
  pillLabel: string;
  headingLabel: string;
  items: TimelineVaccineItem[];
};

function parseOffsetToGroup(
  item: TimelineVaccineItem,
  dateOfBirth: string,
  isId: boolean,
): { key: string; sortOrder: number; pillLabel: string; headingLabel: string } {
  const offset = item.dueOffset ?? "";
  if (offset === "P0D") {
    return {
      key: "birth",
      sortOrder: 0,
      pillLabel: isId ? "Lahir" : "Birth",
      headingLabel: isId ? "Lahir (< 24 jam)" : "Birth (< 24 hrs)",
    };
  }
  const mMatch = /^P(\d+)M$/.exec(offset);
  if (mMatch) {
    const months = Number(mMatch[1]);
    return {
      key: `m${months}`,
      sortOrder: months * 30,
      pillLabel: isId ? `${months} bln` : `${months} mo`,
      headingLabel: isId
        ? `${months} bulan`
        : `${months} month${months === 1 ? "" : "s"}`,
    };
  }
  const yMatch = /^P(\d+)Y$/.exec(offset);
  if (yMatch) {
    const years = Number(yMatch[1]);
    const months = years * 12;
    return {
      key: `m${months}`,
      sortOrder: months * 30,
      pillLabel: isId ? `${years} thn` : `${years} yr`,
      headingLabel: isId
        ? `${years} tahun`
        : `${years} year${years === 1 ? "" : "s"}`,
    };
  }
  // Derive from dueDate - dateOfBirth for custom or other offsets
  const diffDays = Math.max(
    0,
    Math.round(
      (Date.parse(`${item.dueDate}T00:00:00Z`) -
        Date.parse(`${dateOfBirth}T00:00:00Z`)) /
        86_400_000,
    ),
  );
  if (diffDays <= 7) {
    return {
      key: "birth",
      sortOrder: 0,
      pillLabel: isId ? "Lahir" : "Birth",
      headingLabel: isId ? "Lahir (< 24 jam)" : "Birth (< 24 hrs)",
    };
  }
  const approxMonths = Math.max(1, Math.round(diffDays / 30.4375));
  return {
    key: `m${approxMonths}`,
    sortOrder: approxMonths * 30,
    pillLabel: isId ? `${approxMonths} bln` : `${approxMonths} mo`,
    headingLabel: isId
      ? `${approxMonths} bulan`
      : `${approxMonths} month${approxMonths === 1 ? "" : "s"}`,
  };
}

function formatReadableDate(isoDate: string, locale: string): string {
  const parsed = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(parsed.valueOf())) return isoDate;
  return parsed.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function matchesStatusFilter(
  status: TimelineVaccineItem["status"],
  filter: StatusFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "done") return status === "done";
  if (filter === "late") return status === "late";
  if (filter === "soon") return status === "due" || status === "due_soon";
  if (filter === "upcoming") return status === "upcoming";
  return true;
}

function groupNodeState(
  items: TimelineVaccineItem[],
): "done" | "late" | "soon" | "upcoming" {
  if (items.every((i) => i.status === "done" || i.status === "skipped"))
    return "done";
  if (items.some((i) => i.status === "late")) return "late";
  if (items.some((i) => i.status === "due" || i.status === "due_soon"))
    return "soon";
  return "upcoming";
}

export function VaccineTimeline({
  childName,
  childDob,
  items,
  options,
  counts,
  language,
  dateLocale,
  todayDate,
  busy,
  customVaccineOpen,
  onToggleCustomVaccine,
  onSaveCustomVaccine,
  onSwitchOption,
  onUpdateVaccine,
  onDeleteCustomVaccine,
}: {
  childName: string;
  childDob: string;
  items: TimelineVaccineItem[];
  options: Record<string, string>;
  counts: { done: number; total: number; late: number; optional: number };
  language: "id" | "en";
  dateLocale: string;
  todayDate: string;
  busy: boolean;
  customVaccineOpen: boolean;
  onToggleCustomVaccine: () => void;
  onSaveCustomVaccine: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  onSwitchOption: (group: string, value: string) => Promise<void>;
  onUpdateVaccine: (
    vaccine: TimelineVaccineItem,
    action: string,
    extra?: Record<string, unknown>,
  ) => Promise<void>;
  onDeleteCustomVaccine: (vaccine: TimelineVaccineItem) => Promise<void>;
}) {
  const { t } = useTranslation();
  const isId = language === "id";
  const [selectedAgeKey, setSelectedAgeKey] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [showOptional, setShowOptional] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [detailTarget, setDetailTarget] = useState<TimelineVaccineItem | null>(
    null,
  );
  const [detailMode, setDetailMode] = useState<"done" | "reschedule">("done");

  const routineItems = useMemo(
    () => items.filter((v) => v.category !== "optional_endemic"),
    [items],
  );
  const optionalItems = useMemo(
    () => items.filter((v) => v.category === "optional_endemic"),
    [items],
  );

  const visibleBaseItems = showOptional ? items : routineItems;

  const ageGroups = useMemo<AgeGroup[]>(() => {
    const map = new Map<string, AgeGroup>();
    for (const item of visibleBaseItems) {
      const meta = parseOffsetToGroup(item, childDob, isId);
      const existing = map.get(meta.key);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(meta.key, { ...meta, items: [item] });
      }
    }
    return [...map.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  }, [visibleBaseItems, childDob, isId]);

  const filteredGroups = useMemo(() => {
    return ageGroups
      .filter((g) => selectedAgeKey === "all" || g.key === selectedAgeKey)
      .map((g) => ({
        ...g,
        items: g.items.filter((v) =>
          matchesStatusFilter(v.status, statusFilter),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [ageGroups, selectedAgeKey, statusFilter]);

  const soonCount = routineItems.filter(
    (v) => v.status === "due" || v.status === "due_soon",
  ).length;
  const upcomingCount = routineItems.filter(
    (v) => v.status === "upcoming",
  ).length;
  const progressPct =
    counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;

  async function submitDetailForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detailTarget) return;
    const form = new FormData(event.currentTarget);
    if (detailMode === "done") {
      await onUpdateVaccine(detailTarget, "mark_done", {
        givenDate: form.get("givenDate") || todayDate,
        givenPlace: form.get("givenPlace") || null,
        batchNumber: form.get("batchNumber") || null,
        note: form.get("note") || null,
      });
    } else {
      await onUpdateVaccine(detailTarget, "reschedule", {
        dueDate: form.get("dueDate"),
        windowEndDate: form.get("windowEndDate") || detailTarget.windowEndDate,
      });
    }
    setDetailTarget(null);
  }

  return (
    <div className="vaccine-timeline-shell">
      {/* Header Hero */}
      <div className="vaccine-timeline-hero">
        <div className="vaccine-timeline-hero-top">
          <div>
            <h2>
              {t("vaccineChildHeading", {
                defaultValue: "Imunisasi {{name}}",
                name: childName,
              })}
            </h2>
            <p className="vaccine-timeline-progress-text">
              {t("vaccineRoutineProgress", {
                defaultValue:
                  "{{done}} dari {{total}} imunisasi rutin sudah dilakukan",
                done: counts.done,
                total: counts.total,
              })}
            </p>
          </div>
          <div className="vaccine-hero-actions">
            <button
              type="button"
              className="portal-inline-button"
              onClick={() => setShowOptions((v) => !v)}
            >
              ⚙️ {t("vaccineOptionsBtn", "Jadwal")}
            </button>
            <button
              type="button"
              className="portal-inline-button"
              onClick={onToggleCustomVaccine}
            >
              + {t("addCustomVaccineShort", "Tambah")}
            </button>
          </div>
        </div>
        <div
          className="vaccine-progress-bar"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ width: `${progressPct}%` }} />
        </div>
        <p className="vaccine-timeline-disclaimer">{t("vaccineDisclaimer")}</p>

        {showOptions && (
          <div className="health-option-row vaccine-options-panel">
            <label>
              {t("dtpSchedule")}
              <OptionSelector
                value={options.DTP_SCHEDULE ?? "2-3-4"}
                title={t("dtpSchedule")}
                onChange={(next) => void onSwitchOption("DTP_SCHEDULE", next)}
              >
                <option value="2-3-4">2–3–4</option>
                <option value="2-4-6">2–4–6</option>
              </OptionSelector>
            </label>
            <label>
              {t("rotavirusProduct")}
              <OptionSelector
                value={options.ROTA_PRODUCT ?? "RV1"}
                title={t("rotavirusProduct")}
                onChange={(next) => void onSwitchOption("ROTA_PRODUCT", next)}
              >
                <option value="RV1">RV1</option>
                <option value="RV5">RV5</option>
              </OptionSelector>
            </label>
            {optionalItems.length > 0 && (
              <label className="clean-checkbox-label">
                <input
                  type="checkbox"
                  checked={showOptional}
                  onChange={(e) => setShowOptional(e.currentTarget.checked)}
                />
                {t("optionalEndemicVaccines")} ({optionalItems.length})
              </label>
            )}
          </div>
        )}

        {customVaccineOpen && (
          <form
            className="health-form vaccine-custom-form"
            onSubmit={onSaveCustomVaccine}
          >
            <label>
              {t("vaccineName")}
              <input maxLength={80} name="name" required />
            </label>
            <label>
              {t("doseLabel")}
              <input maxLength={60} name="doseLabel" required />
            </label>
            <div className="portal-form-row">
              <label>
                {t("dueDate")}
                <DateFieldPicker
                  min={childDob}
                  name="dueDate"
                  title={t("dueDate")}
                  required
                />
              </label>
              <label>
                {t("windowEndDate")}
                <DateFieldPicker
                  min={childDob}
                  name="windowEndDate"
                  title={t("windowEndDate")}
                  required
                />
              </label>
            </div>
            <label>
              {t("note")}
              <textarea maxLength={500} name="note" />
            </label>
            <button className="portal-primary" disabled={busy}>
              {t("save")}
            </button>
          </form>
        )}
      </div>

      {/* Horizontal Age Filter Pills */}
      <div
        className="vaccine-age-pills"
        role="tablist"
        aria-label={t("vaccineAgeFilter", "Filter usia imunisasi")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedAgeKey === "all"}
          className={`vaccine-age-pill ${selectedAgeKey === "all" ? "is-active" : ""}`}
          onClick={() => setSelectedAgeKey("all")}
        >
          {t("all", "Semua")}
        </button>
        {ageGroups.map((group) => (
          <button
            key={group.key}
            type="button"
            role="tab"
            aria-selected={selectedAgeKey === group.key}
            className={`vaccine-age-pill ${selectedAgeKey === group.key ? "is-active" : ""}`}
            onClick={() => setSelectedAgeKey(group.key)}
          >
            {group.pillLabel}
          </button>
        ))}
      </div>

      {/* Status Filter Pills */}
      <div
        className="vaccine-status-filters"
        role="group"
        aria-label={t("vaccineStatusFilter", "Status imunisasi")}
      >
        <button
          type="button"
          className={`vaccine-status-chip is-done ${statusFilter === "done" ? "is-selected" : ""}`}
          aria-pressed={statusFilter === "done"}
          onClick={() =>
            setStatusFilter((s) => (s === "done" ? "all" : "done"))
          }
        >
          ✓ {t("vaccineFilterDone", "Sudah")} ({counts.done})
        </button>
        <button
          type="button"
          className={`vaccine-status-chip is-late ${statusFilter === "late" ? "is-selected" : ""}`}
          aria-pressed={statusFilter === "late"}
          onClick={() =>
            setStatusFilter((s) => (s === "late" ? "all" : "late"))
          }
        >
          ⚠ {t("vaccineFilterLate", "Terlambat")} ({counts.late})
        </button>
        <button
          type="button"
          className={`vaccine-status-chip is-soon ${statusFilter === "soon" ? "is-selected" : ""}`}
          aria-pressed={statusFilter === "soon"}
          onClick={() =>
            setStatusFilter((s) => (s === "soon" ? "all" : "soon"))
          }
        >
          🕒 {t("vaccineFilterSoon", "Segera")} ({soonCount})
        </button>
        <button
          type="button"
          className={`vaccine-status-chip is-upcoming ${statusFilter === "upcoming" ? "is-selected" : ""}`}
          aria-pressed={statusFilter === "upcoming"}
          onClick={() =>
            setStatusFilter((s) => (s === "upcoming" ? "all" : "upcoming"))
          }
        >
          ○ {t("vaccineFilterUpcoming", "Nanti")} ({upcomingCount})
        </button>
      </div>

      {/* Vertical Timeline */}
      {filteredGroups.length === 0 ? (
        <p className="portal-muted vaccine-timeline-empty">
          {t(
            "vaccineEmptyFilter",
            "Tidak ada jadwal imunisasi untuk filter ini.",
          )}
        </p>
      ) : (
        <div className="vaccine-vertical-timeline">
          {filteredGroups.map((group) => {
            const nodeState = groupNodeState(group.items);
            return (
              <div key={group.key} className="vaccine-milestone-section">
                <div className="vaccine-milestone-header">
                  <span
                    className={`vaccine-timeline-node is-${nodeState}`}
                    aria-hidden="true"
                  >
                    {nodeState === "done"
                      ? "✓"
                      : nodeState === "late"
                        ? "!"
                        : nodeState === "soon"
                          ? "🕒"
                          : "○"}
                  </span>
                  <h3 className="vaccine-milestone-title">
                    {group.headingLabel}
                  </h3>
                </div>

                <div className="vaccine-milestone-cards">
                  {group.items.map((vaccine) => {
                    const label = isId
                      ? vaccine.doseLabelId
                      : vaccine.doseLabelEn;
                    const note = isId ? vaccine.notesId : vaccine.notesEn;
                    const statusBadge =
                      vaccine.status === "done"
                        ? {
                            cls: "is-done",
                            text: `✓ ${t("vaccineBadgeDone", "Sudah diberikan")}`,
                          }
                        : vaccine.status === "late"
                          ? {
                              cls: "is-late",
                              text: `⚠ ${t("vaccineBadgeLate", "Terlambat")}`,
                            }
                          : vaccine.status === "due"
                            ? {
                                cls: "is-due-now",
                                text: `! ${t("vaccineBadgeDueNow", "Waktunya sekarang")}`,
                              }
                            : vaccine.status === "due_soon"
                              ? {
                                  cls: "is-soon",
                                  text: `ⓘ ${t("vaccineBadgeSoon", "Segera")}`,
                                }
                              : vaccine.status === "skipped"
                                ? {
                                    cls: "is-upcoming",
                                    text: t(
                                      "vaccineStatus_skipped",
                                      "Dilewati",
                                    ),
                                  }
                                : {
                                    cls: "is-upcoming",
                                    text: `○ ${t("vaccineBadgeUpcoming", "Nanti")}`,
                                  };

                    return (
                      <article
                        key={vaccine.id}
                        className={`vaccine-timeline-card is-${vaccine.status}`}
                      >
                        <div className="vaccine-card-top">
                          <span
                            className={`vaccine-card-badge ${statusBadge.cls}`}
                          >
                            {statusBadge.text}
                          </span>
                          <span className="vaccine-card-state-mini">
                            {vaccine.status === "done"
                              ? vaccine.givenDate
                                ? formatReadableDate(
                                    vaccine.givenDate,
                                    dateLocale,
                                  )
                                : "✓"
                              : `○ ${t("vaccineNotYet", "belum")}`}
                          </span>
                        </div>

                        <h4 className="vaccine-card-title">{label}</h4>
                        <p className="vaccine-card-window">
                          {t("vaccineWindowText", {
                            defaultValue:
                              "Jadwal sejak {{from}}, masih boleh sampai {{to}}",
                            from: formatReadableDate(
                              vaccine.dueDate,
                              dateLocale,
                            ),
                            to: formatReadableDate(
                              vaccine.windowEndDate,
                              dateLocale,
                            ),
                          })}
                        </p>
                        {note && <p className="vaccine-card-note">{note}</p>}
                        {vaccine.givenPlace && (
                          <p className="vaccine-card-meta">
                            📍 {vaccine.givenPlace}
                            {vaccine.batchNumber
                              ? ` · Batch ${vaccine.batchNumber}`
                              : ""}
                          </p>
                        )}

                        <div className="vaccine-card-actions">
                          {vaccine.status !== "done" ? (
                            <>
                              <button
                                type="button"
                                className="vaccine-primary-cta"
                                disabled={busy}
                                onClick={() =>
                                  void onUpdateVaccine(vaccine, "mark_done", {
                                    givenDate: todayDate,
                                  })
                                }
                              >
                                {t(
                                  "vaccineMarkGivenCta",
                                  "Catat sudah diberikan",
                                )}
                              </button>
                              <div className="vaccine-secondary-row">
                                <button
                                  type="button"
                                  className="portal-inline-button"
                                  disabled={busy}
                                  onClick={() => {
                                    setDetailMode("done");
                                    setDetailTarget(vaccine);
                                  }}
                                >
                                  {t(
                                    "vaccineOtherDateDetails",
                                    "Tanggal lain / detail",
                                  )}
                                </button>
                                <button
                                  type="button"
                                  className="portal-inline-button"
                                  disabled={busy}
                                  onClick={() => {
                                    setDetailMode("reschedule");
                                    setDetailTarget(vaccine);
                                  }}
                                >
                                  {t("reschedule")}
                                </button>
                                {vaccine.isCustom && (
                                  <button
                                    type="button"
                                    className="portal-inline-button"
                                    disabled={busy}
                                    onClick={() =>
                                      void onDeleteCustomVaccine(vaccine)
                                    }
                                  >
                                    {t("delete")}
                                  </button>
                                )}
                              </div>
                            </>
                          ) : (
                            <div className="vaccine-secondary-row">
                              <button
                                type="button"
                                className="portal-inline-button"
                                disabled={busy}
                                onClick={() => {
                                  setDetailMode("done");
                                  setDetailTarget(vaccine);
                                }}
                              >
                                {t("edit", "Ubah detail")}
                              </button>
                              <button
                                type="button"
                                className="portal-inline-button"
                                disabled={busy}
                                onClick={() =>
                                  void onUpdateVaccine(vaccine, "undo_done")
                                }
                              >
                                {t("undoDone")}
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightweight Detail / Reschedule Modal */}
      {detailTarget && (
        <div
          className="vaccine-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailTarget(null);
          }}
        >
          <div className="vaccine-modal-card" role="dialog" aria-modal="true">
            <header className="vaccine-modal-head">
              <h3>
                {isId ? detailTarget.doseLabelId : detailTarget.doseLabelEn}
              </h3>
              <button
                type="button"
                className="poop-sheet-close"
                aria-label={t("close")}
                onClick={() => setDetailTarget(null)}
              >
                ✕
              </button>
            </header>
            <form className="health-form" onSubmit={submitDetailForm}>
              {detailMode === "done" ? (
                <>
                  <label>
                    {t("givenDate")}
                    <DateFieldPicker
                      name="givenDate"
                      title={t("givenDate")}
                      min={childDob}
                      max={todayDate}
                      defaultValue={detailTarget.givenDate ?? todayDate}
                      required
                    />
                  </label>
                  <label>
                    {t("givenPlace")}
                    <input
                      name="givenPlace"
                      maxLength={80}
                      defaultValue={detailTarget.givenPlace ?? ""}
                    />
                  </label>
                  <label>
                    {t("batchNumber")}
                    <input
                      name="batchNumber"
                      maxLength={40}
                      defaultValue={detailTarget.batchNumber ?? ""}
                    />
                  </label>
                  <label>
                    {t("note")}
                    <textarea
                      name="note"
                      maxLength={500}
                      defaultValue={detailTarget.note ?? ""}
                    />
                  </label>
                </>
              ) : (
                <>
                  <label>
                    {t("dueDate")}
                    <DateFieldPicker
                      name="dueDate"
                      title={t("dueDate")}
                      min={childDob}
                      defaultValue={detailTarget.dueDate}
                      required
                    />
                  </label>
                  <label>
                    {t("windowEndDate")}
                    <DateFieldPicker
                      name="windowEndDate"
                      title={t("windowEndDate")}
                      min={childDob}
                      defaultValue={detailTarget.windowEndDate}
                      required
                    />
                  </label>
                </>
              )}
              <div className="vaccine-modal-actions">
                <button
                  type="button"
                  className="portal-secondary"
                  onClick={() => setDetailTarget(null)}
                >
                  {t("cancel")}
                </button>
                <button
                  type="submit"
                  className="portal-primary"
                  disabled={busy}
                >
                  {t("save")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
