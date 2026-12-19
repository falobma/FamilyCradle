import { apiRequest } from "../family/familyApi";

export type AdminRangeKey = "7d" | "30d" | "90d" | "all";
export type AiFeatureKey = "insight" | "curhat_reply" | "curhat_summary";
export type BannerTone = "info" | "warning" | "maintenance" | "release";
export type AiOnExpiryBehavior = "disable_ai" | "revert_to_default";

export type FamilyAiOverrideData = {
  aiPaused: boolean;
  dailyOnDemandLimit: number | null;
  dailyGlobalLimit: number | null;
  weeklyInsightLimit: number | null;
  bonusCredits: number;
  aiExpiresAt: string | null;
  onExpiry: AiOnExpiryBehavior;
  isExpired: boolean;
  weeklyResetAt: string | null;
  note: string | null;
  updatedAt: string;
};

export type AdminFamilyRow = {
  id: string;
  name: string;
  timezone: string;
  createdAt: string;
  aiConsent: boolean;
  suspended: boolean;
  suspendedReason: string | null;
  suspendedAt: string | null;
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
  aiEffectivePaused: boolean;
  aiBonusCredits: number;
  aiOverride: FamilyAiOverrideData | null;
  nearQuotaLimit: boolean;
};

export type AdminUserFamilyLink = {
  id: string;
  name: string;
  role: "mom" | "dad" | "caregiver";
  isSoleParent: boolean;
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
  disabled: boolean;
  disabledReason: string | null;
  disabledAt: string | null;
  families: AdminUserFamilyLink[];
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

export type AdminSystemAiConfig = {
  defaultFreeAiEnabled: boolean;
  dailyOnDemandLimit: number | null;
  dailyGlobalLimit: number | null;
  weeklyInsightLimit: number | null;
  envDefaults: {
    dailyOnDemandLimit: number;
    dailyGlobalLimit: number;
    weeklyInsightLimit: number;
  };
  updatedAt: string | null;
};

export type AdminSupportConfig = {
  enabled: boolean;
  merchantName: string;
  nmid: string | null;
  qrisImageData: string | null;
  noteEn: string | null;
  noteId: string | null;
  updatedAt: string;
};

export type AdminSupporterNote = {
  id: string;
  userId: string | null;
  userEmail: string | null;
  familyId: string | null;
  familyName: string | null;
  senderName: string;
  amountIdr: number | null;
  message: string;
  screenshotData?: string | null;
  status: "unread" | "acknowledged";
  adminNote: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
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
  systemAiConfig?: AdminSystemAiConfig;
  kpis: {
    totalUsers: number;
    disabledUsers?: number;
    deletedUsers: number;
    verifiedUsers: number;
    newUsersInRange: number;
    activeSessionsNow: number;
    activeUsers7d: number;
    totalFamilies: number;
    suspendedFamilies?: number;
    deletedFamilies: number;
    unreadSupporterNotes?: number;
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
  supportConfig?: AdminSupportConfig;
  supporterNotes?: AdminSupporterNote[];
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
    bonusCredits?: number;
    aiExpiresAt?: string | null;
    onExpiry?: AiOnExpiryBehavior;
    note: string | null;
  },
) {
  return apiRequest<{ override: FamilyAiOverrideData }>(
    `/api/admin/families/${encodeURIComponent(familyId)}/ai-override`,
    "PUT",
    payload,
  );
}

export function applyFamilyAiUsageAction(
  familyId: string,
  payload: {
    deltaBonusCredits?: number;
    resetTodayCounters?: boolean;
    resetWeeklyInsights?: boolean;
  },
) {
  return apiRequest<{
    ok: boolean;
    bonusCredits: number;
    resetTodayCounters: boolean;
    weeklyResetAt: string | null;
  }>(
    `/api/admin/families/${encodeURIComponent(familyId)}/ai-usage`,
    "POST",
    payload,
  );
}

export function resetFamilyAiOverride(familyId: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/admin/families/${encodeURIComponent(familyId)}/ai-override`,
    "DELETE",
  );
}

export function saveFamilyStatus(
  familyId: string,
  payload: { suspended: boolean; reason: string | null },
) {
  return apiRequest<{ familyId: string; suspended: boolean }>(
    `/api/admin/families/${encodeURIComponent(familyId)}/status`,
    "PUT",
    payload,
  );
}

export function saveUserStatus(
  userId: string,
  payload: { disabled: boolean; reason: string | null },
) {
  return apiRequest<{ userId: string; disabled: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}/status`,
    "PUT",
    payload,
  );
}

export function deleteUserAccount(
  userId: string,
  soleFamilyMode: "block" | "soft_delete" | "hard_delete" = "block",
) {
  return apiRequest<{ ok: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}?soleFamilyMode=${encodeURIComponent(soleFamilyMode)}`,
    "DELETE",
  );
}

export function saveSystemAiConfig(payload: {
  defaultFreeAiEnabled: boolean;
  dailyOnDemandLimit: number | null;
  dailyGlobalLimit: number | null;
  weeklyInsightLimit: number | null;
}) {
  return apiRequest<{ config: AdminSystemAiConfig }>(
    "/api/admin/ai-config",
    "PUT",
    payload,
  );
}

export function saveSupportConfig(payload: {
  enabled: boolean;
  merchantName: string;
  nmid: string | null;
  qrisImageData?: string | null;
  noteEn: string | null;
  noteId: string | null;
}) {
  return apiRequest<{ support: AdminSupportConfig }>(
    "/api/admin/support-config",
    "PUT",
    payload,
  );
}

export function updateSupporterNote(
  noteId: string,
  payload: { status: "unread" | "acknowledged"; adminNote?: string | null },
) {
  return apiRequest<{ ok: boolean }>(
    `/api/admin/supporter-notes/${encodeURIComponent(noteId)}`,
    "PATCH",
    payload,
  );
}

export function deleteSupporterNote(noteId: string) {
  return apiRequest<{ ok: boolean }>(
    `/api/admin/supporter-notes/${encodeURIComponent(noteId)}`,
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
