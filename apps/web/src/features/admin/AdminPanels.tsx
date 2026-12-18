import { useState } from "react";
import {
  resetFamilyAiOverride,
  saveFamilyAiOverride,
  saveSystemBanner,
  type AdminFamilyRow,
  type AdminOverviewResponse,
  type AiFeatureKey,
  type BannerTone,
} from "./adminApi";

export type CurrencyMode = "both" | "usd" | "idr";

const FEATURE_LABELS: Record<AiFeatureKey, string> = {
  insight: "AI Insights",
  curhat_reply: "Curhat Replies",
  curhat_summary: "Curhat Summaries",
};

const LANGUAGE_LABELS: Record<string, string> = {
  id: "Indonesian (ID)",
  en: "English (EN)",
  mixed: "Mixed (ID + EN)",
};

const NIGHT_MODE_LABELS: Record<string, string> = {
  auto: "Auto (sunset)",
  on: "Always dark",
  off: "Always light",
};

const RATE_SOURCE_LABELS: Record<string, string> = {
  auth_email: "Auth Email",
  api: "API",
  invite: "Family Invite",
  auth_core: "Auth Sign-in",
};

function formatInt(n: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatUsd(usd: number): string {
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function GrowthAudienceSection({
  data,
}: {
  data: AdminOverviewResponse;
}) {
  const { activationFunnel, retention, collaboration, audience } = data;
  const maxFunnel = Math.max(1, activationFunnel[0]?.count ?? 1);
  const authTotal = Math.max(
    1,
    audience.authProviders.googleOnly +
      audience.authProviders.passwordOnly +
      audience.authProviders.bothLinked +
      audience.authProviders.other,
  );
  const maxTz = Math.max(1, audience.timezones[0]?.count ?? 1);

  return (
    <div className="sa-section-stack">
      {/* DAU / WAU / MAU + Stickiness */}
      <div className="sa-kpi-grid">
        <article className="sa-kpi-card tone-sky">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Active Users (DAU/WAU/MAU)</span>
            <span className="sa-kpi-chip">
              {retention.userStickinessPct}% sticky
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(retention.dauUsers)} / {formatInt(retention.wauUsers)} /{" "}
            {formatInt(retention.mauUsers)}
          </div>
          <div className="sa-kpi-sub">
            Distinct users logging or using AI in 24h · 7d · 30d
          </div>
        </article>

        <article className="sa-kpi-card tone-mint">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Active Families (1d/7d/30d)</span>
            <span className="sa-kpi-chip">
              {retention.familyStickinessPct}% sticky
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(retention.dauFamilies)} /{" "}
            {formatInt(retention.wauFamilies)} /{" "}
            {formatInt(retention.mauFamilies)}
          </div>
          <div className="sa-kpi-sub">
            {formatInt(retention.quietFamilies.length)} quiet families (&gt;7d
            since last log)
          </div>
        </article>

        <article className="sa-kpi-card tone-peach">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Co-Parenting Rate</span>
            <span className="sa-kpi-chip">
              {collaboration.avgMembersPerFamily} avg / family
            </span>
          </div>
          <div className="sa-kpi-value">
            {collaboration.multiCaregiverPct}%
          </div>
          <div className="sa-kpi-sub">
            {formatInt(collaboration.multiCaregiverFamilies)} multi-caregiver ·{" "}
            {formatInt(collaboration.soloFamilies)} solo
          </div>
        </article>

        <article className="sa-kpi-card tone-lilac">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Invite Conversion</span>
            <span className="sa-kpi-chip">
              {formatInt(collaboration.invites.total)} sent
            </span>
          </div>
          <div className="sa-kpi-value">
            {collaboration.invites.conversionPct}%
          </div>
          <div className="sa-kpi-sub">
            {formatInt(collaboration.invites.redeemed)} redeemed ·{" "}
            {formatInt(collaboration.invites.pendingActive)} active ·{" "}
            {formatInt(collaboration.invites.expired)} expired
          </div>
        </article>
      </div>

      {/* Activation Funnel + Quiet / At-Risk Families */}
      <div className="sa-two-col">
        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Activation Funnel</h2>
              <p className="sa-panel-sub">
                Signup progression through verified onboarding to 7+ day logging
              </p>
            </div>
          </div>

          <div className="sa-breakdown-list">
            {activationFunnel.map((stage, index) => {
              const widthPct = Math.round((stage.count / maxFunnel) * 100);
              return (
                <div key={stage.key} className="sa-bar-row">
                  <div className="sa-bar-meta">
                    <span className="sa-bar-name">
                      {index + 1}. {stage.label}
                    </span>
                    <span className="sa-bar-nums">
                      <strong>{formatInt(stage.count)}</strong> (
                      {stage.pctOfSignups}%
                      {index > 0 ? ` · ${stage.pctOfPrev}% of prev` : ""})
                    </span>
                  </div>
                  <div className="sa-bar-track">
                    <div
                      className="sa-bar-fill is-mint"
                      style={{
                        width: `${stage.count > 0 ? Math.max(4, widthPct) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">At-Risk / Quiet Families</h2>
              <p className="sa-panel-sub">
                Previously active families with 0 logs in the last 7+ days
              </p>
            </div>
          </div>

          {retention.quietFamilies.length === 0 ? (
            <div className="sa-empty">
              All families that have logged activities were active within the
              last 7 days.
            </div>
          ) : (
            <div className="sa-table-wrap">
              <table className="sa-table sa-table-compact">
                <thead>
                  <tr>
                    <th>Family</th>
                    <th className="is-num">Logs</th>
                    <th className="is-num">Silent</th>
                    <th className="is-num">Last Log</th>
                  </tr>
                </thead>
                <tbody>
                  {retention.quietFamilies.map((fam) => (
                    <tr key={fam.id}>
                      <td>
                        <div className="sa-fam-name">{fam.name}</div>
                        <div className="sa-fam-meta">
                          {fam.ownerEmails.join(", ") || "—"}
                        </div>
                      </td>
                      <td className="is-num">{formatInt(fam.totalLogs)}</td>
                      <td className="is-num">
                        <span className="sa-pill is-coral">
                          {fam.daysSilent}d quiet
                        </span>
                      </td>
                      <td className="is-num">
                        {formatShortDate(fam.lastActivityAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Audience: Auth Providers, Roles, Language, Night Mode, Timezones, Modules */}
      <div className="sa-two-col">
        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Auth, Roles &amp; Preferences</h2>
              <p className="sa-panel-sub">
                Sign-in methods, unverified drop-off ({audience.authProviders.unverifiedPct}
                %), language &amp; theme split
              </p>
            </div>
          </div>

          <div className="sa-mini-stats-grid">
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Google OAuth</span>
              <span className="sa-mini-stat-value">
                {formatInt(audience.authProviders.googleOnly)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Email + Password</span>
              <span className="sa-mini-stat-value">
                {formatInt(audience.authProviders.passwordOnly)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Linked (Both)</span>
              <span className="sa-mini-stat-value">
                {formatInt(audience.authProviders.bothLinked)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Unverified drop-off</span>
              <span className="sa-mini-stat-value">
                {formatInt(audience.authProviders.unverifiedUsers)} (
                {Math.round(
                  (audience.authProviders.unverifiedUsers / authTotal) * 100,
                )}
                %)
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Moms</span>
              <span className="sa-mini-stat-value">
                {formatInt(collaboration.roles.mom)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Dads</span>
              <span className="sa-mini-stat-value">
                {formatInt(collaboration.roles.dad)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Caregivers</span>
              <span className="sa-mini-stat-value">
                {formatInt(collaboration.roles.caregiver)}
              </span>
            </div>
          </div>

          <div className="sa-two-col">
            <div className="sa-breakdown-list">
              <p className="sa-panel-sub">Language</p>
              {audience.languages.map((lang) => (
                <div key={lang.code} className="sa-bar-row">
                  <div className="sa-bar-meta">
                    <span className="sa-bar-name">
                      {LANGUAGE_LABELS[lang.code] ?? lang.code}
                    </span>
                    <span className="sa-bar-nums">
                      <strong>{formatInt(lang.count)}</strong> ({lang.pct}%)
                    </span>
                  </div>
                  <div className="sa-bar-track">
                    <div
                      className="sa-bar-fill"
                      style={{
                        width: `${lang.count > 0 ? Math.max(4, lang.pct) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="sa-breakdown-list">
              <p className="sa-panel-sub">Night Mode</p>
              {audience.nightModes.map((nm) => (
                <div key={nm.mode} className="sa-bar-row">
                  <div className="sa-bar-meta">
                    <span className="sa-bar-name">
                      {NIGHT_MODE_LABELS[nm.mode] ?? nm.mode}
                    </span>
                    <span className="sa-bar-nums">
                      <strong>{formatInt(nm.count)}</strong> ({nm.pct}%)
                    </span>
                  </div>
                  <div className="sa-bar-track">
                    <div
                      className="sa-bar-fill is-lilac"
                      style={{
                        width: `${nm.count > 0 ? Math.max(4, nm.pct) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Module Adoption &amp; Timezones</h2>
              <p className="sa-panel-sub">
                Active modules across {formatInt(data.kpis.totalFamilies)}{" "}
                families · {formatInt(audience.activeCareSchedulesFamilies)}{" "}
                with schedules · {formatInt(audience.remindersEnabledFamilies)}{" "}
                with reminders
              </p>
            </div>
          </div>

          <div className="sa-breakdown-list">
            {audience.modules.map((mod) => (
              <div key={mod.module} className="sa-bar-row">
                <div className="sa-bar-meta">
                  <span className="sa-bar-name">{mod.module}</span>
                  <span className="sa-bar-nums">
                    <strong>{formatInt(mod.familyCount)}</strong> ({mod.pct}%)
                  </span>
                </div>
                <div className="sa-bar-track">
                  <div
                    className="sa-bar-fill is-mint"
                    style={{
                      width: `${mod.familyCount > 0 ? Math.max(4, mod.pct) : 0}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          {audience.timezones.length > 0 && (
            <div className="sa-breakdown-list">
              <p className="sa-panel-sub">Top Family Timezones</p>
              {audience.timezones.map((tz) => (
                <div key={tz.timezone} className="sa-bar-meta">
                  <span className="sa-pill is-muted">{tz.timezone}</span>
                  <span className="sa-bar-nums">
                    <strong>{formatInt(tz.count)}</strong> families (
                    {Math.round((tz.count / maxTz) * 100)}% of top)
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function AiSafetyQuotasSection({
  data,
  onEditOverride,
}: {
  data: AdminOverviewResponse;
  onEditOverride: (family: AdminFamilyRow) => void;
}) {
  const { aiFeedback, aiByFeature, aiByModel, families, aiDefaults } = data;
  const nearLimitCount = families.filter((f) => f.nearQuotaLimit).length;
  const pausedCount = families.filter((f) => f.aiOverride?.aiPaused).length;
  const customCount = families.filter((f) => Boolean(f.aiOverride)).length;

  return (
    <div className="sa-section-stack">
      {/* Safety & Feedback KPIs */}
      <div className="sa-kpi-grid">
        <article className="sa-kpi-card tone-mint">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Helpful Rate</span>
            <span className="sa-kpi-chip">
              {formatInt(aiFeedback.totals.helpful)} helpful
            </span>
          </div>
          <div className="sa-kpi-value">
            {aiFeedback.totals.helpfulRatePct}%
          </div>
          <div className="sa-kpi-sub">
            {formatInt(aiFeedback.totals.notHelpful)} not helpful ·{" "}
            {formatInt(aiFeedback.totals.unrated)} unrated
          </div>
        </article>

        <article className="sa-kpi-card tone-coral">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Unsafe Flags</span>
            <span className="sa-kpi-chip">
              {formatInt(aiFeedback.totals.totalInsights)} total insights
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(aiFeedback.totals.unsafe)}
          </div>
          <div className="sa-kpi-sub">
            {aiFeedback.totals.unsafe > 0
              ? "Review flagged items below"
              : "Zero unsafe insights reported"}
          </div>
        </article>

        <article className="sa-kpi-card tone-peach">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Quota Pressure</span>
            <span className="sa-kpi-chip">
              Defaults: {aiDefaults.dailyOnDemandLimit}/d ·{" "}
              {aiDefaults.weeklyInsightLimit}/wk
            </span>
          </div>
          <div className="sa-kpi-value">{formatInt(nearLimitCount)}</div>
          <div className="sa-kpi-sub">
            Families at ≥80% of daily or weekly AI quota
          </div>
        </article>

        <article className="sa-kpi-card tone-lilac">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Active AI Overrides</span>
            <span className="sa-kpi-chip">{formatInt(pausedCount)} paused</span>
          </div>
          <div className="sa-kpi-value">{formatInt(customCount)}</div>
          <div className="sa-kpi-sub">
            Families with custom limits or AI kill-switch enabled
          </div>
        </article>
      </div>

      {/* Token Efficiency Matrix */}
      <section className="sa-panel">
        <div className="sa-panel-head">
          <div>
            <h2 className="sa-panel-title">Token Efficiency Breakdown</h2>
            <p className="sa-panel-sub">
              Input vs. output vs. reasoning (thinking) token distribution and
              unit economics
            </p>
          </div>
        </div>

        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead>
              <tr>
                <th>Feature / Model</th>
                <th className="is-num">Calls</th>
                <th className="is-num">Input Tokens</th>
                <th className="is-num">Output Tokens</th>
                <th className="is-num">Thinking Tokens</th>
                <th className="is-num">Avg / Call</th>
                <th className="is-num">Cost / 1k Tok</th>
                <th>Token Split</th>
              </tr>
            </thead>
            <tbody>
              {aiByFeature.map((item) => {
                const denom = Math.max(1, item.tokens);
                const inPct = Math.round((item.promptTokens / denom) * 100);
                const outPct = Math.round(
                  (item.completionTokens / denom) * 100,
                );
                const thinkPct = Math.max(0, 100 - inPct - outPct);
                return (
                  <tr key={item.feature}>
                    <td>
                      <strong>{FEATURE_LABELS[item.feature]}</strong>
                    </td>
                    <td className="is-num">{formatInt(item.calls)}</td>
                    <td className="is-num">
                      {formatCompactTokens(item.promptTokens)}
                    </td>
                    <td className="is-num">
                      {formatCompactTokens(item.completionTokens)}
                    </td>
                    <td className="is-num">
                      {formatCompactTokens(item.thinkingTokens)}
                    </td>
                    <td className="is-num">
                      {formatCompactTokens(item.avgTokensPerCall)}
                    </td>
                    <td className="is-num">
                      {formatUsd(item.costPer1kTokensUsd)}
                    </td>
                    <td>
                      <div
                        className="sa-token-stack"
                        title={`In ${inPct}% · Out ${outPct}% · Think ${thinkPct}%`}
                      >
                        {item.tokens > 0 && (
                          <>
                            <span
                              className="sa-tok-in"
                              style={{ width: `${inPct}%` }}
                            />
                            <span
                              className="sa-tok-out"
                              style={{ width: `${outPct}%` }}
                            />
                            <span
                              className="sa-tok-think"
                              style={{ width: `${thinkPct}%` }}
                            />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {aiByModel.map((m) => {
                const denom = Math.max(1, m.tokens);
                const inPct = Math.round((m.promptTokens / denom) * 100);
                const outPct = Math.round((m.completionTokens / denom) * 100);
                const thinkPct = Math.max(0, 100 - inPct - outPct);
                return (
                  <tr key={`model-${m.model}`}>
                    <td>
                      <span className="sa-pill is-muted">{m.model}</span>
                    </td>
                    <td className="is-num">{formatInt(m.calls)}</td>
                    <td className="is-num">
                      {formatCompactTokens(m.promptTokens)}
                    </td>
                    <td className="is-num">
                      {formatCompactTokens(m.completionTokens)}
                    </td>
                    <td className="is-num">
                      {formatCompactTokens(m.thinkingTokens)}
                    </td>
                    <td className="is-num">
                      {formatCompactTokens(m.avgTokensPerCall)}
                    </td>
                    <td className="is-num">
                      {formatUsd(m.costPer1kTokensUsd)}
                    </td>
                    <td>
                      <div
                        className="sa-token-stack"
                        title={`In ${inPct}% · Out ${outPct}% · Think ${thinkPct}%`}
                      >
                        {m.tokens > 0 && (
                          <>
                            <span
                              className="sa-tok-in"
                              style={{ width: `${inPct}%` }}
                            />
                            <span
                              className="sa-tok-out"
                              style={{ width: `${outPct}%` }}
                            />
                            <span
                              className="sa-tok-think"
                              style={{ width: `${thinkPct}%` }}
                            />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="sa-legend-row">
          <span>
            <i className="sa-dot is-in" /> Input tokens
          </span>
          <span>
            <i className="sa-dot is-out" /> Output tokens
          </span>
          <span>
            <i className="sa-dot is-think" /> Thinking / reasoning tokens
          </span>
        </div>
      </section>

      {/* Flagged AI Insights + Feedback by Kind/Model */}
      <div className="sa-two-col">
        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Flagged Insights (Safety &amp; Quality)</h2>
              <p className="sa-panel-sub">
                Insights marked unsafe or not helpful (metadata only)
              </p>
            </div>
          </div>

          {aiFeedback.flaggedRecent.length === 0 ? (
            <div className="sa-empty">
              No unsafe or not-helpful AI feedback flags recorded.
            </div>
          ) : (
            <div className="sa-table-wrap">
              <table className="sa-table sa-table-compact">
                <thead>
                  <tr>
                    <th>Flag</th>
                    <th>Family</th>
                    <th>Kind</th>
                    <th>Model</th>
                    <th className="is-num">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {aiFeedback.flaggedRecent.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span
                          className={`sa-pill ${item.feedback === "unsafe" ? "is-coral" : "is-peach"}`}
                        >
                          {item.feedback}
                        </span>
                      </td>
                      <td>{item.familyName}</td>
                      <td>{item.kind}</td>
                      <td>
                        <span className="sa-pill is-muted">{item.model}</span>
                      </td>
                      <td className="is-num">
                        {formatDateTime(item.feedbackAt ?? item.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Feedback by Insight Kind &amp; Model</h2>
              <p className="sa-panel-sub">
                Compare user satisfaction across prompt templates
              </p>
            </div>
          </div>

          {aiFeedback.byKind.length === 0 ? (
            <div className="sa-empty">No AI insights generated yet.</div>
          ) : (
            <div className="sa-table-wrap">
              <table className="sa-table sa-table-compact">
                <thead>
                  <tr>
                    <th>Kind / Model</th>
                    <th className="is-num">Total</th>
                    <th className="is-num">Helpful</th>
                    <th className="is-num">Not Helpful</th>
                    <th className="is-num">Unsafe</th>
                  </tr>
                </thead>
                <tbody>
                  {aiFeedback.byKind.map((row) => (
                    <tr key={`kind-${row.kind}`}>
                      <td>
                        <strong>{row.kind}</strong>
                      </td>
                      <td className="is-num">{formatInt(row.total)}</td>
                      <td className="is-num">{formatInt(row.helpful)}</td>
                      <td className="is-num">{formatInt(row.notHelpful)}</td>
                      <td className="is-num">{formatInt(row.unsafe)}</td>
                    </tr>
                  ))}
                  {aiFeedback.byModel.map((row) => (
                    <tr key={`fb-model-${row.model}`}>
                      <td>
                        <span className="sa-pill is-muted">{row.model}</span>
                      </td>
                      <td className="is-num">{formatInt(row.total)}</td>
                      <td className="is-num">{formatInt(row.helpful)}</td>
                      <td className="is-num">{formatInt(row.notHelpful)}</td>
                      <td className="is-num">{formatInt(row.unsafe)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Live AI Quotas & Per-Family Controls */}
      <section className="sa-panel">
        <div className="sa-panel-head">
          <div>
            <h2 className="sa-panel-title">Live Family AI Quotas &amp; Overrides</h2>
            <p className="sa-panel-sub">
              Real-time daily and weekly consumption per family with custom
              quota overrides
            </p>
          </div>
        </div>

        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead>
              <tr>
                <th>Family</th>
                <th>Status</th>
                <th className="is-num">Today On-Demand</th>
                <th className="is-num">Today Global</th>
                <th className="is-num">Weekly Insights</th>
                <th>Admin Note</th>
                <th className="is-num">Action</th>
              </tr>
            </thead>
            <tbody>
              {families.map((fam) => (
                <tr key={fam.id}>
                  <td>
                    <div className="sa-fam-name">{fam.name}</div>
                    <div className="sa-fam-meta">
                      {fam.ownerEmails.join(", ") || fam.timezone}
                    </div>
                  </td>
                  <td>
                    <div className="sa-pill-group">
                      {fam.aiOverride?.aiPaused ? (
                        <span className="sa-pill is-coral">AI Paused</span>
                      ) : fam.aiConsent ? (
                        <span className="sa-pill is-mint">AI Active</span>
                      ) : (
                        <span className="sa-pill is-muted">No Consent</span>
                      )}
                      {fam.aiOverride && (
                        <span className="sa-pill is-lilac">Override</span>
                      )}
                      {fam.nearQuotaLimit && (
                        <span className="sa-pill is-peach">Near Limit</span>
                      )}
                    </div>
                  </td>
                  <td className="is-num">
                    {fam.aiQuotaToday.onDemandCalls} /{" "}
                    {fam.aiQuotaToday.dailyOnDemandLimit}
                  </td>
                  <td className="is-num">
                    {fam.aiQuotaToday.totalCalls} /{" "}
                    {fam.aiQuotaToday.dailyGlobalLimit}
                  </td>
                  <td className="is-num">
                    {fam.aiInsightsThisWeek.used} /{" "}
                    {fam.aiInsightsThisWeek.limit}
                  </td>
                  <td>
                    <span className="sa-fam-meta">
                      {fam.aiOverride?.note ?? "—"}
                    </span>
                  </td>
                  <td className="is-num">
                    <button
                      type="button"
                      className="sa-inline-btn"
                      onClick={() => onEditOverride(fam)}
                    >
                      Configure
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function OperationsSecuritySection({
  data,
}: {
  data: AdminOverviewResponse;
}) {
  const { storage, notifications, securityRadar, pendingPurges } =
    data.operations;
  const maxTableRows = Math.max(1, storage.tableRows[0]?.rows ?? 1);

  return (
    <div className="sa-section-stack">
      {/* Storage & Notifications Hero KPIs */}
      <div className="sa-kpi-grid">
        <article className="sa-kpi-card tone-cocoa">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Media Storage (Base64)</span>
            <span className="sa-kpi-chip">Turso footprint</span>
          </div>
          <div className="sa-kpi-value">
            {formatBytes(storage.totalMediaBytes)}
          </div>
          <div className="sa-kpi-sub">
            {formatInt(storage.childPhotos.count)} child photos ·{" "}
            {formatInt(storage.growthPhotos.count)} growth ·{" "}
            {formatInt(storage.curhatAudios.count)} audio clips
          </div>
        </article>

        <article className="sa-kpi-card tone-mint">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Push Subscriptions</span>
            <span className="sa-kpi-chip">
              {formatInt(notifications.familiesWithPush)} families
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(notifications.activeSubscriptions)}
          </div>
          <div className="sa-kpi-sub">
            {formatInt(notifications.disabledSubscriptions)} disabled ·{" "}
            {formatInt(notifications.totalFailures)} delivery failures
          </div>
        </article>

        <article className="sa-kpi-card tone-sky">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Notifications Sent</span>
            <span className="sa-kpi-chip">
              {formatInt(notifications.sentLast24h)} / 24h
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(notifications.sentTotal)}
          </div>
          <div className="sa-kpi-sub">
            {formatInt(notifications.sentLast7d)} in 7d · Last:{" "}
            {formatDateTime(notifications.lastSentAt)}
          </div>
        </article>

        <article className="sa-kpi-card tone-coral">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Pending Soft-Deletes</span>
            <span className="sa-kpi-chip">7-day restore window</span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(
              pendingPurges.families.length + pendingPurges.children.length,
            )}
          </div>
          <div className="sa-kpi-sub">
            {formatInt(pendingPurges.families.length)} families ·{" "}
            {formatInt(pendingPurges.children.length)} children queued for purge
          </div>
        </article>
      </div>

      {/* Storage Breakdown + Reminder Health */}
      <div className="sa-two-col">
        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Storage &amp; Row Footprint</h2>
              <p className="sa-panel-sub">
                Media payload sizes and largest database tables
              </p>
            </div>
          </div>

          <div className="sa-mini-stats-grid">
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Child Photos</span>
              <span className="sa-mini-stat-value">
                {formatBytes(storage.childPhotos.bytes)}
              </span>
              <span className="sa-fam-meta">
                {formatInt(storage.childPhotos.count)} files
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Growth Photos</span>
              <span className="sa-mini-stat-value">
                {formatBytes(storage.growthPhotos.bytes)}
              </span>
              <span className="sa-fam-meta">
                {formatInt(storage.growthPhotos.count)} files
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Curhat Audio</span>
              <span className="sa-mini-stat-value">
                {formatBytes(storage.curhatAudios.bytes)}
              </span>
              <span className="sa-fam-meta">
                {formatInt(storage.curhatAudios.count)} clips
              </span>
            </div>
          </div>

          <div className="sa-breakdown-list">
            <p className="sa-panel-sub">Top Tables by Row Count</p>
            {storage.tableRows.map((row) => {
              const pctWidth = Math.round((row.rows / maxTableRows) * 100);
              return (
                <div key={row.table} className="sa-bar-row">
                  <div className="sa-bar-meta">
                    <span className="sa-bar-name">{row.table}</span>
                    <span className="sa-bar-nums">
                      <strong>{formatInt(row.rows)}</strong> rows
                    </span>
                  </div>
                  <div className="sa-bar-track">
                    <div
                      className="sa-bar-fill"
                      style={{
                        width: `${row.rows > 0 ? Math.max(4, pctWidth) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Rate-Limit &amp; Security Radar</h2>
              <p className="sa-panel-sub">
                Live rate-limit buckets across auth, API, and invite endpoints
              </p>
            </div>
          </div>

          <div className="sa-mini-stats-grid">
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Auth Email Buckets</span>
              <span className="sa-mini-stat-value">
                {formatInt(securityRadar.authEmailRateLimits.activeBuckets)}
              </span>
              <span className="sa-fam-meta">
                Max {securityRadar.authEmailRateLimits.maxCount} ·{" "}
                {formatInt(securityRadar.authEmailRateLimits.totalHits)} hits
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">API Buckets</span>
              <span className="sa-mini-stat-value">
                {formatInt(securityRadar.apiRateLimits.activeBuckets)}
              </span>
              <span className="sa-fam-meta">
                Max {securityRadar.apiRateLimits.maxCount} ·{" "}
                {formatInt(securityRadar.apiRateLimits.totalHits)} hits
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Invite Buckets</span>
              <span className="sa-mini-stat-value">
                {formatInt(securityRadar.inviteRateLimits.activeBuckets)}
              </span>
              <span className="sa-fam-meta">
                Max {securityRadar.inviteRateLimits.maxCount} ·{" "}
                {formatInt(securityRadar.inviteRateLimits.totalHits)} hits
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Auth Sign-in Buckets</span>
              <span className="sa-mini-stat-value">
                {formatInt(securityRadar.authCoreRateLimits.activeBuckets)}
              </span>
              <span className="sa-fam-meta">
                Max {securityRadar.authCoreRateLimits.maxCount} ·{" "}
                {formatInt(securityRadar.authCoreRateLimits.totalHits)} hits
              </span>
            </div>
          </div>

          {securityRadar.topHotKeys.length === 0 ? (
            <div className="sa-empty">No active rate-limit buckets right now.</div>
          ) : (
            <div className="sa-table-wrap">
              <table className="sa-table sa-table-compact">
                <thead>
                  <tr>
                    <th>Limiter</th>
                    <th>Masked Key</th>
                    <th className="is-num">Hits</th>
                    <th className="is-num">Window</th>
                  </tr>
                </thead>
                <tbody>
                  {securityRadar.topHotKeys.map((bucket, idx) => (
                    <tr key={`${bucket.source}-${idx}`}>
                      <td>
                        <span className="sa-pill is-muted">
                          {RATE_SOURCE_LABELS[bucket.source] ?? bucket.source}
                        </span>
                      </td>
                      <td>
                        <code>{bucket.maskedKey}</code>
                      </td>
                      <td className="is-num">
                        <strong>{formatInt(bucket.count)}</strong>
                      </td>
                      <td className="is-num">{formatDateTime(bucket.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Enabled Reminders Breakdown + Pending Purges Queue */}
      <div className="sa-two-col">
        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Enabled Reminders by Kind</h2>
              <p className="sa-panel-sub">
                {formatInt(notifications.enabledRemindersTotal)} active reminder
                rules configured by caregivers
              </p>
            </div>
          </div>

          {notifications.enabledRemindersByKind.length === 0 ? (
            <div className="sa-empty">No enabled reminders configured yet.</div>
          ) : (
            <div className="sa-breakdown-list">
              {notifications.enabledRemindersByKind.map((rem) => {
                const maxRem = Math.max(
                  1,
                  notifications.enabledRemindersByKind[0]?.count ?? 1,
                );
                return (
                  <div key={rem.kind} className="sa-bar-row">
                    <div className="sa-bar-meta">
                      <span className="sa-bar-name">
                        {rem.kind.replaceAll("_", " ")}
                      </span>
                      <span className="sa-bar-nums">
                        <strong>{formatInt(rem.count)}</strong> active
                      </span>
                    </div>
                    <div className="sa-bar-track">
                      <div
                        className="sa-bar-fill is-mint"
                        style={{
                          width: `${Math.max(4, Math.round((rem.count / maxRem) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Pending Soft-Deletes Queue</h2>
              <p className="sa-panel-sub">
                Records awaiting permanent purge after the 7-day grace window
              </p>
            </div>
          </div>

          {pendingPurges.families.length === 0 &&
          pendingPurges.children.length === 0 ? (
            <div className="sa-empty">
              No soft-deleted families or children pending purge.
            </div>
          ) : (
            <div className="sa-table-wrap">
              <table className="sa-table sa-table-compact">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Name / Family</th>
                    <th className="is-num">Deleted</th>
                    <th className="is-num">Purge After</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingPurges.families.map((fam) => (
                    <tr key={`pf-${fam.id}`}>
                      <td>
                        <span className="sa-pill is-coral">Family</span>
                      </td>
                      <td>{fam.name}</td>
                      <td className="is-num">
                        {formatShortDate(fam.deletedAt)}
                      </td>
                      <td className="is-num">
                        {formatShortDate(fam.purgeAfter)}
                      </td>
                    </tr>
                  ))}
                  {pendingPurges.children.map((ch) => (
                    <tr key={`pc-${ch.id}`}>
                      <td>
                        <span className="sa-pill is-peach">Child</span>
                      </td>
                      <td>Child in {ch.familyName}</td>
                      <td className="is-num">
                        {formatShortDate(ch.deletedAt)}
                      </td>
                      <td className="is-num">
                        {formatShortDate(ch.purgeAfter)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function ControlsBannerSection({
  data,
  onSaved,
  onEditOverride,
}: {
  data: AdminOverviewResponse;
  onSaved: () => void;
  onEditOverride: (family: AdminFamilyRow) => void;
}) {
  const [enabled, setEnabled] = useState(data.banner.enabled);
  const [tone, setTone] = useState<BannerTone>(data.banner.tone);
  const [title, setTitle] = useState(data.banner.title);
  const [message, setMessage] = useState(data.banner.message);
  const [linkLabel, setLinkLabel] = useState(data.banner.linkLabel ?? "");
  const [linkUrl, setLinkUrl] = useState(data.banner.linkUrl ?? "");
  const [dismissible, setDismissible] = useState(data.banner.dismissible);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const familiesWithOverrides = data.families.filter((f) =>
    Boolean(f.aiOverride),
  );

  async function handleSaveBanner(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setStatus(null);
    setError(null);
    try {
      await saveSystemBanner({
        enabled,
        tone,
        title: title.trim(),
        message: message.trim(),
        linkLabel: linkLabel.trim() || null,
        linkUrl: linkUrl.trim() || null,
        dismissible,
      });
      setStatus(
        enabled
          ? "Announcement banner published to all users."
          : "Announcement banner disabled.",
      );
      window.dispatchEvent(new Event("familycradle:banner-updated"));
      onSaved();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save announcement.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sa-two-col">
      <section className="sa-panel">
        <div className="sa-panel-head">
          <div>
            <h2 className="sa-panel-title">
              In-App Announcement / Maintenance Banner
            </h2>
            <p className="sa-panel-sub">
              Shown at the top of FamilyCradle for all users (updating
              resurfaces dismissed banners)
            </p>
          </div>
        </div>

        <form className="sa-form" onSubmit={(e) => void handleSaveBanner(e)}>
          <label className="sa-checkbox-row">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>
              <strong>Enable banner globally</strong>
            </span>
          </label>

          <div className="sa-field-row">
            <label className="sa-field">
              <span>Banner Tone</span>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as BannerTone)}
              >
                <option value="info">Info (Sky)</option>
                <option value="release">Release / New Feature (Mint)</option>
                <option value="warning">Warning (Peach)</option>
                <option value="maintenance">Maintenance Alert (Coral)</option>
              </select>
            </label>

            <label className="sa-checkbox-row sa-checkbox-align">
              <input
                type="checkbox"
                checked={dismissible}
                onChange={(e) => setDismissible(e.target.checked)}
              />
              <span>Allow users to dismiss</span>
            </label>
          </div>

          <label className="sa-field">
            <span>Headline / Title</span>
            <input
              type="text"
              maxLength={120}
              placeholder="e.g. Scheduled maintenance tonight at 23:00 WIB"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label className="sa-field">
            <span>Message</span>
            <textarea
              rows={3}
              maxLength={500}
              placeholder="Optional extra details shown next to the headline…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>

          <div className="sa-field-row">
            <label className="sa-field">
              <span>Link Label (optional)</span>
              <input
                type="text"
                maxLength={60}
                placeholder="e.g. What's new"
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
              />
            </label>
            <label className="sa-field">
              <span>Link URL (/path or https://…)</span>
              <input
                type="text"
                maxLength={300}
                placeholder="/insights or https://…"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
              />
            </label>
          </div>

          {(title.trim() || message.trim()) && (
            <div className={`sa-banner-preview is-${tone}`}>
              <strong>{title.trim() || "Preview"}</strong>{" "}
              <span>{message.trim()}</span>
              {linkUrl.trim() && (
                <span className="sa-banner-preview-link">
                  {linkLabel.trim() || "Learn more"}
                </span>
              )}
            </div>
          )}

          {error && (
            <p className="portal-error" role="alert">
              {error}
            </p>
          )}
          {status && (
            <p className="sa-status-ok" role="status">
              {status}
            </p>
          )}

          <div className="sa-form-actions">
            <button type="submit" className="portal-primary" disabled={saving}>
              {saving ? "Saving…" : "Save Banner"}
            </button>
          </div>
        </form>
      </section>

      <section className="sa-panel">
        <div className="sa-panel-head">
          <div>
            <h2 className="sa-panel-title">Active Per-Family AI Overrides</h2>
            <p className="sa-panel-sub">
              Default caps: {data.aiDefaults.dailyOnDemandLimit} on-demand/day ·{" "}
              {data.aiDefaults.dailyGlobalLimit} global/day ·{" "}
              {data.aiDefaults.weeklyInsightLimit} insights/week
            </p>
          </div>
        </div>

        {familiesWithOverrides.length === 0 ? (
          <div className="sa-empty">
            All families are using standard AI quota limits. Click{" "}
            <strong>Configure</strong> on any family row to set a custom limit
            or pause AI.
          </div>
        ) : (
          <div className="sa-table-wrap">
            <table className="sa-table sa-table-compact">
              <thead>
                <tr>
                  <th>Family</th>
                  <th>Override</th>
                  <th className="is-num">Action</th>
                </tr>
              </thead>
              <tbody>
                {familiesWithOverrides.map((fam) => (
                  <tr key={fam.id}>
                    <td>
                      <div className="sa-fam-name">{fam.name}</div>
                      <div className="sa-fam-meta">
                        {fam.aiOverride?.note ??
                          fam.ownerEmails.join(", ") ??
                          "—"}
                      </div>
                    </td>
                    <td>
                      <div className="sa-pill-group">
                        {fam.aiOverride?.aiPaused && (
                          <span className="sa-pill is-coral">Paused</span>
                        )}
                        {fam.aiOverride?.weeklyInsightLimit !== null && (
                          <span className="sa-pill is-lilac">
                            {fam.aiOverride?.weeklyInsightLimit}/wk
                          </span>
                        )}
                        {fam.aiOverride?.dailyOnDemandLimit !== null && (
                          <span className="sa-pill is-peach">
                            {fam.aiOverride?.dailyOnDemandLimit}/day
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="is-num">
                      <button
                        type="button"
                        className="sa-inline-btn"
                        onClick={() => onEditOverride(fam)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function AiOverrideModal({
  family,
  aiDefaults,
  onClose,
  onSaved,
}: {
  family: AdminFamilyRow;
  aiDefaults: AdminOverviewResponse["aiDefaults"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [aiPaused, setAiPaused] = useState(
    family.aiOverride?.aiPaused ?? false,
  );
  const [dailyOnDemand, setDailyOnDemand] = useState(
    family.aiOverride?.dailyOnDemandLimit !== null &&
      family.aiOverride?.dailyOnDemandLimit !== undefined
      ? String(family.aiOverride.dailyOnDemandLimit)
      : "",
  );
  const [dailyGlobal, setDailyGlobal] = useState(
    family.aiOverride?.dailyGlobalLimit !== null &&
      family.aiOverride?.dailyGlobalLimit !== undefined
      ? String(family.aiOverride.dailyGlobalLimit)
      : "",
  );
  const [weeklyInsight, setWeeklyInsight] = useState(
    family.aiOverride?.weeklyInsightLimit !== null &&
      family.aiOverride?.weeklyInsightLimit !== undefined
      ? String(family.aiOverride.weeklyInsightLimit)
      : "",
  );
  const [note, setNote] = useState(family.aiOverride?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function parseOptionalInt(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0) return Number.NaN;
    return parsed;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsedOnDemand = parseOptionalInt(dailyOnDemand);
    const parsedGlobal = parseOptionalInt(dailyGlobal);
    const parsedWeekly = parseOptionalInt(weeklyInsight);
    if (
      Number.isNaN(parsedOnDemand) ||
      Number.isNaN(parsedGlobal) ||
      Number.isNaN(parsedWeekly)
    ) {
      setError("Custom quota limits must be valid whole numbers.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await saveFamilyAiOverride(family.id, {
        aiPaused,
        dailyOnDemandLimit: parsedOnDemand,
        dailyGlobalLimit: parsedGlobal,
        weeklyInsightLimit: parsedWeekly,
        note: note.trim() || null,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save override.");
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setSaving(true);
    setError(null);
    try {
      await resetFamilyAiOverride(family.id);
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not reset override.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="sa-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sa-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sa-override-title"
      >
        <div className="sa-modal-head">
          <div>
            <h2 id="sa-override-title" className="sa-panel-title">
              AI Quota Override · {family.name}
            </h2>
            <p className="sa-panel-sub">
              Today: {family.aiQuotaToday.onDemandCalls}/
              {family.aiQuotaToday.dailyOnDemandLimit} calls · This week:{" "}
              {family.aiInsightsThisWeek.used}/{family.aiInsightsThisWeek.limit}{" "}
              insights
            </p>
          </div>
          <button
            type="button"
            className="sa-inline-btn"
            aria-label="Close dialog"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <form className="sa-form" onSubmit={(e) => void handleSubmit(e)}>
          <label className="sa-checkbox-row">
            <input
              type="checkbox"
              checked={aiPaused}
              onChange={(e) => setAiPaused(e.target.checked)}
            />
            <span>
              <strong>Pause AI features for this family</strong> (blocks new AI
              Insights &amp; Curhat AI replies)
            </span>
          </label>

          <div className="sa-field-row">
            <label className="sa-field">
              <span>Weekly Insights Limit</span>
              <input
                type="number"
                min={0}
                max={1000}
                placeholder={`Default (${aiDefaults.weeklyInsightLimit})`}
                value={weeklyInsight}
                onChange={(e) => setWeeklyInsight(e.target.value)}
              />
            </label>
            <label className="sa-field">
              <span>Daily On-Demand Limit</span>
              <input
                type="number"
                min={1}
                max={10000}
                placeholder={`Default (${aiDefaults.dailyOnDemandLimit})`}
                value={dailyOnDemand}
                onChange={(e) => setDailyOnDemand(e.target.value)}
              />
            </label>
            <label className="sa-field">
              <span>Daily Global Limit</span>
              <input
                type="number"
                min={1}
                max={50000}
                placeholder={`Default (${aiDefaults.dailyGlobalLimit})`}
                value={dailyGlobal}
                onChange={(e) => setDailyGlobal(e.target.value)}
              />
            </label>
          </div>

          <label className="sa-field">
            <span>Admin Note (optional)</span>
            <input
              type="text"
              maxLength={200}
              placeholder="e.g. Beta tester family — higher weekly insights"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          {error && (
            <p className="portal-error" role="alert">
              {error}
            </p>
          )}

          <div className="sa-form-actions">
            {family.aiOverride && (
              <button
                type="button"
                className="portal-secondary"
                disabled={saving}
                onClick={() => void handleReset()}
              >
                Reset to Defaults
              </button>
            )}
            <button
              type="button"
              className="portal-secondary"
              disabled={saving}
              onClick={onClose}
            >
              Cancel
            </button>
            <button type="submit" className="portal-primary" disabled={saving}>
              {saving ? "Saving…" : "Save Override"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
