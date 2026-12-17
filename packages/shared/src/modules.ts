import { z } from "zod";
import type { LogEntryType, QuickLogAction } from "./index.ts";

export const TRACKABLE_MODULES = [
  "breastfeed",
  "bottle",
  "pumping",
  "diaper",
  "sleep",
  "mpasi",
  "illness",
] as const;

export const TrackableModuleSchema = z.enum(TRACKABLE_MODULES);
export type TrackableModule = z.infer<typeof TrackableModuleSchema>;

export const DEFAULT_ENABLED_MODULES: readonly TrackableModule[] =
  TRACKABLE_MODULES;

export const DEFAULT_ENABLED_MODULES_JSON = JSON.stringify(TRACKABLE_MODULES);

export type ModulePresetId =
  | "all"
  | "breastfeed_pumping"
  | "newborn"
  | "solids_health"
  | "health_only";

export const MODULE_PRESETS: Record<ModulePresetId, readonly TrackableModule[]> =
  {
    all: TRACKABLE_MODULES,
    breastfeed_pumping: ["breastfeed", "pumping", "bottle"],
    newborn: ["breastfeed", "bottle", "pumping", "diaper", "sleep", "illness"],
    solids_health: ["breastfeed", "bottle", "mpasi", "illness"],
    health_only: ["illness"],
  };

export function parseEnabledModules(raw: unknown): TrackableModule[] {
  if (raw === null || raw === undefined) return [...TRACKABLE_MODULES];
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [...TRACKABLE_MODULES];
    }
  }
  if (!Array.isArray(arr)) return [...TRACKABLE_MODULES];
  const valid = new Set<TrackableModule>();
  for (const item of arr) {
    const parsed = TrackableModuleSchema.safeParse(item);
    if (parsed.success) valid.add(parsed.data);
  }
  return TRACKABLE_MODULES.filter((mod) => valid.has(mod));
}

export function isModuleEnabled(
  enabled: readonly TrackableModule[] | null | undefined,
  mod: TrackableModule,
): boolean {
  if (!enabled) return true;
  return enabled.includes(mod);
}

export function isFeedingEnabled(
  enabled: readonly TrackableModule[] | null | undefined,
): boolean {
  return (
    isModuleEnabled(enabled, "breastfeed") || isModuleEnabled(enabled, "bottle")
  );
}

export function moduleForLogType(type: LogEntryType): TrackableModule {
  if (type === "medicine" || type === "symptom") return "illness";
  return type;
}

export function isLogTypeEnabled(
  enabled: readonly TrackableModule[] | null | undefined,
  type: LogEntryType,
): boolean {
  return isModuleEnabled(enabled, moduleForLogType(type));
}

export function moduleForQuickAction(action: QuickLogAction): TrackableModule {
  switch (action) {
    case "bottle_shortcuts":
    case "bottle":
      return "bottle";
    case "quick_wet":
    case "quick_pup":
    case "diaper":
      return "diaper";
    case "medicine":
    case "symptom":
      return "illness";
    case "breastfeed":
      return "breastfeed";
    case "pumping":
      return "pumping";
    case "sleep":
      return "sleep";
    case "mpasi":
      return "mpasi";
  }
}

export function filterQuickLogActionsByModules(
  actions: readonly QuickLogAction[],
  enabled: readonly TrackableModule[] | null | undefined,
): QuickLogAction[] {
  if (!enabled) return [...actions];
  return actions.filter((action) =>
    isModuleEnabled(enabled, moduleForQuickAction(action)),
  );
}

export function primaryQuickActionsForModule(
  mod: TrackableModule,
): QuickLogAction[] {
  switch (mod) {
    case "bottle":
      return ["bottle_shortcuts", "bottle"];
    case "diaper":
      return ["quick_wet", "quick_pup", "diaper"];
    case "illness":
      return ["medicine", "symptom"];
    case "breastfeed":
      return ["breastfeed"];
    case "pumping":
      return ["pumping"];
    case "sleep":
      return ["sleep"];
    case "mpasi":
      return ["mpasi"];
  }
}
