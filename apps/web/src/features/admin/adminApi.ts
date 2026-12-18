import { apiRequest } from "../family/familyApi";

export type AdminRangeKey = "7d" | "30d" | "90d" | "all";
export type AiFeatureKey = "insight" | "curhat_reply" | "curhat_summary";
export type BannerTone = "info" | "warning" | "maintenance" | "release";

export type FamilyAiOverrideData = {
  aiPaused: boolean;
  dailyOnDemandLimit: number | null;
  dailyGlobalLimit: number | null;
  weeklyInsightLimit: number | null;
  note: string | null;
  updatedAt: string;
};

export type AdminFamilyRow = {
  id: string;
  name: string;
  timezone: string;
  createdAt: string;
  aiConsent: boolean;
  creatorEmail: string | null;
  ownerEmails: string[];
  memberCount: number;
  childCount: number;
  totalLogs: number;
  logsInRange: number;
  lastActivityAt: string;
  aiCallsAllTime: number;
  aiCallsInRange: number;
  aiQuotaCallsAllTime: number;
  aiTokensAllTime: number;
  aiTokensInRange: number;
  aiCostUsdAllTime: number;
  aiCostIdrAllTime: number;
  aiCostUsdInRange: number;
  aiCostIdrInRange: number;
  aiBreakdown: {
    insight: number;
    curhatReply: number;
    curhatSummary: number;
  };
  aiQuotaToday: {
    onDemandCalls: number;
    totalCalls: number;
    dailyOnDemandLimit: number;
    dailyGlobalLimit: number;
  };
  aiInsightsThisWeek: {
    used: number;
    limit: number;
  };
  aiOverride: FamilyAiOverrideData | null;
  nearQuotaLimit: boolean;
};

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
  familyCount: number;
  logCount: number;
  lastSessionAt: string | null;
  isSuperAdmin: boolean;
};

export type AdminRecentAiEvent = {
  id: string;
  familyId: string;
  familyName: string;
  feature: AiFeatureKey;
  model: string;
  promptTokens: number;
  completionTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number;
  costIdr: number;
  costSource: "exact" | "estimated";
  createdAt: string;
};

export type SystemBannerConfig = {
  enabled: boolean;
  tone: BannerTone;
  title: string;
  message: string;
  linkLabel: string | null;
  linkUrl: string | null;
  dismissible: boolean;
  updatedAt: string;
};

