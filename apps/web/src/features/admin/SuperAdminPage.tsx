import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ApiRequestError } from "../family/familyApi";
import {
  AiOverrideModal,
  AiSafetyQuotasSection,
  ControlsBannerSection,
  FamilyStatusModal,
  GrowthAudienceSection,
  OperationsSecuritySection,
  UserModerationModal,
} from "./AdminPanels";
import {
  fetchAdminOverview,
  type AdminFamilyRow,
  type AdminOverviewResponse,
  type AdminRangeKey,
  type AiFeatureKey,
} from "./adminApi";
import "./SuperAdminPage.css";

type CurrencyMode = "both" | "usd" | "idr";
type ChartMode = "activity" | "ai";
type FamilyFilter =
  | "all"
  | "with-ai"
  | "ai-consent"
  | "near-limit"
  | "custom-ai"
  | "suspended";
type UserFilter = "all" | "active" | "disabled" | "unverified" | "super-admin";
type FamilySortKey =
  | "aiCostUsdAllTime"
  | "aiCostUsdInRange"
  | "aiCallsAllTime"
  | "totalLogs"
  | "childCount"
  | "memberCount"
  | "lastActivityAt";
type TableTab = "families" | "users" | "ai-events";
type AdminSection = "overview" | "growth" | "ai-safety" | "ops" | "controls";

const RANGE_OPTIONS: Array<{ key: AdminRangeKey; label: string }> = [
  { key: "7d", label: "7D" },
  { key: "30d", label: "30D" },
  { key: "90d", label: "90D" },
  { key: "all", label: "All time" },
];

const FEATURE_LABELS: Record<AiFeatureKey, string> = {
  insight: "AI Insights",
  curhat_reply: "Curhat Replies",
  curhat_summary: "Curhat Daily Summaries",
};

