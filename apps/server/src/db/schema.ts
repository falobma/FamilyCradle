import {
  account,
  rateLimit,
  session,
  sessionRelations,
  user,
  userRelations,
  verification,
} from "./auth-schema.js";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export {
  account,
  rateLimit,
  session,
  sessionRelations,
  user,
  userRelations,
  verification,
};

export const userProfile = sqliteTable("user_profile", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  language: text("language", { enum: ["id", "en", "mixed"] })
    .notNull()
    .default("id"),
  timezone: text("timezone").notNull().default("Asia/Jakarta"),
  nightMode: text("night_mode", { enum: ["auto", "on", "off"] })
    .notNull()
    .default("auto"),
  nightStart: text("night_start").notNull().default("19:00"),
  nightEnd: text("night_end").notNull().default("06:00"),
  lastActiveFamilyId: text("last_active_family_id"),
  lastActiveChildId: text("last_active_child_id"),
  onboardingState: text("onboarding_state"),
  tosAcceptedAt: text("tos_accepted_at").notNull(),
  tosVersion: text("tos_version").notNull(),
});

export const authEmailRateLimit = sqliteTable("auth_email_rate_limit", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStartedAt: integer("window_started_at").notNull(),
});

export const apiRateLimit = sqliteTable("api_rate_limit", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStartedAt: integer("window_started_at").notNull(),
});

export const pushSubscription = sqliteTable(
  "push_subscription",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    failureCount: integer("failure_count").notNull().default(0),
    disabledAt: text("disabled_at"),
    createdAt: text("created_at").notNull(),
    lastUsedAt: text("last_used_at").notNull(),
  },
  (table) => [
    index("push_subscription_user_idx").on(table.userId, table.disabledAt),
  ],
);

export const reminderSetting = sqliteTable(
  "reminder_setting",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    kind: text("kind", {
      enum: ["feed_interval", "pump_interval", "medicine", "vaccine", "timer"],
    }).notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    intervalHours: integer("interval_hours"),
    quietStart: text("quiet_start"),
    quietEnd: text("quiet_end"),
    ignoreQuietHours: integer("ignore_quiet_hours", { mode: "boolean" })
      .notNull()
      .default(false),
    hideDetails: integer("hide_details", { mode: "boolean" })
      .notNull()
      .default(false),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("reminder_setting_user_child_kind_unique").on(
      table.userId,
      table.childId,
      table.kind,
    ),
    index("reminder_setting_family_enabled_idx").on(
      table.familyId,
      table.enabled,
    ),
  ],
);

export const notificationLog = sqliteTable(
  "notification_log",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    refId: text("ref_id").notNull(),
    sentAt: text("sent_at").notNull(),
  },
  (table) => [
    uniqueIndex("notification_log_user_kind_ref_unique").on(
      table.userId,
      table.kind,
      table.refId,
    ),
    index("notification_log_sent_idx").on(table.sentAt),
  ],
);

export const familyAuthSchema = {
  account,
  rateLimit,
  session,
  user,
  verification,
};

export const family = sqliteTable("family", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull(),
  pumpingSideMode: text("pumping_side_mode", {
    enum: ["combined", "separate"],
  })
    .notNull()
    .default("combined"),
  aiConsent: integer("ai_consent", { mode: "boolean" })
    .notNull()
    .default(false),
  aiConsentBy: text("ai_consent_by"),
  aiConsentAt: text("ai_consent_at"),
  quickBottleMl: text("quick_bottle_ml").notNull().default("[60,90,120,150]"),
  quickLogActions: text("quick_log_actions")
    .notNull()
    .default(
      '["bottle_shortcuts","quick_wet","quick_pup","sleep","breastfeed","bottle","diaper","pumping","mpasi","medicine"]',
    ),
  enabledModules: text("enabled_modules")
    .notNull()
    .default(
      '["breastfeed","bottle","pumping","diaper","sleep","mpasi","illness"]',
    ),
  defaultChildId: text("default_child_id"),
  createdBy: text("created_by")
    .notNull()
    .references(() => user.id),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  updatedBy: text("updated_by")
    .notNull()
    .references(() => user.id),
  version: integer("version").notNull().default(1),
  rev: integer("rev").notNull().default(1),
  deletedAt: text("deleted_at"),
  purgeAfter: text("purge_after"),
});

