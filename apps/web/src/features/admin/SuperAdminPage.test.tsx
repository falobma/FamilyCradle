import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminOverviewResponse } from "./adminApi";
import { SuperAdminPage } from "./SuperAdminPage";

const mockOverview: AdminOverviewResponse = {
  generatedAt: "2026-12-18T10:00:00.000Z",
  superAdminEmail: "falobma36@gmail.com",
  range: "30d",
  usdToIdr: 16500,
  aiDefaults: {
    dailyOnDemandLimit: 50,
    dailyGlobalLimit: 200,
    weeklyInsightLimit: 10,
  },
  kpis: {
    totalUsers: 42,
    deletedUsers: 1,
    verifiedUsers: 40,
    newUsersInRange: 9,
    activeSessionsNow: 12,
    activeUsers7d: 18,
    totalFamilies: 24,
    deletedFamilies: 1,
    familiesWithAiConsent: 15,
    familiesWithAiUsage: 10,
    newFamiliesInRange: 4,
    totalChildren: 31,
    deletedChildren: 0,
    newChildrenInRange: 5,
    totalLogs: 4820,
    logsInRange: 1120,
    logsLast24h: 145,
    healthRecords: {
      growthMeasurements: 88,
      vaccinesGiven: 132,
      milestonesAchieved: 210,
      medicinePlans: 14,
      mpasiFoods: 96,
      curhatEntries: 190,
      curhatSummaries: 34,
      aiInsights: 75,
      pushSubscriptions: 19,
    },
    ai: {
      totalCalls: 265,
      quotaCallsAllTime: 265,
      rangeCalls: 94,
      promptTokens: 520000,
      completionTokens: 130000,
      thinkingTokens: 20000,
      totalTokens: 670000,
      rangeTokens: 240000,
      totalCostUsd: 1.4825,
      totalCostIdr: 24461.25,
      rangeCostUsd: 0.54,
      rangeCostIdr: 8910,
      avgCostPerAiFamilyUsd: 0.14825,
      avgCostPerCallUsd: 0.005594,
      exactCostCalls: 220,
      estimatedCostCalls: 45,
    },
  },
  logsByType: [
    { type: "bottle", count: 1800, countInRange: 420 },
    { type: "sleep", count: 1200, countInRange: 300 },
    { type: "diaper", count: 950, countInRange: 210 },
  ],
  dailyTrend: [
    {
      date: "2026-12-17",
      logs: 140,
      newUsers: 2,
      aiCalls: 10,
      aiTokens: 24000,
      aiCostUsd: 0.06,
      aiCostIdr: 990,
    },
    {
      date: "2026-12-18",
      logs: 145,
      newUsers: 3,
      aiCalls: 12,
      aiTokens: 28000,
      aiCostUsd: 0.075,
      aiCostIdr: 1237.5,
    },
  ],
  aiByFeature: [
    {
      feature: "insight",
      calls: 75,
      callsInRange: 25,
      promptTokens: 220000,
      completionTokens: 65000,
      thinkingTokens: 15000,
      tokens: 300000,
      avgTokensPerCall: 4000,
      costPer1kTokensUsd: 0.002267,
      costUsd: 0.68,
      costIdr: 11220,
      costUsdInRange: 0.24,
      costIdrInRange: 3960,
    },
    {
      feature: "curhat_reply",
      calls: 156,
      callsInRange: 58,
      promptTokens: 230000,
      completionTokens: 55000,
      thinkingTokens: 5000,
      tokens: 290000,
      avgTokensPerCall: 1859,
      costPer1kTokensUsd: 0.002241,
      costUsd: 0.65,
      costIdr: 10725,
      costUsdInRange: 0.25,
      costIdrInRange: 4125,
    },
    {
      feature: "curhat_summary",
      calls: 34,
      callsInRange: 11,
      promptTokens: 70000,
      completionTokens: 10000,
      thinkingTokens: 0,
      tokens: 80000,
      avgTokensPerCall: 2353,
      costPer1kTokensUsd: 0.001906,
      costUsd: 0.1525,
      costIdr: 2516.25,
      costUsdInRange: 0.05,
      costIdrInRange: 825,
    },
  ],
  aiByModel: [
    {
      model: "openai/gpt-6-luna",
      calls: 265,
      promptTokens: 520000,
      completionTokens: 130000,
      thinkingTokens: 20000,
      tokens: 670000,
      avgTokensPerCall: 2528,
      costPer1kTokensUsd: 0.002213,
      costUsd: 1.4825,
      costIdr: 24461.25,
      costUsdInRange: 0.54,
      costIdrInRange: 8910,
    },
  ],
  aiFeedback: {
    totals: {
      helpful: 28,
      notHelpful: 2,
      unsafe: 1,
      unrated: 44,
      totalInsights: 75,
      helpfulRatePct: 90.3,
    },
    byModel: [
      {
        model: "openai/gpt-6-luna",
        helpful: 28,
        notHelpful: 2,
        unsafe: 1,
        total: 75,
      },
    ],
    byKind: [
      { kind: "pattern", helpful: 20, notHelpful: 1, unsafe: 1, total: 50 },
    ],
    flaggedRecent: [
      {
        id: "ins-flag-1",
        familyId: "fam-1",
        familyName: "Keluarga Cemara",
        kind: "pattern",
        model: "openai/gpt-6-luna",
        feedback: "unsafe",
        feedbackAt: "2026-12-18T08:00:00.000Z",
        createdAt: "2026-12-18T07:50:00.000Z",
      },
    ],
  },
  activationFunnel: [
    {
      key: "signed_up",
      label: "Signed up",
      count: 42,
      pctOfSignups: 100,
      pctOfPrev: 100,
    },
    {
      key: "email_verified",
      label: "Email verified",
      count: 40,
      pctOfSignups: 95.2,
      pctOfPrev: 95.2,
    },
  ],
  retention: {
    dauUsers: 11,
    wauUsers: 18,
    mauUsers: 30,
    userStickinessPct: 36.7,
    dauFamilies: 8,
    wauFamilies: 14,
    mauFamilies: 21,
    familyStickinessPct: 38.1,
    quietFamilies: [
      {
        id: "fam-2",
        name: "Keluarga Bahagia",
        ownerEmails: ["ayah@bahagia.id"],
        totalLogs: 410,
        lastActivityAt: "2026-12-05T08:00:00.000Z",
        daysSilent: 13,
      },
    ],
  },
  collaboration: {
    soloFamilies: 10,
    multiCaregiverFamilies: 14,
    multiCaregiverPct: 58.3,
    avgMembersPerFamily: 1.75,
    roles: { mom: 20, dad: 14, caregiver: 8 },
    invites: {
      total: 20,
      redeemed: 15,
      pendingActive: 2,
      expired: 2,
      revoked: 1,
      conversionPct: 75,
    },
  },
  audience: {
    authProviders: {
      googleOnly: 25,
      passwordOnly: 14,
      bothLinked: 3,
      other: 0,
      unverifiedUsers: 2,
      unverifiedPct: 4.8,
    },
    languages: [
      { code: "id", count: 30, pct: 71.4 },
      { code: "en", count: 8, pct: 19 },
      { code: "mixed", count: 4, pct: 9.5 },
    ],
    nightModes: [
      { mode: "auto", count: 28, pct: 66.7 },
      { mode: "on", count: 10, pct: 23.8 },
      { mode: "off", count: 4, pct: 9.5 },
    ],
    timezones: [{ timezone: "Asia/Jakarta", count: 20 }],
    modules: [{ module: "bottle", familyCount: 24, pct: 100 }],
    activeCareSchedulesFamilies: 12,
    activeMedicinePlansFamilies: 5,
    remindersEnabledFamilies: 14,
  },
  operations: {
    storage: {
      childPhotos: { count: 18, bytes: 1_200_000 },
      growthPhotos: { count: 22, bytes: 2_400_000 },
      curhatAudios: { count: 10, bytes: 4_500_000 },
      totalMediaBytes: 8_100_000,
      tableRows: [{ table: "log_entry", rows: 4820 }],
    },
    notifications: {
      activeSubscriptions: 19,
      disabledSubscriptions: 2,
      familiesWithPush: 14,
      totalFailures: 3,
      enabledRemindersTotal: 35,
      enabledRemindersByKind: [{ kind: "feed_interval", count: 20 }],
      sentTotal: 540,
      sentLast7d: 90,
      sentLast24h: 15,
      lastSentAt: "2026-12-18T09:00:00.000Z",
    },
    securityRadar: {
      authEmailRateLimits: { activeBuckets: 2, maxCount: 3, totalHits: 5 },
      apiRateLimits: { activeBuckets: 4, maxCount: 20, totalHits: 45 },
      inviteRateLimits: { activeBuckets: 0, maxCount: 0, totalHits: 0 },
      authCoreRateLimits: { activeBuckets: 1, maxCount: 4, totalHits: 4 },
      topHotKeys: [
        {
          source: "api",
          maskedKey: "user:019…a2b3",
          count: 20,
          at: "2026-12-18T09:50:00.000Z",
        },
      ],
    },
    pendingPurges: {
      families: [
        {
          id: "fam-del",
          name: "Old Family",
          deletedAt: "2026-12-15T00:00:00.000Z",
          purgeAfter: "2026-12-22T00:00:00.000Z",
        },
      ],
      children: [],
    },
  },
  banner: {
    enabled: false,
    tone: "info",
    title: "",
    message: "",
    linkLabel: null,
    linkUrl: null,
    dismissible: true,
    updatedAt: "2026-12-18T00:00:00.000Z",
  },
  families: [
    {
      id: "fam-1",
      name: "Keluarga Cemara",
      timezone: "Asia/Jakarta",
      createdAt: "2026-11-01T00:00:00.000Z",
      aiConsent: true,
      suspended: false,
      suspendedReason: null,
      suspendedAt: null,
      creatorEmail: "bunda@cemara.id",
      ownerEmails: ["bunda@cemara.id"],
      memberCount: 2,
      childCount: 2,
      totalLogs: 1250,
      logsInRange: 310,
      lastActivityAt: "2026-12-18T09:00:00.000Z",
      aiCallsAllTime: 90,
      aiCallsInRange: 30,
      aiQuotaCallsAllTime: 90,
      aiTokensAllTime: 240000,
      aiTokensInRange: 80000,
      aiCostUsdAllTime: 0.52,
      aiCostIdrAllTime: 8580,
      aiCostUsdInRange: 0.18,
      aiCostIdrInRange: 2970,
      aiBreakdown: { insight: 20, curhatReply: 60, curhatSummary: 10 },
      aiQuotaToday: {
        onDemandCalls: 42,
        totalCalls: 42,
        dailyOnDemandLimit: 50,
        dailyGlobalLimit: 200,
      },
      aiInsightsThisWeek: { used: 8, limit: 10 },
      aiEffectivePaused: false,
      aiBonusCredits: 5,
      aiOverride: null,
      nearQuotaLimit: true,
    },
    {
      id: "fam-2",
      name: "Keluarga Bahagia",
      timezone: "Asia/Makassar",
      createdAt: "2026-11-15T00:00:00.000Z",
      aiConsent: false,
      suspended: false,
      suspendedReason: null,
      suspendedAt: null,
      creatorEmail: "ayah@bahagia.id",
      ownerEmails: ["ayah@bahagia.id"],
      memberCount: 1,
      childCount: 1,
      totalLogs: 410,
      logsInRange: 100,
      lastActivityAt: "2026-12-17T08:00:00.000Z",
      aiCallsAllTime: 0,
      aiCallsInRange: 0,
      aiQuotaCallsAllTime: 0,
      aiTokensAllTime: 0,
      aiTokensInRange: 0,
      aiCostUsdAllTime: 0,
      aiCostIdrAllTime: 0,
      aiCostUsdInRange: 0,
      aiCostIdrInRange: 0,
      aiBreakdown: { insight: 0, curhatReply: 0, curhatSummary: 0 },
      aiQuotaToday: {
        onDemandCalls: 0,
        totalCalls: 0,
        dailyOnDemandLimit: 50,
        dailyGlobalLimit: 200,
      },
      aiInsightsThisWeek: { used: 0, limit: 10 },
      aiEffectivePaused: false,
      aiBonusCredits: 0,
      aiOverride: null,
      nearQuotaLimit: false,
    },
  ],
  recentUsers: [
    {
      id: "u-1",
      name: "Falob Admin",
      email: "falobma36@gmail.com",
      emailVerified: true,
      createdAt: "2026-10-01T00:00:00.000Z",
      familyCount: 1,
      logCount: 120,
      lastSessionAt: "2026-12-18T09:30:00.000Z",
      isSuperAdmin: true,
      disabled: false,
      disabledReason: null,
      disabledAt: null,
      families: [],
    },
    {
      id: "u-2",
      name: "Bunda Cemara",
      email: "bunda@cemara.id",
      emailVerified: true,
      createdAt: "2026-11-01T00:00:00.000Z",
      familyCount: 1,
      logCount: 95,
      lastSessionAt: "2026-12-18T08:00:00.000Z",
      isSuperAdmin: false,
      disabled: false,
      disabledReason: null,
      disabledAt: null,
      families: [
        { id: "fam-1", name: "Keluarga Cemara", role: "mom", isSoleParent: true },
      ],
    },
  ],
  supporterNotes: [
    {
      id: "note-1",
      userId: "u-2",
      userEmail: "bunda@cemara.id",
      familyId: "fam-1",
      familyName: "Keluarga Cemara",
      senderName: "Bunda Cemara",
      amountIdr: 50000,
      message: "Terima kasih atas FamilyCradle!",
      screenshotData:
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      status: "unread",
      adminNote: null,
      acknowledgedAt: null,
      createdAt: "2026-12-18T09:00:00.000Z",
    },
  ],
  recentAiEvents: [
    {
      id: "ev-1",
      familyId: "fam-1",
      familyName: "Keluarga Cemara",
      feature: "curhat_reply",
      model: "openai/gpt-6-luna",
      promptTokens: 1200,
      completionTokens: 400,
      thinkingTokens: 0,
      totalTokens: 1600,
      costUsd: 0.0032,
      costIdr: 52.8,
      costSource: "exact",
      createdAt: "2026-12-18T09:15:00.000Z",
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SuperAdminPage", () => {
  it("shows Access Restricted for non-super-admin users without fetching admin overview", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(
      <MemoryRouter>
        <SuperAdminPage isSuperAdmin={false} authChecked={true} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Access Restricted")).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("renders high-level KPIs, section tabs, AI safety/quotas, operations, and override modal", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(mockOverview), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    render(
      <MemoryRouter>
        <SuperAdminPage isSuperAdmin={true} authChecked={true} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByText("Platform Overview & AI Cost Monitor"),
      ).toBeInTheDocument();
    });

    expect(screen.getByText("falobma36@gmail.com")).toBeInTheDocument();
    expect(screen.getByText("4,820")).toBeInTheDocument();
    expect(screen.getAllByText("$1.48").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Keluarga Cemara")).toBeInTheDocument();

    // Filter to families with AI usage
    fireEvent.click(screen.getByRole("button", { name: "With AI usage" }));
    expect(screen.getByText("Keluarga Cemara")).toBeInTheDocument();
    expect(screen.queryByText("Keluarga Bahagia")).not.toBeInTheDocument();

    // Switch to Growth & Audience section
    fireEvent.click(
      screen.getByRole("button", { name: /Growth & Audience/i }),
    );
    expect(screen.getByText("Activation Funnel")).toBeInTheDocument();
    expect(screen.getByText("At-Risk / Quiet Families")).toBeInTheDocument();

    // Switch to AI Safety & Quotas section and open Override modal
    fireEvent.click(
      screen.getByRole("button", { name: /AI Safety & Quotas/i }),
    );
    expect(screen.getByText("Global Default AI Policy")).toBeInTheDocument();
    expect(screen.getByText("Token Efficiency Breakdown")).toBeInTheDocument();
    expect(
      screen.getByText("Flagged Insights (Safety & Quality)"),
    ).toBeInTheDocument();

    const configButtons = screen.getAllByRole("button", { name: "Configure" });
    fireEvent.click(configButtons[0]!);
    expect(
      screen.getByText(/Manage AI Usage & Access · Keluarga Cemara/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/AI IS ACTIVE/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+10 Credits" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+30 Days" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // Switch to Operations & Security section
    fireEvent.click(
      screen.getByRole("button", { name: /Operations & Security/i }),
    );
    expect(screen.getByText("Storage & Row Footprint")).toBeInTheDocument();
    expect(screen.getByText("Rate-Limit & Security Radar")).toBeInTheDocument();
    expect(screen.getByText("Old Family")).toBeInTheDocument();

    // Switch to Controls, QRIS & Supporters section
    fireEvent.click(
      screen.getByRole("button", { name: /Controls, QRIS & Supporters/i }),
    );
    expect(
      screen.getByText("Supporters & QRIS Thank-You Notes"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Terima kasih atas FamilyCradle!"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Disable Support Feature" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Global Default AI Policy"),
    ).not.toBeInTheDocument();
    // Clicking the supporter receipt thumbnail opens the screenshot lightbox
    fireEvent.click(
      screen.getByRole("button", { name: /Receipt from Bunda Cemara/i }),
    );
    expect(
      screen.getByText(/Payment Screenshot · Bunda Cemara/i),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Close receipt preview/i }),
    );
    expect(
      screen.getByText("In-App Announcement / Maintenance Banner"),
    ).toBeInTheDocument();

    // Return to Overview -> Users Directory -> open Disable Account modal
    fireEvent.click(screen.getByRole("button", { name: "Overview" }));
    fireEvent.click(screen.getByRole("tab", { name: /Users Directory/i }));
    fireEvent.click(screen.getByRole("button", { name: "Disable" }));
    expect(
      screen.getByText(/Manage Account · Bunda Cemara/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete Account" }),
    ).toBeInTheDocument();
  });
});
