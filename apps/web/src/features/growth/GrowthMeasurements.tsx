import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { CreateGrowthTargetSchema } from "@familycradle/shared";
import {
  getCachedHealth,
  healthApi,
  HealthRequestError,
} from "../../lib/healthApi";
import { encodeGrowthPhoto } from "../../lib/growth-photo";
import type { GrowthTarget } from "../../lib/growth-trends";
import {
  daysAgoDate,
  localDate,
  measurementFields,
  numericValue,
} from "./growthHelpers";
import type { Child, GrowthData } from "./growthHelpers";
import { GrowthMeasurementForm } from "./GrowthMeasurementForm";
import type { TrackableModule } from "@familycradle/shared";
import {
  GrowthEditMeasurementForm,
  GrowthPhotoDialog,
} from "./GrowthMeasurementModal";
import { GrowthTargetsSection } from "./GrowthTargetsSection";
import { PediatricianReportSection } from "./PediatricianReportSection";
import type { ReportVisitType } from "./PediatricianReportSection";

const GrowthTrends = lazy(() => import("./GrowthTrends"));

export function GrowthMeasurements({
  child,
  revision = 0,
  onSaved,
  showTrends = false,
  historyOnly = false,
  enabledModules,
}: {
  child: Child;
  revision?: number;
  onSaved?: () => Promise<void>;
  showTrends?: boolean;
  historyOnly?: boolean;
  enabledModules?: TrackableModule[] | undefined;
}) {
  return (
    <ChildGrowthMeasurements
      key={child.id}
      child={child}
      revision={revision}
      onSaved={onSaved}
      showTrends={showTrends}
      historyOnly={historyOnly}
      enabledModules={enabledModules}
    />
  );
}