export const familyRevCounter = sqliteTable("family_rev_counter", {
  familyId: text("family_id")
    .primaryKey()
    .references(() => family.id, { onDelete: "cascade" }),
  rev: integer("rev").notNull().default(0),
});

export const logEntry = sqliteTable(
  "log_entry",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id").references(() => child.id, {
      onDelete: "cascade",
    }),
    type: text("type", {
      enum: [
        "bottle",
        "breastfeed",
        "diaper",
        "sleep",
        "mpasi",
        "pumping",
        "medicine",
        "symptom",
      ],
    }).notNull(),
    status: text("status", { enum: ["completed", "running", "paused"] })
      .notNull()
      .default("completed"),
    startedAt: text("started_at").notNull(),
    endedAt: text("ended_at"),
    amountMl: integer("amount_ml"),
    durationSec: integer("duration_sec"),
    details: text("details").notNull(),
    note: text("note"),
    batchId: text("batch_id"),
    source: text("source", { enum: ["manual", "timer", "quick"] })
      .notNull()
      .default("manual"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    deletedAt: text("deleted_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("log_entry_family_rev_idx").on(table.familyId, table.rev),
    index("log_entry_child_type_started_idx").on(
      table.childId,
      table.type,
      table.startedAt,
    ),
    index("log_entry_child_started_idx").on(table.childId, table.startedAt),
    index("log_entry_family_type_status_idx").on(
      table.familyId,
      table.type,
      table.status,
    ),
    uniqueIndex("log_entry_one_running_child_timer")
      .on(table.childId, table.type)
      .where(
        sql`${table.status} IN ('running', 'paused') AND ${table.type} IN ('sleep', 'breastfeed') AND ${table.deletedAt} IS NULL`,
      ),
    uniqueIndex("log_entry_one_running_pump_per_user")
      .on(table.familyId, table.createdBy)
      .where(
        sql`${table.status} IN ('running', 'paused') AND ${table.type} = 'pumping' AND ${table.deletedAt} IS NULL`,
      ),
  ],
);

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => user.id),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action", {
      enum: ["create", "update", "delete", "restore"],
    }).notNull(),
    changes: text("changes").notNull(),
    at: text("at").notNull(),
  },
  (table) => [
    index("audit_log_entity_idx").on(
      table.familyId,
      table.entityType,
      table.entityId,
      table.at,
    ),
  ],
);

export const mpasiFood = sqliteTable(
  "mpasi_food",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    foodGroup: text("food_group", {
      enum: [
        "grain",
        "protein_animal",
        "protein_plant",
        "vegetable",
        "fruit",
        "dairy",
        "fat_oil",
        "other",
      ],
    })
      .notNull()
      .default("other"),
    isCommonAllergen: integer("is_common_allergen", { mode: "boolean" })
      .notNull()
      .default(false),
    firstIntroducedAt: text("first_introduced_at"),
    reactionStatus: text("reaction_status", {
      enum: ["none", "suspected", "confirmed_avoid"],
    })
      .notNull()
      .default("none"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    deletedAt: text("deleted_at"),
  },
  (table) => [
    uniqueIndex("mpasi_food_child_name_unique").on(table.childId, table.name),
  ],
);

export const familyMember = sqliteTable(
  "family_member",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["mom", "dad", "caregiver"] }).notNull(),
    joinedAt: text("joined_at").notNull(),
    removedAt: text("removed_at"),
    removedBy: text("removed_by").references(() => user.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
  },
  (table) => [
    uniqueIndex("family_member_active_unique")
      .on(table.familyId, table.userId)
      .where(sql`${table.removedAt} IS NULL`),
    index("family_member_user_idx").on(table.userId, table.removedAt),
    index("family_member_family_idx").on(table.familyId, table.removedAt),
  ],
);

export const familyInvite = sqliteTable(
  "family_invite",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull().unique(),
    targetRole: text("target_role", {
      enum: ["parent", "caregiver"],
    }).notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    usedBy: text("used_by").references(() => user.id),
    usedAt: text("used_at"),
    revokedAt: text("revoked_at"),
  },
  (table) => [
    index("family_invite_family_idx").on(table.familyId, table.expiresAt),
  ],
);

export const inviteRateLimit = sqliteTable("invite_rate_limit", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStartedAt: integer("window_started_at").notNull(),
});

