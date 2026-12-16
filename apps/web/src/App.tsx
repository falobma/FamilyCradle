import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";
import { ActivityIcon as PulseActivityIcon } from "./components/ui/icons/activity";
import { ClockIcon } from "./components/ui/icons/clock";
import { HomeIcon } from "./components/ui/icons/home";
import { MoonIcon } from "./components/ui/icons/moon";
import { SettingsIcon } from "./components/ui/icons/settings";
import { SparklesIcon } from "./components/ui/icons/sparkles";
import { SunIcon } from "./components/ui/icons/sun";
import { FamilyPortal } from "./features/family/FamilyPortal";
import { PENDING_INVITE_STORAGE_KEY } from "./features/family/JoinFamilyPanel";
import { PrivacyPage, TermsPage } from "./features/legal/LegalPages";
import { clearOfflineCache, loadSessionSnapshot } from "./lib/offlineCache";
import {
  prefetchAiInsights,
  prefetchHealth,
  prefetchJournal,
} from "./lib/prefetch";

const languages = [
  { code: "id", label: "ID" },
  { code: "en", label: "EN" },
  { code: "mixed", label: "MIX" },
] as const;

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
  | "health"
  | "ai-insights"
  | "settings"
  | "reset-password" {
  if (pathname === "/reset-password") return "reset-password";
  if (pathname === "/timeline") return "timeline";
  if (pathname === "/health") return "health";
  if (pathname === "/insights") return "ai-insights";
  if (pathname === "/settings" || pathname === "/join") return "settings";
  if (pathname === "/today") return "today";
  return "account";
}

