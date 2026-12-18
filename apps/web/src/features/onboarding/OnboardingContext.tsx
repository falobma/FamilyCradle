import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import {
  EMPTY_ONBOARDING_STATE,
  dismissChecklistPermanentlyState,
  markModuleTipSeenState,
  parseOnboardingState,
  reopenChecklistState,
  resetAllModuleTipsState,
  snoozeChecklistState,
  unseeModuleTipState,
} from "@familycradle/shared";
import type {
  OnboardingChecklistItemId,
  OnboardingModuleTipId,
  OnboardingState,
} from "@familycradle/shared";
import { apiRequest } from "../family/familyApi";

const STORAGE_PREFIX = "familycradle.onboarding.v1.";

function readCachedOnboarding(userId: string): OnboardingState | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    return parseOnboardingState(raw);
  } catch {
    return null;
  }
}

function writeCachedOnboarding(userId: string, state: OnboardingState) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

export type OnboardingContextValue = {
  state: OnboardingState;
  hydrated: boolean;
  userId: string | null;
  hydrateFromProfile: (userId: string, rawState: unknown) => void;
  clearOnSignOut: () => void;
  updateState: (updater: (prev: OnboardingState) => OnboardingState) => void;
  completeWizard: (options?: {
    joinedViaInvite?: boolean;
    startSpotlight?: boolean;
  }) => void;
  completeSpotlight: () => void;
  replaySpotlight: () => void;
  snoozeChecklist: () => void;
  reopenChecklist: () => void;
  dismissChecklistPermanently: () => void;
  markChecklistManualDone: (itemId: OnboardingChecklistItemId) => void;
  toggleChecklistManualDone: (itemId: OnboardingChecklistItemId) => void;
  markChecklistCompleted: () => void;
  isTipVisible: (tipId: OnboardingModuleTipId) => boolean;
  markTipSeen: (tipId: OnboardingModuleTipId) => void;
  unseeTip: (tipId: OnboardingModuleTipId) => void;
  resetAllTips: () => void;
};

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<OnboardingState>(() => ({
    ...EMPTY_ONBOARDING_STATE,
    manualChecklistDone: [],
    seenModuleTips: [],
  }));
  const userIdRef = useRef<string | null>(null);

  const persist = useCallback((next: OnboardingState) => {
    const activeUserId = userIdRef.current;
    if (!activeUserId) return;
    writeCachedOnboarding(activeUserId, next);
    void apiRequest("/api/me", "PATCH", { onboardingState: next }).catch(
      () => {
        // Offline or transient error: cached locally and will sync on next update.
      },
    );
  }, []);

  const updateState = useCallback(
    (updater: (prev: OnboardingState) => OnboardingState) => {
      setState((prev) => {
        const next = updater(prev);
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const hydrateFromProfile = useCallback(
    (nextUserId: string, rawState: unknown) => {
      userIdRef.current = nextUserId;
      setUserId(nextUserId);
      const cached = readCachedOnboarding(nextUserId);
      const parsed =
        rawState !== undefined && rawState !== null
          ? parseOnboardingState(rawState)
          : (cached ?? parseOnboardingState(null));
      // Merge seen tips and manual checks with any local cache in case an earlier PATCH was offline.
      const merged: OnboardingState = cached
        ? {
            ...parsed,
            seenModuleTips: Array.from(
              new Set([...parsed.seenModuleTips, ...cached.seenModuleTips]),
            ),
            manualChecklistDone: Array.from(
              new Set([
                ...parsed.manualChecklistDone,
                ...cached.manualChecklistDone,
              ]),
            ),
            wizardCompletedAt:
              parsed.wizardCompletedAt ?? cached.wizardCompletedAt,
            spotlightCompletedAt:
              parsed.spotlightCompletedAt ?? cached.spotlightCompletedAt,
            checklistPermanentlyDismissed:
              parsed.checklistPermanentlyDismissed ||
              cached.checklistPermanentlyDismissed,
            checklistCompletedAt:
              parsed.checklistCompletedAt ?? cached.checklistCompletedAt,
          }
        : parsed;
      setState(merged);
      writeCachedOnboarding(nextUserId, merged);
      setHydrated(true);
    },
    [],
  );

  const clearOnSignOut = useCallback(() => {
    userIdRef.current = null;
    setUserId(null);
    setHydrated(false);
    const empty: OnboardingState = {
      ...EMPTY_ONBOARDING_STATE,
      manualChecklistDone: [],
      seenModuleTips: [],
    };
    setState(empty);
  }, []);

  const completeWizard = useCallback(
    (options?: { joinedViaInvite?: boolean; startSpotlight?: boolean }) => {
      const nowIso = new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        wizardCompletedAt: prev.wizardCompletedAt ?? nowIso,
        joinedViaInvite: options?.joinedViaInvite ?? prev.joinedViaInvite,
        spotlightPending: options?.startSpotlight ?? true,
      }));
    },
    [updateState],
  );

  const completeSpotlight = useCallback(() => {
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      spotlightPending: false,
      spotlightCompletedAt: prev.spotlightCompletedAt ?? nowIso,
    }));
  }, [updateState]);

  const replaySpotlight = useCallback(() => {
    updateState((prev) => ({
      ...prev,
      spotlightPending: true,
    }));
  }, [updateState]);

  const snoozeChecklist = useCallback(() => {
    updateState((prev) => snoozeChecklistState(prev));
  }, [updateState]);

  const reopenChecklist = useCallback(() => {
    updateState((prev) => reopenChecklistState(prev));
  }, [updateState]);

  const dismissChecklistPermanently = useCallback(() => {
    updateState((prev) => dismissChecklistPermanentlyState(prev));
  }, [updateState]);

  const markChecklistManualDone = useCallback(
    (itemId: OnboardingChecklistItemId) => {
      updateState((prev) => {
        if (prev.manualChecklistDone.includes(itemId)) return prev;
        return {
          ...prev,
          manualChecklistDone: [...prev.manualChecklistDone, itemId],
        };
      });
    },
    [updateState],
  );

  const toggleChecklistManualDone = useCallback(
    (itemId: OnboardingChecklistItemId) => {
      updateState((prev) => {
        const exists = prev.manualChecklistDone.includes(itemId);
        return {
          ...prev,
          manualChecklistDone: exists
            ? prev.manualChecklistDone.filter((id) => id !== itemId)
            : [...prev.manualChecklistDone, itemId],
        };
      });
    },
    [updateState],
  );

  const markChecklistCompleted = useCallback(() => {
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      checklistCompletedAt: prev.checklistCompletedAt ?? nowIso,
      checklistSnoozedUntil: null,
    }));
  }, [updateState]);

  const isTipVisible = useCallback(
    (tipId: OnboardingModuleTipId) =>
      hydrated && !state.seenModuleTips.includes(tipId),
    [hydrated, state.seenModuleTips],
  );

  const markTipSeen = useCallback(
    (tipId: OnboardingModuleTipId) => {
      updateState((prev) => markModuleTipSeenState(prev, tipId));
    },
    [updateState],
  );

  const unseeTip = useCallback(
    (tipId: OnboardingModuleTipId) => {
      updateState((prev) => unseeModuleTipState(prev, tipId));
    },
    [updateState],
  );

  const resetAllTips = useCallback(() => {
    updateState((prev) => resetAllModuleTipsState(prev));
  }, [updateState]);

  const value = useMemo<OnboardingContextValue>(
    () => ({
      state,
      hydrated,
      userId,
      hydrateFromProfile,
      clearOnSignOut,
      updateState,
      completeWizard,
      completeSpotlight,
      replaySpotlight,
      snoozeChecklist,
      reopenChecklist,
      dismissChecklistPermanently,
      markChecklistManualDone,
      toggleChecklistManualDone,
      markChecklistCompleted,
      isTipVisible,
      markTipSeen,
      unseeTip,
      resetAllTips,
    }),
    [
      state,
      hydrated,
      userId,
      hydrateFromProfile,
      clearOnSignOut,
      updateState,
      completeWizard,
      completeSpotlight,
      replaySpotlight,
      snoozeChecklist,
      reopenChecklist,
      dismissChecklistPermanently,
      markChecklistManualDone,
      toggleChecklistManualDone,
      markChecklistCompleted,
      isTipVisible,
      markTipSeen,
      unseeTip,
      resetAllTips,
    ],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
}

const NOOP = () => undefined;

const FALLBACK_VALUE: OnboardingContextValue = {
  state: EMPTY_ONBOARDING_STATE,
  hydrated: false,
  userId: null,
  hydrateFromProfile: NOOP,
  clearOnSignOut: NOOP,
  updateState: NOOP,
  completeWizard: NOOP,
  completeSpotlight: NOOP,
  replaySpotlight: NOOP,
  snoozeChecklist: NOOP,
  reopenChecklist: NOOP,
  dismissChecklistPermanently: NOOP,
  markChecklistManualDone: NOOP,
  toggleChecklistManualDone: NOOP,
  markChecklistCompleted: NOOP,
  isTipVisible: () => false,
  markTipSeen: NOOP,
  unseeTip: NOOP,
  resetAllTips: NOOP,
};

export function useOnboarding(): OnboardingContextValue {
  return useContext(OnboardingContext) ?? FALLBACK_VALUE;
}