export const child = sqliteTable(
  "child",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    nickname: text("nickname"),
    sex: text("sex", { enum: ["male", "female"] }).notNull(),
    dateOfBirth: text("date_of_birth").notNull(),
    timeOfBirth: text("time_of_birth"),
    gestationalAgeWeeks: integer("gestational_age_weeks"),
    gestationalAgeDays: integer("gestational_age_days"),
    birthWeightG: integer("birth_weight_g").notNull(),
    birthLengthMm: integer("birth_length_mm"),
    birthHeadCircMm: integer("birth_head_circ_mm"),
    feedingMode: text("feeding_mode", {
      enum: ["breastmilk", "formula", "mixed"],
    })
      .notNull()
      .default("mixed"),
    milkTargetMode: text("milk_target_mode", { enum: ["auto", "manual"] })
      .notNull()
      .default("auto"),
    milkTargetManualMl: integer("milk_target_manual_ml"),
    allergiesNote: text("allergies_note"),
    avatar: text("avatar").notNull().default("initials"),
    color: text("color").notNull().default("sage"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    deletedAt: text("deleted_at"),
    purgeAfter: text("purge_after"),
  },
  (table) => [
    index("child_family_order_idx").on(
      table.familyId,
      table.deletedAt,
      table.sortOrder,
    ),
  ],
);

export const vaccineDefinition = sqliteTable("vaccine_definition", {
  id: text("id").primaryKey(),
  scheduleVersion: text("schedule_version").notNull(),
  vaccineCode: text("vaccine_code").notNull(),
  doseLabelId: text("dose_label_id").notNull(),
  doseLabelEn: text("dose_label_en").notNull(),
  dueOffset: text("due_offset").notNull(),
  windowEndOffset: text("window_end_offset").notNull(),
  category: text("category", {
    enum: ["core", "annual", "optional_endemic"],
  }).notNull(),
  optionGroup: text("option_group"),
  optionValue: text("option_value"),
  notesId: text("notes_id"),
  notesEn: text("notes_en"),
  comboHintId: text("combo_hint_id"),
  comboHintEn: text("combo_hint_en"),
});

export const milestoneDefinition = sqliteTable("milestone_definition", {
  id: text("id").primaryKey(),
  ageMonths: integer("age_months").notNull(),
  domain: text("domain", {
    enum: [
      "social_emotional",
      "language_communication",
      "cognitive",
      "movement_physical",
    ],
  }).notNull(),
  textId: text("text_id").notNull(),
  textEn: text("text_en").notNull(),
  sortOrder: integer("sort_order").notNull(),
  source: text("source").notNull(),
  sourceUrl: text("source_url").notNull(),
});

export const growthMeasurement = sqliteTable(
  "growth_measurement",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    measuredAt: text("measured_at").notNull(),
    weightG: integer("weight_g"),
    lengthMm: integer("length_mm"),
    headCircMm: integer("head_circ_mm"),
    place: text("place", {
      enum: ["home", "posyandu", "clinic_doctor", "hospital", "other"],
    }),
    note: text("note"),
    hasPhoto: integer("has_photo", { mode: "boolean" })
      .notNull()
      .default(false),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
  },
  (table) => [
    index("growth_measurement_child_date_idx").on(
      table.childId,
      table.measuredAt,
    ),
    index("growth_measurement_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const growthPhoto = sqliteTable("growth_photo", {
  measurementId: text("measurement_id")
    .primaryKey()
    .references(() => growthMeasurement.id, { onDelete: "cascade" }),
  data: text("data").notNull(),
});