function App() {
  const { i18n, t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(
    () => readStorage("familycradle.installDismissed") === "1",
  );
  const [theme, setTheme] = useState<Theme>(() => {
    const savedTheme = readStorage("familycradle.theme");
    return themes.find(({ value }) => value === savedTheme)?.value ?? "auto";
  });
  const [nightStart, setNightStart] = useState("19:00");
  const [nightEnd, setNightEnd] = useState("06:00");
  const [dimScreen, setDimScreen] = useState(
    () => readStorage("familycradle.dimScreen") === "1",
  );
  const [signedIn, setSignedIn] = useState(false);
  const menuRef = useRef<HTMLDetailsElement>(null);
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

  useEffect(() => {
    function dismissMenu(event: PointerEvent) {
      const menu = menuRef.current;
      if (
        menu?.open &&
        event.target instanceof Node &&
        !menu.contains(event.target)
      )
        menu.open = false;
    }
    function dismissMenuOnEscape(event: KeyboardEvent) {
      const menu = menuRef.current;
      if (event.key === "Escape" && menu?.open) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", dismissMenu);
    document.addEventListener("keydown", dismissMenuOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissMenu);
      document.removeEventListener("keydown", dismissMenuOnEscape);
    };
  }, []);

  useEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const next =
        theme === "auto"
          ? isNightNow(nightStart, nightEnd)
            ? "dark"
            : "light"
          : theme === "system"
            ? systemTheme.matches
              ? "dark"
              : "light"
            : theme;
      document.documentElement.dataset.theme = next;
    };

    applyTheme();
    if (theme === "system") {
      systemTheme.addEventListener("change", applyTheme);
      return () => systemTheme.removeEventListener("change", applyTheme);
    }
    if (theme === "auto") {
      const interval = window.setInterval(applyTheme, 60_000);
      return () => window.clearInterval(interval);
    }
    return undefined;
  }, [theme, nightStart, nightEnd]);

  const syncProfileFromServer = useCallback(() => {
    void fetch("/api/me", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            profile?: {
              language?: "id" | "en" | "mixed";
              nightMode?: "auto" | "on" | "off";
              nightStart?: string;
              nightEnd?: string;
            } | null;
          } | null,
        ) => {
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
      .catch(() => undefined);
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
          return;
        }
        if (!response.ok) {
          // Server cold-starting or temporarily unavailable (5xx): keep cached session if available.
          if (!hadCachedSession) setSignedIn(false);
          return;
        }
        const session = (await response.json().catch(() => null)) as {
          user?: unknown;
        } | null;
        const isSignedIn = Boolean(session?.user);
        setSignedIn(isSignedIn);
        if (isSignedIn) {
          syncProfileFromServer();
          if (location.pathname === "/" || location.pathname === "/account") {
            void navigate("/today", { replace: true });
          }
        } else {
          await clearOfflineCache();
        }
      })
      .catch(() => {
        if (!active) return;
        if (!hadCachedSession) setSignedIn(false);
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
      if (isSignedIn) {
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
      } else if (
        location.pathname !== "/account" &&
        location.pathname !== "/join" &&
        location.pathname !== "/reset-password" &&
        location.pathname !== "/privacy" &&
        location.pathname !== "/terms"
      ) {
        void navigate("/", { replace: true });
      }
    },
    [location.pathname, navigate, syncProfileFromServer],
  );

  const portalView = routeToPortalView(location.pathname);

  const portalElement = (
    <FamilyPortal
      view={portalView}
      onOpenSettings={() => void navigate("/settings")}
      onOpenToday={() => void navigate("/today")}
      resetToken={resetToken}
      onReturnToSignIn={() => {
        void navigate("/account", { replace: true });
      }}
      onSessionChange={handleSessionChange}
    />
  );

  return (
    <div
      className={`page-shell${signedIn ? " has-bottom-nav" : ""}${signedIn && (location.pathname === "/today" || location.pathname === "/timeline") ? " is-journal-page" : ""}`}
    >
      {dimScreen && <div className="dim-screen-overlay" aria-hidden="true" />}
      <header className="topbar">
        <div className="topbar-inner">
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
                    location.pathname === "/health" ? "page" : undefined
                  }
                >
                  {t("healthNav")}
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
              </>
            )}
            <details className="topbar-menu" ref={menuRef}>
              <summary aria-label={t("configuration")}>
                <SettingsIcon size={21} aria-hidden="true" />
              </summary>
              <div className="topbar-menu-panel">
                <div className="topbar-menu-section">
                  <span className="topbar-menu-section-label">
                    {t("languageName")}
                  </span>
                  <div
                    className="language-picker"
                    role="group"
                    aria-label={t("language")}
                  >
                    {languages.map(({ code, label }) => (
                      <button
                        aria-pressed={i18n.resolvedLanguage === code}
                        className="language-option"
                        key={code}
                        onClick={() => changeLanguage(code)}
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              <div className="topbar-menu-section">
                <span className="topbar-menu-section-label">{t("theme")}</span>
                <div
                  className="theme-picker"
                  role="group"
                  aria-label={t("theme")}
                >
                  {themes.map(({ value, labelKey }) => (
                    <button
                      aria-pressed={theme === value}
                      className="theme-option"
                      key={value}
                      onClick={() => changeTheme(value)}
                      type="button"
                    >
                      {t(labelKey)}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                className="topbar-dim-button"
                aria-pressed={dimScreen}
                onClick={() =>
                  setDimScreen((value) => {
                    const next = !value;
                    writeStorage("familycradle.dimScreen", next ? "1" : "0");
                    return next;
                  })
                }
              >
                <span>{t("dimScreen")}</span>
                {dimScreen ? (
                  <MoonIcon size={18} aria-hidden="true" />
                ) : (
                  <SunIcon size={18} aria-hidden="true" />
                )}
              </button>
              {signedIn && (
                <div className="topbar-menu-links">
                  <button
                    className="topbar-settings-button"
                    onClick={() => {
                      if (menuRef.current) menuRef.current.open = false;
                      void navigate("/settings?tab=account");
                    }}
                    type="button"
                  >
                    {t("account")}
                  </button>
                  <button
                    className="topbar-settings-button"
                    onClick={() => {
                      if (menuRef.current) menuRef.current.open = false;
                      void navigate("/settings");
                    }}
                    type="button"
                  >
                    {t("familySettings")}
                  </button>
                </div>
              )}
            </div>
          </details>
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
          <Route path="/health" element={portalElement} />
          <Route path="/insights" element={portalElement} />
          <Route path="/settings" element={portalElement} />
          <Route path="/join" element={portalElement} />
          <Route path="/reset-password" element={portalElement} />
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
              window.dispatchEvent(
                new Event("familycradle:open-quick-picker"),
              );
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
            aria-current={location.pathname === "/health" ? "page" : undefined}
          >
            <PulseActivityIcon size={22} aria-hidden="true" />
            <span>{t("healthNav")}</span>
          </Link>
          <Link
            to="/insights"
            className="bottom-nav-item"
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
            <SparklesIcon size={22} aria-hidden="true" />
            <span>{t("insights")}</span>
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
              window.setTimeout(() => window.location.reload(), 500);
            }}
          >
            {t("reload")}
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
