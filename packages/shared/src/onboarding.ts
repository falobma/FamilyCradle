import { z } from "zod";
import type { ModulePresetId } from "./modules.ts";

export const CHECKLIST_SNOOZE_DAYS = 7;

export const ONBOARDING_MODULE_TIP_IDS = [
  "timeline",
  "health",
  "illness",
  "foods",
  "report",
  "schedules",
  "asip",
  "handover",
  "curhat",
  "insights",
  "settings",
] as const;

export const OnboardingModuleTipIdSchema = z.enum(ONBOARDING_MODULE_TIP_IDS);
export type OnboardingModuleTipId = z.infer<typeof OnboardingModuleTipIdSchema>;

export const ONBOARDING_CHECKLIST_ITEM_IDS = [
  "firstLog",
  "invite",
  "growth",
  "curhat",
  "comfort",
] as const;

export const OnboardingChecklistItemIdSchema = z.enum(
  ONBOARDING_CHECKLIST_ITEM_IDS,
);
export type OnboardingChecklistItemId = z.infer<
  typeof OnboardingChecklistItemIdSchema
>;

const IsoDateTimeValueSchema = z
  .string()
  .datetime({ offset: true });

export const OnboardingStateSchema = z.strictObject({
  version: z.literal(1).optional(),
  wizardCompletedAt: IsoDateTimeValueSchema.nullable().optional(),
  spotlightCompletedAt: IsoDateTimeValueSchema.nullable().optional(),
  spotlightPending: z.boolean().optional(),
  joinedViaInvite: z.boolean().optional(),
  checklistSnoozedUntil: IsoDateTimeValueSchema.nullable().optional(),
  checklistSnoozeCount: z.number().int().min(0).max(100).optional(),
  checklistPermanentlyDismissed: z.boolean().optional(),
  checklistCompletedAt: IsoDateTimeValueSchema.nullable().optional(),
  manualChecklistDone: z.array(OnboardingChecklistItemIdSchema).max(10).optional(),
  seenModuleTips: z.array(OnboardingModuleTipIdSchema).max(20).optional(),
});

export type OnboardingState = {
  version: 1;
  wizardCompletedAt: string | null;
  spotlightCompletedAt: string | null;
  spotlightPending: boolean;
  joinedViaInvite: boolean;
  checklistSnoozedUntil: string | null;
  checklistSnoozeCount: number;
  checklistPermanentlyDismissed: boolean;
  checklistCompletedAt: string | null;
  manualChecklistDone: OnboardingChecklistItemId[];
  seenModuleTips: OnboardingModuleTipId[];
};

export const EMPTY_ONBOARDING_STATE: OnboardingState = {
  version: 1,
  wizardCompletedAt: null,
  spotlightCompletedAt: null,
  spotlightPending: false,
  joinedViaInvite: false,
  checklistSnoozedUntil: null,
  checklistSnoozeCount: 0,
  checklistPermanentlyDismissed: false,
  checklistCompletedAt: null,
  manualChecklistDone: [],
  seenModuleTips: [],
};

export function parseOnboardingState(raw: unknown): OnboardingState {
  if (raw === null || raw === undefined) {
    return { ...EMPTY_ONBOARDING_STATE, manualChecklistDone: [], seenModuleTips: [] };
  }
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { ...EMPTY_ONBOARDING_STATE, manualChecklistDone: [], seenModuleTips: [] };
    }
  }
  const parsed = OnboardingStateSchema.safeParse(value);
  if (!parsed.success) {
    return { ...EMPTY_ONBOARDING_STATE, manualChecklistDone: [], seenModuleTips: [] };
  }
  const d = parsed.data;
  return {
    version: 1,
    wizardCompletedAt: d.wizardCompletedAt ?? null,
    spotlightCompletedAt: d.spotlightCompletedAt ?? null,
    spotlightPending: d.spotlightPending ?? false,
    joinedViaInvite: d.joinedViaInvite ?? false,
    checklistSnoozedUntil: d.checklistSnoozedUntil ?? null,
    checklistSnoozeCount: d.checklistSnoozeCount ?? 0,
    checklistPermanentlyDismissed: d.checklistPermanentlyDismissed ?? false,
    checklistCompletedAt: d.checklistCompletedAt ?? null,
    manualChecklistDone: Array.from(new Set(d.manualChecklistDone ?? [])),
    seenModuleTips: Array.from(new Set(d.seenModuleTips ?? [])),
  };
}

export type ChecklistVisibility =
  | "visible"
  | "snoozed"
  | "resurfaced"
  | "completed"
  | "hidden";

export function computeChecklistVisibility(
  state: OnboardingState,
  remainingCount: number,
  now: Date = new Date(),
): ChecklistVisibility {
  if (state.checklistPermanentlyDismissed) {
    return "hidden";
  }
  if (remainingCount <= 0) {
    return state.checklistCompletedAt ? "hidden" : "completed";
  }
  if (state.checklistSnoozedUntil) {
    const untilMs = Date.parse(state.checklistSnoozedUntil);
    if (!Number.isNaN(untilMs)) {
      if (now.getTime() < untilMs) {
        return "snoozed";
      }
      return "resurfaced";
    }
  }
  return "visible";
}

export function snoozeChecklistState(
  state: OnboardingState,
  now: Date = new Date(),
  days: number = CHECKLIST_SNOOZE_DAYS,
): OnboardingState {
  const until = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  return {
    ...state,
    checklistSnoozedUntil: until.toISOString(),
    checklistSnoozeCount: Math.min(100, state.checklistSnoozeCount + 1),
  };
}

export function reopenChecklistState(state: OnboardingState): OnboardingState {
  return {
    ...state,
    checklistSnoozedUntil: null,
    checklistPermanentlyDismissed: false,
  };
}

export function dismissChecklistPermanentlyState(
  state: OnboardingState,
): OnboardingState {
  return {
    ...state,
    checklistSnoozedUntil: null,
    checklistPermanentlyDismissed: true,
  };
}

export function markModuleTipSeenState(
  state: OnboardingState,
  tipId: OnboardingModuleTipId,
): OnboardingState {
  if (state.seenModuleTips.includes(tipId)) return state;
  return {
    ...state,
    seenModuleTips: [...state.seenModuleTips, tipId],
  };
}

export function unseeModuleTipState(
  state: OnboardingState,
  tipId: OnboardingModuleTipId,
): OnboardingState {
  return {
    ...state,
    seenModuleTips: state.seenModuleTips.filter((id) => id !== tipId),
  };
}

export function resetAllModuleTipsState(
  state: OnboardingState,
): OnboardingState {
  return {
    ...state,
    seenModuleTips: [],
  };
}

export function recommendModulePresetForDob(
  dobIso: string,
  now: Date = new Date(),
): ModulePresetId {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso.trim());
  if (!match) return "newborn";
  const birth = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  if (Number.isNaN(birth.getTime())) return "newborn";
  const ageDays = (now.getTime() - birth.getTime()) / (24 * 60 * 60 * 1000);
  // Under ~6 months (180 days) -> Newborn essentials; 6+ months -> Solids (MPASI) & Health
  return ageDays >= 180 ? "solids_health" : "newborn";
}