export type AdminOverviewResponse = {
  generatedAt: string;
  superAdminEmail: string;
  range: AdminRangeKey;
  usdToIdr: number;
  aiDefaults: {
    dailyOnDemandLimit: number;
    dailyGlobalLimit: number;
    weeklyInsightLimit: number;
  };
  kpis: {
    totalUsers: number;
    deletedUsers: number;
    verifiedUsers: number;
    newUsersInRange: number;
    activeSessionsNow: number;
    activeUsers7d: number;
    totalFamilies: number;
    deletedFamilies: number;
    familiesWithAiConsent: number;
    familiesWithAiUsage: number;
    newFamiliesInRange: number;
    totalChildren: number;
    deletedChildren: number;
    newChildrenInRange: number;
    totalLogs: number;
    logsInRange: number;
    logsLast24h: number;
    healthRecords: {
      growthMeasurements: number;
      vaccinesGiven: number;
      milestonesAchieved: number;
      medicinePlans: number;
      mpasiFoods: number;
      curhatEntries: number;
      curhatSummaries: number;
      aiInsights: number;
      pushSubscriptions: number;
    };
    ai: {
      totalCalls: number;
      quotaCallsAllTime: number;
      rangeCalls: number;
      promptTokens: number;
      completionTokens: number;
      thinkingTokens: number;
      totalTokens: number;
      rangeTokens: number;
      totalCostUsd: number;
      totalCostIdr: number;
      rangeCostUsd: number;
      rangeCostIdr: number;
      avgCostPerAiFamilyUsd: number;
      avgCostPerCallUsd: number;
      exactCostCalls: number;
      estimatedCostCalls: number;
    };
  };
  logsByType: Array<{
    type: string;
    count: number;
    countInRange: number;
  }>;
  dailyTrend: Array<{
    date: string;
    logs: number;
    newUsers: number;
    aiCalls: number;
    aiTokens: number;
    aiCostUsd: number;
    aiCostIdr: number;
  }>;
  aiByFeature: Array<{
    feature: AiFeatureKey;
    calls: number;
    callsInRange: number;
    promptTokens: number;
    completionTokens: number;
    thinkingTokens: number;
    tokens: number;
    avgTokensPerCall: number;
    costPer1kTokensUsd: number;
    costUsd: number;
    costIdr: number;
    costUsdInRange: number;
    costIdrInRange: number;
  }>;
  aiByModel: Array<{
    model: string;
    calls: number;
    promptTokens: number;
    completionTokens: number;
    thinkingTokens: number;
    tokens: number;
    avgTokensPerCall: number;
    costPer1kTokensUsd: number;
    costUsd: number;
    costIdr: number;
    costUsdInRange: number;
    costIdrInRange: number;
  }>;
  aiFeedback: {
    totals: {
      helpful: number;
      notHelpful: number;
      unsafe: number;
      unrated: number;
      totalInsights: number;
      helpfulRatePct: number;
    };
    byModel: Array<{
      model: string;
      helpful: number;
      notHelpful: number;
      unsafe: number;
      total: number;
    }>;
    byKind: Array<{
      kind: string;
      helpful: number;
      notHelpful: number;
      unsafe: number;
      total: number;
    }>;
    flaggedRecent: Array<{
      id: string;
      familyId: string;
      familyName: string;
      kind: string;
      model: string;
      feedback: "not_helpful" | "unsafe";
      feedbackAt: string | null;
      createdAt: string;
    }>;
  };
  activationFunnel: Array<{
    key: string;
    label: string;
    count: number;
    pctOfSignups: number;
    pctOfPrev: number;
  }>;
  retention: {
    dauUsers: number;
    wauUsers: number;
    mauUsers: number;
    userStickinessPct: number;
    dauFamilies: number;
    wauFamilies: number;
    mauFamilies: number;
    familyStickinessPct: number;
    quietFamilies: Array<{
      id: string;
      name: string;
      ownerEmails: string[];
      totalLogs: number;
      lastActivityAt: string;
      daysSilent: number;
    }>;
  };
  collaboration: {
    soloFamilies: number;
    multiCaregiverFamilies: number;
    multiCaregiverPct: number;
    avgMembersPerFamily: number;
    roles: {
      mom: number;
      dad: number;
      caregiver: number;
    };
    invites: {
      total: number;
      redeemed: number;
      pendingActive: number;
      expired: number;
      revoked: number;
      conversionPct: number;
    };
  };
  audience: {
    authProviders: {
      googleOnly: number;
      passwordOnly: number;
      bothLinked: number;
      other: number;
      unverifiedUsers: number;
      unverifiedPct: number;
    };
    languages: Array<{ code: string; count: number; pct: number }>;
    nightModes: Array<{ mode: string; count: number; pct: number }>;
    timezones: Array<{ timezone: string; count: number }>;
    modules: Array<{ module: string; familyCount: number; pct: number }>;
    activeCareSchedulesFamilies: number;
    activeMedicinePlansFamilies: number;
    remindersEnabledFamilies: number;
  };
  operations: {
    storage: {
      childPhotos: { count: number; bytes: number };
      growthPhotos: { count: number; bytes: number };
      curhatAudios: { count: number; bytes: number };
      totalMediaBytes: number;
      tableRows: Array<{ table: string; rows: number }>;
    };
    notifications: {
      activeSubscriptions: number;
      disabledSubscriptions: number;
      familiesWithPush: number;
      totalFailures: number;
      enabledRemindersTotal: number;
      enabledRemindersByKind: Array<{ kind: string; count: number }>;
      sentTotal: number;
      sentLast7d: number;
      sentLast24h: number;
      lastSentAt: string | null;
    };
    securityRadar: {
      authEmailRateLimits: {
        activeBuckets: number;
        maxCount: number;
        totalHits: number;
      };
      apiRateLimits: {
        activeBuckets: number;
        maxCount: number;
        totalHits: number;
      };
      inviteRateLimits: {
        activeBuckets: number;
        maxCount: number;
        totalHits: number;
      };
      authCoreRateLimits: {
        activeBuckets: number;
        maxCount: number;
        totalHits: number;
      };
      topHotKeys: Array<{
        source: "auth_email" | "api" | "invite" | "auth_core";
        maskedKey: string;
        count: number;
        at: string | null;
      }>;
    };
    pendingPurges: {
      families: Array<{
        id: string;
        name: string;
        deletedAt: string;
        purgeAfter: string | null;
      }>;
      children: Array<{
        id: string;
        familyId: string;
        familyName: string;
        deletedAt: string;
        purgeAfter: string | null;
      }>;
    };
  };
  banner: SystemBannerConfig;
  families: AdminFamilyRow[];
  recentUsers: AdminUserRow[];
  recentAiEvents: AdminRecentAiEvent[];
};

export function fetchAdminOverview(range: AdminRangeKey) {
  return apiRequest<AdminOverviewResponse>(
    `/api/admin/overview?range=${encodeURIComponent(range)}`,
  );
}

export function saveFamilyAiOverride(
  familyId: string,
  payload: {
    aiPaused: boolean;
    dailyOnDemandLimit: number | null;
    dailyGlobalLimit: number | null;
    weeklyInsightLimit: number | null;
    note: string | null;
  },
) {
  return apiRequest<{ override: FamilyAiOverrideData }>(
    `/api/admin/families/${encodeURIComponent(familyId)}/ai-override`,
    "PUT",
    payload,
  );
}

export function resetFamilyAiOverride(familyId: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/admin/families/${encodeURIComponent(familyId)}/ai-override`,
    "DELETE",
  );
}

export function saveSystemBanner(payload: {
  enabled: boolean;
  tone: BannerTone;
  title: string;
  message: string;
  linkLabel: string | null;
  linkUrl: string | null;
  dismissible: boolean;
}) {
  return apiRequest<{ banner: SystemBannerConfig }>(
    "/api/admin/banner",
    "PUT",
    payload,
  );
}
