import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import {
  parseEnabledModules,
  QUICK_LOG_ACTIONS,
} from "@familycradle/shared";
import type { QuickLogAction, TrackableModule } from "@familycradle/shared";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import type { ConfirmDialogState } from "../../components/ConfirmDialog";
import { PersistentTimersBanner } from "../../components/PersistentTimersBanner";
import type { Entry } from "../timeline/journalHelpers";
import {
  AccountSection,
  DeletedFamiliesList,
  ProfileCard,
} from "./AccountSection";
import {
  LegalConsentCard,
  ResetPasswordCard,
  SignedOutAuthCard,
} from "./AuthViews";
import { ChildrenSection } from "./ChildrenSection";
import {
  FamilyQuickLogCard,
  FamilySettingsSection,
  TrackedModulesCard,
} from "./FamilySettingsSection";
import { MembersSection } from "./MembersSection";
import { ScheduleSettings } from "./ScheduleSettings";
import { GettingStartedChecklist } from "../onboarding/GettingStartedChecklist";
import { ModuleTipBanner } from "../onboarding/ModuleTipBanner";
import { useOnboarding } from "../onboarding/OnboardingContext";
import { SettingsQuickMap } from "../onboarding/SettingsQuickMap";
import { SetupWizard } from "../onboarding/SetupWizard";
import type { WizardStage } from "../onboarding/SetupWizard";
import { TodaySpotlight } from "../onboarding/TodaySpotlight";
import {
  clearOfflineCache,
  isRetryableFailure,
  loadFamilySnapshot,
  loadSessionSnapshot,
  saveFamilySnapshot,
  saveSessionSnapshot,
} from "../../lib/offlineCache";
import {
  prefetchHealth,
  prefetchJournal,
  scheduleIdle,
} from "../../lib/prefetch";
import {
  ApiRequestError,
  apiRequest,
  buildOptionalChildFields,
  isParentRole,
} from "./familyApi";
import type {
  Child,
  FamilyDetails,
  FamilyInvite,
  FamilySummary,
  PortalPhase,
  User,
} from "./familyApi";

const Journal = lazy(() =>
  import("../timeline/Journal").then((module) => ({
    default: module.Journal,
  })),
);
const HealthRecords = lazy(() =>
  import("../growth/HealthRecords").then((module) => ({
    default: module.HealthRecords,
  })),
);
const CurhatPage = lazy(() =>
  import("../curhat/CurhatPage").then((module) => ({
    default: module.CurhatPage,
  })),
);

export type FamilyContextSummary = {
  familyId: string;
  familyName: string;
  timezone: string;
  defaultChildId: string | null;
  children: Child[];
  role: "mom" | "dad" | "caregiver";
  enabledModules: TrackableModule[];
};