function formatInt(n: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function formatUsd(usd: number): string {
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

function formatIdr(idr: number): string {
  return `Rp ${new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: idr < 100 ? 1 : 0,
  }).format(idr)}`;
}

function formatCostPair(
  usd: number,
  idr: number,
  mode: CurrencyMode,
): { primary: string; secondary: string | null } {
  if (mode === "usd") return { primary: formatUsd(usd), secondary: null };
  if (mode === "idr") return { primary: formatIdr(idr), secondary: null };
  return { primary: formatUsd(usd), secondary: formatIdr(idr) };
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

function escapeCsvCell(value: string | number | boolean | null): string {
  const raw = value === null ? "" : String(value);
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replaceAll('"', '""')}"`;
  }
  return raw;
}

function exportFamiliesCsv(data: AdminOverviewResponse) {
  const headers = [
    "Family ID",
    "Family Name",
    "Owner Emails",
    "Timezone",
    "AI Consent",
    "Members",
    "Children",
    "Total Logs",
    `Logs (${data.range})`,
    "AI Calls (All Time)",
    `AI Calls (${data.range})`,
    "AI Quota Calls (All Time)",
    "AI Tokens (All Time)",
    "AI Cost USD (All Time)",
    "AI Cost IDR (All Time)",
    `AI Cost USD (${data.range})`,
    `AI Cost IDR (${data.range})`,
    "Insights Calls",
    "Curhat Replies",
    "Curhat Summaries",
    "Created At",
    "Last Activity At",
  ];
  const rows = data.families.map((fam) => [
    fam.id,
    fam.name,
    fam.ownerEmails.join("; "),
    fam.timezone,
    fam.aiConsent,
    fam.memberCount,
    fam.childCount,
    fam.totalLogs,
    fam.logsInRange,
    fam.aiCallsAllTime,
    fam.aiCallsInRange,
    fam.aiQuotaCallsAllTime,
    fam.aiTokensAllTime,
    fam.aiCostUsdAllTime,
    fam.aiCostIdrAllTime,
    fam.aiCostUsdInRange,
    fam.aiCostIdrInRange,
    fam.aiBreakdown.insight,
    fam.aiBreakdown.curhatReply,
    fam.aiBreakdown.curhatSummary,
    fam.createdAt,
    fam.lastActivityAt,
  ]);
  const csv = [headers, ...rows]
    .map((line) => line.map(escapeCsvCell).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `familycradle-admin-families-${data.range}-${data.generatedAt.slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function SuperAdminPage({
  isSuperAdmin,
  authChecked,
}: {
  isSuperAdmin: boolean;
  authChecked: boolean;
}) {
  const [range, setRange] = useState<AdminRangeKey>("30d");
  const [currency, setCurrency] = useState<CurrencyMode>("both");
  const [chartMode, setChartMode] = useState<ChartMode>("activity");
  const [activeSection, setActiveSection] = useState<AdminSection>("overview");
  const [activeTab, setActiveTab] = useState<TableTab>("families");
  const [editingFamilyId, setEditingFamilyId] = useState<string | null>(null);
  const [suspendingFamilyId, setSuspendingFamilyId] = useState<string | null>(
    null,
  );
  const [moderatingUser, setModeratingUser] = useState<{
    id: string;
    mode: "status" | "delete";
  } | null>(null);

  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [familySearch, setFamilySearch] = useState("");
  const [familyFilter, setFamilyFilter] = useState<FamilyFilter>("all");
  const [familySortKey, setFamilySortKey] =
    useState<FamilySortKey>("aiCostUsdAllTime");
  const [familySortDir, setFamilySortDir] = useState<"asc" | "desc">("desc");
  const [userSearch, setUserSearch] = useState("");
  const [userFilter, setUserFilter] = useState<UserFilter>("all");

  const triggerRefresh = useCallback(() => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    setRefreshTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    if (!authChecked || !isSuperAdmin) return;
    let active = true;
    void fetchAdminOverview(range)
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setError(null);
        setForbidden(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiRequestError && err.status === 403) {
          setForbidden(true);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load admin metrics.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authChecked, isSuperAdmin, range, refreshTick]);

  const handleSortFamily = (key: FamilySortKey) => {
    if (familySortKey === key) {
      setFamilySortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setFamilySortKey(key);
      setFamilySortDir("desc");
    }
  };

  const filteredFamilies = useMemo(() => {
    if (!data) return [];
    const q = familySearch.trim().toLowerCase();
    const list = data.families.filter((fam) => {
      if (familyFilter === "with-ai" && fam.aiCallsAllTime === 0) return false;
      if (familyFilter === "ai-consent" && !fam.aiConsent) return false;
      if (familyFilter === "near-limit" && !fam.nearQuotaLimit) return false;
      if (familyFilter === "custom-ai" && !fam.aiOverride) return false;
      if (familyFilter === "suspended" && !fam.suspended) return false;
      if (!q) return true;
      return (
        fam.name.toLowerCase().includes(q) ||
        (fam.creatorEmail?.toLowerCase().includes(q) ?? false) ||
        fam.ownerEmails.some((e) => e.toLowerCase().includes(q)) ||
        fam.timezone.toLowerCase().includes(q)
      );
    });
    const dir = familySortDir === "desc" ? -1 : 1;
    return [...list].sort((a: AdminFamilyRow, b: AdminFamilyRow) => {
      if (familySortKey === "lastActivityAt") {
        return a.lastActivityAt.localeCompare(b.lastActivityAt) * dir;
      }
      return ((a[familySortKey] as number) - (b[familySortKey] as number)) * dir;
    });
  }, [data, familyFilter, familySearch, familySortDir, familySortKey]);

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = userSearch.trim().toLowerCase();
    return data.recentUsers.filter((u) => {
      if (userFilter === "active" && u.disabled) return false;
      if (userFilter === "disabled" && !u.disabled) return false;
      if (userFilter === "unverified" && u.emailVerified) return false;
      if (userFilter === "super-admin" && !u.isSuperAdmin) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.families ?? []).some((f) => f.name.toLowerCase().includes(q))
      );
    });
  }, [data, userFilter, userSearch]);

  const editingFamily = useMemo(
    () =>
      editingFamilyId && data
        ? (data.families.find((f) => f.id === editingFamilyId) ?? null)
        : null,
    [data, editingFamilyId],
  );
  const suspendingFamily = useMemo(
    () =>
      suspendingFamilyId && data
        ? (data.families.find((f) => f.id === suspendingFamilyId) ?? null)
        : null,
    [data, suspendingFamilyId],
  );
  const moderatingUserRow = useMemo(
    () =>
      moderatingUser && data
        ? (data.recentUsers.find((u) => u.id === moderatingUser.id) ?? null)
        : null,
    [data, moderatingUser],
  );

  if (!authChecked) {
    return (
      <section className="super-admin-shell" aria-busy="true">
        <div className="sa-state-card">
          <h1 className="sa-title">Super Admin</h1>
          <p className="sa-subtitle">Verifying administrator permissions…</p>
        </div>
      </section>
    );
  }

  if (forbidden || !isSuperAdmin) {
    return (
      <section className="super-admin-shell">
        <div className="sa-state-card" role="alert">
          <span className="sa-state-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width={26}
              height={26}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="M12 8v4" />
              <path d="M12 16h.01" />
            </svg>
          </span>
          <h1 className="sa-title">Access Restricted</h1>
          <p className="sa-subtitle">
            This dashboard is only accessible to authorized FamilyCradle super
            administrators.
          </p>
          <Link to="/today" className="portal-primary">
            Back to Today
          </Link>
        </div>
      </section>
    );
  }

  if (error && !data) {
    return (
      <section className="super-admin-shell">
        <div className="sa-state-card" role="alert">
          <h1 className="sa-title">Could not load Super Admin metrics</h1>
          <p className="sa-subtitle">{error}</p>
          <button
            type="button"
            className="portal-primary"
            onClick={triggerRefresh}
          >
            Retry
          </button>
        </div>
      </section>
    );
  }

  const kpis = data?.kpis;
  const maxLogTypeCount = Math.max(
    1,
    ...(data?.logsByType.map((item) => item.count) ?? [1]),
  );
  const totalAiSpendUsd = kpis?.ai.totalCostUsd ?? 0;
  const rangeLabel =
    RANGE_OPTIONS.find((opt) => opt.key === range)?.label ?? range;

  const totalSpendFmt = formatCostPair(
    kpis?.ai.totalCostUsd ?? 0,
    kpis?.ai.totalCostIdr ?? 0,
    currency,
  );
  const rangeSpendFmt = formatCostPair(
    kpis?.ai.rangeCostUsd ?? 0,
    kpis?.ai.rangeCostIdr ?? 0,
    currency,
  );

  return (
    <section
      className="super-admin-shell"
      aria-label="FamilyCradle Super Admin Dashboard"
    >
      {/* Header */}
      <header className="sa-header">
        <div className="sa-header-copy">
          <div className="sa-eyebrow-row">
            <span className="sa-badge">
              <svg
                viewBox="0 0 24 24"
                width={13}
                height={13}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
              Super Admin
            </span>
            {data?.superAdminEmail && (
              <span className="sa-email-pill">{data.superAdminEmail}</span>
            )}
          </div>
          <h1 className="sa-title">Platform Overview &amp; AI Cost Monitor</h1>
          <p className="sa-subtitle">
            High-level telemetry across users, families, children, activity
            logs, and per-family AI spend.
          </p>
        </div>

        <div className="sa-controls">
          <div
            className="sa-segmented"
            role="group"
            aria-label="Date range filter"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`sa-seg-btn ${range === opt.key ? "is-active" : ""}`}
                aria-pressed={range === opt.key}
                onClick={() => {
                  if (opt.key !== range) {
                    setLoading(true);
                    setRange(opt.key);
                  }
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            className="sa-segmented"
            role="group"
            aria-label="Currency display"
          >
            {(
              [
                { key: "both", label: "USD + IDR" },
                { key: "usd", label: "USD" },
                { key: "idr", label: "IDR" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`sa-seg-btn ${currency === opt.key ? "is-active" : ""}`}
                aria-pressed={currency === opt.key}
                onClick={() => setCurrency(opt.key)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="sa-action-btn"
            disabled={loading}
            onClick={triggerRefresh}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>

          {data && (
            <button
              type="button"
              className="sa-action-btn"
              onClick={() => exportFamiliesCsv(data)}
            >
              Export CSV
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="portal-error" role="alert">
          {error}
        </div>
      )}

      {/* High-level KPI Hero Grid */}
      <div className="sa-kpi-grid" aria-label="Key platform metrics">
        <article className="sa-kpi-card tone-cocoa">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Total Users</span>
            <span className="sa-kpi-chip">
              +{formatInt(kpis?.newUsersInRange ?? 0)} ({rangeLabel})
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(kpis?.totalUsers ?? 0)}
          </div>
          <div className="sa-kpi-sub">
            {formatInt(kpis?.verifiedUsers ?? 0)} verified ·{" "}
            {formatInt(kpis?.activeUsers7d ?? 0)} active 7d
            {(kpis?.disabledUsers ?? 0) > 0
              ? ` · ${formatInt(kpis?.disabledUsers ?? 0)} disabled`
              : ` · ${formatInt(kpis?.activeSessionsNow ?? 0)} live sessions`}
          </div>
        </article>

        <article className="sa-kpi-card tone-mint">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Families</span>
            <span className="sa-kpi-chip">
              +{formatInt(kpis?.newFamiliesInRange ?? 0)} ({rangeLabel})
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(kpis?.totalFamilies ?? 0)}
          </div>
          <div className="sa-kpi-sub">
            {formatInt(kpis?.familiesWithAiConsent ?? 0)} AI consent ·{" "}
            {formatInt(kpis?.familiesWithAiUsage ?? 0)} using AI
            {(kpis?.suspendedFamilies ?? 0) > 0
              ? ` · ${formatInt(kpis?.suspendedFamilies ?? 0)} suspended`
              : ""}
          </div>
        </article>

        <article className="sa-kpi-card tone-peach">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Children</span>
            <span className="sa-kpi-chip">
              +{formatInt(kpis?.newChildrenInRange ?? 0)} ({rangeLabel})
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(kpis?.totalChildren ?? 0)}
          </div>
          <div className="sa-kpi-sub">
            {kpis && kpis.totalFamilies > 0
              ? `${(kpis.totalChildren / kpis.totalFamilies).toFixed(2)} avg per family`
              : "0 avg per family"}
            {kpis && kpis.deletedChildren > 0
              ? ` · ${formatInt(kpis.deletedChildren)} archived`
              : ""}
          </div>
        </article>

        <article className="sa-kpi-card tone-sky">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Total Logs</span>
            <span className="sa-kpi-chip">
              {formatInt(kpis?.logsLast24h ?? 0)} / 24h
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(kpis?.totalLogs ?? 0)}
          </div>
          <div className="sa-kpi-sub">
            {formatInt(kpis?.logsInRange ?? 0)} in {rangeLabel}
            {kpis && kpis.totalFamilies > 0
              ? ` · ${Math.round(kpis.totalLogs / kpis.totalFamilies)} / family`
              : ""}
          </div>
        </article>

        <article className="sa-kpi-card tone-lilac">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">AI Spend (All Time)</span>
            <span className="sa-kpi-chip">
              {rangeSpendFmt.primary} ({rangeLabel})
            </span>
          </div>
          <div className="sa-kpi-value">{totalSpendFmt.primary}</div>
          <div className="sa-kpi-sub">
            {totalSpendFmt.secondary ? `${totalSpendFmt.secondary} · ` : ""}
            Avg {formatUsd(kpis?.ai.avgCostPerAiFamilyUsd ?? 0)} / active AI
            family
          </div>
        </article>

        <article className="sa-kpi-card tone-coral">
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">AI Calls &amp; Tokens</span>
            <span className="sa-kpi-chip">
              {formatInt(kpis?.ai.rangeCalls ?? 0)} ({rangeLabel})
            </span>
          </div>
          <div className="sa-kpi-value">
            {formatInt(kpis?.ai.totalCalls ?? 0)}
          </div>
          <div className="sa-kpi-sub">
            {formatCompactTokens(kpis?.ai.totalTokens ?? 0)} tokens ·{" "}
            {formatUsd(kpis?.ai.avgCostPerCallUsd ?? 0)} / call
          </div>
        </article>
      </div>

      {/* Top-Level Dashboard Section Navigation */}
      <nav className="sa-section-nav" aria-label="Dashboard sections">
        {(
          [
            { key: "overview", label: "Overview" },
            {
              key: "growth",
              label: "Growth & Audience",
              badge: data?.retention.quietFamilies.length
                ? `${data.retention.quietFamilies.length} quiet`
                : undefined,
            },
            {
              key: "ai-safety",
              label: "AI Safety & Quotas",
              badge: data?.aiFeedback.totals.unsafe
                ? `${data.aiFeedback.totals.unsafe} unsafe`
                : undefined,
              badgeUrgent: Boolean(data?.aiFeedback.totals.unsafe),
            },
            {
              key: "ops",
              label: "Operations & Security",
              badge:
                data &&
                data.operations.pendingPurges.families.length +
                  data.operations.pendingPurges.children.length >
                  0
                  ? `${
                      data.operations.pendingPurges.families.length +
                      data.operations.pendingPurges.children.length
                    } purge`
                  : undefined,
            },
            {
              key: "controls",
              label: "Controls, QRIS & Supporters",
              badge: (kpis?.unreadSupporterNotes ?? 0) > 0
                ? `${kpis?.unreadSupporterNotes} new`
                : data?.banner.enabled
                  ? "Live"
                  : undefined,
              badgeUrgent: (kpis?.unreadSupporterNotes ?? 0) > 0,
            },
          ] as Array<{
            key: AdminSection;
            label: string;
            badge?: string | undefined;
            badgeUrgent?: boolean;
          }>
        ).map((sec) => (
          <button
            key={sec.key}
            type="button"
            className={`sa-section-btn ${activeSection === sec.key ? "is-active" : ""}`}
            aria-current={activeSection === sec.key ? "page" : undefined}
            onClick={() => setActiveSection(sec.key)}
          >
            <span>{sec.label}</span>
            {sec.badge && (
              <span
                className={`sa-tab-count ${sec.badgeUrgent ? "is-urgent" : ""}`}
              >
                {sec.badge}
              </span>
            )}
          </button>
        ))}
      </nav>

      {activeSection === "growth" && data && (
        <GrowthAudienceSection data={data} />
      )}

      {activeSection === "ai-safety" && data && (
        <AiSafetyQuotasSection
          key={data.systemAiConfig?.updatedAt ?? "default-ai"}
          data={data}
          onSaved={triggerRefresh}
          onEditOverride={(fam) => setEditingFamilyId(fam.id)}
        />
      )}

      {activeSection === "ops" && data && (
        <OperationsSecuritySection data={data} />
      )}

      {activeSection === "controls" && data && (
        <ControlsBannerSection
          key={`${data.banner.updatedAt}:${data.supportConfig?.updatedAt ?? ""}:${data.systemAiConfig?.updatedAt ?? ""}`}
          data={data}
          onSaved={triggerRefresh}
          onEditOverride={(fam) => setEditingFamilyId(fam.id)}
        />
      )}

      {activeSection === "overview" && (
        <>
          {/* Charts Row */}
      <div className="sa-charts-grid">
        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Daily Trend</h2>
              <p className="sa-panel-sub">
                {chartMode === "activity"
                  ? "Activity logs created per day"
                  : "AI spend (USD) & call volume per day"}
              </p>
            </div>
            <div className="sa-segmented" role="group" aria-label="Chart metric">
              <button
                type="button"
                className={`sa-seg-btn ${chartMode === "activity" ? "is-active" : ""}`}
                onClick={() => setChartMode("activity")}
              >
                Logs
              </button>
              <button
                type="button"
                className={`sa-seg-btn ${chartMode === "ai" ? "is-active" : ""}`}
                onClick={() => setChartMode("ai")}
              >
                AI Spend
              </button>
            </div>
          </div>

          <div className="sa-chart-box">
            {data && data.dailyTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === "activity" ? (
                  <AreaChart
                    data={data.dailyTrend}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="saLogsGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ee9f45" stopOpacity={0.36} />
                        <stop offset="95%" stopColor="#ee9f45" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(140,99,67,0.14)"
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v: string) => v.slice(5)}
                      tick={{ fontSize: 11, fill: "currentColor" }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: "currentColor" }}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: "0.75rem",
                        border: "1px solid rgba(140,99,67,0.22)",
                        background: "var(--color-cocoa-50)",
                        color: "var(--color-cocoa-900)",
                        fontSize: "0.8rem",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="logs"
                      name="Logs"
                      stroke="#8c6343"
                      strokeWidth={2.2}
                      fill="url(#saLogsGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="newUsers"
                      name="New users"
                      stroke="#61bbaa"
                      strokeWidth={2}
                      fillOpacity={0}
                    />
                  </AreaChart>
                ) : (
                  <BarChart
                    data={data.dailyTrend}
                    margin={{ top: 8, right: 12, left: -4, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(140,99,67,0.14)"
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v: string) => v.slice(5)}
                      tick={{ fontSize: 11, fill: "currentColor" }}
                    />
                    <YAxis
                      tickFormatter={(v: number) => `$${v}`}
                      tick={{ fontSize: 11, fill: "currentColor" }}
                    />
                    <Tooltip
                      formatter={(val, name) => {
                        const num = typeof val === "number" ? val : Number(val);
                        if (name === "AI Cost (USD)") return [formatUsd(num), name];
                        return [formatInt(num), name];
                      }}
                      contentStyle={{
                        borderRadius: "0.75rem",
                        border: "1px solid rgba(140,99,67,0.22)",
                        background: "var(--color-cocoa-50)",
                        color: "var(--color-cocoa-900)",
                        fontSize: "0.8rem",
                      }}
                    />
                    <Bar
                      dataKey="aiCostUsd"
                      name="AI Cost (USD)"
                      fill="#9b8bd1"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            ) : (
              <div className="sa-empty">No daily data yet.</div>
            )}
          </div>
        </section>

        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Logs by Activity Type</h2>
              <p className="sa-panel-sub">
                Distribution across all {formatInt(kpis?.totalLogs ?? 0)} entries
              </p>
            </div>
          </div>

          <div className="sa-breakdown-list">
            {(data?.logsByType ?? []).map((item) => {
              const pct = Math.round((item.count / maxLogTypeCount) * 100);
              return (
                <div key={item.type} className="sa-bar-row">
                  <div className="sa-bar-meta">
                    <span className="sa-bar-name">{item.type}</span>
                    <span className="sa-bar-nums">
                      <strong>{formatInt(item.count)}</strong>{" "}
                      <span>
                        (+{formatInt(item.countInRange)} in {rangeLabel})
                      </span>
                    </span>
                  </div>
                  <div className="sa-bar-track">
                    <div
                      className="sa-bar-fill"
                      style={{ width: `${item.count > 0 ? Math.max(4, pct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* AI Feature/Model Breakdown + Platform Health Records */}
      <div className="sa-two-col">
        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">AI Cost Breakdown</h2>
              <p className="sa-panel-sub">
                By feature &amp; model ({formatInt(kpis?.ai.exactCostCalls ?? 0)}{" "}
                exact OpenRouter · {formatInt(kpis?.ai.estimatedCostCalls ?? 0)}{" "}
                estimated)
              </p>
            </div>
          </div>

          <div className="sa-breakdown-list">
            {(data?.aiByFeature ?? []).map((item) => {
              const share =
                totalAiSpendUsd > 0
                  ? Math.round((item.costUsd / totalAiSpendUsd) * 100)
                  : 0;
              const costFmt = formatCostPair(
                item.costUsd,
                item.costIdr,
                currency,
              );
              return (
                <div key={item.feature} className="sa-bar-row">
                  <div className="sa-bar-meta">
                    <span className="sa-bar-name">
                      {FEATURE_LABELS[item.feature]}
                    </span>
                    <span className="sa-bar-nums">
                      <strong>{costFmt.primary}</strong>
                      {costFmt.secondary ? ` (${costFmt.secondary})` : ""} ·{" "}
                      {formatInt(item.calls)} calls ·{" "}
                      {formatCompactTokens(item.tokens)} tok
                    </span>
                  </div>
                  <div className="sa-bar-track">
                    <div
                      className="sa-bar-fill is-lilac"
                      style={{
                        width: `${item.costUsd > 0 ? Math.max(4, share) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {data && data.aiByModel.length > 0 && (
            <div className="sa-breakdown-list">
              <p className="sa-panel-sub">Models used</p>
              {data.aiByModel.map((m) => {
                const costFmt = formatCostPair(m.costUsd, m.costIdr, currency);
                return (
                  <div key={m.model} className="sa-bar-meta">
                    <span className="sa-pill is-muted">{m.model}</span>
                    <span className="sa-bar-nums">
                      <strong>{costFmt.primary}</strong> ·{" "}
                      {formatInt(m.calls)} calls ·{" "}
                      {formatCompactTokens(m.tokens)} tok
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="sa-panel">
          <div className="sa-panel-head">
            <div>
              <h2 className="sa-panel-title">Health &amp; Feature Adoption</h2>
              <p className="sa-panel-sub">
                Records stored across health, curhat, and push modules
              </p>
            </div>
          </div>

          <div className="sa-mini-stats-grid">
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Growth records</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.growthMeasurements ?? 0)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Vaccines given</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.vaccinesGiven ?? 0)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Milestones met</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.milestonesAchieved ?? 0)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Medicine plans</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.medicinePlans ?? 0)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">MPASI foods</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.mpasiFoods ?? 0)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">AI insights saved</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.aiInsights ?? 0)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Curhat messages</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.curhatEntries ?? 0)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Curhat summaries</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.curhatSummaries ?? 0)}
              </span>
            </div>
            <div className="sa-mini-stat">
              <span className="sa-mini-stat-label">Push devices</span>
              <span className="sa-mini-stat-value">
                {formatInt(kpis?.healthRecords.pushSubscriptions ?? 0)}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Main Drill-Down Panel: Families & AI Costs | Users | Recent AI Calls */}
      <section className="sa-panel">
        <div className="sa-tabs-bar">
          <div className="sa-tabs" role="tablist" aria-label="Admin views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "families"}
              className={`sa-tab-btn ${activeTab === "families" ? "is-active" : ""}`}
              onClick={() => setActiveTab("families")}
            >
              Families &amp; AI Costs
              <span className="sa-tab-count">
                {formatInt(data?.families.length ?? 0)}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "users"}
              className={`sa-tab-btn ${activeTab === "users" ? "is-active" : ""}`}
              onClick={() => setActiveTab("users")}
            >
              Users Directory
              <span className="sa-tab-count">
                {formatInt(kpis?.totalUsers ?? 0)}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ai-events"}
              className={`sa-tab-btn ${activeTab === "ai-events" ? "is-active" : ""}`}
              onClick={() => setActiveTab("ai-events")}
            >
              Recent AI Calls
              <span className="sa-tab-count">
                {formatInt(data?.recentAiEvents.length ?? 0)}
              </span>
            </button>
          </div>
        </div>

        {activeTab === "families" && (
          <>
            <div className="sa-table-toolbar">
              <input
                type="search"
                className="sa-search-input"
                placeholder="Search family name, parent email, or timezone…"
                aria-label="Search families"
                value={familySearch}
                onChange={(e) => setFamilySearch(e.target.value)}
              />
              <div className="sa-filter-pills">
                {(
                  [
                    { key: "all", label: "All families" },
                    { key: "with-ai", label: "With AI usage" },
                    { key: "ai-consent", label: "AI consent on" },
                    { key: "near-limit", label: "Near AI quota" },
                    { key: "custom-ai", label: "Custom / Timed AI" },
                    { key: "suspended", label: "Suspended" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    className={`sa-filter-pill ${familyFilter === pill.key ? "is-active" : ""}`}
                    onClick={() => setFamilyFilter(pill.key)}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="sa-table-wrap">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Family &amp; Owners</th>
                    <th className="is-num">
                      <button
                        type="button"
                        className="sa-sort-btn"
                        onClick={() => handleSortFamily("memberCount")}
                      >
                        Members
                        {familySortKey === "memberCount"
                          ? familySortDir === "desc"
                            ? " ↓"
                            : " ↑"
                          : ""}
                      </button>
                    </th>
                    <th className="is-num">
                      <button
                        type="button"
                        className="sa-sort-btn"
                        onClick={() => handleSortFamily("childCount")}
                      >
                        Children
                        {familySortKey === "childCount"
                          ? familySortDir === "desc"
                            ? " ↓"
                            : " ↑"
                          : ""}
                      </button>
                    </th>
                    <th className="is-num">
                      <button
                        type="button"
                        className="sa-sort-btn"
                        onClick={() => handleSortFamily("totalLogs")}
                      >
                        Logs
                        {familySortKey === "totalLogs"
                          ? familySortDir === "desc"
                            ? " ↓"
                            : " ↑"
                          : ""}
                      </button>
                    </th>
                    <th className="is-num">
                      <button
                        type="button"
                        className="sa-sort-btn"
                        onClick={() => handleSortFamily("aiCallsAllTime")}
                      >
                        AI Calls &amp; Tokens
                        {familySortKey === "aiCallsAllTime"
                          ? familySortDir === "desc"
                            ? " ↓"
                            : " ↑"
                          : ""}
                      </button>
                    </th>
                    <th className="is-num">
                      <button
                        type="button"
                        className="sa-sort-btn"
                        onClick={() => handleSortFamily("aiCostUsdInRange")}
                      >
                        AI Cost ({rangeLabel})
                        {familySortKey === "aiCostUsdInRange"
                          ? familySortDir === "desc"
                            ? " ↓"
                            : " ↑"
                          : ""}
                      </button>
                    </th>
                    <th className="is-num">
                      <button
                        type="button"
                        className="sa-sort-btn"
                        onClick={() => handleSortFamily("aiCostUsdAllTime")}
                      >
                        AI Cost (All)
                        {familySortKey === "aiCostUsdAllTime"
                          ? familySortDir === "desc"
                            ? " ↓"
                            : " ↑"
                          : ""}
                      </button>
                    </th>
                    <th className="is-num">
                      <button
                        type="button"
                        className="sa-sort-btn"
                        onClick={() => handleSortFamily("lastActivityAt")}
                      >
                        Last Active
                        {familySortKey === "lastActivityAt"
                          ? familySortDir === "desc"
                            ? " ↓"
                            : " ↑"
                          : ""}
                      </button>
                    </th>
                    <th className="is-num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFamilies.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="sa-empty">
                        No families match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredFamilies.map((fam) => {
                      const costAll = formatCostPair(
                        fam.aiCostUsdAllTime,
                        fam.aiCostIdrAllTime,
                        currency,
                      );
                      const costRange = formatCostPair(
                        fam.aiCostUsdInRange,
                        fam.aiCostIdrInRange,
                        currency,
                      );
                      const sharePct =
                        totalAiSpendUsd > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (fam.aiCostUsdAllTime / totalAiSpendUsd) * 100,
                              ),
                            )
                          : 0;
                      return (
                        <tr key={fam.id}>
                          <td>
                            <div className="sa-fam-name">
                              <span>{fam.name}</span>
                              {fam.suspended && (
                                <span className="sa-pill is-coral">
                                  Suspended
                                </span>
                              )}
                              {fam.aiOverride?.aiPaused ? (
                                <span className="sa-pill is-coral">
                                  AI paused
                                </span>
                              ) : fam.aiOverride?.aiExpiresAt &&
                                fam.aiOverride.isExpired ? (
                                <span className="sa-pill is-coral">
                                  AI expired
                                </span>
                              ) : fam.aiEffectivePaused ? (
                                <span className="sa-pill is-muted">
                                  AI locked
                                </span>
                              ) : (
                                fam.aiConsent && (
                                  <span className="sa-pill is-mint">AI on</span>
                                )
                              )}
                              {fam.aiOverride?.aiExpiresAt &&
                                !fam.aiOverride.isExpired && (
                                  <span className="sa-pill is-lilac">
                                    Pass until{" "}
                                    {fam.aiOverride.aiExpiresAt.slice(0, 10)}
                                  </span>
                                )}
                              {fam.aiBonusCredits > 0 && (
                                <span className="sa-pill is-mint">
                                  +{fam.aiBonusCredits} bonus
                                </span>
                              )}
                              {fam.aiOverride &&
                                !fam.aiOverride.aiPaused &&
                                !fam.aiOverride.aiExpiresAt && (
                                  <span className="sa-pill is-lilac">
                                    Custom
                                  </span>
                                )}
                              {fam.nearQuotaLimit && (
                                <span className="sa-pill is-peach">
                                  Near limit
                                </span>
                              )}
                            </div>
                            <div className="sa-fam-meta">
                              {fam.ownerEmails.length > 0
                                ? fam.ownerEmails.join(", ")
                                : fam.creatorEmail ?? "—"}
                              {" · "}
                              {fam.timezone}
                              {" · "}
                              Quota: {fam.aiQuotaToday.onDemandCalls}/
                              {fam.aiQuotaToday.dailyOnDemandLimit}d ·{" "}
                              {fam.aiInsightsThisWeek.used}/
                              {fam.aiInsightsThisWeek.limit}wk
                            </div>
                          </td>
                          <td className="is-num">{formatInt(fam.memberCount)}</td>
                          <td className="is-num">{formatInt(fam.childCount)}</td>
                          <td className="is-num">
                            <div className="sa-cost-cell">
                              <span className="sa-cost-primary">
                                {formatInt(fam.totalLogs)}
                              </span>
                              <span className="sa-cost-secondary">
                                +{formatInt(fam.logsInRange)} ({rangeLabel})
                              </span>
                            </div>
                          </td>
                          <td className="is-num">
                            <div className="sa-cost-cell">
                              <span className="sa-cost-primary">
                                {formatInt(fam.aiCallsAllTime)} calls
                              </span>
                              <span className="sa-cost-secondary">
                                {formatCompactTokens(fam.aiTokensAllTime)} tokens
                              </span>
                              {fam.aiCallsAllTime > 0 && (
                                <div className="sa-ai-subcounts">
                                  <span>Ins {fam.aiBreakdown.insight}</span>
                                  <span>·</span>
                                  <span>Cur {fam.aiBreakdown.curhatReply}</span>
                                  <span>·</span>
                                  <span>Sum {fam.aiBreakdown.curhatSummary}</span>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="is-num">
                            <div className="sa-cost-cell">
                              <span className="sa-cost-primary">
                                {costRange.primary}
                              </span>
                              {costRange.secondary && (
                                <span className="sa-cost-secondary">
                                  {costRange.secondary}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="is-num">
                            <div className="sa-cost-cell">
                              <span className="sa-cost-primary">
                                {costAll.primary}
                              </span>
                              {costAll.secondary && (
                                <span className="sa-cost-secondary">
                                  {costAll.secondary}
                                </span>
                              )}
                              {fam.aiCostUsdAllTime > 0 && (
                                <div
                                  className="sa-share-bar"
                                  title={`${sharePct}% of total AI spend`}
                                >
                                  <div
                                    className="sa-share-fill"
                                    style={{
                                      width: `${Math.max(4, sharePct)}%`,
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="is-num">
                            <div className="sa-cost-cell">
                              <span>{formatShortDate(fam.lastActivityAt)}</span>
                              <span className="sa-cost-secondary">
                                Joined {formatShortDate(fam.createdAt)}
                              </span>
                            </div>
                          </td>
                          <td className="is-num">
                            <div className="sa-action-group">
                              <button
                                type="button"
                                className="sa-inline-btn"
                                onClick={() => setEditingFamilyId(fam.id)}
                              >
                                Manage AI
                              </button>
                              <button
                                type="button"
                                className={`sa-inline-btn${fam.suspended ? "" : " is-danger"}`}
                                onClick={() => setSuspendingFamilyId(fam.id)}
                              >
                                {fam.suspended ? "Unsuspend" : "Suspend"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {activeTab === "users" && (
          <>
            <div className="sa-table-toolbar">
              <input
                type="search"
                className="sa-search-input"
                placeholder="Search user name, email, or family…"
                aria-label="Search users"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
              <div className="sa-filter-pills">
                {(
                  [
                    { key: "all", label: "All users" },
                    { key: "active", label: "Active" },
                    { key: "disabled", label: "Disabled" },
                    { key: "unverified", label: "Unverified" },
                    { key: "super-admin", label: "Super Admins" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    className={`sa-filter-pill ${userFilter === pill.key ? "is-active" : ""}`}
                    onClick={() => setUserFilter(pill.key)}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="sa-table-wrap">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Status</th>
                    <th className="is-num">Families</th>
                    <th className="is-num">Logs Created</th>
                    <th className="is-num">Last Session</th>
                    <th className="is-num">Joined</th>
                    <th className="is-num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="sa-empty">
                        No matching users found.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <div className="sa-fam-name">
                            <span>{u.name}</span>
                            {u.isSuperAdmin && (
                              <span className="sa-pill is-peach">
                                Super Admin
                              </span>
                            )}
                            {u.disabled && (
                              <span className="sa-pill is-coral">Disabled</span>
                            )}
                          </div>
                          <div className="sa-fam-meta">
                            {u.email}
                            {u.disabled && u.disabledReason
                              ? ` · ${u.disabledReason}`
                              : ""}
                          </div>
                          {(u.families ?? []).length > 0 && (
                            <div className="sa-pill-group" style={{ marginTop: 4 }}>
                              {(u.families ?? []).map((famLink) => (
                                <button
                                  key={famLink.id}
                                  type="button"
                                  className="sa-link-btn"
                                  onClick={() => setEditingFamilyId(famLink.id)}
                                  title="Open AI settings for this family"
                                >
                                  {famLink.name} ({famLink.role})
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                        <td>
                          <span
                            className={`sa-pill ${u.disabled ? "is-coral" : u.emailVerified ? "is-mint" : "is-muted"}`}
                          >
                            {u.disabled
                              ? "Disabled"
                              : u.emailVerified
                                ? "Verified"
                                : "Unverified"}
                          </span>
                        </td>
                        <td className="is-num">{formatInt(u.familyCount)}</td>
                        <td className="is-num">{formatInt(u.logCount)}</td>
                        <td className="is-num">
                          {formatDateTime(u.lastSessionAt)}
                        </td>
                        <td className="is-num">
                          {formatShortDate(u.createdAt)}
                        </td>
                        <td className="is-num">
                          {u.isSuperAdmin ? (
                            <span className="sa-pill is-muted">Protected</span>
                          ) : (
                            <div className="sa-action-group">
                              <button
                                type="button"
                                className={`sa-inline-btn${u.disabled ? "" : " is-danger"}`}
                                onClick={() =>
                                  setModeratingUser({
                                    id: u.id,
                                    mode: "status",
                                  })
                                }
                              >
                                {u.disabled ? "Enable" : "Disable"}
                              </button>
                              <button
                                type="button"
                                className="sa-inline-btn is-danger"
                                onClick={() =>
                                  setModeratingUser({
                                    id: u.id,
                                    mode: "delete",
                                  })
                                }
                              >
                                Delete
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {activeTab === "ai-events" && (
          <div className="sa-table-wrap">
            <table className="sa-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Family</th>
                  <th>Feature</th>
                  <th>Model</th>
                  <th className="is-num">Tokens (In / Out / Think)</th>
                  <th className="is-num">Cost</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recentAiEvents.length ?? 0) === 0 ? (
                  <tr>
                    <td colSpan={7} className="sa-empty">
                      No AI usage events recorded yet.
                    </td>
                  </tr>
                ) : (
                  (data?.recentAiEvents ?? []).map((ev) => {
                    const costFmt = formatCostPair(
                      ev.costUsd,
                      ev.costIdr,
                      currency,
                    );
                    return (
                      <tr key={ev.id}>
                        <td>{formatDateTime(ev.createdAt)}</td>
                        <td>
                          <strong>{ev.familyName}</strong>
                        </td>
                        <td>
                          <span className="sa-pill is-lilac">
                            {FEATURE_LABELS[ev.feature]}
                          </span>
                        </td>
                        <td>
                          <span className="sa-pill is-muted">{ev.model}</span>
                        </td>
                        <td className="is-num">
                          <div className="sa-cost-cell">
                            <span className="sa-cost-primary">
                              {formatInt(ev.totalTokens)}
                            </span>
                            <span className="sa-cost-secondary">
                              {formatInt(ev.promptTokens)} /{" "}
                              {formatInt(ev.completionTokens)} /{" "}
                              {formatInt(ev.thinkingTokens)}
                            </span>
                          </div>
                        </td>
                        <td className="is-num">
                          <div className="sa-cost-cell">
                            <span className="sa-cost-primary">
                              {costFmt.primary}
                            </span>
                            {costFmt.secondary && (
                              <span className="sa-cost-secondary">
                                {costFmt.secondary}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span
                            className={`sa-pill ${ev.costSource === "exact" ? "is-mint" : "is-peach"}`}
                          >
                            {ev.costSource === "exact" ? "Exact" : "Estimated"}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      )}

      {editingFamily && data && (
        <AiOverrideModal
          key={editingFamily.id}
          family={editingFamily}
          aiDefaults={data.aiDefaults}
          onClose={() => setEditingFamilyId(null)}
          onSaved={triggerRefresh}
        />
      )}

      {suspendingFamily && (
        <FamilyStatusModal
          family={suspendingFamily}
          onClose={() => setSuspendingFamilyId(null)}
          onSaved={triggerRefresh}
        />
      )}

      {moderatingUserRow && moderatingUser && (
        <UserModerationModal
          user={moderatingUserRow}
          initialMode={moderatingUser.mode}
          onClose={() => setModeratingUser(null)}
          onSaved={triggerRefresh}
        />
      )}

      {data && (
        <footer className="sa-footnote">
          <span>
            Last updated: {formatDateTime(data.generatedAt)} · FX reference: 1
            USD = Rp {formatInt(data.usdToIdr)}
          </span>
          <span>
            Exact costs come from OpenRouter usage billing; legacy rows without
            OpenRouter cost use conservative fallback token rates.
          </span>
        </footer>
      )}
    </section>
  );
}