function ChildGrowthMeasurements({
  child,
  revision,
  onSaved,
  showTrends,
  historyOnly,
  enabledModules,
}: {
  child: Child;
  revision: number;
  onSaved: (() => Promise<void>) | undefined;
  showTrends: boolean;
  historyOnly: boolean;
  enabledModules?: TrackableModule[] | undefined;
}) {
  const { t, i18n } = useTranslation();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const path = `/api/children/${child.id}/growth`;
  const [data, setData] = useState<GrowthData | null>(() =>
    getCachedHealth<GrowthData>(path),
  );
  const [loading, setLoading] = useState(() => !getCachedHealth<GrowthData>(path));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [editing, setEditing] = useState<GrowthData["items"][number] | null>(
    null,
  );
  const [conflict, setConflict] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [openPhotoId, setOpenPhotoId] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState(false);
  const photoDialogRef = useRef<HTMLDialogElement>(null);
  const photoDialogTitleId = useId();
  const [measurementOpen, setMeasurementOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportRangeDays, setReportRangeDays] = useState<7 | 14 | 30 | null>(
    30,
  );
  const [reportVisitType, setReportVisitType] =
    useState<ReportVisitType>("auto");
  const [reportFrom, setReportFrom] = useState(() => daysAgoDate(30));
  const [reportTo, setReportTo] = useState(() => localDate());
  const canSharePdf =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    typeof File !== "undefined" &&
    (() => {
      try {
        return navigator.canShare({
          files: [
            new File([], "FamilyCradle-doctor-summary.pdf", {
              type: "application/pdf",
            }),
          ],
        });
      } catch {
        return false;
      }
    })();
  function applyReportPreset(days: 7 | 14 | 30) {
    setReportRangeDays(days);
    setReportFrom(daysAgoDate(days));
    setReportTo(localDate());
  }
  function handleVisitTypeChange(nextType: ReportVisitType) {
    setReportVisitType(nextType);
    if (nextType === "sick" && reportRangeDays === 30) {
      applyReportPreset(7);
    }
  }
  const measurementDialogRef = useRef<HTMLDialogElement>(null);
  const measurementDialogTitleId = useId();

  useEffect(() => {
    const dialog = photoDialogRef.current;
    if (!dialog) return;
    if (openPhotoId && !dialog.open) dialog.showModal();
    else if (!openPhotoId && dialog.open) dialog.close();
  }, [openPhotoId]);

  useEffect(() => {
    const dialog = measurementDialogRef.current;
    if (!dialog) return;
    if (measurementOpen && !dialog.open) dialog.showModal();
    else if (!measurementOpen && dialog.open) dialog.close();
  }, [measurementOpen]);

  function closeMeasurement() {
    if (busy) return;
    setMeasurementOpen(false);
    setSelectedPhoto(null);
    setError("");
  }

  function showPhoto(id: string) {
    setPhotoError(false);
    setOpenPhotoId(id);
  }

  useEffect(() => {
    if (editing) return;
    let cancelled = false;
    healthApi<GrowthData>(path)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setError("");
          setRefreshFailed(false);
        }
      })
      .catch((requestError: unknown) => {
        if (!cancelled) {
          setRefreshFailed(true);
          setError(
            requestError instanceof Error
              ? requestError.message
              : tRef.current("requestError"),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, revision, retry, editing]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setError("");
    setNotice("");
    let payload: Record<string, unknown>;
    try {
      payload = {
        id: crypto.randomUUID(),
        ...measurementFields(form, t),
      };
    } catch (validationError) {
      setError(
        validationError instanceof Error
          ? validationError.message
          : t("requestError"),
      );
      return;
    }

    setBusy(true);
    try {
      if (selectedPhoto) {
        try {
          payload.photo = await encodeGrowthPhoto(selectedPhoto);
        } catch {
          setError(t("growthPhotoInvalid"));
          return;
        }
      }
      try {
        await healthApi(path, "POST", payload);
      } catch (requestError) {
        if (
          !(requestError instanceof HealthRequestError) ||
          requestError.code !== "CONFIRM_REQUIRED"
        ) {
          throw requestError;
        }
        const percent = requestError.details?.percentChange ?? 0;
        const days = requestError.details?.days ?? 0;
        if (!window.confirm(t("growthConfirm", { percent, days }))) return;
        await healthApi(path, "POST", { ...payload, confirmLargeChange: true });
      }
      formElement.reset();
      setSelectedPhoto(null);
      setMeasurementOpen(false);
      setNotice(t("growthSaved"));
      setData(await healthApi<GrowthData>(path));
      await onSaved?.();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function updateMeasurement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setError("");
    setNotice("");
    setConflict(false);
    let payload: ReturnType<typeof measurementFields> & { version: number };
    try {
      payload = {
        ...measurementFields(new FormData(event.currentTarget), t),
        version: editing.version,
      };
    } catch (validationError) {
      setError(
        validationError instanceof Error
          ? validationError.message
          : t("requestError"),
      );
      return;
    }
    setBusy(true);
    let updated = false;
    try {
      const itemPath = `${path}/${editing.id}`;
      try {
        await healthApi(itemPath, "PATCH", payload);
      } catch (requestError) {
        if (
          !(requestError instanceof HealthRequestError) ||
          requestError.code !== "CONFIRM_REQUIRED"
        )
          throw requestError;
        const percent = requestError.details?.percentChange ?? 0;
        const days = requestError.details?.days ?? 0;
        if (!window.confirm(t("growthConfirm", { percent, days }))) return;
        await healthApi(itemPath, "PATCH", {
          ...payload,
          confirmLargeChange: true,
        });
      }
      updated = true;
      setEditing(null);
      setNotice(t("growthUpdated"));
      setData(await healthApi<GrowthData>(path));
      await onSaved?.();
    } catch (requestError) {
      if (updated) {
        setRefreshFailed(true);
        setError(t("growthRefreshFailed"));
        return;
      }
      const isConflict =
        requestError instanceof HealthRequestError &&
        (requestError.code === "CONFLICT" || requestError.code === "NOT_FOUND");
      setConflict(isConflict);
      setError(
        isConflict
          ? t("growthMeasurementConflict")
          : requestError instanceof Error
            ? requestError.message
            : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteMeasurement(item: GrowthData["items"][number]) {
    if (
      !window.confirm(
        t(item.hasPhoto ? "growthDeletePhotoConfirm" : "growthDeleteConfirm", {
          date: item.measuredAt,
        }),
      )
    )
      return;
    setError("");
    setNotice("");
    setConflict(false);
    setBusy(true);
    let deleted = false;
    try {
      await healthApi(`${path}/${item.id}`, "DELETE", {
        version: item.version,
      });
      deleted = true;
      if (editing?.id === item.id) setEditing(null);
      setNotice(t("growthDeleted"));
      setData(await healthApi<GrowthData>(path));
      await onSaved?.();
    } catch (requestError) {
      if (deleted) {
        setRefreshFailed(true);
        setError(t("growthRefreshFailed"));
        return;
      }
      const isConflict =
        requestError instanceof HealthRequestError &&
        (requestError.code === "CONFLICT" || requestError.code === "NOT_FOUND");
      setConflict(isConflict);
      setError(
        isConflict
          ? t("growthMeasurementConflict")
          : requestError instanceof Error
            ? requestError.message
            : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveTarget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setError("");
    setNotice("");
    let payload: ReturnType<typeof CreateGrowthTargetSchema.parse>;
    try {
      const weightMin = numericValue(
        form.get("weightMin"),
        t("growthWeightMin"),
      );
      const weightMax = numericValue(
        form.get("weightMax"),
        t("growthWeightMax"),
      );
      const lengthMin = numericValue(
        form.get("lengthMin"),
        t("growthLengthMin"),
      );
      const lengthMax = numericValue(
        form.get("lengthMax"),
        t("growthLengthMax"),
      );
      if (
        (
          [
            [weightMin, 1000],
            [weightMax, 1000],
            [lengthMin, 10],
            [lengthMax, 10],
          ] as const
        ).some(
          ([value, factor]) =>
            value !== null &&
            Math.abs(value * factor - Math.round(value * factor)) > 1e-7,
        )
      ) {
        throw new Error(t("growthTargetPrecision"));
      }
      const result = CreateGrowthTargetSchema.safeParse({
        id: crypto.randomUUID(),
        targetDate: form.get("targetDate"),
        weightMinG: weightMin === null ? null : Math.round(weightMin * 1000),
        weightMaxG: weightMax === null ? null : Math.round(weightMax * 1000),
        lengthMinMm: lengthMin === null ? null : Math.round(lengthMin * 10),
        lengthMaxMm: lengthMax === null ? null : Math.round(lengthMax * 10),
      });
      if (
        !result.success ||
        (weightMin !== null && weightMax !== null && weightMin > weightMax) ||
        (lengthMin !== null && lengthMax !== null && lengthMin > lengthMax)
      ) {
        throw new Error(t("growthTargetInvalid"));
      }
      payload = result.data;
    } catch (validationError) {
      setError(
        validationError instanceof Error
          ? validationError.message
          : t("requestError"),
      );
      return;
    }
    setBusy(true);
    try {
      await healthApi(
        `/api/children/${child.id}/growth-targets`,
        "POST",
        payload,
      );
      formElement.reset();
      setData(await healthApi<GrowthData>(path));
      setNotice(t("growthTargetSaved"));
      await onSaved?.();
    } catch (requestError) {
      setError(
        requestError instanceof HealthRequestError &&
          requestError.code === "CONFLICT"
          ? t("growthTargetConflict")
          : requestError instanceof Error
            ? requestError.message
            : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeTarget(target: GrowthTarget) {
    if (
      !window.confirm(
        t("growthTargetRemoveConfirm", { date: target.targetDate }),
      )
    )
      return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await healthApi(
        `/api/children/${child.id}/growth-targets/${target.id}`,
        "DELETE",
        { version: target.version },
      );
      setData(await healthApi<GrowthData>(path));
      setNotice(t("growthTargetRemoved"));
      await onSaved?.();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function downloadReport(
    event: FormEvent<HTMLFormElement>,
    mode: "download" | "share" = "download",
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sections = form.getAll("sections").map(String);
    setReportBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/children/${child.id}/report.pdf`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          from: String(form.get("from") ?? ""),
          to: String(form.get("to") ?? ""),
          language: i18n.resolvedLanguage === "id" ? "id" : "en",
          visitType: reportVisitType,
          note: String(form.get("note") ?? "").trim() || undefined,
          sections,
        }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "object" &&
          payload.error !== null &&
          "message" in payload.error &&
          typeof payload.error.message === "string"
            ? payload.error.message
            : t("requestError");
        throw new Error(message);
      }
      const blob = await response.blob();
      const filename = "FamilyCradle-doctor-summary.pdf";
      if (mode === "share" && canSharePdf) {
        const pdfFile = new File([blob], filename, { type: "application/pdf" });
        try {
          await navigator.share({
            title: `${t("doctorSummary")} - ${child.name}`,
            files: [pdfFile],
          });
          setReportOpen(false);
          setNotice(t("reportShared"));
          return;
        } catch (shareError) {
          if (
            shareError instanceof DOMException &&
            shareError.name === "AbortError"
          ) {
            return;
          }
          // Fall through to download on unsupported share error
        }
      }
      const file = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = file;
      link.download = filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(file), 60_000);
      setReportOpen(false);
      setNotice(t("reportReady"));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setReportBusy(false);
    }
  }

  const measurementForm = (
    <GrowthMeasurementForm
      child={child}
      showTrends={showTrends}
      measurementDialogTitleId={measurementDialogTitleId}
      busy={busy}
      error={error}
      selectedPhoto={selectedPhoto}
      onSelectPhoto={setSelectedPhoto}
      onClose={closeMeasurement}
      onSubmit={save}
    />
  );

  return (
    <div className="health-card growth-page-card">
      <div className="growth-page-toolbar">
        <h3>{t("growthTitle")}</h3>
        {showTrends && !historyOnly && data && (
          <div className="growth-measurement-actions">
            <button
              className="portal-primary growth-add-measurement"
              type="button"
              onClick={() => {
                setError("");
                setMeasurementOpen(true);
              }}
            >
              {t("addMeasurement")}
            </button>
            <button
              className="portal-secondary growth-report-trigger"
              type="button"
              aria-expanded={reportOpen}
              onClick={() => setReportOpen((open) => !open)}
            >
              {t("doctorSummary")}
            </button>
          </div>
        )}
      </div>
      {showTrends && reportOpen && (
        <PediatricianReportSection
          reportBusy={reportBusy}
          reportRangeDays={reportRangeDays}
          reportVisitType={reportVisitType}
          reportFrom={reportFrom}
          reportTo={reportTo}
          enabledModules={enabledModules}
          canSharePdf={canSharePdf}
          onApplyPreset={applyReportPreset}
          onVisitTypeChange={handleVisitTypeChange}
          onFromChange={(value) => {
            setReportFrom(value);
            setReportRangeDays(null);
          }}
          onToChange={(value) => {
            setReportTo(value);
            setReportRangeDays(null);
          }}
          onClose={() => setReportOpen(false)}
          onSubmit={downloadReport}
        />
      )}
      {error && !editing && !measurementOpen && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}
      {error && (!data || refreshFailed) && (
        <button
          className="portal-secondary"
          type="button"
          onClick={() => setRetry((value) => value + 1)}
        >
          {t("retry")}
        </button>
      )}
      {conflict && !editing && (
        <button
          className="portal-secondary"
          type="button"
          onClick={() => {
            setEditing(null);
            setConflict(false);
            setRetry((value) => value + 1);
          }}
        >
          {t("growthReloadDiscard")}
        </button>
      )}
      {notice && (
        <div className="portal-message portal-notice growth-inline-notice" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="growth-notice-dismiss"
            aria-label={t("cancel")}
            onClick={() => setNotice("")}
          >
            ×
          </button>
        </div>
      )}
      {loading && !data && (
        <div className="health-skeleton" role="status" aria-busy="true">
          <span className="sr-only">{t("loading")}</span>
          <div className="health-skeleton-card">
            <div className="health-skeleton-line is-short" />
            <div className="health-skeleton-line is-wide" />
            <div className="health-skeleton-line is-medium" />
          </div>
        </div>
      )}
      {data && (
        <>
          {showTrends && (
            <Suspense
              fallback={
                <div className="health-skeleton" role="status" aria-busy="true">
                  <span className="sr-only">{t("loading")}</span>
                  <div className="health-skeleton-card">
                    <div className="health-skeleton-line is-short" />
                    <div className="health-skeleton-line is-wide" />
                  </div>
                </div>
              }
            >
              <GrowthTrends
                birthDate={child.dateOfBirth}
                sex={child.sex}
                birth={data.birthPoint}
                measurements={data.items}
                targets={data.targets}
                childId={child.id}
                onOpenPhoto={showPhoto}
              />
            </Suspense>
          )}
          {!historyOnly && (
            <div className="growth-birth-strip">
              <span className="growth-birth-label">{t("birthPoint")}</span>
              <strong>
                {data.birthPoint.weightG} g
                {data.birthPoint.lengthMm !== null &&
                  ` · ${(data.birthPoint.lengthMm / 10).toFixed(1)} cm`}
                {data.birthPoint.headCircMm !== null &&
                  ` · ${(data.birthPoint.headCircMm / 10).toFixed(1)} cm`}
              </strong>
            </div>
          )}
          {!historyOnly &&
            (showTrends ? (
              <dialog
                ref={measurementDialogRef}
                className="journal-detail-dialog growth-measurement-dialog"
                aria-labelledby={measurementDialogTitleId}
                onCancel={(event) => {
                  event.preventDefault();
                  closeMeasurement();
                }}
              >
                {measurementOpen && measurementForm}
              </dialog>
            ) : (
              measurementForm
            ))}
          {data.items.length === 0 && <p>{t("noGrowthMeasurements")}</p>}
          <ul className="health-list">
            {(historyOnly ? [...data.items].reverse() : data.items).map(
              (item) => (
                <li key={item.id}>
                  <strong>{item.measuredAt}</strong>
                  {item.weightG !== null && (
                    <span>
                      {t("weightKg")}: {(item.weightG / 1000).toFixed(2)}
                    </span>
                  )}
                  {item.lengthMm !== null && (
                    <span>
                      {t("lengthCm")}: {(item.lengthMm / 10).toFixed(1)}
                    </span>
                  )}
                  {item.headCircMm !== null && (
                    <span>
                      {t("headCircumference")}:{" "}
                      {(item.headCircMm / 10).toFixed(1)}
                    </span>
                  )}
                  {item.previousWeightDeltaG !== null && (
                    <small>
                      {t("growthDelta", {
                        delta: item.previousWeightDeltaG,
                        days: item.daysSincePrevious,
                        perDay: item.averageWeightDeltaGPerDay ?? 0,
                      })}
                    </small>
                  )}
                  {historyOnly && editing?.id !== item.id && (
                    <div className="health-actions">
                      <button
                        className="portal-secondary"
                        type="button"
                        disabled={busy || editing !== null || refreshFailed}
                        onClick={() => {
                          setError("");
                          setNotice("");
                          setConflict(false);
                          setEditing(item);
                        }}
                      >
                        {t("editChild")}
                      </button>
                      <button
                        className="portal-secondary"
                        type="button"
                        disabled={busy || editing !== null || refreshFailed}
                        onClick={() => void deleteMeasurement(item)}
                      >
                        {t("growthDelete")}
                      </button>
                    </div>
                  )}
                  {historyOnly && editing?.id === item.id && (
                    <GrowthEditMeasurementForm
                      child={child}
                      editing={editing}
                      busy={busy}
                      error={error}
                      conflict={conflict}
                      onDiscardConflict={() => {
                        setEditing(null);
                        setConflict(false);
                        setRetry((value) => value + 1);
                      }}
                      onCancel={() => {
                        setEditing(null);
                        setError("");
                        setConflict(false);
                      }}
                      onSubmit={updateMeasurement}
                    />
                  )}
                  {item.note && <small>{item.note}</small>}
                  {item.hasPhoto && (
                    <button
                      className="portal-secondary"
                      type="button"
                      onClick={() => showPhoto(item.id)}
                    >
                      {t("growthPhotoViewDate", { date: item.measuredAt })}
                    </button>
                  )}
                  <small>
                    {t("createdBy")} {item.createdByName}
                    {item.updatedByName !== item.createdByName &&
                      ` · ${t("editedBy")} ${item.updatedByName}`}
                  </small>
                </li>
              ),
            )}
          </ul>
          {showTrends && (
            <GrowthTargetsSection
              child={child}
              targets={data.targets}
              busy={busy}
              onSaveTarget={saveTarget}
              onRemoveTarget={removeTarget}
            />
          )}
        </>
      )}
      <GrowthPhotoDialog
        dialogRef={photoDialogRef}
        titleId={photoDialogTitleId}
        openPhotoId={openPhotoId}
        photoPath={path}
        photoError={photoError}
        onPhotoError={() => setPhotoError(true)}
        onClose={() => setOpenPhotoId(null)}
      />
    </div>
  );
}