export function FamilyPortal({
  view = "account",
  healthSection,
  dailySection,
  activeChildId,
  onSelectActiveChild,
  onFamilyContextChange,
  onSessionChange,
  onOpenSettings,
  onOpenToday,
  onChangeLanguage,
  resetToken,
  onReturnToSignIn,
  supportEnabled = true,
}: {
  view?:
    | "account"
    | "today"
    | "timeline"
    | "daily"
    | "health"
    | "settings"
    | "ai-insights"
    | "curhat"
    | "reset-password";
  healthSection?:
    | "overview"
    | "illness"
    | "vaccines"
    | "growth"
    | "milestones"
    | "foods"
    | "report"
    | undefined;
  dailySection?: "schedules" | "asip-stash" | "handover" | undefined;
  activeChildId?: string | null | undefined;
  onSelectActiveChild?: ((childId: string) => void) | undefined;
  onFamilyContextChange?:
    ((ctx: FamilyContextSummary | null) => void) | undefined;
  onSessionChange?: (signedIn: boolean) => void;
  onOpenSettings?: (
    tab?: "children" | "modules" | "routines" | "members" | "account",
  ) => void;
  onOpenToday?: () => void;
  onChangeLanguage?: (code: "id" | "en" | "mixed") => void;
  resetToken?: string | null;
  onReturnToSignIn?: () => void;
  supportEnabled?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const onboarding = useOnboarding();
  const {
    hydrateFromProfile,
    clearOnSignOut,
    completeWizard,
    markChecklistManualDone,
    reopenChecklist,
    replaySpotlight,
    resetAllTips,
  } = onboarding;
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const hasInitializedRef = useRef(false);
  const [phase, setPhase] = useState<PortalPhase>("loading");
  const [searchParams, setSearchParams] = useSearchParams();
  const modeParam = searchParams.get("mode");
  const [prevModeParam, setPrevModeParam] = useState(modeParam);
  const [authMode, setAuthMode] = useState<"sign-in" | "sign-up">(() =>
    modeParam === "sign-up" ? "sign-up" : "sign-in",
  );
  if (modeParam !== prevModeParam) {
    setPrevModeParam(modeParam);
    if (modeParam === "sign-up") setAuthMode("sign-up");
    else if (modeParam === "sign-in") setAuthMode("sign-in");
  }
  const [authEmail, setAuthEmail] = useState("");
  const [verificationEmail, setVerificationEmail] = useState<string | null>(
    null,
  );
  const [resetRequestOpen, setResetRequestOpen] = useState(false);
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [hasPassword, setHasPassword] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [displayNameDraft, setDisplayNameDraft] = useState("");
  const [families, setFamilies] = useState<FamilySummary[]>([]);
  const [deletedFamilies, setDeletedFamilies] = useState<
    Array<FamilySummary & { purgeAfter: string | null }>
  >([]);
  const [familyDetails, setFamilyDetails] = useState<FamilyDetails | null>(
    null,
  );
  const [invites, setInvites] = useState<FamilyInvite[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [childFormOpen, setChildFormOpen] = useState(false);
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [inviteFormOpen, setInviteFormOpen] = useState(false);
  const [deleteFamilyOpen, setDeleteFamilyOpen] = useState(false);
  const [confirmDeleteFamilyName, setConfirmDeleteFamilyName] = useState("");
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(
    null,
  );
  const [settingsTabState, setSettingsTabState] = useState<
    "children" | "modules" | "routines" | "members" | "account"
  >("children");
  const tabParam = searchParams.get("tab");
  const settingsTab =
    view === "settings" &&
    (tabParam === "account" ||
      tabParam === "modules" ||
      tabParam === "routines" ||
      tabParam === "members" ||
      tabParam === "children")
      ? tabParam
      : settingsTabState;

  const setSettingsTab = (
    nextTab: "children" | "modules" | "routines" | "members" | "account",
  ) => {
    setSettingsTabState(nextTab);
    if (searchParams.has("tab")) {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set("tab", nextTab);
          return next;
        },
        { replace: true },
      );
    }
  };
  const [runningTimers, setRunningTimers] = useState<Entry[]>([]);
  const [timerServerOffsetMs, setTimerServerOffsetMs] = useState(0);
  const [wizardStage, setWizardStage] = useState<WizardStage | null>(null);

  useEffect(() => {
    if (phase !== "family" || !familyDetails) return;
    return scheduleIdle(() => {
      prefetchHealth();
      prefetchJournal();
    }, 1500);
  }, [phase, familyDetails]);
  const [dateBounds] = useState(() => {
    const now = new Date();
    const earliest = new Date(now);
    earliest.setUTCFullYear(earliest.getUTCFullYear() - 5);
    return {
      max: now.toISOString().slice(0, 10),
      min: earliest.toISOString().slice(0, 10),
    };
  });

  const normalizeFamilyDetails = (details: FamilyDetails): FamilyDetails => ({
    ...details,
    role: details.role ?? details.myRole,
    enabledModules: parseEnabledModules(details.enabledModules),
  });

  const selectFamily = useCallback(
    async (
      familyId: string,
      sessionUser?: User | null,
      knownFamilies?: FamilySummary[],
    ) => {
      await apiRequest(`/api/families/${familyId}/select`, "POST", {});
      const details = await apiRequest<FamilyDetails>(
        `/api/families/${familyId}`,
      );
      const normalized = normalizeFamilyDetails(details);
      setFamilyDetails(normalized);
      void saveFamilySnapshot(familyId, { familyDetails: normalized });
      const activeUser = sessionUser ?? user;
      const familyList = knownFamilies ?? families;
      if (activeUser) {
        void saveSessionSnapshot({
          user: activeUser,
          families: familyList,
          activeFamilyId: familyId,
        });
      }
      if (isParentRole(normalized.role)) {
        const activeInvites = await apiRequest<{
          items: Array<FamilyInvite & { status: string }>;
        }>(`/api/families/${familyId}/invites`);
        setInvites(
          activeInvites.items.filter((invite) => invite.status === "active"),
        );
      } else {
        setInvites([]);
      }
      setPhase("family");
    },
    [families, user],
  );

  const loadFamilies = useCallback(
    async (sessionUser?: User | null) => {
      const [result, deleted] = await Promise.all([
        apiRequest<{ items: FamilySummary[] }>("/api/families"),
        apiRequest<{
          items: Array<FamilySummary & { purgeAfter: string | null }>;
        }>("/api/families/deleted"),
      ]);
      setFamilies(result.items);
      setDeletedFamilies(deleted.items);
      if (result.items.length === 0) {
        setFamilyDetails(null);
        setInvites([]);
        setPhase("new-family");
        if (sessionUser ?? user) {
          void saveSessionSnapshot({
            user: (sessionUser ?? user)!,
            families: [],
            activeFamilyId: null,
          });
        }
      } else if (
        result.items.length === 1 &&
        result.items[0] &&
        !result.items[0].suspended
      ) {
        await selectFamily(result.items[0].id, sessionUser, result.items);
      } else {
        setPhase("families");
        if (result.items.every((item) => item.suspended)) {
          setFamilyDetails(null);
          setInvites([]);
        }
        if (sessionUser ?? user) {
          void saveSessionSnapshot({
            user: (sessionUser ?? user)!,
            families: result.items,
            activeFamilyId: null,
          });
        }
      }
    },
    [selectFamily, user],
  );

  const initialize = useCallback(async () => {
    setError("");
    let hydratedFromCache = false;
    const cachedSession = await loadSessionSnapshot();
    if (cachedSession?.user && cachedSession.activeFamilyId) {
      const cachedFamily = await loadFamilySnapshot(
        cachedSession.activeFamilyId,
      );
      if (cachedFamily?.familyDetails) {
        hydratedFromCache = true;
        setUser(cachedSession.user);
        setDisplayNameDraft(cachedSession.user.name);
        setFamilies(cachedSession.families);
        setFamilyDetails(
          normalizeFamilyDetails(cachedFamily.familyDetails as FamilyDetails),
        );
        setPhase("family");
        onSessionChange?.(true);
      }
    }
    if (!hydratedFromCache) {
      setPhase("loading");
    }
    try {
      const session = await apiRequest<{ user?: User } | null>(
        "/api/auth/get-session",
      );
      if (!session?.user) {
        await clearOfflineCache();
        setUser(null);
        setFamilyDetails(null);
        onSessionChange?.(false);
        const disabledFlag = searchParams.get("disabled");
        if (disabledFlag === "1") {
          setError(
            tRef.current(
              "accountDisabledError",
              "This account has been disabled. Please contact support if you believe this is a mistake.",
            ),
          );
          setSearchParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.delete("disabled");
              return next;
            },
            { replace: true },
          );
        }
        const authError = searchParams.get("error");
        if (authError) {
          if (authError === "signup_disabled") {
            setAuthMode("sign-up");
            setError(tRef.current("googleAccountNotFound"));
          } else if (authError === "access_denied") {
            setError(tRef.current("googleSignInCancelled"));
          } else {
            setError(tRef.current("googleSignInFailed"));
          }
          setSearchParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.delete("error");
              next.delete("error_description");
              return next;
            },
            { replace: true },
          );
        }
        setPhase("signed-out");
        return;
      }
      setUser(session.user);
      setDisplayNameDraft(session.user.name);
      const me = await apiRequest<{
        profile?: { displayName?: string; onboardingState?: unknown } | null;
        consentRequired?: boolean;
        hasPassword?: boolean;
      }>("/api/me").catch(() => null);
      if (me?.profile?.displayName) {
        setDisplayNameDraft(me.profile.displayName);
      }
      hydrateFromProfile(session.user.id, me?.profile?.onboardingState ?? null);
      if (typeof me?.hasPassword === "boolean") {
        setHasPassword(me.hasPassword);
      }
      if (me?.consentRequired === true) {
        onSessionChange?.(false);
        setPhase("consent");
        return;
      }
      onSessionChange?.(true);
      await loadFamilies(session.user);
    } catch (requestError) {
      const status =
        requestError instanceof ApiRequestError ? requestError.status : null;
      if (hydratedFromCache && isRetryableFailure(status)) {
        // Server is cold-starting or device is offline: stay in cached family view.
        return;
      }
      if (status === 401) {
        await clearOfflineCache();
      }
      setError(
        requestError instanceof Error
          ? requestError.message
          : tRef.current("requestError"),
      );
      setPhase("signed-out");
    }
  }, [
    hydrateFromProfile,
    loadFamilies,
    onSessionChange,
    searchParams,
    setSearchParams,
  ]);

  useEffect(() => {
    if (view === "reset-password" || hasInitializedRef.current) return;
    hasInitializedRef.current = true;
    void Promise.resolve().then(initialize);
  }, [initialize, view]);

  useEffect(() => {
    if (phase !== "signed-out") return;
    let active = true;
    void apiRequest<{ google?: boolean } | null>("/api/auth-providers")
      .then((res) => {
        if (active && res && typeof res.google === "boolean") {
          setGoogleAuthEnabled(res.google);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [phase]);

  const handleRunningTimersChange = useCallback(
    (timers: Entry[], offsetMs: number) => {
      setRunningTimers(timers);
      setTimerServerOffsetMs(offsetMs);
    },
    [],
  );

  useEffect(() => {
    if (
      phase !== "family" ||
      !familyDetails?.id ||
      view === "today" ||
      view === "timeline"
    ) {
      return;
    }
    let active = true;
    void apiRequest<{ items?: Entry[] }>(
      `/api/families/${familyDetails.id}/logs`,
    )
      .then((res) => {
        if (!active || !Array.isArray(res?.items)) return;
        setRunningTimers(
          res.items.filter(
            (entry) => entry.status === "running" || entry.status === "paused",
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [phase, familyDetails?.id, view]);

  async function stopPersistentTimer(entry: Entry) {
    await runAction(async () => {
      await apiRequest(`/api/logs/${entry.id}/timer/stop`, "POST", {});
      setRunningTimers((current) =>
        current.filter((item) => item.id !== entry.id),
      );
      setNotice(t("recordSaved"));
    });
  }

  async function submit(
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) {
    event.preventDefault();
    await runAction(action);
  }

  async function runAction(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function signIn(form: FormData) {
    setVerificationEmail(null);
    const email = String(form.get("email") ?? "").trim();
    try {
      await apiRequest("/api/auth/sign-in/email", "POST", {
        email,
        password: form.get("password"),
      });
    } catch (requestError) {
      if (
        requestError instanceof ApiRequestError &&
        requestError.code === "EMAIL_NOT_VERIFIED"
      ) {
        setVerificationEmail(email);
        setError(t("verifyEmail"));
        return;
      }
      throw requestError;
    }
    await initialize();
  }

  async function signUp(form: FormData) {
    setVerificationEmail(null);
    const email = String(form.get("email") ?? "").trim();
    await apiRequest<{ user?: User }>("/api/auth/sign-up/email", "POST", {
      name: form.get("name"),
      email,
      password: form.get("password"),
      callbackURL: `${window.location.origin}/account?verified=true`,
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
    });
    setVerificationEmail(email);
    setNotice(t("verifyEmail"));
    setAuthMode("sign-in");
  }

  async function signInWithGoogle(requestSignUp: boolean) {
    setVerificationEmail(null);
    const result = await apiRequest<{ url?: string; redirect?: boolean }>(
      "/api/auth/sign-in/social",
      "POST",
      {
        provider: "google",
        requestSignUp,
        callbackURL: `${window.location.origin}/today`,
        errorCallbackURL: `${window.location.origin}/account`,
      },
    );
    if (result?.url) {
      window.location.assign(result.url);
      return;
    }
    throw new Error(t("googleSignInFailed"));
  }

  async function acceptLegalConsent() {
    await apiRequest("/api/me/consent", "POST", {
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
    });
    if (!user) return;
    onSessionChange?.(true);
    await loadFamilies(user);
  }

  async function resendVerificationEmail(email: string) {
    try {
      await apiRequest("/api/auth/send-verification-email", "POST", {
        email,
        callbackURL: `${window.location.origin}/account?verified=true`,
      });
      setNotice(t("verificationRequested"));
    } catch (requestError) {
      if (
        requestError instanceof ApiRequestError &&
        requestError.status === 429
      ) {
        setError(t("verificationRateLimited"));
        return;
      }
      throw requestError;
    }
  }

  async function requestPasswordReset(email: string) {
    await apiRequest("/api/auth/request-password-reset", "POST", {
      email,
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setNotice(t("resetEmailRequested"));
    setResetRequestOpen(false);
  }

  async function resetPassword(form: FormData) {
    if (!resetToken) {
      throw new Error(t("resetLinkInvalid"));
    }
    const newPassword = String(form.get("newPassword") ?? "");
    if (newPassword !== String(form.get("confirmPassword") ?? "")) {
      throw new Error(t("passwordsDoNotMatch"));
    }
    await apiRequest("/api/auth/reset-password", "POST", {
      newPassword,
      token: resetToken,
    });
    setNotice(t("passwordResetSuccess"));
    onReturnToSignIn?.();
  }

  async function createFamily(
    form: FormData,
    options?: { enterWizard?: boolean },
  ) {
    const result = await apiRequest<{ id: string }>("/api/families", "POST", {
      name: form.get("familyName"),
      myRole: form.get("role"),
    });
    const refreshed = await apiRequest<{ items: FamilySummary[] }>(
      "/api/families",
    );
    setFamilies(refreshed.items);
    await selectFamily(result.id);
    if (options?.enterWizard) {
      setWizardStage({ kind: "step2", familyId: result.id });
    }
  }

  async function joinFamily(
    familyId: string,
    options?: { enterPartnerWelcome?: boolean },
  ) {
    const result = await apiRequest<{ items: FamilySummary[] }>(
      "/api/families",
    );
    setFamilies(refreshedItemsOr(result.items));
    await selectFamily(familyId);
    if (options?.enterPartnerWelcome) {
      setWizardStage({ kind: "partner-welcome", familyId });
    }
  }

  function refreshedItemsOr(items: FamilySummary[]) {
    return items;
  }

  async function createChildFromWizard(form: FormData): Promise<string | null> {
    if (!familyDetails) return null;
    const dob = String(form.get("dateOfBirth") ?? "").trim() || null;
    await apiRequest(`/api/families/${familyDetails.id}/children`, "POST", {
      name: form.get("childName"),
      sex: form.get("sex"),
      dateOfBirth: dob,
      birthWeightG: Number(form.get("birthWeightG")),
      ...buildOptionalChildFields(form, false),
    });
    const updated = await apiRequest<FamilyDetails>(
      `/api/families/${familyDetails.id}`,
    );
    setFamilyDetails(normalizeFamilyDetails(updated));
    setWizardStage({
      kind: "step3",
      familyId: familyDetails.id,
      childDob: dob,
    });
    return dob;
  }

  async function quickCreateInviteForWizard(): Promise<string | null> {
    if (!familyDetails) return null;
    const result = await apiRequest<{ code: string }>(
      `/api/families/${familyDetails.id}/invites`,
      "POST",
      { targetRole: "parent" },
    );
    const activeInvites = await apiRequest<{
      items: Array<FamilyInvite & { status: string }>;
    }>(`/api/families/${familyDetails.id}/invites`);
    setInvites(
      activeInvites.items.filter((invite) => invite.status === "active"),
    );
    return result.code;
  }

  async function finishCreatorWizard(options: {
    modules: TrackableModule[];
    invitedPartner: boolean;
  }) {
    if (familyDetails) {
      await saveEnabledModules(options.modules, { skipPlanCheck: true });
    }
    if (options.invitedPartner) {
      markChecklistManualDone("invite");
    }
    completeWizard({ joinedViaInvite: false, startSpotlight: true });
    setWizardStage(null);
    onOpenToday?.();
  }

  function finishPartnerWizard(startSpotlight: boolean) {
    completeWizard({ joinedViaInvite: true, startSpotlight });
    setWizardStage(null);
    onOpenToday?.();
  }

  const handleWizardLanguage = (code: "id" | "en" | "mixed") => {
    if (onChangeLanguage) {
      onChangeLanguage(code);
    } else {
      void i18n.changeLanguage(code);
    }
  };

  async function createChild(form: FormData) {
    if (!familyDetails) return;
    await apiRequest(`/api/families/${familyDetails.id}/children`, "POST", {
      name: form.get("childName"),
      sex: form.get("sex"),
      dateOfBirth: form.get("dateOfBirth"),
      birthWeightG: Number(form.get("birthWeightG")),
      ...buildOptionalChildFields(form, false),
    });
    const updated = await apiRequest<FamilyDetails>(
      `/api/families/${familyDetails.id}`,
    );
    setFamilyDetails(normalizeFamilyDetails(updated));
    setChildFormOpen(false);
    setNotice(t("childSaved"));
  }

  async function updateChildName(
    event: FormEvent<HTMLFormElement>,
    item: Child,
  ) {
    if (!familyDetails) return;
    const form = new FormData(event.currentTarget);
    await apiRequest(`/api/children/${item.id}`, "PATCH", {
      name: form.get("name"),
      sex: form.get("sex"),
      dateOfBirth: form.get("dateOfBirth"),
      birthWeightG: Number(form.get("birthWeightG")),
      ...buildOptionalChildFields(form, true),
      version: item.version,
    });
    const updated = await apiRequest<FamilyDetails>(
      `/api/families/${familyDetails.id}`,
    );
    setFamilyDetails(normalizeFamilyDetails(updated));
    setEditingChildId(null);
    setNotice(t("childSaved"));
  }

  async function deleteChild(item: Child) {
    if (!familyDetails) return;
    setConfirmState({
      title: t("delete"),
      message: t("confirmDeleteChild"),
      confirmLabel: t("delete"),
      danger: true,
      onConfirm: () =>
        runAction(async () => {
          await apiRequest(`/api/children/${item.id}`, "DELETE");
          const updated = await apiRequest<FamilyDetails>(
            `/api/families/${familyDetails.id}`,
          );
          setFamilyDetails(normalizeFamilyDetails(updated));
          setNotice(t("childDeleted"));
        }),
    });
  }

  async function restoreChild(item: Child) {
    await apiRequest(`/api/children/${item.id}/restore`, "POST", {});
    if (!familyDetails) return;
    const updated = await apiRequest<FamilyDetails>(
      `/api/families/${familyDetails.id}`,
    );
    setFamilyDetails(normalizeFamilyDetails(updated));
    setNotice(t("childRestored"));
  }

  async function permanentDeleteChild(item: Child) {
    if (!familyDetails) return;
    setConfirmState({
      title: t("deletePermanently"),
      message: t("confirmPermanentDeleteChild", { name: item.name }),
      confirmLabel: t("deletePermanently"),
      danger: true,
      onConfirm: () =>
        runAction(async () => {
          await apiRequest(`/api/children/${item.id}/permanent`, "DELETE");
          const updated = await apiRequest<FamilyDetails>(
            `/api/families/${familyDetails.id}`,
          );
          setFamilyDetails(normalizeFamilyDetails(updated));
          setNotice(t("childDeleted"));
        }),
    });
  }

  async function updateFamily(form: FormData) {
    if (!familyDetails) return;
    await apiRequest(`/api/families/${familyDetails.id}`, "PATCH", {
      name: form.get("familyName"),
      timezone: form.get("timezone"),
      pumpingSideMode: form.get("pumpingSideMode"),
      defaultChildId: form.get("defaultChildId") || null,
    });
    await selectFamily(familyDetails.id);
    setNotice(t("familySaved"));
  }

  async function updateAiConsent(enabled: boolean) {
    if (!familyDetails) return;
    const result = await apiRequest<{ enabled: boolean }>(
      `/api/families/${familyDetails.id}/ai-consent`,
      "PUT",
      { enabled },
    );
    setFamilyDetails((current) =>
      current ? { ...current, aiConsent: result.enabled } : current,
    );
    setNotice(t(result.enabled ? "aiConsentEnabled" : "aiConsentDisabled"));
  }

  async function updateBottleShortcuts(form: FormData) {
    if (!familyDetails) return;
    const values = String(form.get("quickBottleMl") ?? "").split(",");
    if (
      values.length < 1 ||
      values.length > 6 ||
      values.some((value) => !/^\d+$/.test(value.trim())) ||
      values.some((value) => Number(value) < 1 || Number(value) > 400)
    ) {
      throw new Error(t("invalidBottleShortcuts"));
    }
    const quickLogActions = form
      .getAll("quickLogActions")
      .map((value) => String(value))
      .filter((value): value is QuickLogAction =>
        (QUICK_LOG_ACTIONS as readonly string[]).includes(value),
      );
    await apiRequest(`/api/families/${familyDetails.id}`, "PATCH", {
      quickBottleMl: values.map((value) => Number(value.trim())),
      quickLogActions,
    });
    await selectFamily(familyDetails.id);
    setNotice(t("familySaved"));
  }

  async function saveEnabledModules(
    nextModules: TrackableModule[],
    options: { stopRunningTimers?: boolean; skipPlanCheck?: boolean } = {},
  ) {
    if (!familyDetails) return;
    const prevModules = parseEnabledModules(familyDetails.enabledModules);
    const disablingIllness =
      prevModules.includes("illness") && !nextModules.includes("illness");

    if (disablingIllness && !options.skipPlanCheck) {
      const activePlans = await apiRequest<{ items?: Array<{ name: string }> }>(
        `/api/families/${familyDetails.id}/medicine-plans`,
      ).catch(() => ({ items: [] }));
      const count = activePlans.items?.length ?? 0;
      if (count > 0) {
        setConfirmState({
          title: t("trackedDisableIllnessTitle"),
          message: t("trackedDisableIllnessConfirm", { count }),
          confirmLabel: t("trackedDisableProceed"),
          danger: true,
          onConfirm: () =>
            runAction(() =>
              saveEnabledModules(nextModules, {
                ...options,
                skipPlanCheck: true,
              }),
            ),
        });
        return;
      }
    }

    try {
      await apiRequest(`/api/families/${familyDetails.id}`, "PATCH", {
        enabledModules: nextModules,
        ...(options.stopRunningTimers ? { stopRunningTimers: true } : {}),
      });
      await selectFamily(familyDetails.id);
      setNotice(t("trackedModulesSaved"));
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "ACTIVE_TIMERS") {
        setConfirmState({
          title: t("trackedActiveTimersTitle"),
          message: t("trackedActiveTimersConfirm"),
          confirmLabel: t("trackedStopTimersAndSave"),
          danger: true,
          onConfirm: () =>
            runAction(() =>
              saveEnabledModules(nextModules, {
                stopRunningTimers: true,
                skipPlanCheck: true,
              }),
            ),
        });
        return;
      }
      throw error;
    }
  }

  async function enableSingleModule(mod: TrackableModule) {
    if (!familyDetails) return;
    const current = parseEnabledModules(familyDetails.enabledModules);
    if (current.includes(mod)) return;
    await runAction(() => saveEnabledModules([...current, mod]));
  }

  async function changeMyRole(role: "mom" | "dad") {
    if (!familyDetails) return;
    await apiRequest(`/api/families/${familyDetails.id}/members/me`, "PATCH", {
      role,
    });
    await selectFamily(familyDetails.id);
  }

  async function removeMember(id: string) {
    if (!familyDetails) return;
    setConfirmState({
      title: t("removeMember"),
      message: t("confirmRemoveMember"),
      confirmLabel: t("removeMember"),
      danger: true,
      onConfirm: () =>
        runAction(async () => {
          await apiRequest(
            `/api/families/${familyDetails.id}/members/${id}`,
            "DELETE",
          );
          await selectFamily(familyDetails.id);
        }),
    });
  }

  async function leaveFamily() {
    if (!familyDetails) return;
    setConfirmState({
      title: t("leaveFamily"),
      message: t("confirmLeaveFamily"),
      confirmLabel: t("leaveFamily"),
      danger: true,
      onConfirm: () =>
        runAction(async () => {
          await apiRequest(`/api/families/${familyDetails.id}/leave`, "POST", {});
          await loadFamilies();
        }),
    });
  }

  async function reorderChild(item: Child, offset: -1 | 1) {
    if (!familyDetails) return;
    const items = [...familyDetails.children];
    const index = items.findIndex((child) => child.id === item.id);
    const target = index + offset;
    if (target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target]!, items[index]!];
    await apiRequest(
      `/api/families/${familyDetails.id}/children/order`,
      "PATCH",
      { childIds: items.map((child) => child.id) },
    );
    await selectFamily(familyDetails.id);
  }

  async function deleteFamily(confirmName: string) {
    if (!familyDetails) return;
    await apiRequest(`/api/families/${familyDetails.id}`, "DELETE", {
      confirmName,
    });
    setDeleteFamilyOpen(false);
    setConfirmDeleteFamilyName("");
    await loadFamilies();
  }

  async function saveDisplayName(form: FormData) {
    const nextName = String(form.get("displayName") ?? "").trim();
    if (!nextName) return;
    await apiRequest("/api/me", "PATCH", { displayName: nextName });
    setDisplayNameDraft(nextName);
    if (familyDetails) {
      await selectFamily(familyDetails.id);
    }
    setNotice(t("profileSaved"));
  }

  async function revokeAllSessions() {
    await apiRequest("/api/auth/revoke-sessions", "POST", {});
    await apiRequest("/api/auth/sign-out", "POST", {}).catch(() => undefined);
    await clearOfflineCache();
    setUser(null);
    setFamilies([]);
    setDeletedFamilies([]);
    setFamilyDetails(null);
    setInvites([]);
    setPhase("signed-out");
    onSessionChange?.(false);
    setNotice(t("loggedOutAllDevices"));
  }

  async function restoreFamily(item: FamilySummary) {
    await apiRequest(`/api/families/${item.id}/restore`, "POST", {});
    await loadFamilies();
    await selectFamily(item.id);
  }

  async function createInvite(form: FormData) {
    if (!familyDetails) return;
    const result = await apiRequest<{ code: string }>(
      `/api/families/${familyDetails.id}/invites`,
      "POST",
      { targetRole: form.get("targetRole") },
    );
    const activeInvites = await apiRequest<{
      items: Array<FamilyInvite & { status: string }>;
    }>(`/api/families/${familyDetails.id}/invites`);
    setInvites(
      activeInvites.items.filter((invite) => invite.status === "active"),
    );
    setInviteCode(result.code);
    setInviteFormOpen(false);
    setNotice(t("inviteCreated"));
  }

  async function revokeInvite(inviteId: string) {
    if (!familyDetails) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(
        `/api/families/${familyDetails.id}/invites/${inviteId}`,
        "DELETE",
      );
      setInvites((currentInvites) =>
        currentInvites.filter((invite) => invite.id !== inviteId),
      );
      setNotice(t("inviteRevoked"));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/auth/sign-out", "POST", {});
      await clearOfflineCache();
      setUser(null);
      setFamilies([]);
      setDeletedFamilies([]);
      setFamilyDetails(null);
      setInvites([]);
      setWizardStage(null);
      clearOnSignOut();
      setPhase("signed-out");
      onSessionChange?.(false);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!onFamilyContextChange) return;
    if (phase === "family" && familyDetails) {
      onFamilyContextChange({
        familyId: familyDetails.id,
        familyName: familyDetails.name,
        timezone: familyDetails.timezone,
        defaultChildId: familyDetails.defaultChildId,
        children: familyDetails.children,
        role: familyDetails.role,
        enabledModules: parseEnabledModules(familyDetails.enabledModules),
      });
    } else if (phase !== "loading") {
      onFamilyContextChange(null);
    }
  }, [phase, familyDetails, onFamilyContextChange]);

  const signOutRef = useRef(signOut);
  useEffect(() => {
    signOutRef.current = signOut;
  });

  useEffect(() => {
    const onGlobalSignOut = () => {
      void signOutRef.current();
    };
    window.addEventListener("familycradle:sign-out", onGlobalSignOut);
    return () => {
      window.removeEventListener("familycradle:sign-out", onGlobalSignOut);
    };
  }, []);

  async function deleteAccount(password: string) {
    setBusy(true);
    setError("");
    try {
      const body = hasPassword ? { password } : {};
      const response = await fetch("/api/auth/delete-user", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const code =
          typeof payload === "object" &&
          payload !== null &&
          "code" in payload &&
          typeof payload.code === "string"
            ? payload.code
            : undefined;
        if (!hasPassword && code === "SESSION_EXPIRED") {
          throw new Error(t("deleteAccountReauthGoogle"));
        }
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "message" in payload &&
          typeof payload.message === "string"
            ? payload.message
            : t("requestError");
        throw new Error(message);
      }
      await clearOfflineCache();
      setUser(null);
      setFamilies([]);
      setDeletedFamilies([]);
      setFamilyDetails(null);
      setInvites([]);
      setWizardStage(null);
      clearOnSignOut();
      setPhase("signed-out");
      onSessionChange?.(false);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteCode);
      setNotice(t("copied"));
    } catch {
      setError(t("copyFailed"));
    }
  }

  return (
    <section className="portal" aria-label={t("portalEyebrow")}>
      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="portal-message portal-notice" role="status">
          {notice}
        </p>
      )}

      {phase === "loading" && view !== "reset-password" && (
        <p className="portal-loading" role="status">
          {t("loading")}
        </p>
      )}

      {phase === "signed-out" && view !== "reset-password" && (
        <SignedOutAuthCard
          authMode={authMode}
          setAuthMode={setAuthMode}
          authEmail={authEmail}
          setAuthEmail={setAuthEmail}
          verificationEmail={verificationEmail}
          setVerificationEmail={setVerificationEmail}
          resetRequestOpen={resetRequestOpen}
          setResetRequestOpen={setResetRequestOpen}
          googleAuthEnabled={googleAuthEnabled}
          busy={busy}
          setError={setError}
          setNotice={setNotice}
          onSubmitForm={submit}
          onSignIn={signIn}
          onSignUp={signUp}
          onSignInWithGoogle={signInWithGoogle}
          onRequestPasswordReset={requestPasswordReset}
          onResendVerification={resendVerificationEmail}
          runAction={runAction}
        />
      )}

      {phase === "consent" && user && view !== "reset-password" && (
        <LegalConsentCard
          userName={user.name}
          userEmail={user.email}
          busy={busy}
          onSubmitForm={submit}
          onAcceptConsent={acceptLegalConsent}
          onSignOut={signOut}
        />
      )}

      {view === "reset-password" && (
        <ResetPasswordCard
          resetToken={resetToken}
          busy={busy}
          onSubmitForm={submit}
          onResetPassword={resetPassword}
          onReturnToSignIn={onReturnToSignIn}
        />
      )}

      {(phase === "new-family" ||
        (phase === "family" && wizardStage !== null)) && (
        <div className="portal-workspace">
          <SetupWizard
            stage={wizardStage ?? { kind: "step1" }}
            familyDetails={familyDetails}
            dateBounds={dateBounds}
            busy={busy}
            onChangeLanguage={handleWizardLanguage}
            onCreateFamily={(form) =>
              runAction(() => createFamily(form, { enterWizard: true }))
            }
            onJoinedFamily={(familyId) =>
              runAction(() =>
                joinFamily(familyId, { enterPartnerWelcome: true }),
              )
            }
            onCreateChild={async (form) => {
              let dob: string | null = null;
              await runAction(async () => {
                dob = await createChildFromWizard(form);
              });
              return dob;
            }}
            onSkipChild={() => {
              if (familyDetails) {
                setWizardStage({
                  kind: "step3",
                  familyId: familyDetails.id,
                  childDob: null,
                });
              }
            }}
            onQuickCreateInvite={async () => {
              let code: string | null = null;
              await runAction(async () => {
                code = await quickCreateInviteForWizard();
              });
              return code;
            }}
            onFinishCreator={(opts) =>
              runAction(() => finishCreatorWizard(opts))
            }
            onFinishPartner={finishPartnerWizard}
          />
        </div>
      )}

      {phase === "families" && (
        <div className="portal-card">
          <h2>{t("yourFamilies")}</h2>
          <div className="portal-family-list">
            {families.map((item) => (
              <button
                className="portal-family-option"
                disabled={busy || Boolean(item.suspended)}
                key={item.id}
                onClick={() => {
                  if (item.suspended) return;
                  setBusy(true);
                  setError("");
                  void selectFamily(item.id)
                    .catch((requestError: unknown) =>
                      setError(
                        requestError instanceof Error
                          ? requestError.message
                          : t("requestError"),
                      ),
                    )
                    .finally(() => setBusy(false));
                }}
                type="button"
              >
                <span>
                  {item.name}
                  {item.suspended && (
                    <small className="portal-muted" style={{ display: "block" }}>
                      {item.suspendedReason
                        ? `Suspended: ${item.suspendedReason}`
                        : t(
                            "familySuspendedNotice",
                            "This family workspace is currently suspended. Please contact support.",
                          )}
                    </small>
                  )}
                </span>
                <span className="portal-role">
                  {item.suspended ? "Suspended" : t(item.role)}
                </span>
              </button>
            ))}
          </div>
          <button
            className="portal-secondary"
            onClick={() => setPhase("new-family")}
            type="button"
          >
            {t("createFamily")}
          </button>
          <button
            className="portal-secondary"
            disabled={busy}
            onClick={() => void signOut()}
            type="button"
          >
            {t("signOut")}
          </button>
        </div>
      )}

      {phase === "family" &&
        familyDetails &&
        wizardStage === null &&
        view !== "today" &&
        runningTimers.length > 0 && (
          <PersistentTimersBanner
            timers={runningTimers}
            childrenList={familyDetails.children}
            serverOffsetMs={timerServerOffsetMs}
            busy={busy}
            onStop={stopPersistentTimer}
            onOpenToday={onOpenToday}
          />
        )}

      {phase === "family" &&
        familyDetails &&
        wizardStage === null &&
        (view === "today" || view === "timeline" || view === "daily") && (
          <div className="portal-workspace">
            {view === "today" && familyDetails.children.length > 0 && (
              <GettingStartedChecklist
                familyDetails={familyDetails}
                invites={invites}
                onOpenSettings={onOpenSettings}
              />
            )}
            {view === "timeline" && <ModuleTipBanner tipId="timeline" />}
            {view === "daily" && dailySection === "schedules" && (
              <ModuleTipBanner tipId="schedules" />
            )}
            {view === "daily" && dailySection === "asip-stash" && (
              <ModuleTipBanner tipId="asip" />
            )}
            {view === "daily" && dailySection === "handover" && (
              <ModuleTipBanner tipId="handover" />
            )}
            <Suspense
              fallback={<p className="portal-loading">{t("loading")}</p>}
            >
              <Journal
                familyId={familyDetails.id}
                role={familyDetails.role}
                children={familyDetails.children}
                pumpingSideMode={familyDetails.pumpingSideMode}
                quickBottleMl={familyDetails.quickBottleMl}
                quickLogActions={
                  familyDetails.quickLogActions ?? [...QUICK_LOG_ACTIONS]
                }
                enabledModules={parseEnabledModules(
                  familyDetails.enabledModules,
                )}
                onEnableModule={enableSingleModule}
                defaultChildId={activeChildId ?? familyDetails.defaultChildId}
                familyTimezone={familyDetails.timezone}
                initialTab={view === "timeline" ? "timeline" : "record"}
                dailySection={view === "daily" ? dailySection : undefined}
                onSelectActiveChild={onSelectActiveChild}
                onOpenSettings={(tab) => onOpenSettings?.(tab)}
                onRunningTimersChange={handleRunningTimersChange}
              />
            </Suspense>
            <TodaySpotlight active={view === "today"} />
          </div>
        )}

      {phase === "family" &&
        familyDetails &&
        wizardStage === null &&
        (view === "health" || view === "ai-insights") && (
          <div className="portal-workspace">
            {view === "ai-insights" ? (
              <ModuleTipBanner tipId="insights" />
            ) : healthSection === "illness" ? (
              <ModuleTipBanner tipId="illness" />
            ) : healthSection === "foods" ? (
              <ModuleTipBanner tipId="foods" />
            ) : healthSection === "report" ? (
              <ModuleTipBanner tipId="report" />
            ) : (
              <ModuleTipBanner tipId="health" />
            )}
            <Suspense
              fallback={<p className="portal-loading">{t("loading")}</p>}
            >
              <HealthRecords
                familyId={familyDetails.id}
                children={familyDetails.children}
                role={familyDetails.role}
                enabledModules={parseEnabledModules(
                  familyDetails.enabledModules,
                )}
                onEnableModule={enableSingleModule}
                defaultChildId={activeChildId ?? familyDetails.defaultChildId}
                consentEnabled={familyDetails.aiConsent}
                onOpenSettings={() => onOpenSettings?.()}
                onNavigateHealth={(path) => void navigate(path)}
                initialTab={
                  view === "ai-insights"
                    ? "insights"
                    : healthSection === "report"
                      ? "growth"
                      : (healthSection ?? "overview")
                }
                openReportByDefault={healthSection === "report"}
                onChildUpdated={async () => {
                  await selectFamily(familyDetails.id);
                }}
              />
            </Suspense>
          </div>
        )}

      {phase === "family" &&
        familyDetails &&
        wizardStage === null &&
        view === "curhat" && (
          <div className="portal-workspace">
            <ModuleTipBanner tipId="curhat" />
            <Suspense
              fallback={<p className="portal-loading">{t("loading")}</p>}
            >
              <CurhatPage
                familyId={familyDetails.id}
                childrenList={familyDetails.children}
                selectedChild={
                  familyDetails.children.find((c) => c.id === activeChildId) ??
                  familyDetails.children.find(
                    (c) => c.id === familyDetails.defaultChildId,
                  ) ??
                  familyDetails.children[0]
                }
                familyTimezone={familyDetails.timezone}
                aiConsent={familyDetails.aiConsent}
                aiAccess={familyDetails.aiAccess}
                onOpenSettings={() => onOpenSettings?.()}
              />
            </Suspense>
          </div>
        )}

      {phase === "family" &&
        familyDetails &&
        wizardStage === null &&
        view !== "today" &&
        view !== "timeline" &&
        view !== "daily" &&
        view !== "health" &&
        view !== "ai-insights" &&
        view !== "curhat" && (
          <div className="portal-workspace settings-shell">
            {view === "settings" && (
              <SettingsQuickMap
                activeTab={settingsTab}
                onSelectTab={setSettingsTab}
              />
            )}
            <div className="settings-card settings-header-card">
              <div className="portal-family-title">
                <div>
                  <p className="portal-kicker">{t("yourFamily")}</p>
                  <h2>{familyDetails.name}</h2>
                  {user && <p className="portal-muted">{user.email}</p>}
                </div>
                <span className="portal-role">{t(familyDetails.role)}</span>
              </div>
              {view === "settings" && (
                <div
                  className="settings-tabs"
                  role="tablist"
                  aria-label={t("familySettings")}
                >
                  {(
                    [
                      { id: "children", label: t("settingsTabChildren") },
                      { id: "modules", label: t("settingsTabModules") },
                      { id: "routines", label: t("settingsTabRoutines") },
                      { id: "members", label: t("settingsTabMembers") },
                      { id: "account", label: t("settingsTabAccount") },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={settingsTab === tab.id}
                      className="settings-tab-button"
                      onClick={() => setSettingsTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {(view !== "settings" || settingsTab === "children") && (
              <div className="settings-card" id="settings-children">
                <ChildrenSection
                  familyDetails={familyDetails}
                  busy={busy}
                  childFormOpen={childFormOpen}
                  setChildFormOpen={setChildFormOpen}
                  editingChildId={editingChildId}
                  setEditingChildId={setEditingChildId}
                  dateBounds={dateBounds}
                  onSubmitForm={submit}
                  runAction={runAction}
                  onCreateChild={createChild}
                  onUpdateChild={updateChildName}
                  onDeleteChild={deleteChild}
                  onRestoreChild={restoreChild}
                  onPermanentDeleteChild={permanentDeleteChild}
                  onReorderChild={reorderChild}
                  onRefreshFamily={async () => {
                    const updated = await apiRequest<FamilyDetails>(
                      `/api/families/${familyDetails.id}`,
                    );
                    setFamilyDetails(normalizeFamilyDetails(updated));
                  }}
                />
              </div>
            )}

            {view === "settings" && settingsTab === "modules" && (
              <TrackedModulesCard
                familyDetails={familyDetails}
                busy={busy}
                onSaveModules={(mods) =>
                  runAction(() => saveEnabledModules(mods))
                }
              />
            )}

            {view === "settings" && settingsTab === "routines" && (
              <div className="settings-card" id="settings-schedules">
                <ScheduleSettings
                  familyId={familyDetails.id}
                  role={familyDetails.role}
                  enabledModules={parseEnabledModules(
                    familyDetails.enabledModules,
                  )}
                />
              </div>
            )}

            {(view !== "settings" || settingsTab === "routines") && (
              <FamilyQuickLogCard
                familyDetails={familyDetails}
                busy={busy}
                onSubmitForm={submit}
                onUpdateBottleShortcuts={updateBottleShortcuts}
              />
            )}

            {(view !== "settings" || settingsTab === "members") && (
              <MembersSection
                familyDetails={familyDetails}
                invites={invites}
                inviteCode={inviteCode}
                inviteFormOpen={inviteFormOpen}
                setInviteFormOpen={setInviteFormOpen}
                busy={busy}
                onSubmitForm={submit}
                runAction={runAction}
                onRemoveMember={removeMember}
                onCreateInvite={createInvite}
                onRevokeInvite={revokeInvite}
                onCopyInvite={copyInvite}
                onJoinFamily={joinFamily}
              />
            )}

            {view === "settings" && settingsTab === "account" && (
              <ProfileCard
                displayNameDraft={displayNameDraft}
                busy={busy}
                onSubmitForm={submit}
                runAction={runAction}
                onSaveDisplayName={saveDisplayName}
                onRevokeAllSessions={revokeAllSessions}
              />
            )}

            {(view !== "settings" || settingsTab === "account") && (
              <FamilySettingsSection
                familyDetails={familyDetails}
                busy={busy}
                onSubmitForm={submit}
                runAction={runAction}
                onUpdateFamily={updateFamily}
                onChangeMyRole={changeMyRole}
                onUpdateAiConsent={updateAiConsent}
              />
            )}

            {view === "settings" && settingsTab === "account" && (
              <div className="settings-card onb-account-guide-card">
                <h3>✨ {t("onbAccountGuideTitle")}</h3>
                <p className="portal-muted">{t("onbAccountGuideSub")}</p>
                <div className="onb-account-guide-actions">
                  <button
                    type="button"
                    className="portal-secondary"
                    onClick={() => {
                      replaySpotlight();
                      onOpenToday?.();
                    }}
                  >
                    🧭 {t("onbReplayTour")}
                  </button>
                  <button
                    type="button"
                    className="portal-secondary"
                    onClick={() => {
                      reopenChecklist();
                      onOpenToday?.();
                    }}
                  >
                    ✅ {t("onbReopenChecklist")}
                  </button>
                  <button
                    type="button"
                    className="portal-secondary"
                    onClick={() => {
                      resetAllTips();
                      setNotice(t("onbTipsResetNotice"));
                    }}
                  >
                    ↺ {t("onbResetAllTips")}
                  </button>
                </div>
              </div>
            )}

            {(view !== "settings" || settingsTab === "account") && (
              <AccountSection
                view={view}
                familyDetails={familyDetails}
                familiesCount={families.length}
                hasPassword={hasPassword}
                supportEnabled={supportEnabled}
                busy={busy}
                deleteFamilyOpen={deleteFamilyOpen}
                setDeleteFamilyOpen={setDeleteFamilyOpen}
                confirmDeleteFamilyName={confirmDeleteFamilyName}
                setConfirmDeleteFamilyName={setConfirmDeleteFamilyName}
                onSubmitForm={submit}
                runAction={runAction}
                onSwitchFamily={() => setPhase("families")}
                onSignOut={signOut}
                onLeaveFamily={leaveFamily}
                onDeleteFamily={deleteFamily}
                onDeleteAccount={deleteAccount}
              />
            )}
          </div>
        )}

      {phase === "new-family" && user && (
        <button
          className="portal-signout"
          disabled={busy}
          onClick={() => void signOut()}
          type="button"
        >
          {t("signOut")}
        </button>
      )}
      {deletedFamilies.length > 0 &&
        phase !== "signed-out" &&
        phase !== "loading" &&
        (view === "settings" ||
          view === "account" ||
          phase === "families" ||
          phase === "new-family") && (
          <DeletedFamiliesList
            deletedFamilies={deletedFamilies}
            busy={busy}
            runAction={runAction}
            onRestoreFamily={restoreFamily}
          />
        )}
      <ConfirmDialog
        state={confirmState}
        busy={busy}
        onClose={() => setConfirmState(null)}
      />
    </section>
  );
}
