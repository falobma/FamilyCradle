import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  compareTarget,
  growthChartData,
  growthChartDomain,
  growthSeries,
  measurementAge,
  targetRanges,
} from "./growth-trends";
import type { GrowthPoint, GrowthTarget, TargetRange } from "./growth-trends";
import { indonesianReference } from "./indonesian-growth-reference";

type Props = {
  birthDate: string;
  sex: "male" | "female";
  birth: { weightG: number; lengthMm: number | null };
  measurements: Array<{
    id: string;
    measuredAt: string;
    createdAt: string;
    weightG: number | null;
    lengthMm: number | null;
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
  unit: string;
  points: GrowthPoint[];
  targets: TargetRange[];
  reference: ReturnType<typeof indonesianReference>;
  birthDate: string;
  childId: string;
  onOpenPhoto: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "id" ? "id-ID" : "en-US";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const date = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const latest = points.at(-1);
  const previous = points.at(-2);
  const latestAge =
    latest ? measurementAge(birthDate, latest.time) : null;
  const delta = latest && previous ? latest.value - previous.value : null;
  const latestReference =
    latest && reference.length > 0
      ? reference.reduce((closest, row) =>
          Math.abs(row.time - latest.time) <
          Math.abs(closest.time - latest.time)
            ? row
            : closest,
        )
      : null;
  let latestZScore: number | null = null;
  if (latest && latestReference) {
    if (latestReference.lms) {
      const { l, m, s } = latestReference.lms;
      latestZScore =
        l === 0
          ? Math.log(latest.value / m) / s
          : Math.expm1(l * Math.log(latest.value / m)) / (l * s);
    } else if (latestReference.sd) {
      latestZScore =
        (latest.value - latestReference.values[1]) /
        latestReference.sd;
    }
  }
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
  const recordedPoints = points.filter((point) => point.id !== "birth");
  const domain = growthChartDomain(recordedPoints);
  const minTime = domain?.minTime ?? 0;
  const maxTime = domain?.maxTime ?? 1;
  const visibleReference = reference.filter(
    (row) => row.time >= minTime && row.time <= maxTime,
  );
  const visibleTargets = targets.filter(
    (target) =>
      target.time >= minTime - 43200000 &&
      target.time <= maxTime + 43200000,
  );
  const chartData = growthChartData(
    points,
    visibleTargets,
    visibleReference,
  ).filter((row) => row.time >= minTime && row.time <= maxTime);

  return (
    <article className="growth-trend-card">
      <h4>{title}</h4>
      {latest ? (
        <>
          <dl className="growth-reading-summary">
            <div>
              <dt>{t("growthActualReading")}</dt>
              <dd>
                {number.format(latest.value)} {unit}
              </dd>
            </div>
            <div>
              <dt>{t("growthAtAge")}</dt>
              <dd>{ageLabel(latest.time)}</dd>
            </div>
            {latestReference && (
              <>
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
              </>
            )}
          </dl>
          {latestZScore !== null && Number.isFinite(latestZScore) && (
            <p className="growth-z-score">
              <strong>{t("growthZScore")}</strong>{" "}
              {latestZScore >= 0 ? "+" : ""}
              {number.format(latestZScore)}
              <span>
                {" · "}
                {latestZScore < -2
                  ? t("growthBelowMinus2")
                  : latestZScore > 2
                    ? t("growthAbovePlus2")
                    : t("growthWithinReferenceBand")}
              </span>
            </p>
          )}
          {latestAge && latestAge.months < 24 && (
              <p className="growth-infant-default">
                {unit === "cm"
                  ? t("growthInfantLengthDefault")
                  : t("growthInfantWeightDefault")}
              </p>
            )}
          <p className="growth-reading-date">
            {t("growthMeasuredOn")} {date.format(latest.time)}
          </p>
          {previous && delta !== null ? (
            <p>
              {t("growthChange", {
                value: signedDelta,
                unit,
                from: date.format(previous.time),
                to: date.format(latest.time),
              })}
            </p>
          ) : (
            <p>{t("growthNeedTwo")}</p>
          )}
        </>
      ) : (
        <p>{t("growthNoMetric")}</p>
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
      {domain !== null && (
        <div className="growth-trend-chart">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart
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
                tickFormatter={(value: number) => date.format(value)}
                minTickGap={45}
                fontSize={11}
                stroke="var(--color-cocoa-400)"
                tick={{ fill: "var(--color-cocoa-700)" }}
              />
              <YAxis
                domain={[0, "auto"]}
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
                  maxWidth: 200,
                  backgroundColor: "var(--surface-raised, #fffdfa)",
                  borderColor: "var(--border-subtle, #e8d6c3)",
                  borderRadius: 12,
                  color: "var(--color-cocoa-900)",
                }}
                wrapperStyle={{ pointerEvents: "none" }}
                isAnimationActive={false}
                position={{ x: 0, y: 0 }}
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
                    rawValue !== null && tooltipReference?.lms
                      ? tooltipReference.lms.l === 0
                        ? Math.log(
                            rawValue / tooltipReference.lms.m,
                          ) / tooltipReference.lms.s
                        : Math.expm1(
                            tooltipReference.lms.l *
                              Math.log(rawValue / tooltipReference.lms.m),
                          ) /
                          (tooltipReference.lms.l *
                            tooltipReference.lms.s)
                      : null;
                  const photoIds =
                    typeof raw === "object" &&
                    raw !== null &&
                    "photoIds" in raw &&
                    Array.isArray(raw.photoIds)
                      ? raw.photoIds.filter(
                          (id): id is string => typeof id === "string",
                        )
                      : [];
                  return (
                    <div
                      className="growth-chart-tooltip"
                      onMouseMove={(event) => event.stopPropagation()}
                    >
                      {props.active && rawTime !== null && (
                        <div className="growth-tooltip-heading">
                          <strong>{date.format(rawTime)}</strong>
                          <span>{ageLabel(rawTime)}</span>
                        </div>
                      )}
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
                              <dt>{t("growthGuidance")}</dt>
                              <dd>
                                Z −2 {number.format(tooltipReference.values[0])}{" "}
                                · Median {number.format(tooltipReference.values[1])}{" "}
                                · Z +2 {number.format(tooltipReference.values[2])} {unit}
                              </dd>
                              {tooltipZ !== null &&
                                Number.isFinite(tooltipZ) && (
                                  <dd className="growth-tooltip-z">
                                    {tooltipZ >= 0 ? "+" : ""}
                                    {number.format(tooltipZ)} Z
                                  </dd>
                                )}
                            </div>
                          )}
                        </dl>
                      )}
                      {props.active && photoIds.length > 0 && (
                        <div className="growth-photo-previews">
                          {photoIds.map((photoId, index) => (
                            <PhotoPreview
                              key={photoId}
                              childId={childId}
                              photoId={photoId}
                              onOpenPhoto={onOpenPhoto}
                              label={t("growthPhotoViewNumber", {
                                date: date.format(Number(props.label)),
                                number: index + 1,
                              })}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }}
                labelFormatter={(value) =>
                  `${date.format(Number(value))} · ${ageLabel(Number(value))}`
                }
                formatter={(value, name) => [
                  typeof value === "number"
                    ? `${number.format(value)} ${unit}`
                    : "",
                  name,
                ]}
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
              <Line
                type="linear"
                dataKey="pMinus2"
                name={t("growthZMinus2")}
                stroke="var(--growth-reference-stroke)"
                strokeWidth={1.5}
                strokeDasharray="2 5"
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="p50"
                name={t("growthReferenceP50")}
                stroke="var(--growth-reference-line)"
                strokeWidth={2.5}
                strokeDasharray="7 5"
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="pPlus2"
                name={t("growthZPlus2")}
                stroke="var(--growth-reference-stroke)"
                strokeWidth={1.5}
                strokeDasharray="2 5"
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="value"
                name={title}
                stroke="var(--growth-value-line)"
                strokeWidth={3.5}
                dot={{ r: 5, fill: "var(--growth-value-line)", stroke: "var(--growth-value-halo)", strokeWidth: 2 }}
                connectNulls
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <details>
        <summary>{t("growthReferenceTable")}</summary>
        <div className="growth-reference-table-wrap">
          <table className="growth-reference-table">
            <caption>
              {t("growthReferenceTableCaption", { metric: title, unit })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("growthReferenceAge")}</th>
                <th scope="col">{t("growthZMinus2")}</th>
                <th scope="col">{t("growthMedian")}</th>
                <th scope="col">{t("growthZPlus2")}</th>
              </tr>
            </thead>
            <tbody>
              {reference.map((row) => (
                <tr key={row.ageYears}>
                  <th scope="row">{number.format(row.ageYears)}</th>
                  {row.values.map((value, index) => (
                    <td key={index}>{number.format(value)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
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
  const locale = i18n.resolvedLanguage === "id" ? "id-ID" : "en-US";
  const dateLabel = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
      new Date(`${value}T12:00:00`),
    );
  const metricChange = (key: "weightG" | "lengthMm") => {
    const byDate = new Map<string, number>();
    [...recentMeasurements]
      .filter((point) => point[key] !== null)
      .sort(
        (left, right) =>
          left.measuredAt.localeCompare(right.measuredAt) ||
          left.createdAt.localeCompare(right.createdAt),
      )
      .forEach((point) => {
        if (point[key] !== null) byDate.set(point.measuredAt, point[key]!);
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
      from: dateLabel(first[0]),
      to: dateLabel(last[0]),
    };
  };
  const weightChange = metricChange("weightG");
  const lengthChange = metricChange("lengthMm");
  return (
    <section className="growth-trends" aria-labelledby="growth-trends-title">
      <h3 id="growth-trends-title">{t("growthTrends")}</h3>
      <div className="growth-recent-summary" aria-live="polite">
        <h4>{t("growthRecentSummaryTitle")}</h4>
        <p>{t("growthRecentSummaryWindow")}</p>
        {recentMeasurements.length === 0 ? (
          <p>{t("growthRecentNoMeasurements")}</p>
        ) : (
          <>
            {!weightChange && !lengthChange && (
              <p>{t("growthRecentNeedMore")}</p>
            )}
            {weightChange && <p>{t("growthRecentWeight", weightChange)}</p>}
            {lengthChange && <p>{t("growthRecentLength", lengthChange)}</p>}
          </>
        )}
        <small>{t("growthRecentNote")}</small>
      </div>
      <TrendChart
        title={t("weightKg")}
        unit="kg"
        points={series.weight}
        targets={targetRanges(targets, "weight")}
        reference={indonesianReference(sex, birthDate, "weight")}
        birthDate={birthDate}
        childId={childId}
        onOpenPhoto={onOpenPhoto}
      />
      <TrendChart
        title={t("lengthCm")}
        unit="cm"
        points={series.length}
        targets={targetRanges(targets, "length")}
        reference={indonesianReference(sex, birthDate, "height")}
        birthDate={birthDate}
        childId={childId}
        onOpenPhoto={onOpenPhoto}
      />
    </section>
  );
}