export const growthTarget = sqliteTable(
  "growth_target",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    targetDate: text("target_date").notNull(),
    weightMinG: integer("weight_min_g"),
    weightMaxG: integer("weight_max_g"),
    lengthMinMm: integer("length_min_mm"),
    lengthMaxMm: integer("length_max_mm"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
  },
  (table) => [
    uniqueIndex("growth_target_child_date_unique")
      .on(table.childId, table.targetDate)
      .where(sql`${table.deletedAt} is null`),
    index("growth_target_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const aiInsight = sqliteTable(
  "ai_insight",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    kind: text("kind", {
      enum: [
        "pattern",
        "milk_suggestion",
        "sleep_suggestion",
        "mpasi_suggestion",
      ],
    }).notNull(),
    periodStart: text("period_start").notNull(),
    periodEnd: text("period_end").notNull(),
    language: text("language", { enum: ["id", "en", "mixed"] }).notNull(),
    content: text("content").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputHash: text("input_hash").notNull(),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    thinkingTokens: integer("thinking_tokens"),
    totalTokens: integer("total_tokens"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: text("created_at").notNull(),
    feedback: text("feedback", {
      enum: ["helpful", "not_helpful", "unsafe"],
    }),
    feedbackBy: text("feedback_by").references(() => user.id),
    feedbackAt: text("feedback_at"),
    rev: integer("rev").notNull().default(1),
  },
  (table) => [
    index("ai_insight_family_child_created_idx").on(
      table.familyId,
      table.childId,
      table.createdAt,
    ),
    index("ai_insight_family_created_idx").on(table.familyId, table.createdAt),
    index("ai_insight_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const aiUsage = sqliteTable(
  "ai_usage",
  {
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    usageDate: text("usage_date").notNull(),
    onDemandCalls: integer("on_demand_calls").notNull().default(0),
    totalCalls: integer("total_calls").notNull().default(0),
  },
  (table) => [
    uniqueIndex("ai_usage_family_date_unique").on(
      table.familyId,
      table.usageDate,
    ),
  ],
);

export const aiUsageEvent = sqliteTable(
  "ai_usage_event",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id").references(() => child.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    feature: text("feature", {
      enum: ["insight", "curhat_reply", "curhat_summary"],
    }).notNull(),
    sourceId: text("source_id"),
    model: text("model").notNull(),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    thinkingTokens: integer("thinking_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    costUsd: real("cost_usd").notNull().default(0),
    costSource: text("cost_source", {
      enum: ["exact", "estimated"],
    })
      .notNull()
      .default("estimated"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("ai_usage_event_family_created_idx").on(
      table.familyId,
      table.createdAt,
    ),
    index("ai_usage_event_created_idx").on(table.createdAt),
    uniqueIndex("ai_usage_event_source_unique")
      .on(table.sourceId)
      .where(sql`${table.sourceId} IS NOT NULL`),
  ],
);

export const familyAiOverride = sqliteTable("family_ai_override", {
  familyId: text("family_id")
    .primaryKey()
    .references(() => family.id, { onDelete: "cascade" }),
  aiPaused: integer("ai_paused", { mode: "boolean" }).notNull().default(false),
  dailyOnDemandLimit: integer("daily_on_demand_limit"),
  dailyGlobalLimit: integer("daily_global_limit"),
  weeklyInsightLimit: integer("weekly_insight_limit"),
  bonusCredits: integer("bonus_credits").notNull().default(0),
  aiExpiresAt: text("ai_expires_at"),
  onExpiry: text("on_expiry", {
    enum: ["disable_ai", "revert_to_default"],
  })
    .notNull()
    .default("disable_ai"),
  weeklyResetAt: text("weekly_reset_at"),
  note: text("note"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: text("updated_at").notNull(),
});

export const userAccountControl = sqliteTable("user_account_control", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  disabled: integer("disabled", { mode: "boolean" }).notNull().default(false),
  reason: text("reason"),
  disabledAt: text("disabled_at"),
  disabledBy: text("disabled_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: text("updated_at").notNull(),
});

export const familyAccountControl = sqliteTable("family_account_control", {
  familyId: text("family_id")
    .primaryKey()
    .references(() => family.id, { onDelete: "cascade" }),
  suspended: integer("suspended", { mode: "boolean" }).notNull().default(false),
  reason: text("reason"),
  suspendedAt: text("suspended_at"),
  suspendedBy: text("suspended_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: text("updated_at").notNull(),
});

export const systemAiConfig = sqliteTable("system_ai_config", {
  id: text("id").primaryKey(),
  defaultFreeAiEnabled: integer("default_free_ai_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  dailyOnDemandLimit: integer("daily_on_demand_limit"),
  dailyGlobalLimit: integer("daily_global_limit"),
  weeklyInsightLimit: integer("weekly_insight_limit"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: text("updated_at").notNull(),
});

export const systemSupportConfig = sqliteTable("system_support_config", {
  id: text("id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  merchantName: text("merchant_name").notNull().default("FamilyCradle"),
  nmid: text("nmid"),
  qrisImageData: text("qris_image_data"),
  noteEn: text("note_en"),
  noteId: text("note_id"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: text("updated_at").notNull(),
});

export const supporterNote = sqliteTable(
  "supporter_note",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    familyId: text("family_id").references(() => family.id, {
      onDelete: "set null",
    }),
    senderName: text("sender_name").notNull(),
    amountIdr: integer("amount_idr"),
    message: text("message").notNull(),
    screenshotData: text("screenshot_data"),
    status: text("status", { enum: ["unread", "acknowledged"] })
      .notNull()
      .default("unread"),
    adminNote: text("admin_note"),
    acknowledgedBy: text("acknowledged_by").references(() => user.id, {
      onDelete: "set null",
    }),
    acknowledgedAt: text("acknowledged_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("supporter_note_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    index("supporter_note_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const systemBanner = sqliteTable("system_banner", {
  id: text("id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  tone: text("tone", {
    enum: ["info", "warning", "maintenance", "release"],
  })
    .notNull()
    .default("info"),
  title: text("title").notNull().default(""),
  message: text("message").notNull().default(""),
  linkLabel: text("link_label"),
  linkUrl: text("link_url"),
  dismissible: integer("dismissible", { mode: "boolean" })
    .notNull()
    .default(true),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: text("updated_at").notNull(),
});

export const childVaccine = sqliteTable(
  "child_vaccine",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    definitionId: text("definition_id").references(() => vaccineDefinition.id, {
      onDelete: "set null",
    }),
    vaccineCode: text("vaccine_code").notNull(),
    customName: text("custom_name"),
    doseLabelId: text("dose_label_id").notNull(),
    doseLabelEn: text("dose_label_en").notNull(),
    category: text("category", {
      enum: ["core", "annual", "optional_endemic", "custom"],
    }).notNull(),
    dueDate: text("due_date").notNull(),
    windowEndDate: text("window_end_date").notNull(),
    givenDate: text("given_date"),
    givenPlace: text("given_place"),
    batchNumber: text("batch_number"),
    note: text("note"),
    statusOverride: text("status_override", { enum: ["skipped"] }),
    isCustom: integer("is_custom", { mode: "boolean" })
      .notNull()
      .default(false),
    followOptional: integer("follow_optional", { mode: "boolean" })
      .notNull()
      .default(false),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
  },
  (table) => [
    uniqueIndex("child_vaccine_child_definition_unique").on(
      table.childId,
      table.definitionId,
    ),
    index("child_vaccine_child_due_idx").on(table.childId, table.dueDate),
    index("child_vaccine_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const childVaccineOption = sqliteTable(
  "child_vaccine_option",
  {
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    optionGroup: text("option_group", {
      enum: ["DTP_SCHEDULE", "ROTA_PRODUCT"],
    }).notNull(),
    optionValue: text("option_value").notNull(),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("child_vaccine_option_child_group_unique").on(
      table.childId,
      table.optionGroup,
    ),
  ],
);

export const childMilestone = sqliteTable(
  "child_milestone",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    definitionId: text("definition_id")
      .notNull()
      .references(() => milestoneDefinition.id, { onDelete: "cascade" }),
    achieved: integer("achieved", { mode: "boolean" }).notNull().default(false),
    achievedOn: text("achieved_on"),
    note: text("note"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
  },
  (table) => [
    uniqueIndex("child_milestone_child_definition_unique").on(
      table.childId,
      table.definitionId,
    ),
    index("child_milestone_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const careSchedule = sqliteTable(
  "care_schedule",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id").references(() => child.id, {
      onDelete: "cascade",
    }),
    kind: text("kind", { enum: ["feeding", "pumping"] }).notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    dailyCount: integer("daily_count").notNull().default(8),
    intervalMinutes: integer("interval_minutes").notNull().default(180),
    startTime: text("start_time").notNull().default("06:00"),
    carryOverOvernight: integer("carry_over_overnight", { mode: "boolean" })
      .notNull()
      .default(false),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("care_schedule_feeding_child_unique")
      .on(table.familyId, table.childId)
      .where(sql`${table.kind} = 'feeding' AND ${table.childId} IS NOT NULL`),
    uniqueIndex("care_schedule_pumping_family_unique")
      .on(table.familyId)
      .where(sql`${table.kind} = 'pumping' AND ${table.childId} IS NULL`),
    index("care_schedule_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const careScheduleCheck = sqliteTable(
  "care_schedule_check",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id").references(() => child.id, {
      onDelete: "cascade",
    }),
    kind: text("kind", { enum: ["feeding", "pumping"] }).notNull(),
    checkedAt: text("checked_at").notNull(),
    note: text("note"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
    deletedAt: text("deleted_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("care_schedule_check_family_rev_idx").on(table.familyId, table.rev),
    index("care_schedule_check_family_kind_checked_idx").on(
      table.familyId,
      table.kind,
      table.checkedAt,
    ),
  ],
);

export const childPhoto = sqliteTable("child_photo", {
  childId: text("child_id")
    .primaryKey()
    .references(() => child.id, { onDelete: "cascade" }),
  data: text("data").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const curhatEntry = sqliteTable(
  "curhat_entry",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    entryDate: text("entry_date").notNull(),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    inputMode: text("input_mode", { enum: ["voice", "text"] })
      .notNull()
      .default("text"),
    content: text("content").notNull(),
    hasAudio: integer("has_audio", { mode: "boolean" })
      .notNull()
      .default(false),
    durationSec: integer("duration_sec"),
    aiUsageJson: text("ai_usage_json"),
    createdAt: text("created_at").notNull(),
    deletedAt: text("deleted_at"),
    rev: integer("rev").notNull().default(1),
  },
  (table) => [
    index("curhat_entry_child_date_idx").on(
      table.childId,
      table.entryDate,
      table.createdAt,
    ),
    index("curhat_entry_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const curhatAudio = sqliteTable("curhat_audio", {
  entryId: text("entry_id")
    .primaryKey()
    .references(() => curhatEntry.id, { onDelete: "cascade" }),
  mimeType: text("mime_type").notNull(),
  data: text("data").notNull(),
});

export const curhatDailySummary = sqliteTable(
  "curhat_daily_summary",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    summaryDate: text("summary_date").notNull(),
    headline: text("headline").notNull(),
    story: text("story").notNull(),
    mood: text("mood").notNull().default("hangat"),
    highlights: text("highlights").notNull().default("[]"),
    model: text("model").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    rev: integer("rev").notNull().default(1),
  },
  (table) => [
    uniqueIndex("curhat_daily_summary_child_date_unique").on(
      table.childId,
      table.summaryDate,
    ),
    index("curhat_daily_summary_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const medicinePlan = sqliteTable(
  "medicine_plan",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => family.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => child.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    dose: real("dose").notNull(),
    unit: text("unit", {
      enum: [
        "ml",
        "mg",
        "tetes",
        "tablet",
        "sachet",
        "puff",
        "oles",
        "lainnya",
      ],
    }).notNull(),
    route: text("route", {
      enum: [
        "oral",
        "tetes_hidung",
        "tetes_mata",
        "tetes_telinga",
        "oles",
        "supositoria",
        "inhalasi",
        "lainnya",
      ],
    }),
    concentration: text("concentration"),
    mealTiming: text("meal_timing", {
      enum: ["anytime", "before_meal", "after_meal", "with_meal"],
    })
      .notNull()
      .default("anytime"),
    scheduleMode: text("schedule_mode", {
      enum: ["fixed_times", "interval"],
    }).notNull(),
    timesOfDay: text("times_of_day").notNull().default("[]"),
    intervalHours: integer("interval_hours"),
    maxDosesPer24h: integer("max_doses_per_24h"),
    startDate: text("start_date").notNull(),
    durationDays: integer("duration_days"),
    instructions: text("instructions"),
    status: text("status", {
      enum: ["active", "paused", "completed"],
    })
      .notNull()
      .default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    version: integer("version").notNull().default(1),
    rev: integer("rev").notNull().default(1),
  },
  (table) => [
    index("medicine_plan_family_child_idx").on(
      table.familyId,
      table.childId,
      table.status,
    ),
    index("medicine_plan_family_rev_idx").on(table.familyId, table.rev),
  ],
);

export const schema = {
  ...familyAuthSchema,
  sessionRelations,
  authEmailRateLimit,
  apiRateLimit,
  pushSubscription,
  reminderSetting,
  notificationLog,
  careSchedule,
  careScheduleCheck,
  medicinePlan,
  aiInsight,
  aiUsage,
  aiUsageEvent,
  familyAiOverride,
  userAccountControl,
  familyAccountControl,
  systemAiConfig,
  systemSupportConfig,
  supporterNote,
  systemBanner,
  child,
  childPhoto,
  childMilestone,
  childVaccine,
  childVaccineOption,
  curhatEntry,
  curhatAudio,
  curhatDailySummary,
  family,
  familyInvite,
  familyMember,
  familyRevCounter,
  growthMeasurement,
  growthPhoto,
  growthTarget,
  inviteRateLimit,
  logEntry,
  milestoneDefinition,
  auditLog,
  mpasiFood,
  vaccineDefinition,
  userProfile,
  userRelations,
};
