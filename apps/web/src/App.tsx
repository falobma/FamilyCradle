import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";
import { SideDrawerMenu } from "./components/SideDrawerMenu";
import { SystemAnnouncementBanner } from "./components/SystemAnnouncementBanner";
import { TopbarChildPill } from "./components/TopbarChildPill";
import type { TopbarChild } from "./components/TopbarChildPill";
import { ActivityIcon as PulseActivityIcon } from "./components/ui/icons/activity";
import { ClockIcon } from "./components/ui/icons/clock";
import { HomeIcon } from "./components/ui/icons/home";
import { SparklesIcon } from "./components/ui/icons/sparkles";
import { FamilyPortal } from "./features/family/FamilyPortal";
import type { FamilyContextSummary } from "./features/family/FamilyPortal";
import { PENDING_INVITE_STORAGE_KEY } from "./features/family/JoinFamilyPanel";
import { OnboardingProvider } from "./features/onboarding/OnboardingContext";
import { PrivacyPage, TermsPage } from "./features/legal/LegalPages";
import { clearOfflineCache, loadSessionSnapshot } from "./lib/offlineCache";

const SuperAdminPage = lazy(() =>
  import("./features/admin/SuperAdminPage").then((module) => ({
    default: module.SuperAdminPage,
  })),
);
import {
  prefetchAiInsights,
  prefetchHealth,
  prefetchJournal,
} from "./lib/prefetch";

const themes = [
  { value: "auto", labelKey: "themeAuto" },
  { value: "light", labelKey: "themeLight" },
  { value: "dark", labelKey: "themeDark" },
  { value: "system", labelKey: "themeSystem" },
] as const;
type Theme = (typeof themes)[number]["value"];

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function isNightNow(start: string, end: string): boolean {
  const now = new Date();
  const current = now.getHours() * 60 + now.getMinutes();
  const s = parseMinutes(start);
  const e = parseMinutes(end);
  if (s === e) return false;
  return s < e ? current >= s && current < e : current >= s || current < e;
}

function routeToPortalView(
  pathname: string,
):
  | "account"
  | "today"
  | "timeline"
  | "daily"
  | "health"
  | "ai-insights"
  | "curhat"
  | "settings"
  | "reset-password" {
  if (pathname === "/reset-password") return "reset-password";
  if (pathname === "/timeline") return "timeline";
  if (pathname.startsWith("/daily/")) return "daily";
  if (pathname === "/health" || pathname.startsWith("/health/"))
    return "health";
  if (pathname === "/insights") return "ai-insights";
  if (pathname === "/curhat") return "curhat";
  if (pathname === "/settings" || pathname === "/join") return "settings";
  if (pathname === "/today") return "today";
  return "account";
}

function routeToHealthSection(
  pathname: string,
):
  | "overview"
  | "illness"
  | "vaccines"
  | "growth"
  | "milestones"
  | "foods"
  | "report"
  | undefined {
  if (pathname === "/health/illness") return "illness";
  if (pathname === "/health/vaccines") return "vaccines";
  if (pathname === "/health/growth") return "growth";
  if (pathname === "/health/milestones") return "milestones";
  if (pathname === "/health/foods") return "foods";
  if (pathname === "/health/report") return "report";
  if (pathname === "/health") return "overview";
  return undefined;
}

function routeToDailySection(
  pathname: string,
): "schedules" | "asip-stash" | "handover" | undefined {
  if (pathname === "/daily/schedules") return "schedules";
  if (pathname === "/daily/asip-stash") return "asip-stash";
  if (pathname === "/daily/handover") return "handover";
  return undefined;
}

function isAuthRoute(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/account" ||
    pathname === "/join" ||
    pathname === "/reset-password"
  );
}

