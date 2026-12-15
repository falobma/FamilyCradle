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
import { FamilyPortal } from "./features/family/FamilyPortal";
import { PrivacyPage, TermsPage } from "./features/legal/LegalPages";
import { clearOfflineCache, loadSessionSnapshot } from "./lib/offlineCache";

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
  if (pathname === "/settings") return "settings";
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
        if (location.pathname === "/" || location.pathname === "/account") {
          void navigate("/today", { replace: true });
        }
      } else if (
        location.pathname !== "/account" &&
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

  const landingContent = (
    <>
      <section className="hero" id="home">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="eyebrow-line" />
            {t("eyebrow")}
          </p>
          <h1>{t("headline")}</h1>
          <p className="hero-description">{t("intro")}</p>
          <a className="text-link" href="#how-it-helps">
            {t("learnMore")}
            <span aria-hidden="true">↗</span>
          </a>
          <p className="coming-note">{t("coming")}</p>
        </div>

        <div
          className="illustration"
          aria-label={t("illustrationAlt")}
          role="img"
        >
          <div className="illustration-sun" />
          <div className="illustration-orbit orbit-one" />
          <div className="illustration-orbit orbit-two" />
          <div className="cradle">
            <div className="cradle-canopy" />
            <div className="cradle-mattress">
              <span className="cradle-pillow" />
              <span className="cradle-blanket" />
            </div>
            <div className="cradle-rail">
              <span />
              <span />
              <span />
            </div>
            <div className="cradle-leg cradle-leg-left" />
            <div className="cradle-leg cradle-leg-right" />
          </div>
          <span className="sparkle sparkle-one">✦</span>
          <span className="sparkle sparkle-two">✦</span>
          <span className="illustration-caption">
            {t("illustrationCaption")}
          </span>
        </div>
      </section>

      <section className="help-section" id="how-it-helps">
        <div className="section-heading">
          <p className="eyebrow">{t("sectionEyebrow")}</p>
          <h2>{t("sectionTitle")}</h2>
          <p>{t("sectionIntro")}</p>
        </div>

        <div className="feature-grid">
          <article className="feature-card">
            <span className="feature-card-friend" aria-hidden="true">
              🐻
            </span>
            <span className="feature-icon feature-icon-milk" aria-hidden="true">
              <svg viewBox="0 0 32 32" fill="none">
                <path d="M12 5h8v4l3 4v13H9V13l3-4V5Z" />
                <path d="M12 9h8M9 15h14M16 19v5m-2.5-2.5h5" />
              </svg>
            </span>
            <h3>{t("featureMilkTitle")}</h3>
            <p>{t("featureMilkBody")}</p>
          </article>
          <article className="feature-card">
            <span className="feature-card-friend" aria-hidden="true">
              🐰
            </span>
            <span
              className="feature-icon feature-icon-sleep"
              aria-hidden="true"
            >
              <svg viewBox="0 0 32 32" fill="none">
                <path d="M24.5 19.5A10 10 0 0 1 12.5 7.5 10 10 0 1 0 24.5 19.5Z" />
                <path d="m22 6 .8 2.2L25 9l-2.2.8L22 12l-.8-2.2L19 9l2.2-.8L22 6Z" />
              </svg>
            </span>
            <h3>{t("featureSleepTitle")}</h3>
            <p>{t("featureSleepBody")}</p>
          </article>
          <article className="feature-card">
            <span className="feature-card-friend" aria-hidden="true">
              🐣
            </span>
            <span
              className="feature-icon feature-icon-family"
              aria-hidden="true"
            >
              <svg viewBox="0 0 32 32" fill="none">
                <circle cx="12" cy="11" r="3.5" />
                <circle cx="22" cy="13" r="2.8" />
                <path d="M5.5 25v-2.2a6.5 6.5 0 0 1 13 0V25h-13Zm14.2 0v-2a5 5 0 0 1 8.3-3.8" />
              </svg>
            </span>
            <h3>{t("featureFamilyTitle")}</h3>
            <p>{t("featureFamilyBody")}</p>
          </article>
        </div>
      </section>
    </>
  );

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
    <div className={`page-shell${signedIn ? " has-bottom-nav" : ""}`}>
      {dimScreen && <div className="dim-screen-overlay" aria-hidden="true" />}
      <header className="topbar">
        <Link
          className="brand"
          to={signedIn ? "/today" : "/"}
          aria-label="FamilyCradle home"
        >
          <span className="brand-mark" aria-hidden="true">
            <img src="/icons/familycradle.svg" alt="" />
          </span>
          <span className="brand-name">FamilyCradle</span>
        </Link>

        <nav className="topbar-actions" aria-label={t("journalSections")}>
          {signedIn && (
            <>
              <Link
                className="today-nav-button desktop-nav-item"
                to="/today"
                aria-current={
                  location.pathname === "/today" ? "page" : undefined
                }
              >
                {t("today")}
              </Link>
              <Link
                className="today-nav-button desktop-nav-item"
                to="/timeline"
                aria-current={
                  location.pathname === "/timeline" ? "page" : undefined
                }
              >
                {t("timelineNav")}
              </Link>
              <Link
                className="today-nav-button desktop-nav-item"
                to="/health"
                aria-current={
                  location.pathname === "/health" ||
                  location.pathname === "/insights"
                    ? "page"
                    : undefined
                }
              >
                {t("healthNav")}
              </Link>
              <Link
                className="today-nav-button desktop-nav-item"
                to="/settings"
                aria-current={
                  location.pathname === "/settings" ? "page" : undefined
                }
              >
                {t("account")}
              </Link>
            </>
          )}
          <button
            type="button"
            className="dim-toggle-button"
            aria-pressed={dimScreen}
            aria-label={t("dimScreen")}
            title={t("dimScreen")}
            onClick={() =>
              setDimScreen((value) => {
                const next = !value;
                writeStorage("familycradle.dimScreen", next ? "1" : "0");
                return next;
              })
            }
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r="4.5"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <path
                d="M12 3v2M12 19v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M3 12h2M19 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                opacity={dimScreen ? "0.4" : "1"}
              />
              {dimScreen && (
                <path
                  d="M12 7.5a4.5 4.5 0 0 0 0 9V7.5Z"
                  fill="currentColor"
                />
              )}
            </svg>
          </button>
          <details className="topbar-menu" ref={menuRef}>
            <summary aria-label={t("configuration")}>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <path
                  d="m19.4 13.5 1-1.5-1-1.5-1.6-.4a6.8 6.8 0 0 0-.6-1.4l.8-1.5-1.4-1.4-1.5.8a6.8 6.8 0 0 0-1.4-.6L13.5 4h-3l-.4 1.6a6.8 6.8 0 0 0-1.4.6l-1.5-.8-1.4 1.4.8 1.5a6.8 6.8 0 0 0-.6 1.4l-1.6.4-1 1.5 1 1.5 1.6.4c.1.5.3 1 .6 1.4l-.8 1.5 1.4 1.4 1.5-.8c.4.3.9.5 1.4.6l.4 1.6h3l.4-1.6c.5-.1 1-.3 1.4-.6l1.5.8 1.4-1.4-.8-1.5c.3-.4.5-.9.6-1.4l1.6-.4Z"
                  stroke="currentColor"
                  strokeLinejoin="round"
                  strokeWidth="1.8"
                />
              </svg>
            </summary>
            <div className="topbar-menu-panel">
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
              {signedIn && (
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
              )}
            </div>
          </details>
          {!signedIn && (
            <button
              className="portal-open-button"
              onClick={() => void navigate("/account")}
              type="button"
            >
              {t("openJournal")}
            </button>
          )}
        </nav>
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
          <Route path="/" element={landingContent} />
          <Route path="/account" element={portalElement} />
          <Route path="/today" element={portalElement} />
          <Route path="/timeline" element={portalElement} />
          <Route path="/health" element={portalElement} />
          <Route path="/insights" element={portalElement} />
          <Route path="/settings" element={portalElement} />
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
              <img src="/icons/familycradle.svg" alt="" />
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
        <nav className="bottom-nav" aria-label={t("journalSections")}>
          <Link
            to="/today"
            className="bottom-nav-item"
            aria-current={location.pathname === "/today" ? "page" : undefined}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1v-9.5Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
            <span>{t("today")}</span>
          </Link>
          <Link
            to="/timeline"
            className="bottom-nav-item"
            aria-current={
              location.pathname === "/timeline" ? "page" : undefined
            }
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M5 7h14M5 12h14M5 17h9"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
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
            aria-current={
              location.pathname === "/health" ||
              location.pathname === "/insights"
                ? "page"
                : undefined
            }
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 16l4.5-4.5 3.5 3.5L19.5 7.5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{t("healthNav")}</span>
          </Link>
          <Link
            to="/settings"
            className="bottom-nav-item"
            aria-current={
              location.pathname === "/settings" ? "page" : undefined
            }
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle
                cx="12"
                cy="8"
                r="3.5"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <path
                d="M5 20a7 7 0 0 1 14 0"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            <span>{t("account")}</span>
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
