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
import { QUICK_LOG_ACTIONS } from "@familycradle/shared";
import type { QuickLogAction } from "@familycradle/shared";
import { ResetPasswordCard, SignedOutAuthCard } from "./AuthViews";
import { ChildrenSection } from "./ChildrenSection";
import { InvitesSection } from "./InvitesSection";
import { JoinFamilyPanel } from "./JoinFamilyPanel";
import { ScheduleSettings } from "./ScheduleSettings";
import {
  clearOfflineCache,
  isRetryableFailure,
  loadFamilySnapshot,
  loadSessionSnapshot,
  saveFamilySnapshot,
  saveSessionSnapshot,
} from "../../lib/offlineCache";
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

export function FamilyPortal({
  view = "account",
  onSessionChange,
  onOpenSettings,
  resetToken,
  onReturnToSignIn,
}: {
  view?:
    | "account"
    | "today"
    | "timeline"
    | "health"
    | "settings"
    | "ai-insights"
    | "reset-password";
  onSessionChange?: (signedIn: boolean) => void;
  onOpenSettings?: () => void;
  resetToken?: string | null;
  onReturnToSignIn?: () => void;
}) {
  const { t } = useTranslation();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const hasInitializedRef = useRef(false);
  const [phase, setPhase] = useState<PortalPhase>("loading");
  const [authMode, setAuthMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [authEmail, setAuthEmail] = useState("");
  const [verificationEmail, setVerificationEmail] = useState<string | null>(
    null,
  );
  const [resetRequestOpen, setResetRequestOpen] = useState(false);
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
  const [dateBounds] = useState(() => {
    const now = new Date();
    const earliest = new Date(now);
    earliest.setUTCFullYear(earliest.getUTCFullYear() - 5);
    return {
      max: now.toISOString().slice(0, 10),
      min: earliest.toISOString().slice(0, 10),
    };
  });

  const normalizeFamilyDetails = (details: FamilyDetails): FamilyDetails =>
    details.role ? details : { ...details, role: details.myRole };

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
      } else if (result.items.length === 1 && result.items[0]) {
        await selectFamily(result.items[0].id, sessionUser, result.items);
      } else {
        setPhase("families");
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
        setPhase("signed-out");
        return;
      }
      setUser(session.user);
      setDisplayNameDraft(session.user.name);
      void apiRequest<{ profile?: { displayName?: string } | null }>("/api/me")
        .then((me) => {
          if (me.profile?.displayName) {
            setDisplayNameDraft(me.profile.displayName);
          }
        })
        .catch(() => {});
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
  }, [loadFamilies, onSessionChange]);

  useEffect(() => {
    if (view === "reset-password" || hasInitializedRef.current) return;
    hasInitializedRef.current = true;
    void Promise.resolve().then(initialize);
  }, [initialize, view]);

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

  async function createFamily(form: FormData) {
    const result = await apiRequest<{ id: string }>("/api/families", "POST", {
      name: form.get("familyName"),
      myRole: form.get("role"),
    });
    const refreshed = await apiRequest<{ items: FamilySummary[] }>(
      "/api/families",
    );
    setFamilies(refreshed.items);
    await selectFamily(result.id);
  }

  async function joinFamily(familyId: string) {
    const result = await apiRequest<{ items: FamilySummary[] }>(
      "/api/families",
    );
    setFamilies(result.items);
    await selectFamily(familyId);
  }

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
    if (!familyDetails || !window.confirm(t("confirmDeleteChild"))) return;
    await apiRequest(`/api/children/${item.id}`, "DELETE");
    const updated = await apiRequest<FamilyDetails>(
      `/api/families/${familyDetails.id}`,
    );
    setFamilyDetails(normalizeFamilyDetails(updated));
    setNotice(t("childDeleted"));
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
    if (
      !familyDetails ||
      !window.confirm(t("confirmPermanentDeleteChild", { name: item.name }))
    ) {
      return;
    }
    await apiRequest(`/api/children/${item.id}/permanent`, "DELETE");
    const updated = await apiRequest<FamilyDetails>(
      `/api/families/${familyDetails.id}`,
    );
    setFamilyDetails(normalizeFamilyDetails(updated));
    setNotice(t("childDeleted"));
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

  async function changeMyRole(role: "mom" | "dad") {
    if (!familyDetails) return;
    await apiRequest(`/api/families/${familyDetails.id}/members/me`, "PATCH", {
      role,
    });
    await selectFamily(familyDetails.id);
  }

  async function removeMember(id: string) {
    if (!familyDetails || !window.confirm(t("confirmRemoveMember"))) return;
    await apiRequest(
      `/api/families/${familyDetails.id}/members/${id}`,
      "DELETE",
    );
    await selectFamily(familyDetails.id);
  }

  async function leaveFamily() {
    if (!familyDetails || !window.confirm(t("confirmLeaveFamily"))) return;
    await apiRequest(`/api/families/${familyDetails.id}/members/me`, "DELETE");
    await loadFamilies();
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

  async function deleteAccount(password: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/delete-user", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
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
          busy={busy}
          setError={setError}
          setNotice={setNotice}
          onSubmitForm={submit}
          onSignIn={signIn}
          onSignUp={signUp}
          onRequestPasswordReset={requestPasswordReset}
          onResendVerification={resendVerificationEmail}
          runAction={runAction}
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

      {phase === "new-family" && (
        <div className="portal-workspace">
          <div className="portal-card">
            <h2>{t("createFamily")}</h2>
            <form
              className="portal-form"
              onSubmit={(event) =>
                void submit(event, () =>
                  createFamily(new FormData(event.currentTarget)),
                )
              }
            >
              <label>
                {t("familyName")}
                <input autoComplete="organization" name="familyName" required />
              </label>
              <label>
                {t("yourRole")}
                <select defaultValue="mom" name="role">
                  <option value="mom">{t("mom")}</option>
                  <option value="dad">{t("dad")}</option>
                </select>
              </label>
              <button className="portal-primary" disabled={busy} type="submit">
                {t("createFamily")}
              </button>
            </form>
          </div>
          <JoinFamilyPanel onJoined={joinFamily} />
        </div>
      )}

      {phase === "families" && (
        <div className="portal-card">
          <h2>{t("yourFamilies")}</h2>
          <div className="portal-family-list">
            {families.map((item) => (
              <button
                className="portal-family-option"
                disabled={busy}
                key={item.id}
                onClick={() => {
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
                <span>{item.name}</span>
                <span className="portal-role">{t(item.role)}</span>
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
        (view === "today" || view === "timeline") && (
          <div className="portal-workspace">
            <Suspense
              fallback={<p className="portal-loading">{t("loading")}</p>}
            >
              <Journal
                familyId={familyDetails.id}
                children={familyDetails.children}
                pumpingSideMode={familyDetails.pumpingSideMode}
                quickBottleMl={familyDetails.quickBottleMl}
                quickLogActions={
                  familyDetails.quickLogActions ?? [...QUICK_LOG_ACTIONS]
                }
                defaultChildId={familyDetails.defaultChildId}
                familyTimezone={familyDetails.timezone}
                members={familyDetails.members}
                initialTab={view === "timeline" ? "timeline" : "record"}
                onOpenSettings={() => onOpenSettings?.()}
              />
            </Suspense>
          </div>
        )}

      {phase === "family" &&
        familyDetails &&
        (view === "health" || view === "ai-insights") && (
          <div className="portal-workspace">
            <Suspense
              fallback={<p className="portal-loading">{t("loading")}</p>}
            >
              <HealthRecords
                children={familyDetails.children}
                role={familyDetails.role}
                defaultChildId={familyDetails.defaultChildId}
                consentEnabled={familyDetails.aiConsent}
                onOpenSettings={() => onOpenSettings?.()}
                initialTab={view === "ai-insights" ? "insights" : "overview"}
                onChildUpdated={async () => {
                  await selectFamily(familyDetails.id);
                }}
              />
            </Suspense>
          </div>
        )}

      {phase === "family" &&
        familyDetails &&
        view !== "today" &&
        view !== "timeline" &&
        view !== "health" &&
        view !== "ai-insights" && (
          <div className="portal-workspace settings-shell">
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
                <nav
                  className="settings-jump-bar"
                  aria-label={t("familySettings")}
                >
                  <a href="#settings-children">👶 {t("children")}</a>
                  <a href="#settings-schedules">⏰ {t("schedulesTitle")}</a>
                  <a href="#settings-quick-log">⚡ {t("quickStartTitle")}</a>
                  <a href="#settings-members">👨‍👩‍👧 {t("familyMembers")}</a>
                  <a href="#settings-preferences">⚙️ {t("familySettings")}</a>
                </nav>
              )}
            </div>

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
              />
            </div>

            {view === "settings" && (
              <div className="settings-card" id="settings-schedules">
                <ScheduleSettings
                  familyId={familyDetails.id}
                  role={familyDetails.role}
                />
              </div>
            )}

            <div className="settings-card" id="settings-quick-log">
              <div className="settings-section-head">
                <span className="quick-activity-icon is-mpasi" aria-hidden="true">
                  ⚡
                </span>
                <div>
                  <h3>{t("quickLogSettingsTitle")}</h3>
                  <p className="portal-muted">{t("quickLogSettingsDesc")}</p>
                </div>
              </div>
              <form
                className="portal-form settings-flat-form"
                key={`bottle-${familyDetails.id}-${familyDetails.version}-${familyDetails.quickBottleMl.join(",")}-${(familyDetails.quickLogActions ?? QUICK_LOG_ACTIONS).join(",")}`}
                onSubmit={(event) =>
                  void submit(event, () =>
                    updateBottleShortcuts(new FormData(event.currentTarget)),
                  )
                }
              >
                <div className="quick-log-checkbox-grid">
                  {QUICK_LOG_ACTIONS.map((action) => {
                    const activeActions =
                      familyDetails.quickLogActions ?? [...QUICK_LOG_ACTIONS];
                    const labelMap: Record<QuickLogAction, string> = {
                      bottle_shortcuts: `🍼 ${t("quickLogAction_bottle_shortcuts")}`,
                      quick_wet: `💧 ${t("quickWet")}`,
                      quick_pup: `🧷 ${t("quickPup")}`,
                      sleep: `🌙 ${t("sleep")}`,
                      breastfeed: `🤱 ${t("recordBreastfeed")}`,
                      bottle: `🍼 ${t("recordBottle")}`,
                      diaper: `🧷 ${t("recordDiaper")}`,
                      pumping: `🫙 ${t("pumping")}`,
                      mpasi: `🥣 ${t("recordMpasi")}`,
                      medicine: `💊 ${t("recordMedicine")}`,
                    };
                    return (
                      <label className="quick-log-checkbox-chip" key={action}>
                        <input
                          type="checkbox"
                          name="quickLogActions"
                          value={action}
                          defaultChecked={activeActions.includes(action)}
                        />
                        <span>{labelMap[action]}</span>
                      </label>
                    );
                  })}
                </div>
                <label>
                  {t("quickBottleShortcuts")}
                  <input
                    name="quickBottleMl"
                    defaultValue={familyDetails.quickBottleMl.join(",")}
                    required
                  />
                </label>
                <button
                  className="portal-primary"
                  disabled={busy}
                  type="submit"
                >
                  {t("save")}
                </button>
              </form>
            </div>

            <div className="settings-card" id="settings-members">
              <div className="portal-section">
                <div className="settings-section-head">
                  <span
                    className="quick-activity-icon is-dbf"
                    aria-hidden="true"
                  >
                    👨‍👩‍👧
                  </span>
                  <h3>{t("familyMembers")}</h3>
                </div>
                <ul className="portal-member-list">
                  {familyDetails.members.map((member) => (
                    <li key={member.id}>
                      <span>{member.displayName}</span>
                      <span className="portal-role">
                        {t(member.role)}
                        {member.isMe ? ` · ${t("you")}` : ""}
                      </span>
                      {!member.isMe &&
                        member.role === "caregiver" &&
                        isParentRole(familyDetails.role) && (
                          <button
                            className="portal-inline-button"
                            disabled={busy}
                            onClick={() =>
                              void runAction(() => removeMember(member.id))
                            }
                            type="button"
                          >
                            {t("removeMember")}
                          </button>
                        )}
                    </li>
                  ))}
                </ul>
              </div>
              {isParentRole(familyDetails.role) && (
                <InvitesSection
                  invites={invites}
                  inviteCode={inviteCode}
                  inviteFormOpen={inviteFormOpen}
                  setInviteFormOpen={setInviteFormOpen}
                  busy={busy}
                  onSubmitForm={submit}
                  onCreateInvite={createInvite}
                  onRevokeInvite={revokeInvite}
                  onCopyInvite={copyInvite}
                />
              )}
              <div className="portal-section">
                <JoinFamilyPanel onJoined={joinFamily} />
              </div>
            </div>

            {view === "settings" && (
              <div className="settings-card">
                <section className="portal-section">
                  <h3>{t("myProfile")}</h3>
                  <form
                    className="portal-form portal-nested-form"
                    key={displayNameDraft}
                    onSubmit={(event) =>
                      void submit(event, () =>
                        saveDisplayName(new FormData(event.currentTarget)),
                      )
                    }
                  >
                    <label>
                      {t("displayName")}
                      <input
                        defaultValue={displayNameDraft}
                        maxLength={40}
                        name="displayName"
                        required
                      />
                    </label>
                    <div className="portal-actions">
                      <button
                        className="portal-primary"
                        disabled={busy}
                        type="submit"
                      >
                        {t("saveProfile")}
                      </button>
                      <button
                        className="portal-secondary"
                        disabled={busy}
                        onClick={() => void runAction(revokeAllSessions)}
                        type="button"
                      >
                        {t("logOutAllDevices")}
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}

            <div className="settings-card" id="settings-preferences">
              {isParentRole(familyDetails.role) && (
                <div className="portal-family-management">
                  <div className="settings-section-head">
                    <span
                      className="quick-activity-icon is-sleep"
                      aria-hidden="true"
                    >
                      🏡
                    </span>
                    <h3>{t("familySettings")}</h3>
                  </div>
                  <form
                    className="portal-form portal-nested-form"
                    key={`family-${familyDetails.id}-${familyDetails.version}`}
                    onSubmit={(event) =>
                      void submit(event, () =>
                        updateFamily(new FormData(event.currentTarget)),
                      )
                    }
                  >
                    <label>
                      {t("familyName")}
                      <input
                        name="familyName"
                        defaultValue={familyDetails.name}
                        required
                        maxLength={60}
                      />
                    </label>
                    <label>
                      {t("timezone")}
                      <select
                        name="timezone"
                        defaultValue={familyDetails.timezone}
                        required
                      >
                        {familyDetails.timezones.map((timezone) => (
                          <option key={timezone} value={timezone}>
                            {timezone.replaceAll("_", " ")}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t("pumpingMode")}
                      <select
                        name="pumpingSideMode"
                        defaultValue={familyDetails.pumpingSideMode}
                      >
                        <option value="combined">{t("combined")}</option>
                        <option value="separate">{t("separate")}</option>
                      </select>
                    </label>
                    <label>
                      {t("defaultChild")}
                      <select
                        name="defaultChildId"
                        defaultValue={familyDetails.defaultChildId ?? ""}
                      >
                        <option value="">{t("defaultChildFirst")}</option>
                        {familyDetails.children.map((child) => (
                          <option key={child.id} value={child.id}>
                            {child.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="portal-primary"
                      disabled={busy}
                      type="submit"
                    >
                      {t("saveFamily")}
                    </button>
                  </form>
                  <label className="portal-role-field">
                    {t("myRole")}
                    <select
                      value={familyDetails.role}
                      onChange={(event) =>
                        void runAction(() =>
                          changeMyRole(event.target.value as "mom" | "dad"),
                        )
                      }
                    >
                      <option value="mom">{t("mom")}</option>
                      <option value="dad">{t("dad")}</option>
                    </select>
                  </label>
                  <section
                    className="portal-section ai-consent-settings"
                    aria-labelledby="ai-consent-title"
                  >
                    <h4 id="ai-consent-title">{t("aiConsentHeading")}</h4>
                    <p>{t("aiConsentExplanation")}</p>
                    <form
                      key={`${familyDetails.id}:${familyDetails.aiConsent}`}
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        void runAction(() =>
                          updateAiConsent(form.get("enabled") === "on"),
                        );
                      }}
                    >
                      <label className="ai-consent-label">
                        <input
                          name="enabled"
                          type="checkbox"
                          defaultChecked={familyDetails.aiConsent}
                        />
                        {t("aiConsentToggle")}
                      </label>
                      <button
                        className="portal-secondary"
                        disabled={busy}
                        type="submit"
                      >
                        {t("saveAiConsent")}
                      </button>
                    </form>
                  </section>
                </div>
              )}
            </div>

            <div className="settings-card settings-account-card">
              <div className="portal-actions">
                {families.length > 1 && (
                  <button
                    className="portal-secondary"
                    onClick={() => setPhase("families")}
                    type="button"
                  >
                    {t("switchFamily")}
                  </button>
                )}
                <button
                  className="portal-secondary"
                  disabled={busy}
                  onClick={() => void signOut()}
                  type="button"
                >
                  {t("signOut")}
                </button>
                <button
                  className="portal-secondary"
                  disabled={busy}
                  onClick={() => void runAction(leaveFamily)}
                  type="button"
                >
                  {t("leaveFamily")}
                </button>
              </div>
            </div>

            {(isParentRole(familyDetails.role) || view === "settings") && (
              <div className="settings-card settings-danger-card">
                {isParentRole(familyDetails.role) && (
                  <section className="portal-section">
                    <h3>{t("deleteFamily")}</h3>
                    {!deleteFamilyOpen ? (
                      <button
                        className="portal-inline-button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmDeleteFamilyName("");
                          setDeleteFamilyOpen(true);
                        }}
                        type="button"
                      >
                        {t("deleteFamily")}
                      </button>
                    ) : (
                      <form
                        className="portal-form portal-nested-form"
                        onSubmit={(event) =>
                          void submit(event, () =>
                            deleteFamily(confirmDeleteFamilyName),
                          )
                        }
                      >
                        <label>
                          {t("confirmFamilyName")}
                          <input
                            autoComplete="off"
                            onChange={(event) =>
                              setConfirmDeleteFamilyName(event.target.value)
                            }
                            placeholder={familyDetails.name}
                            required
                            value={confirmDeleteFamilyName}
                          />
                        </label>
                        <div className="portal-actions">
                          <button
                            className="portal-danger-button"
                            disabled={busy || !confirmDeleteFamilyName.trim()}
                            type="submit"
                          >
                            {t("deleteFamily")}
                          </button>
                          <button
                            className="portal-inline-button"
                            onClick={() => setDeleteFamilyOpen(false)}
                            type="button"
                          >
                            {t("cancel")}
                          </button>
                        </div>
                      </form>
                    )}
                  </section>
                )}
                {view === "settings" && (
                  <section className="portal-section portal-danger-zone">
                    <h3>{t("deleteAccount")}</h3>
                    <p className="portal-muted">
                      {t("deleteAccountExplanation")}
                    </p>
                    <form
                      className="portal-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        void deleteAccount(String(form.get("password") ?? ""));
                      }}
                    >
                      <label>
                        {t("password")}
                        <input
                          autoComplete="current-password"
                          name="password"
                          required
                          type="password"
                        />
                      </label>
                      <label className="ai-consent-label">
                        <input
                          name="confirmDeleteAccount"
                          required
                          type="checkbox"
                        />
                        {t("confirmDeleteAccount")}
                      </label>
                      <button
                        className="portal-danger-button"
                        disabled={busy}
                        type="submit"
                      >
                        {t("deleteAccount")}
                      </button>
                    </form>
                  </section>
                )}
              </div>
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
          <div className="portal-section">
            <h3>{t("deletedFamilies")}</h3>
            <ul className="portal-child-list">
              {deletedFamilies.map((item) => (
                <li key={item.id}>
                  <span>{item.name}</span>
                  <button
                    className="portal-inline-button"
                    disabled={busy}
                    onClick={() => void runAction(() => restoreFamily(item))}
                    type="button"
                  >
                    {t("restoreFamily")}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
    </section>
  );
}