function AppContent() {
  const { i18n, t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [updateAvailable, setUpdateAvailable] = useState(() =>
    Boolean(window.__familyCradleUpdateAvailable),
  );
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(
    () => readStorage("familycradle.installDismissed") === "1",
  );
  const [theme, setTheme] = useState<Theme>(() => {
    const savedTheme = readStorage("familycradle.theme");
    return themes.find(({ value }) => value === savedTheme)?.value ?? "auto";
  });
  const [signedOutThemeOverride, setSignedOutThemeOverride] = useState<
    "light" | "dark" | null
  >(null);
  const [nightStart, setNightStart] = useState("19:00");
  const [nightEnd, setNightEnd] = useState("06:00");
  const [dimScreen, setDimScreen] = useState(
    () => readStorage("familycradle.dimScreen") === "1",
  );
  const [signedIn, setSignedIn] = useState(false);
  const [authResolved, setAuthResolved] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [superAdminChecked, setSuperAdminChecked] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [familyContext, setFamilyContext] =
    useState<FamilyContextSummary | null>(null);
  const [activeChildId, setActiveChildId] = useState<string | null>(() =>
    readStorage("familycradle.activeChildId"),
  );
  const [resetToken] = useState(() =>
    new URLSearchParams(window.location.search).get("token"),
  );

  useEffect(() => {
    document.documentElement.lang =
      i18n.language === "mixed" ? "en" : i18n.language;
  }, [i18n.language]);

  useEffect(() => {
    if (location.pathname !== "/join") return;
    const code = new URLSearchParams(location.search)
      .get("code")
      ?.trim()
      .toUpperCase();
    if (code) {
      try {
        sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, code);
      } catch {
        // Ignore storage restrictions.
      }
    }
    if (signedIn) {
      void navigate("/settings?tab=members", { replace: true });
    }
  }, [location.pathname, location.search, navigate, signedIn]);

  useEffect(() => {
    const showUpdate = () => setUpdateAvailable(true);
    window.addEventListener("pwa-update-available", showUpdate);
    return () => window.removeEventListener("pwa-update-available", showUpdate);
  }, []);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () =>
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const routeKey = `${location.pathname}${location.search}`;
  const [prevRouteKey, setPrevRouteKey] = useState(routeKey);
  if (routeKey !== prevRouteKey) {
    setPrevRouteKey(routeKey);
    if (drawerOpen) setDrawerOpen(false);
  }

  const isSignedOutLoginView =
    !signedIn && (isAuthRoute(location.pathname) || authResolved);
  const effectiveTheme: Theme = isSignedOutLoginView
    ? (signedOutThemeOverride ?? "light")
    : theme;

  useEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const next =
        effectiveTheme === "auto"
          ? isNightNow(nightStart, nightEnd)
            ? "dark"
            : "light"
          : effectiveTheme === "system"
            ? systemTheme.matches
              ? "dark"
              : "light"
            : effectiveTheme;
      document.documentElement.dataset.theme = next;
      const metaColorScheme = document.querySelector<HTMLMetaElement>(
        'meta[name="color-scheme"]',
      );
      if (metaColorScheme) {
        metaColorScheme.content = next;
      }
      const metaTheme = document.querySelector<HTMLMetaElement>(
        'meta[name="theme-color"]',
      );
      if (metaTheme) {
        metaTheme.content = next === "dark" ? "#1E1814" : "#FBF7F2";
      }
    };

    applyTheme();
    if (effectiveTheme === "system") {
      systemTheme.addEventListener("change", applyTheme);
      return () => systemTheme.removeEventListener("change", applyTheme);
    }
    if (effectiveTheme === "auto") {
      const interval = window.setInterval(applyTheme, 60_000);
      return () => window.clearInterval(interval);
    }
    return undefined;
  }, [effectiveTheme, nightStart, nightEnd]);

  const syncProfileFromServer = useCallback(() => {
    void fetch("/api/me", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            isSuperAdmin?: boolean;
            profile?: {
              language?: "id" | "en" | "mixed";
              nightMode?: "auto" | "on" | "off";
              nightStart?: string;
              nightEnd?: string;
            } | null;
          } | null,
        ) => {
          setIsSuperAdmin(Boolean(data?.isSuperAdmin));
          setSuperAdminChecked(true);
          const profile = data?.profile;
          if (!profile) return;
          if (profile.language) {
            writeStorage("familycradle.language", profile.language);
            void i18n.changeLanguage(profile.language);
          }
          if (profile.nightMode) {
            const mapped: Theme =
              profile.nightMode === "on"
                ? "dark"
                : profile.nightMode === "off"
                  ? "light"
                  : "auto";
            writeStorage("familycradle.theme", mapped);
            setTheme(mapped);
          }
          if (profile.nightStart) setNightStart(profile.nightStart);
          if (profile.nightEnd) setNightEnd(profile.nightEnd);
        },
      )
      .catch(() => {
        setSuperAdminChecked(true);
      });
  }, [i18n]);

  useEffect(() => {
    let active = true;
    let hadCachedSession = false;

    void loadSessionSnapshot().then((cached) => {
      if (!active || !cached?.user) return;
      hadCachedSession = true;
      setSignedIn(true);
      if (location.pathname === "/" || location.pathname === "/account") {
        void navigate("/today", { replace: true });
      }
    });

    void fetch("/api/auth/get-session", { credentials: "same-origin" })
      .then(async (response) => {
        if (!active) return;
        if (response.status === 401) {
          await clearOfflineCache();
          setSignedIn(false);
          setIsSuperAdmin(false);
          setSuperAdminChecked(true);
          setAuthResolved(true);
          return;
        }
        if (!response.ok) {
          // Server cold-starting or temporarily unavailable (5xx): keep cached session if available.
          if (!hadCachedSession) setSignedIn(false);
          setAuthResolved(true);
          return;
        }
        const session = (await response.json().catch(() => null)) as {
          user?: unknown;
        } | null;
        const isSignedIn = Boolean(session?.user);
        setSignedIn(isSignedIn);
        setAuthResolved(true);
        if (isSignedIn) {
          syncProfileFromServer();
          if (location.pathname === "/" || location.pathname === "/account") {
            void navigate("/today", { replace: true });
          }
        } else {
          setIsSuperAdmin(false);
          setSuperAdminChecked(true);
          await clearOfflineCache();
        }
      })
      .catch(() => {
        if (!active) return;
        if (!hadCachedSession) setSignedIn(false);
        setAuthResolved(true);
      });
    return () => {
      active = false;
    };
    // Check session once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function changeLanguage(code: "id" | "en" | "mixed") {
    writeStorage("familycradle.language", code);
    void i18n.changeLanguage(code);
    if (signedIn) {
      void fetch("/api/me", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: code }),
      }).catch(() => undefined);
    }
  }

  function changeTheme(nextTheme: Theme) {
    if (isSignedOutLoginView) {
      if (nextTheme === "light" || nextTheme === "dark") {
        setSignedOutThemeOverride(nextTheme);
      }
      return;
    }
    writeStorage("familycradle.theme", nextTheme);
    setTheme(nextTheme);
    if (
      signedIn &&
      (nextTheme === "auto" || nextTheme === "light" || nextTheme === "dark")
    ) {
      const nightMode =
        nextTheme === "dark" ? "on" : nextTheme === "light" ? "off" : "auto";
      void fetch("/api/me", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nightMode }),
      }).catch(() => undefined);
    }
  }

  const handleSessionChange = useCallback(
    (isSignedIn: boolean) => {
      setSignedIn(isSignedIn);
      setSignedOutThemeOverride(null);
      if (isSignedIn) {
        setSuperAdminChecked(false);
        syncProfileFromServer();
        let hasPendingInvite: boolean;
        try {
          hasPendingInvite = Boolean(
            sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY),
          );
        } catch {
          hasPendingInvite = false;
        }
        if (hasPendingInvite) {
          void navigate("/settings?tab=members", { replace: true });
        } else if (
          location.pathname === "/" ||
          location.pathname === "/account" ||
          location.pathname === "/join"
        ) {
          void navigate("/today", { replace: true });
        }
      } else {
        setIsSuperAdmin(false);
        setSuperAdminChecked(true);
        if (
          location.pathname !== "/account" &&
          location.pathname !== "/join" &&
          location.pathname !== "/reset-password" &&
          location.pathname !== "/privacy" &&
          location.pathname !== "/terms"
        ) {
          void navigate("/", { replace: true });
        }
      }
    },
    [location.pathname, navigate, syncProfileFromServer],
  );

  const handleSelectActiveChild = useCallback((childId: string) => {
    setActiveChildId(childId);
    writeStorage("familycradle.activeChildId", childId);
  }, []);

  const handleFamilyContextChange = useCallback(
    (ctx: FamilyContextSummary | null) => {
      setFamilyContext(ctx);
      if (ctx && ctx.children.length > 0) {
        setActiveChildId((prev) => {
          if (prev && ctx.children.some((c) => c.id === prev)) return prev;
          const fallback =
            (ctx.defaultChildId &&
              ctx.children.some((c) => c.id === ctx.defaultChildId) &&
              ctx.defaultChildId) ||
            ctx.children[0]?.id ||
            null;
          if (fallback) writeStorage("familycradle.activeChildId", fallback);
          return fallback;
        });
      }
    },
    [],
  );

  const handleDrawerSignOut = useCallback(() => {
    if (location.pathname === "/admin") {
      void fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      })
        .catch(() => undefined)
        .finally(() => {
          void clearOfflineCache();
          handleSessionChange(false);
        });
      return;
    }
    window.dispatchEvent(new Event("familycradle:sign-out"));
  }, [handleSessionChange, location.pathname]);

  useEffect(() => {
    const onSetTheme = (event: Event) => {
      const next = (event as CustomEvent<{ theme?: Theme }>).detail?.theme;
      if (next && themes.some(({ value }) => value === next)) {
        if (isSignedOutLoginView) {
          if (next === "light" || next === "dark") {
            setSignedOutThemeOverride(next);
          }
          return;
        }
        writeStorage("familycradle.theme", next);
        setTheme(next);
        if (signedIn && (next === "auto" || next === "light" || next === "dark")) {
          const nightMode =
            next === "dark" ? "on" : next === "light" ? "off" : "auto";
          void fetch("/api/me", {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ nightMode }),
          }).catch(() => undefined);
        }
      }
    };
    const onToggleDim = () => {
      setDimScreen((current) => {
        const next = !current;
        writeStorage("familycradle.dimScreen", next ? "1" : "0");
        return next;
      });
    };
    window.addEventListener("familycradle:set-theme", onSetTheme);
    window.addEventListener("familycradle:toggle-dim", onToggleDim);
    return () => {
      window.removeEventListener("familycradle:set-theme", onSetTheme);
      window.removeEventListener("familycradle:toggle-dim", onToggleDim);
    };
  }, [isSignedOutLoginView, signedIn]);

  const portalView = routeToPortalView(location.pathname);
  const healthSection = routeToHealthSection(location.pathname);
  const dailySection = routeToDailySection(location.pathname);

  const activeChild: TopbarChild | null =
    familyContext?.children.find((c) => c.id === activeChildId) ??
    familyContext?.children[0] ??
    null;

  const portalElement = (
    <FamilyPortal
      view={portalView}
      healthSection={healthSection}
      dailySection={dailySection}
      activeChildId={activeChildId}
      onSelectActiveChild={handleSelectActiveChild}
      onFamilyContextChange={handleFamilyContextChange}
      onOpenSettings={(tab) =>
        void navigate(tab ? `/settings?tab=${tab}` : "/settings")
      }
      onOpenToday={() => void navigate("/today")}
      onChangeLanguage={changeLanguage}
      resetToken={resetToken}
      onReturnToSignIn={() => {
        void navigate("/account", { replace: true });
      }}
      onSessionChange={handleSessionChange}
    />
  );

  return (
    <div
      className={`page-shell${signedIn ? " has-bottom-nav" : ""}${signedIn && (location.pathname === "/today" || location.pathname === "/timeline" || location.pathname.startsWith("/daily/")) ? " is-journal-page" : ""}`}
    >
      {dimScreen && <div className="dim-screen-overlay" aria-hidden="true" />}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <button
              type="button"
              className="topbar-hamburger-button"
              aria-label={t("drawerMenuTitle", "Menu")}
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
            >
              <span className="hamburger-lines" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </button>
            <Link
              className="brand"
              to={signedIn ? "/today" : "/"}
              aria-label="FamilyCradle home"
            >
              <span className="brand-mark" aria-hidden="true">
                <img src="/icons/familycradle.png" alt="" />
              </span>
              <span className="brand-name">FamilyCradle</span>
            </Link>
          </div>

          <nav className="topbar-actions" aria-label={t("journalSections")}>
            {signedIn && (
              <>
                <Link
                  className="today-nav-button desktop-nav-item"
                  to="/today"
                  onPointerEnter={prefetchJournal}
                  onTouchStart={prefetchJournal}
                  onFocus={prefetchJournal}
                  aria-current={
                    location.pathname === "/today" ? "page" : undefined
                  }
                >
                  {t("today")}
                </Link>
                <Link
                  className="today-nav-button desktop-nav-item"
                  to="/timeline"
                  onPointerEnter={prefetchJournal}
                  onTouchStart={prefetchJournal}
                  onFocus={prefetchJournal}
                  aria-current={
                    location.pathname === "/timeline" ? "page" : undefined
                  }
                >
                  {t("timelineNav")}
                </Link>
                <Link
                  className="today-nav-button desktop-nav-item"
                  to="/health"
                  onPointerEnter={prefetchHealth}
                  onTouchStart={prefetchHealth}
                  onFocus={prefetchHealth}
                  aria-current={
                    location.pathname === "/health" ||
                    location.pathname.startsWith("/health/")
                      ? "page"
                      : undefined
                  }
                >
                  {t("healthNav")}
                </Link>
                <Link
                  className="today-nav-button desktop-nav-item"
                  to="/curhat"
                  aria-current={
                    location.pathname === "/curhat" ? "page" : undefined
                  }
                >
                  {t("curhatNav", "Curhat")}
                </Link>
                <Link
                  className="today-nav-button desktop-nav-item"
                  to="/insights"
                  onPointerEnter={() => {
                    prefetchHealth();
                    prefetchAiInsights();
                  }}
                  onTouchStart={() => {
                    prefetchHealth();
                    prefetchAiInsights();
                  }}
                  onFocus={() => {
                    prefetchHealth();
                    prefetchAiInsights();
                  }}
                  aria-current={
                    location.pathname === "/insights" ? "page" : undefined
                  }
                >
                  {t("insights")}
                </Link>
                {isSuperAdmin && (
                  <Link
                    className="today-nav-button desktop-nav-item"
                    to="/admin"
                    aria-current={
                      location.pathname === "/admin" ? "page" : undefined
                    }
                  >
                    {t("superAdminNav", "Admin")}
                  </Link>
                )}
              </>
            )}
            {signedIn && familyContext && familyContext.children.length > 0 && (
              <TopbarChildPill
                childrenList={familyContext.children}
                activeChildId={activeChild?.id ?? null}
                timezone={familyContext.timezone}
                onSelectChild={handleSelectActiveChild}
                onOpenChildSettings={() =>
                  void navigate("/settings?tab=children")
                }
              />
            )}
            {!signedIn &&
              (location.pathname === "/privacy" ||
                location.pathname === "/terms") && (
                <button
                  className="portal-open-button"
                  onClick={() => void navigate("/account")}
                  type="button"
                >
                  {t("openJournal")}
                </button>
              )}
          </nav>
        </div>
      </header>

      <SystemAnnouncementBanner />

      <SideDrawerMenu
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        signedIn={signedIn}
        activeChild={activeChild}
        familyId={familyContext?.familyId ?? null}
        familyTimezone={familyContext?.timezone}
        role={familyContext?.role ?? null}
        enabledModules={familyContext?.enabledModules}
        theme={effectiveTheme}
        onChangeTheme={changeTheme}
        dimScreen={dimScreen}
        onToggleDimScreen={() =>
          setDimScreen((value) => {
            const next = !value;
            writeStorage("familycradle.dimScreen", next ? "1" : "0");
            return next;
          })
        }
        onChangeLanguage={changeLanguage}
        onSignOut={handleDrawerSignOut}
        isSuperAdmin={isSuperAdmin}
      />

      <main className="main-content">
        {installPrompt && !installDismissed && (
          <div
            className="install-banner"
            role="region"
            aria-label={t("installAppAction")}
          >
            <span>{t("installAppPrompt")}</span>
            <div className="install-banner-actions">
              <button
                type="button"
                className="portal-primary"
                onClick={() => {
                  void installPrompt.prompt().then(() => {
                    setInstallPrompt(null);
                  });
                }}
              >
                {t("installAppAction")}
              </button>
              <button
                type="button"
                className="portal-secondary"
                onClick={() => {
                  writeStorage("familycradle.installDismissed", "1");
                  setInstallDismissed(true);
                }}
              >
                {t("dismiss")}
              </button>
            </div>
          </div>
        )}

        <Routes>
          <Route path="/" element={portalElement} />
          <Route path="/account" element={portalElement} />
          <Route path="/today" element={portalElement} />
          <Route path="/timeline" element={portalElement} />
          <Route path="/daily/:section" element={portalElement} />
          <Route path="/health" element={portalElement} />
          <Route path="/health/:section" element={portalElement} />
          <Route path="/insights" element={portalElement} />
          <Route path="/curhat" element={portalElement} />
          <Route path="/settings" element={portalElement} />
          <Route path="/join" element={portalElement} />
          <Route path="/reset-password" element={portalElement} />
          <Route
            path="/admin"
            element={
              authResolved && !signedIn ? (
                <Navigate to="/account" replace />
              ) : (
                <Suspense
                  fallback={
                    <div className="portal-card">
                      <p className="portal-muted">Loading Super Admin…</p>
                    </div>
                  }
                >
                  <SuperAdminPage
                    isSuperAdmin={isSuperAdmin}
                    authChecked={authResolved && superAdminChecked}
                  />
                </Suspense>
              )
            }
          />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route
            path="*"
            element={<Navigate to={signedIn ? "/today" : "/"} replace />}
          />
        </Routes>
      </main>

      {!signedIn && (
        <footer className="footer">
          <Link className="brand brand-small" to="/">
            <span className="brand-mark" aria-hidden="true">
              <img src="/icons/familycradle.png" alt="" />
            </span>
            <span className="brand-name">FamilyCradle</span>
          </Link>
          <div className="footer-links">
            <Link to="/privacy">{t("privacyPolicy")}</Link>
            <Link to="/terms">{t("termsOfService")}</Link>
          </div>
          <p>{t("footer")}</p>
        </footer>
      )}

      {signedIn && (
        <button
          type="button"
          className="desktop-log-fab"
          aria-label={t("pickActivityTitle")}
          onClick={() => {
            if (location.pathname !== "/today") {
              void navigate("/today?quick=open");
            } else {
              window.dispatchEvent(new Event("familycradle:open-quick-picker"));
            }
          }}
        >
          <span className="desktop-log-fab-plus" aria-hidden="true">
            +
          </span>
          <span>{t("pickActivityTitle")}</span>
        </button>
      )}

      {signedIn && (
        <nav
          className="bottom-nav"
          aria-label={`${t("journalSections")} (bottom)`}
        >
          <Link
            to="/today"
            className="bottom-nav-item"
            onPointerEnter={prefetchJournal}
            onTouchStart={prefetchJournal}
            onFocus={prefetchJournal}
            aria-current={location.pathname === "/today" ? "page" : undefined}
          >
            <HomeIcon size={22} aria-hidden="true" />
            <span>{t("today")}</span>
          </Link>
          <Link
            to="/timeline"
            className="bottom-nav-item"
            onPointerEnter={prefetchJournal}
            onTouchStart={prefetchJournal}
            onFocus={prefetchJournal}
            aria-current={
              location.pathname === "/timeline" ? "page" : undefined
            }
          >
            <ClockIcon size={22} aria-hidden="true" />
            <span>{t("timelineNav")}</span>
          </Link>
          <button
            type="button"
            className="bottom-nav-fab"
            aria-label={t("quickLogNav")}
            onClick={() => {
              if (location.pathname !== "/today") {
                void navigate("/today?quick=open");
              } else {
                window.dispatchEvent(
                  new Event("familycradle:open-quick-picker"),
                );
              }
            }}
          >
            +
          </button>
          <Link
            to="/health"
            className="bottom-nav-item"
            onPointerEnter={prefetchHealth}
            onTouchStart={prefetchHealth}
            onFocus={prefetchHealth}
            aria-current={
              location.pathname === "/health" ||
              location.pathname.startsWith("/health/")
                ? "page"
                : undefined
            }
          >
            <PulseActivityIcon size={22} aria-hidden="true" />
            <span>{t("healthNav")}</span>
          </Link>
          <Link
            to="/curhat"
            className="bottom-nav-item"
            aria-current={location.pathname === "/curhat" ? "page" : undefined}
          >
            <SparklesIcon size={22} aria-hidden="true" />
            <span>{t("curhatNav", "Curhat")}</span>
          </Link>
        </nav>
      )}

      {updateAvailable && (
        <div className="update-toast" role="status">
          <span>{t("updateAvailable")}</span>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(new Event("pwa-apply-update"));
              window.setTimeout(() => window.location.reload(), 1500);
            }}
          >
            {t("reload")}
          </button>
        </div>
      )}
    </div>
  );
}

function App() {
  return (
    <OnboardingProvider>
      <AppContent />
    </OnboardingProvider>
  );
}

export default App;
