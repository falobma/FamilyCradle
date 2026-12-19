import { useEffect, useRef, useState } from "react";
import type { ReactNode, TouchEvent } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { isModuleEnabled } from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { formatChildLiveAge } from "../lib/childAge";
import { loadFamilySnapshot, saveFamilySnapshot } from "../lib/offlineCache";
import { useOnboarding } from "../features/onboarding/OnboardingContext";
import { ChildAvatar } from "./ChildAvatar";
import {
  computeDrawerBadges,
  EMPTY_DRAWER_BADGES,
} from "./drawerBadges";
import type { DrawerBadgeCounts } from "./drawerBadges";
import type { TopbarChild } from "./TopbarChildPill";

const languages = [
  { code: "id", label: "ID" },
  { code: "en", label: "EN" },
  { code: "mixed", label: "MIX" },
] as const;

type Theme = "auto" | "light" | "dark" | "system";
type DrawerRole = "mom" | "dad" | "caregiver";
type IconTone = "rose" | "sage" | "amber" | "sky" | "lav";

type DrawerItem = {
  id: string;
  to: string;
  matchPaths?: string[];
  label: string;
  icon: ReactNode;
  tone: IconTone;
  badge?: string | undefined;
  badgeVariant?: "urgent" | "info";
};

function DrawerSvg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const ICONS = {
  thermometer: (
    <DrawerSvg>
      <path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z" />
    </DrawerSvg>
  ),
  healthHub: (
    <DrawerSvg>
      <path d="M3 3v18h18" />
      <path d="m19 9-5 5-4-4-3 3" />
    </DrawerSvg>
  ),
  foods: (
    <DrawerSvg>
      <path d="M4 11h16a7 7 0 0 1-14 0Z" />
      <path d="M7 20h10" />
      <path d="M12 18v2" />
      <path d="M12 4v3" />
      <path d="M8.5 5.5 9.5 7" />
      <path d="M15.5 5.5 14.5 7" />
    </DrawerSvg>
  ),
  report: (
    <DrawerSvg>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
      <path d="M10 9H8" />
    </DrawerSvg>
  ),
  sparkles: (
    <DrawerSvg>
      <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
    </DrawerSvg>
  ),
  moon: (
    <DrawerSvg>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </DrawerSvg>
  ),
  sun: (
    <DrawerSvg>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </DrawerSvg>
  ),
  dim: (
    <DrawerSvg>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 17.5a5.5 5.5 0 0 0 0-11v11Z" fill="currentColor" stroke="none" />
    </DrawerSvg>
  ),
  tasks: (
    <DrawerSvg>
      <rect x="3" y="5" width="6" height="6" rx="1" />
      <path d="m3 17 2 2 4-4" />
      <path d="M13 6h8" />
      <path d="M13 12h8" />
      <path d="M13 18h8" />
    </DrawerSvg>
  ),
  milk: (
    <DrawerSvg>
      <path d="M10 2h4" />
      <path d="M12 2v3" />
      <path d="M8 7h8l1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L8 7Z" />
    </DrawerSvg>
  ),
  handover: (
    <DrawerSvg>
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
    </DrawerSvg>
  ),
  settings: (
    <DrawerSvg>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.66 0-1.25.4-1.51 1Z" />
    </DrawerSvg>
  ),
  signOut: (
    <DrawerSvg>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </DrawerSvg>
  ),
  close: (
    <DrawerSvg>
      <path d="M18 6 6 18M6 6l12 12" />
    </DrawerSvg>
  ),
  shield: (
    <DrawerSvg>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </DrawerSvg>
  ),
  heart: (
    <DrawerSvg>
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </DrawerSvg>
  ),
  installApp: (
    <DrawerSvg>
      <rect x="6" y="2" width="12" height="20" rx="2.5" />
      <path d="M12 8v6" />
      <path d="m9.5 11.5 2.5 2.5 2.5-2.5" />
    </DrawerSvg>
  ),
};

