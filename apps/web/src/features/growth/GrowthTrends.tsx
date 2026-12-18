import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  analyzeGrowthSeries,
  compareTarget,
  growthChartData,
  growthChartDomain,
  growthSeries,
  growthTimeTicks,
  growthYDomain,
  measurementAge,
  percentileFromZ,
  targetRanges,
  weightForLengthDomain,
  wflChartData,
  withNormalBand,
  zScoreAtPoint,
} from "../../lib/growth-trends";
import type {
  GrowthPoint,
  GrowthTarget,
  TargetRange,
  WeightForLengthPoint,
} from "../../lib/growth-trends";
import {
  indonesianReference,
  weightForLengthReference,
} from "../../lib/indonesian-growth-reference";

type Props = {
  birthDate: string;
  sex: "male" | "female";
  birth: {
    weightG: number;
    lengthMm: number | null;
    headCircMm?: number | null;
  };
  measurements: Array<{
    id: string;
    measuredAt: string;
    createdAt: string;
    weightG: number | null;
    lengthMm: number | null;
    headCircMm?: number | null;
    hasPhoto: boolean;
  }>;
  targets: GrowthTarget[];
  childId: string;
  onOpenPhoto: (id: string) => void;
};

function PhotoPreview({
  childId,
  photoId,
  label,
  onOpenPhoto,
}: {
  childId: string;
  photoId: string;
  label: string;
  onOpenPhoto: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  return (
    <button
      className="growth-photo-preview"
      type="button"
      onClick={() => onOpenPhoto(photoId)}
      aria-label={label}
    >
      {failed ? (
        <span>{t("growthPhotoLoadError")}</span>
      ) : (
        <img
          className="growth-photo-thumbnail"
          src={`/api/children/${childId}/growth/${photoId}/photo`}
          alt=""
          onError={() => setFailed(true)}
        />
      )}
      {t("growthPhotoView")}
    </button>
  );
}

function TrendChart({
  title,
  unit,
  points,
  targets,
  reference,
  birthDate,
  childId,
  onOpenPhoto,
}: {
  title: string;
  unit: "kg" | "cm" | "kg/m²";
  points: GrowthPoint[];
  targets: TargetRange[];
  reference: ReturnType<typeof indonesianReference>;
  birthDate: string;
  childId: string;
  onOpenPhoto: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const date = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const latest = points.at(-1);
  const previous = points.at(-2);
  const latestAge = latest ? measurementAge(birthDate, latest.time) : null;
  const delta = latest && previous ? latest.value - previous.value : null;
  const analyzed = analyzeGrowthSeries(points, reference);
  const latestAnalysis = analyzed.at(-1) ?? null;
  const latestReference =
    latest && reference.length > 0
      ? reference.reduce((closest, row) =>
          Math.abs(row.time - latest.time) <
          Math.abs(closest.time - latest.time)
            ? row
            : closest,
        )
      : null;
  const latestZScore = latestAnalysis?.zScore ?? null;
  const latestPercentile = latestAnalysis?.percentile ?? null;
  const formatVelocity = (
    perDay: number | null,
    perMonth: number | null,
  ): string => {
    if (perDay === null || perMonth === null) return "—";
    if (unit === "kg") {
      const gPerDay = perDay * 1000;
      return `${gPerDay >= 0 ? "+" : ""}${Math.round(gPerDay)} ${t("growthVelocityGPerDay")}`;
    }
    if (unit === "kg/m²") {
      return `${perMonth >= 0 ? "+" : ""}${perMonth.toFixed(2)} ${unit}`;
    }
    return `${perMonth >= 0 ? "+" : ""}${perMonth.toFixed(1)} ${t("growthVelocityCmPerMonth")}`;
  };
  const signedDelta =
    delta === null ? "" : `${delta > 0 ? "+" : ""}${number.format(delta)}`;
  const ageLabel = (time: number) => {
    const age = measurementAge(birthDate, time);
    if (!age) return t("growthAgeBeforeBirth");
    return t("growthAge", {
      months: number.format(age.months),
      monthUnit: t("growthAgeMonth", { count: age.months }),
      days: number.format(age.days),
      dayUnit: t("growthAgeDay", { count: age.days }),
    });
  };
  const effectiveDomain = growthChartDomain(points, {
    birthDate,
    referenceTimes: reference.map((row) => row.time),
  });
  const minTime = effectiveDomain?.minTime ?? 0;
  const maxTime = effectiveDomain?.maxTime ?? 1;
  const xTicks = growthTimeTicks(minTime, maxTime);
  const visibleReference = reference.filter(
    (row) => row.time >= minTime && row.time <= maxTime,
  );
  const visibleTargets = targets.filter(
    (target) =>
      target.time >= minTime - 43200000 && target.time <= maxTime + 43200000,
  );
  const chartData = withNormalBand(
    growthChartData(points, visibleTargets, visibleReference).filter(
      (row) => row.time >= minTime && row.time <= maxTime,
    ),
  );
  const yDomain = growthYDomain(chartData, unit);
  const zStatusKind =
    latestZScore !== null && Number.isFinite(latestZScore)
      ? latestZScore < -2 || latestZScore > 2
        ? "watch"
        : "normal"
      : null;

  return (
    <article className="growth-trend-card">
      <div className="growth-card-header">
        <h4>{title}</h4>
        {zStatusKind && latestZScore !== null && (
          <span className={`growth-status-pill ${zStatusKind}`}>
            {latestZScore < -2
              ? t("growthBelowMinus2")
              : latestZScore > 2
                ? t("growthAbovePlus2")
                : t("growthWithinReferenceBand")}
          </span>
        )}
      </div>
      {latest ? (
        <>
          <div className="growth-hero-row">
            <strong className="growth-hero-value">
              {number.format(latest.value)} <small>{unit}</small>
            </strong>
            {previous && delta !== null ? (
              <span
                className={`growth-delta-pill ${
                  delta < 0 ? "is-neg" : delta > 0 ? "is-pos" : ""
                }`}
              >
                {signedDelta} {unit}
              </span>
            ) : (
              <span className="growth-delta-pill muted">
                {t("growthNeedTwo")}
              </span>
            )}
            <span className="growth-reading-date">
              {ageLabel(latest.time)} · {date.format(latest.time)}
            </span>
          </div>
          {(latestPercentile !== null ||
            latestAnalysis?.velocityPerDay !== null) && (
            <div className="growth-analytics-strip">
              {latestPercentile !== null && latestZScore !== null && (
                <div className="growth-analytics-pill">
                  <span className="growth-analytics-label">
                    {t("growthPercentileLabel")}
                  </span>
                  <div className="growth-analytics-val">
                    <strong>
                      P{Math.round(latestPercentile)}
                      <span className="growth-analytics-sub">
                        {" "}
                        (Z {latestZScore >= 0 ? "+" : ""}
                        {latestZScore.toFixed(1)})
                      </span>
                    </strong>
                    {latestAnalysis?.percentileShift != null && (
                      <span
                        className={`growth-analytics-shift ${
                          latestAnalysis.percentileShift < -10
                            ? "is-drop"
                            : latestAnalysis.percentileShift > 5
                              ? "is-gain"
                              : ""
                        }`}
                      >
                        {latestAnalysis.percentileShift >= 0 ? "+" : ""}
                        {Math.round(latestAnalysis.percentileShift)}p
                      </span>
                    )}
                  </div>
                </div>
              )}
              {latestAnalysis?.velocityPerDay != null &&
                latestAnalysis.velocityPerMonth != null && (
                  <div className="growth-analytics-pill">
                    <span className="growth-analytics-label">
                      {t("growthVelocityLabel")}
                    </span>
                    <div className="growth-analytics-val">
                      <strong>
                        {formatVelocity(
                          latestAnalysis.velocityPerDay,
                          latestAnalysis.velocityPerMonth,
                        )}
                      </strong>
                      {unit === "kg" && (
                        <span className="growth-analytics-sub">
                          {latestAnalysis.velocityPerMonth >= 0 ? "+" : ""}
                          {latestAnalysis.velocityPerMonth.toFixed(2)}{" "}
                          {t("growthVelocityKgPerMonth")}
                        </span>
                      )}
                    </div>
                  </div>
                )}
            </div>
          )}
        </>
      ) : (
        <p className="growth-empty-note">{t("growthNoMetric")}</p>
      )}
      {effectiveDomain !== null && (
        <>
          <div
            className="growth-chart-legend"
            aria-label={t("growthChartLabel", { metric: title })}
          >
            <span>
              <i className="legend-dot" aria-hidden="true" />
              {t("growthLegendChild")}
            </span>
            <span>
              <i className="legend-band" aria-hidden="true" />
              {t("growthLegendNormalBand")}
            </span>
            <span>
              <i className="legend-dash" aria-hidden="true" />
              {t("growthLegendMedian")}
            </span>
          </div>
          <div className="growth-trend-chart">
            <ResponsiveContainer width="100%" height={225}>
              <ComposedChart
                accessibilityLayer
                aria-label={t("growthChartLabel", { metric: title })}
                data={chartData}
                margin={{ top: 10, right: 16, bottom: 10, left: 0 }}
              >
                <CartesianGrid
                  stroke="var(--color-cocoa-200)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="time"
                  type="number"
                  domain={
                    minTime === maxTime
                      ? [minTime - 86400000, maxTime + 86400000]
                      : [minTime, maxTime]
                  }
                  ticks={xTicks}
                  tickFormatter={(value: number) => date.format(value)}
                  minTickGap={45}
                  fontSize={11}
                  stroke="var(--color-cocoa-400)"
                  tick={{ fill: "var(--color-cocoa-700)" }}
                />
                <YAxis
                  domain={yDomain}
                  unit={` ${unit}`}
                  width={68}
                  fontSize={11}
                  tickFormatter={(value: number) => number.format(value)}
                  stroke="var(--color-cocoa-400)"
                  tick={{ fill: "var(--color-cocoa-700)" }}
                />
                <Tooltip
                  contentStyle={{
                    whiteSpace: "normal",
                    maxWidth: 220,
                    backgroundColor: "var(--surface-raised, #fffdfa)",
                    borderColor: "var(--border-subtle, #e8d6c3)",
                    borderRadius: 12,
                    color: "var(--color-cocoa-900)",
                  }}
                  wrapperStyle={{ pointerEvents: "none" }}
                  isAnimationActive={false}
                  content={(props) => {
                    const raw: unknown = props.payload.find(
                      (entry) => entry.dataKey === "value",
                    )?.payload;
                    const rawTime =
                      typeof raw === "object" &&
                      raw !== null &&
                      "time" in raw &&
                      typeof raw.time === "number"
                        ? raw.time
                        : null;
                    const rawValue =
                      typeof raw === "object" &&
                      raw !== null &&
                      "value" in raw &&
                      typeof raw.value === "number"
                        ? raw.value
                        : null;
                    const tooltipReference =
                      rawTime !== null && reference.length > 0
                        ? reference.reduce((closest, row) =>
                            Math.abs(row.time - rawTime) <
                            Math.abs(closest.time - rawTime)
                              ? row
                              : closest,
                          )
                        : null;
                    const tooltipZ =
                      rawValue !== null && rawTime !== null
                        ? zScoreAtPoint(rawValue, rawTime, reference)
                        : null;
                    const tooltipPercentile =
                      tooltipZ !== null ? percentileFromZ(tooltipZ) : null;
                    const photoIds =
                      typeof raw === "object" &&
                      raw !== null &&
                      "photoIds" in raw &&
                      Array.isArray(raw.photoIds)
                        ? raw.photoIds.filter(
                            (id): id is string => typeof id === "string",
                          )
                        : [];
                    if (!props.active || rawTime === null) return null;
                    return (
                      <div
                        className="growth-chart-tooltip"
                        onMouseMove={(event) => event.stopPropagation()}
                      >
                        <div className="growth-tooltip-heading">
                          <strong>{date.format(rawTime)}</strong>
                          <span>{ageLabel(rawTime)}</span>
                        </div>
                        {rawValue !== null && (
                          <dl className="growth-tooltip-reading">
                            <div>
                              <dt>{title}</dt>
                              <dd>
                                {number.format(rawValue)} {unit}
                              </dd>
                            </div>
                            {tooltipReference && (
                              <div className="growth-tooltip-guidance">
                                <dt>{t("growthLegendNormalBand")}</dt>
                                <dd>
                                  {number.format(tooltipReference.values[0])}–
                                  {number.format(tooltipReference.values[2])}{" "}
                                  {unit} ({t("growthMedian")}{" "}
                                  {number.format(tooltipReference.values[1])})
                                </dd>
                                {tooltipZ !== null &&
                                  Number.isFinite(tooltipZ) && (
                                    <dd className="growth-tooltip-z">
                                      {tooltipPercentile !== null
                                        ? `P${Math.round(tooltipPercentile)} · `
                                        : ""}
                                      Z {tooltipZ >= 0 ? "+" : ""}
                                      {tooltipZ.toFixed(2)}
                                    </dd>
                                  )}
                              </div>
                            )}
                          </dl>
                        )}
                        {Number.isFinite(rawTime) && photoIds.length > 0 && (
                          <div className="growth-photo-previews">
                            {photoIds.map((photoId, index) => (
                              <PhotoPreview
                                key={photoId}
                                childId={childId}
                                photoId={photoId}
                                onOpenPhoto={onOpenPhoto}
                                label={t("growthPhotoViewNumber", {
                                  date: date.format(rawTime),
                                  number: index + 1,
                                })}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                {visibleTargets.map((target) => (
                  <ReferenceArea
                    key={target.id}
                    x1={target.time - 43200000}
                    x2={target.time + 43200000}
                    y1={target.min}
                    y2={target.max}
                    ifOverflow="extendDomain"
                    fill="var(--growth-reference-fill)"
                    fillOpacity={0.3}
                    stroke="var(--growth-reference-stroke)"
                  />
                ))}
                <Area
                  type="monotone"
                  dataKey="normalBand"
                  name={t("growthLegendNormalBand")}
                  fill="var(--growth-band-fill, rgb(143 191 176 / 26%))"
                  stroke="none"
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="pMinus2"
                  name={t("growthZMinus2")}
                  stroke="var(--growth-reference-stroke)"
                  strokeOpacity={0.55}
                  strokeWidth={1.25}
                  strokeDasharray="2 5"
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="p50"
                  name={t("growthReferenceP50")}
                  stroke="var(--growth-reference-line)"
                  strokeWidth={2}
                  strokeDasharray="6 5"
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="pPlus2"
                  name={t("growthZPlus2")}
                  stroke="var(--growth-reference-stroke)"
                  strokeOpacity={0.55}
                  strokeWidth={1.25}
                  strokeDasharray="2 5"
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  name={title}
                  stroke="var(--growth-value-line)"
                  strokeWidth={3.5}
                  dot={{
                    r: 5,
                    fill: "var(--growth-value-line)",
                    stroke: "var(--growth-value-halo)",
                    strokeWidth: 2,
                  }}
                  activeDot={{
                    r: 7,
                    fill: "var(--growth-value-line)",
                    stroke: "var(--growth-value-halo)",
                    strokeWidth: 2.5,
                  }}
                  connectNulls
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
      {latest && latestReference && (
        <dl className="growth-stats-footer">
          <div>
            <dt>{t("growthMedianGuidance")}</dt>
            <dd>
              {number.format(latestReference.values[1])} {unit}
            </dd>
          </div>
          <div>
            <dt>{t("growthReferenceBand")}</dt>
            <dd>
              {number.format(latestReference.values[0])}–
              {number.format(latestReference.values[2])} {unit}
            </dd>
          </div>
          {latestZScore !== null && Number.isFinite(latestZScore) && (
            <div>
              <dt>{t("growthZScore")}</dt>
              <dd>
                {latestZScore >= 0 ? "+" : ""}
                {number.format(latestZScore)}
              </dd>
            </div>
          )}
        </dl>
      )}
      {latestAge && latestAge.months < 24 && (
        <p className="growth-infant-default">
          {unit === "cm"
            ? t("growthInfantLengthDefault")
            : t("growthInfantWeightDefault")}
        </p>
      )}
      {visibleTargets.map((target) => {
        const comparison = compareTarget(target, points);
        return (
          <div key={target.id}>
            <p>
              {t("growthTargetRange", {
                date: date.format(target.time),
                min: number.format(target.min),
                max: number.format(target.max),
                unit,
              })}
            </p>
            <p>
              {comparison
                ? t(
                    `growthTarget${comparison.status === "within" ? "Within" : comparison.status === "below" ? "Below" : "Above"}`,
                    {
                      value: number.format(comparison.measurement.value),
                      difference: number.format(comparison.difference),
                      unit,
                    },
                  )
                : t("growthTargetNoMeasurement")}
            </p>
          </div>
        );
      })}
      {analyzed.length > 0 && (
        <details className="growth-accordion-card growth-velocity-details">
          <summary className="growth-accordion-summary">
            <span className="growth-accordion-title-group">
              <span className="growth-accordion-icon" aria-hidden="true">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 17l6-6 4 4 8-8" />
                  <path d="M17 7h4v4" />
                </svg>
              </span>
              <span className="growth-accordion-title">
                {t("growthVelocityHistoryTitle")}
              </span>
              <span className="growth-accordion-count">{analyzed.length}</span>
            </span>
            <span className="growth-accordion-chevron" aria-hidden="true">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </summary>
          <div className="growth-accordion-body">
            <div className="growth-reference-table-wrap">
              <table className="growth-reference-table">
                <thead>
                  <tr>
                    <th scope="col">{t("growthDateColumn")}</th>
                    <th scope="col">{title}</th>
                    {reference.length > 0 && (
                      <th scope="col">{t("growthPercentileLabel")}</th>
                    )}
                    <th scope="col">{t("growthVelocityLabel")}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...analyzed].reverse().map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{date.format(row.time)}</th>
                      <td className="is-num">
                        {number.format(row.value)} {unit}
                      </td>
                      {reference.length > 0 && (
                        <td className="is-num">
                          {row.percentile !== null && row.zScore !== null
                            ? `P${Math.round(row.percentile)} (${row.zScore >= 0 ? "+" : ""}${row.zScore.toFixed(1)})`
                            : "—"}
                        </td>
                      )}
                      <td className="is-num">
                        {formatVelocity(
                          row.velocityPerDay,
                          row.velocityPerMonth,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      )}
      <details className="growth-accordion-card">
        <summary className="growth-accordion-summary">
          <span className="growth-accordion-title-group">
            <span className="growth-accordion-icon is-sage" aria-hidden="true">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M3 10h18M9 10v10" />
              </svg>
            </span>
            <span className="growth-accordion-title">
              {t("growthReferenceTable")}
            </span>
            <span className="growth-accordion-count">{reference.length}</span>
          </span>
          <span className="growth-accordion-chevron" aria-hidden="true">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </summary>
        <div className="growth-accordion-body">
          <div className="growth-reference-table-wrap">
            <table className="growth-reference-table">
              <caption>
                {t("growthReferenceTableCaption", { metric: title, unit })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("growthReferenceAge")}</th>
                  <th scope="col" className="is-num">
                    {t("growthZMinus2")}
                  </th>
                  <th scope="col" className="is-num">
                    {t("growthMedian")}
                  </th>
                  <th scope="col" className="is-num">
                    {t("growthZPlus2")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {reference.map((row) => (
                  <tr key={row.ageYears}>
                    <th scope="row" className="is-num">
                      {number.format(Math.round(row.ageYears * 12 * 10) / 10)}
                    </th>
                    {row.values.map((value, index) => (
                      <td key={index} className="is-num">
                        {number.format(value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </article>
  );
}

function WeightForLengthChart({
  sex,
  points,
}: {
  sex: "male" | "female";
  points: WeightForLengthPoint[];
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const date = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  const latest = points.at(-1) ?? null;
  const mode: "recumbent_length" | "standing_height" =
    latest && latest.ageDays >= 730.5 ? "standing_height" : "recumbent_length";
  const reference = weightForLengthReference(sex, mode);
  const title =
    mode === "standing_height"
      ? t("weightForHeightTitle")
      : t("weightForLengthTitle");

  const latestRef =
    latest && reference.length > 0
      ? reference.reduce((closest, row) =>
          Math.abs(row.lengthCm - latest.lengthCm) <
          Math.abs(closest.lengthCm - latest.lengthCm)
            ? row
            : closest,
        )
      : null;
  const latestZScore = (() => {
    if (!latest || !latestRef) return null;
    const { l, m, s } = latestRef.lms;
    if (m <= 0 || s <= 0 || latest.weightKg <= 0) return null;
    const ratio = latest.weightKg / m;
    const z =
      l === 0 ? Math.log(ratio) / s : (Math.pow(ratio, l) - 1) / (l * s);
    return Number.isFinite(z) ? z : null;
  })();
  const latestPercentile =
    latestZScore !== null ? percentileFromZ(latestZScore) : null;
  const zStatusKind =
    latestZScore !== null && Number.isFinite(latestZScore)
      ? latestZScore < -2 || latestZScore > 2
        ? "watch"
        : "normal"
      : null;

  const wflDomain = weightForLengthDomain(
    points,
    reference[0]?.lengthCm ?? 45,
    reference.at(-1)?.lengthCm ?? 120,
  );
  const { minLen, maxLen, points: visiblePoints } = wflDomain;

  const visibleRef = reference.filter(
    (row) => row.lengthCm >= minLen && row.lengthCm <= maxLen,
  );
  const chartData = withNormalBand(
    wflChartData(visiblePoints, visibleRef),
  ).filter((row) => row.lengthCm >= minLen && row.lengthCm <= maxLen);
  const yDomain = growthYDomain(chartData, "kg");

  return (
    <article className="growth-trend-card">
      <div className="growth-card-header">
        <h4>{title}</h4>
        {zStatusKind && latestZScore !== null && (
          <span className={`growth-status-pill ${zStatusKind}`}>
            {latestZScore < -2
              ? t("growthBelowMinus2")
              : latestZScore > 2
                ? t("growthAbovePlus2")
                : t("growthWithinReferenceBand")}
          </span>
        )}
      </div>
      {latest ? (
        <>
          <div className="growth-hero-row">
            <strong className="growth-hero-value">
              {number.format(latest.weightKg)} kg ·{" "}
              {number.format(latest.lengthCm)} cm
            </strong>
          </div>
          <p className="growth-reading-date">{date.format(latest.time)}</p>
          {latestPercentile !== null && latestZScore !== null && (
            <div className="growth-analytics-strip">
              <div className="growth-analytics-pill">
                <span className="growth-analytics-label">
                  {t("growthPercentileLabel")}
                </span>
                <strong>
                  P{Math.round(latestPercentile)} (
                  {latestZScore >= 0 ? "+" : ""}
                  {latestZScore.toFixed(1)} SD)
                </strong>
              </div>
            </div>
          )}
          <div className="growth-chart-frame" aria-hidden="true">
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart
                data={chartData}
                margin={{ top: 10, right: 14, left: 0, bottom: 6 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(0,0,0,0.08)"
                />
                <XAxis
                  dataKey="lengthCm"
                  type="number"
                  domain={[minLen, maxLen]}
                  tickFormatter={(v) => `${v} cm`}
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  domain={yDomain}
                  tickFormatter={(v) => `${v} kg`}
                  width={48}
                  tick={{ fontSize: 11 }}
                />
                <Tooltip
                  formatter={(val, name) => {
                    if (Array.isArray(val)) {
                      return [
                        `${number.format(Number(val[0]))}–${number.format(Number(val[1]))} kg`,
                        t("growthNormalBand"),
                      ];
                    }
                    const num = typeof val === "number" ? val : Number(val);
                    if (!Number.isFinite(num)) return ["—", String(name)];
                    if (name === "value")
                      return [`${number.format(num)} kg`, t("weightKg")];
                    if (name === "p50")
                      return [`${number.format(num)} kg`, "P50 (WHO)"];
                    return [`${number.format(num)} kg`, String(name)];
                  }}
                  labelFormatter={(label) =>
                    `${number.format(Number(label))} cm`
                  }
                />
                <Area
                  type="monotone"
                  dataKey="normalBand"
                  stroke="none"
                  fill="rgba(74, 155, 118, 0.14)"
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="p50"
                  stroke="#3b8260"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke="#c86b43"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "#c86b43" }}
                  activeDot={{ r: 6 }}
                  connectNulls
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <p className="growth-empty-note">{t("growthWflNeedBoth")}</p>
      )}
    </article>
  );
}

export default function GrowthTrends({
  birthDate,
  sex,
  birth,
  measurements,
  targets,
  childId,
  onOpenPhoto,
}: Props) {
  const { t, i18n } = useTranslation();
  const [metricFilter, setMetricFilter] = useState<
    "all" | "weight" | "length" | "head" | "wflh" | "bmi"
  >("all");
  const series = growthSeries(birthDate, birth, measurements);
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - 90);
  const cutoffDate = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;
  const today = new Date();
  const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const recentMeasurements = measurements.filter(
    (point) => point.measuredAt >= cutoffDate && point.measuredAt <= todayDate,
  );
  const recentWithBirth =
    recentMeasurements.length > 0 &&
    birthDate >= cutoffDate &&
    birthDate <= todayDate
      ? [
          {
            measuredAt: birthDate,
            createdAt: "",
            weightG: birth.weightG,
            lengthMm: birth.lengthMm,
            headCircMm: birth.headCircMm ?? null,
          },
          ...recentMeasurements,
        ]
      : recentMeasurements;
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "id-ID";
  const dateLabel = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
      new Date(`${value}T12:00:00`),
    );
  const weightRef = indonesianReference(sex, birthDate, "weight");
  const lengthRef = indonesianReference(sex, birthDate, "height");
  const headRef = indonesianReference(sex, birthDate, "head");
  const bmiRef = indonesianReference(sex, birthDate, "bmi");

  const shortNumber = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
  });
  const oneDecimal = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  });

  function snapshotMeta(
    points: GrowthPoint[],
    ref: ReturnType<typeof indonesianReference>,
    unit: "kg" | "cm",
    change: { value: string; raw: number; from: string; to: string } | null,
  ) {
    const latest = points.at(-1) ?? null;
    const z = latest ? zScoreAtPoint(latest.value, latest.time, ref) : null;
    const pct =
      z !== null && Number.isFinite(z) ? Math.round(percentileFromZ(z)) : null;
    const status =
      z !== null && Number.isFinite(z)
        ? z < -2 || z > 2
          ? ("watch" as const)
          : ("normal" as const)
        : null;
    const displayValue = latest
      ? unit === "kg"
        ? `${shortNumber.format(latest.value)} kg`
        : `${oneDecimal.format(latest.value)} cm`
      : "—";
    const deltaUnit = unit === "kg" ? "g" : "cm";
    return {
      latest,
      displayValue,
      percentile: pct,
      status,
      deltaText: change ? `${change.value} ${deltaUnit}` : null,
      deltaSign: change
        ? change.raw < 0
          ? ("neg" as const)
          : change.raw > 0
            ? ("pos" as const)
            : ("flat" as const)
        : null,
    };
  }

  const metricChange = (key: "weightG" | "lengthMm" | "headCircMm") => {
    const byDate = new Map<string, number>();
    [...recentWithBirth]
      .filter((point) => point[key] !== null && point[key] !== undefined)
      .sort(
        (left, right) =>
          left.measuredAt.localeCompare(right.measuredAt) ||
          left.createdAt.localeCompare(right.createdAt),
      )
      .forEach((point) => {
        const raw = point[key];
        if (raw !== null && raw !== undefined)
          byDate.set(point.measuredAt, raw);
      });
    const points = [...byDate.entries()];
    if (points.length < 2) return null;
    const first = points[0]!;
    const last = points[points.length - 1]!;
    const difference = last[1] - first[1];
    const value = key === "weightG" ? difference : difference / 10;
    const formatted = new Intl.NumberFormat(locale, {
      maximumFractionDigits: key === "weightG" ? 0 : 1,
      signDisplay: "always",
    }).format(value);
    return {
      value: formatted,
      raw: difference,
      from: dateLabel(first[0]),
      to: dateLabel(last[0]),
    };
  };
  const weightChange = metricChange("weightG");
  const lengthChange = metricChange("lengthMm");
  const headChange = metricChange("headCircMm");

  const snapshotTiles = [
    {
      key: "weight" as const,
      label: t("growthFilterWeight"),
      ...snapshotMeta(series.weight, weightRef, "kg", weightChange),
    },
    {
      key: "length" as const,
      label: t("growthFilterLength"),
      ...snapshotMeta(series.length, lengthRef, "cm", lengthChange),
    },
    {
      key: "head" as const,
      label: t("growthFilterHead"),
      ...snapshotMeta(series.head, headRef, "cm", headChange),
    },
  ];
  const primarySpan = weightChange ?? lengthChange ?? headChange;

  return (
    <section className="growth-trends" aria-labelledby="growth-trends-title">
      <div className="growth-snapshot-card" aria-live="polite">
        <div className="growth-snapshot-top">
          <h3 id="growth-trends-title">{t("growthTrends")}</h3>
          {primarySpan ? (
            <span className="growth-snapshot-range">
              {primarySpan.from} – {primarySpan.to}
            </span>
          ) : (
            <span className="growth-snapshot-range">90d</span>
          )}
        </div>
        <div className="growth-snapshot-grid">
          {snapshotTiles.map((tile) => {
            const active = metricFilter === tile.key;
            return (
              <button
                key={tile.key}
                type="button"
                className={`growth-snapshot-tile${active ? " is-active" : ""}`}
                aria-pressed={active}
                onClick={() =>
                  setMetricFilter(active ? "all" : tile.key)
                }
              >
                <div className="growth-snapshot-tile-head">
                  <span className="growth-snapshot-label">{tile.label}</span>
                  {tile.percentile !== null && (
                    <span
                      className={`growth-snapshot-pct ${tile.status ?? "normal"}`}
                    >
                      P{tile.percentile}
                    </span>
                  )}
                </div>
                <strong className="growth-snapshot-val">
                  {tile.displayValue}
                </strong>
                <span
                  className={`growth-snapshot-delta${
                    tile.deltaSign ? ` is-${tile.deltaSign}` : " is-muted"
                  }`}
                >
                  {tile.deltaText ?? (tile.latest ? t("birthPoint") : "—")}
                </span>
              </button>
            );
          })}
        </div>
        <small className="growth-snapshot-note">{t("growthRecentNote")}</small>
      </div>

      <div
        className="growth-filter-bar"
        role="group"
        aria-label={t("growthTrends")}
      >
        {(
          [
            ["all", "growthFilterAll"],
            ["weight", "growthFilterWeight"],
            ["length", "growthFilterLength"],
            ["head", "growthFilterHead"],
            ["wflh", "growthFilterWflh"],
            ["bmi", "growthFilterBmi"],
          ] as const
        ).map(([value, labelKey]) => (
          <button
            key={value}
            type="button"
            className="portal-inline-button"
            aria-pressed={metricFilter === value}
            onClick={() => setMetricFilter(value)}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>

      {(metricFilter === "all" || metricFilter === "weight") && (
        <TrendChart
          title={t("weightKg")}
          unit="kg"
          points={series.weight}
          targets={targetRanges(targets, "weight")}
          reference={weightRef}
          birthDate={birthDate}
          childId={childId}
          onOpenPhoto={onOpenPhoto}
        />
      )}
      {(metricFilter === "all" || metricFilter === "length") && (
        <TrendChart
          title={t("lengthCm")}
          unit="cm"
          points={series.length}
          targets={targetRanges(targets, "length")}
          reference={lengthRef}
          birthDate={birthDate}
          childId={childId}
          onOpenPhoto={onOpenPhoto}
        />
      )}
      {(metricFilter === "all" || metricFilter === "head") && (
        <TrendChart
          title={t("headCircumference")}
          unit="cm"
          points={series.head}
          targets={[]}
          reference={headRef}
          birthDate={birthDate}
          childId={childId}
          onOpenPhoto={onOpenPhoto}
        />
      )}
      {(metricFilter === "all" || metricFilter === "wflh") && (
        <WeightForLengthChart sex={sex} points={series.weightForLength} />
      )}
      {(metricFilter === "all" || metricFilter === "bmi") && (
        <TrendChart
          title={t("bmiForAgeTitle")}
          unit="kg/m²"
          points={series.bmi}
          targets={[]}
          reference={bmiRef}
          birthDate={birthDate}
          childId={childId}
          onOpenPhoto={onOpenPhoto}
        />
      )}
    </section>
  );
}