export function SideDrawerMenu({
  open,
  onClose,
  signedIn,
  activeChild,
  familyId = null,
  familyTimezone,
  role = null,
  enabledModules,
  theme,
  onChangeTheme,
  dimScreen,
  onToggleDimScreen,
  onChangeLanguage,
  onSignOut,
  isSuperAdmin = false,
  supportEnabled = true,
  onInstallApp,
}: {
  open: boolean;
  onClose: () => void;
  signedIn: boolean;
  activeChild: TopbarChild | null;
  familyId?: string | null;
  familyTimezone?: string | undefined;
  role?: DrawerRole | null;
  enabledModules?: TrackableModule[] | undefined;
  theme: Theme;
  onChangeTheme: (value: Theme) => void;
  dimScreen: boolean;
  onToggleDimScreen: () => void;
  onChangeLanguage: (code: "id" | "en" | "mixed") => void;
  onSignOut: () => void;
  isSuperAdmin?: boolean;
  supportEnabled?: boolean;
  onInstallApp?: (() => void) | undefined;
}) {
  const { i18n, t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    state: onboardingState,
    hydrated: onboardingHydrated,
    reopenChecklist,
    replaySpotlight,
  } = useOnboarding();
  const [badges, setBadges] = useState<DrawerBadgeCounts>(EMPTY_DRAWER_BADGES);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !signedIn || !familyId) return;
    let active = true;
    const childId = activeChild?.id ?? null;

    void loadFamilySnapshot(familyId)
      .then(async (snapshot) => {
        if (!active) return;
        const computed = computeDrawerBadges({
          snapshot,
          familyId,
          activeChildId: childId,
          familyTimezone,
          enabledModules,
        });
        setBadges(computed);

        // If medicine plans haven't been cached yet (e.g. user opened drawer
        // before visiting Today), fetch them once quietly to hydrate the badge.
        if (
          snapshot &&
          snapshot.medicinePlans === undefined &&
          isModuleEnabled(enabledModules, "illness") &&
          typeof fetch === "function"
        ) {
          try {
            const response = await fetch(
              `/api/families/${familyId}/medicine-plans`,
              { credentials: "same-origin" },
            );
            if (!active || !response.ok) return;
            const data = (await response.json().catch(() => null)) as {
              items?: unknown[];
            } | null;
            if (!active || !Array.isArray(data?.items)) return;
            const updated = await saveFamilySnapshot(familyId, {
              medicinePlans: data.items,
            });
            if (!active) return;
            setBadges(
              computeDrawerBadges({
                snapshot: updated,
                familyId,
                activeChildId: childId,
                familyTimezone,
                enabledModules,
              }),
            );
          } catch {
            // Keep cached badge values if offline.
          }
        }
      })
      .catch(() => {
        if (active) setBadges(EMPTY_DRAWER_BADGES);
      });

    return () => {
      active = false;
    };
  }, [open, signedIn, familyId, activeChild?.id, familyTimezone, enabledModules]);

  if (!open) return null;

  const go = (to: string) => {
    onClose();
    void navigate(to);
  };

  const isCaregiver = role === "caregiver";
  const isDarkActive =
    theme === "dark" ||
    (theme !== "light" &&
      typeof document !== "undefined" &&
      document.documentElement.dataset.theme === "dark");

  const handleToggleDark = () => {
    onChangeTheme(isDarkActive ? "light" : "dark");
  };

  const handleTouchStart = (event: TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = Math.abs(touch.clientY - start.y);
    if (dx < -56 && dy < 48) {
      onClose();
    }
  };

  const liveAge = activeChild
    ? formatChildLiveAge(
        activeChild.dateOfBirth,
        i18n.resolvedLanguage ?? "id",
        familyTimezone,
        new Date(),
        true,
      )
    : "";
  const roleLabel = role ? t(role) : "";
  const headerSubtitle = [liveAge, roleLabel].filter(Boolean).join(" · ");

  const illnessBadge =
    badges.illnessDueCount > 0
      ? t("drawerBadgeDue", {
          defaultValue: "{{count}} due",
          count: badges.illnessDueCount,
        })
      : undefined;

  const taskBadge =
    badges.overdueTasksCount > 0
      ? t("drawerBadgeOverdue", {
          defaultValue: "{{count}} overdue",
          count: badges.overdueTasksCount,
        })
      : badges.openTasksCount > 0
        ? t("drawerBadgeOpen", {
            defaultValue: "{{count}} open",
            count: badges.openTasksCount,
          })
        : undefined;

  const stashBadge = badges.stashMl > 0 ? `${badges.stashMl} ml` : undefined;

  const healthItems: DrawerItem[] = [
    ...(isModuleEnabled(enabledModules, "illness")
      ? [
          {
            id: "illness",
            to: "/health/illness",
            label: t("drawerIllnessMedicine", "Illness & medicine"),
            icon: ICONS.thermometer,
            tone: "rose" as const,
            badge: illnessBadge,
            badgeVariant: "urgent" as const,
          },
        ]
      : []),
    {
      id: "health-hub",
      to: "/health",
      matchPaths: [
        "/health",
        "/health/growth",
        "/health/vaccines",
        "/health/milestones",
      ],
      label: t("drawerHealthHub", "Health hub"),
      icon: ICONS.healthHub,
      tone: "sage",
      badge: t("drawerHealthHubHint", "Growth · Vaccines"),
      badgeVariant: "info",
    },
    ...(isModuleEnabled(enabledModules, "mpasi")
      ? [
          {
            id: "foods",
            to: "/health/foods",
            label: t("drawerFoods", "MPASI & allergens"),
            icon: ICONS.foods,
            tone: "amber" as const,
          },
        ]
      : []),
    {
      id: "report",
      to: "/health/report",
      label: t("drawerDoctorSummary", "Doctor report (PDF)"),
      icon: ICONS.report,
      tone: "sky",
    },
    {
      id: "insights",
      to: "/insights",
      label: t("drawerAiInsights", "AI insights"),
      icon: ICONS.sparkles,
      tone: "lav",
    },
  ];

  const dailyItems: DrawerItem[] = [
    {
      id: "curhat",
      to: "/curhat",
      label: t("drawerCurhat", "Nightly Curhat AI"),
      icon: ICONS.moon,
      tone: "lav",
    },
    {
      id: "schedules",
      to: "/daily/schedules",
      label: t("drawerCaregiverTasks", "Caregiver tasks"),
      icon: ICONS.tasks,
      tone: "sage",
      badge: taskBadge,
      badgeVariant: badges.overdueTasksCount > 0 ? "urgent" : "info",
    },
    ...(isModuleEnabled(enabledModules, "pumping")
      ? [
          {
            id: "asip",
            to: "/daily/asip-stash",
            label: t("drawerAsipStash", "Milk stash"),
            icon: ICONS.milk,
            tone: "amber" as const,
            badge: stashBadge,
            badgeVariant: "info" as const,
          },
        ]
      : []),
    {
      id: "handover",
      to: "/daily/handover",
      label: t("drawerHandover", "Daily handover"),
      icon: ICONS.handover,
      tone: "sky",
    },
  ];

  const currentFull = `${location.pathname}${location.search}`;

  const renderGroup = (title: string, items: DrawerItem[]) => (
    <div className="side-drawer-group">
      <p className="side-drawer-group-title">{title}</p>
      <ul className="side-drawer-list">
        {items.map((item) => {
          const isActive = item.matchPaths
            ? item.matchPaths.includes(location.pathname)
            : currentFull === item.to || location.pathname === item.to;
          return (
            <li key={item.id}>
              <button
                type="button"
                className={`side-drawer-item ${isActive ? "is-active" : ""}`}
                onClick={() => go(item.to)}
              >
                <span
                  className={`side-drawer-icon is-${item.tone}`}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
                <span className="side-drawer-label">{item.label}</span>
                {item.badge && (
                  <span
                    className={`side-drawer-badge ${
                      item.badgeVariant === "urgent" ? "is-urgent" : "is-info"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  return (
    <div
      className="side-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className="side-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t("drawerMenuTitle", "Menu")}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Personal Baby Header + 2 AM Night Controls */}
        <div className="side-drawer-header">
          {signedIn && activeChild ? (
            isCaregiver ? (
              <div className="side-drawer-baby-chip is-static">
                <ChildAvatar
                  child={activeChild}
                  size={38}
                  className="side-drawer-avatar"
                />
                <div className="side-drawer-baby-meta">
                  <strong className="side-drawer-baby-name">
                    {activeChild.name}
                  </strong>
                  {headerSubtitle && (
                    <span className="side-drawer-baby-sub">
                      {headerSubtitle}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="side-drawer-baby-chip"
                onClick={() => go("/settings?tab=children")}
                title={t("drawerChildProfile", "Child profile")}
              >
                <ChildAvatar
                  child={activeChild}
                  size={38}
                  className="side-drawer-avatar"
                />
                <div className="side-drawer-baby-meta">
                  <strong className="side-drawer-baby-name">
                    {activeChild.name}
                  </strong>
                  {headerSubtitle && (
                    <span className="side-drawer-baby-sub">
                      {headerSubtitle}
                    </span>
                  )}
                </div>
              </button>
            )
          ) : (
            <div className="side-drawer-fallback-head">
              <h2 className="side-drawer-title">
                {t("drawerMenuTitle", "Menu")}
              </h2>
              {roleLabel && (
                <p className="side-drawer-subtitle">{roleLabel}</p>
              )}
            </div>
          )}

          <div className="side-drawer-header-actions">
            <button
              type="button"
              className={`side-drawer-tool-btn ${isDarkActive ? "is-active" : ""}`}
              aria-pressed={isDarkActive}
              aria-label={t("drawerToggleDark", "Toggle dark theme")}
              title={t("drawerToggleDark", "Toggle dark theme")}
              onClick={handleToggleDark}
            >
              {isDarkActive ? ICONS.sun : ICONS.moon}
            </button>
            <button
              type="button"
              className={`side-drawer-tool-btn ${dimScreen ? "is-active" : ""}`}
              aria-pressed={dimScreen}
              aria-label={t("dimScreen")}
              title={t("dimScreen")}
              onClick={onToggleDimScreen}
            >
              {ICONS.dim}
            </button>
            <button
              type="button"
              className="side-drawer-close"
              aria-label={t("close", "Close")}
              onClick={onClose}
            >
              {ICONS.close}
            </button>
          </div>
        </div>

        {/* Pure Clean List Body */}
        <div className="side-drawer-body">
          {signedIn && (
            <>
              {renderGroup(t("drawerSectionHealth", "Health"), healthItems)}
              {renderGroup(t("drawerSectionDaily", "Daily care"), dailyItems)}
              {isSuperAdmin &&
                renderGroup(t("drawerSectionAdmin", "Administration"), [
                  {
                    id: "super-admin",
                    to: "/admin",
                    label: t("drawerSuperAdmin", "Super Admin Dashboard"),
                    icon: ICONS.shield,
                    tone: "rose",
                  },
                ])}
              {onboardingHydrated && (
                <section
                  className="side-drawer-group"
                  aria-label={t("onbDrawerSection")}
                >
                  <p className="side-drawer-group-label">
                    {t("onbDrawerSection")}
                  </p>
                  <ul className="side-drawer-list">
                    {!onboardingState.checklistCompletedAt && (
                      <li>
                        <button
                          type="button"
                          className="side-drawer-item"
                          onClick={() => {
                            reopenChecklist();
                            go("/today");
                          }}
                        >
                          <span className="side-drawer-item-icon is-amber">
                            {ICONS.sparkles}
                          </span>
                          <span className="side-drawer-item-label">
                            {t("onbClEyebrow")}
                          </span>
                          {onboardingState.checklistSnoozedUntil && (
                            <span className="side-drawer-badge is-info">
                              {t("onbDrawerSnoozedBadge")}
                            </span>
                          )}
                        </button>
                      </li>
                    )}
                    <li>
                      <button
                        type="button"
                        className="side-drawer-item"
                        onClick={() => {
                          replaySpotlight();
                          go("/today");
                        }}
                      >
                        <span className="side-drawer-item-icon is-sky">
                          {ICONS.handover}
                        </span>
                        <span className="side-drawer-item-label">
                          {t("onbReplayTour")}
                        </span>
                      </button>
                    </li>
                  </ul>
                </section>
              )}
              {onInstallApp && (
                <section className="side-drawer-group">
                  <p className="side-drawer-group-label">
                    {i18n.resolvedLanguage === "id" ? "Aplikasi" : "App"}
                  </p>
                  <ul className="side-drawer-list">
                    <li>
                      <button
                        type="button"
                        className="side-drawer-item"
                        onClick={() => {
                          onClose();
                          onInstallApp();
                        }}
                      >
                        <span className="side-drawer-item-icon is-sage">
                          {ICONS.installApp}
                        </span>
                        <span className="side-drawer-item-label">
                          {t("installAppAction", "Install app")}
                        </span>
                      </button>
                    </li>
                  </ul>
                </section>
              )}
              {!isCaregiver &&
                supportEnabled &&
                renderGroup(
                  t("drawerSectionSupport", "Community"),
                  [
                    {
                      id: "support",
                      to: "/support",
                      label: t(
                        "drawerSupportFamilyCradle",
                        "Support FamilyCradle",
                      ),
                      icon: ICONS.heart,
                      tone: "sage",
                    },
                  ],
                )}
              {isCaregiver && (
                <p className="side-drawer-caregiver-note">
                  {t(
                    "drawerCaregiverNotice",
                    "Caregiver mode: Family settings are hidden.",
                  )}
                </p>
              )}
            </>
          )}
        </div>

        {/* Sleek Pinned Thumb-Zone Footer */}
        <div className="side-drawer-footer">
          <div
            className="side-drawer-lang-segment"
            role="group"
            aria-label={t("language")}
          >
            {languages.map(({ code, label }) => {
              const active = i18n.resolvedLanguage === code;
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={active}
                  className={`side-drawer-lang-btn ${active ? "is-active" : ""}`}
                  onClick={() => onChangeLanguage(code)}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {signedIn && (
            <div className="side-drawer-footer-actions">
              {!isCaregiver && (
                <button
                  type="button"
                  className={`side-drawer-settings-btn ${
                    location.pathname === "/settings" ? "is-active" : ""
                  }`}
                  onClick={() => go("/settings?tab=children")}
                >
                  {ICONS.settings}
                  <span>
                    {t("drawerSettingsFamily", "Settings & family")}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="side-drawer-signout"
                onClick={() => {
                  onClose();
                  onSignOut();
                }}
              >
                {ICONS.signOut}
                <span>{t("signOut", "Sign out")}</span>
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
