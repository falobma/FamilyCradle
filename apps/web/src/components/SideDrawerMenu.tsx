import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import type { TopbarChild } from "./TopbarChildPill";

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

type DrawerItem = {
  id: string;
  to: string;
  label: string;
  icon: string;
  badge?: string;
};

export function SideDrawerMenu({
  open,
  onClose,
  signedIn,
  activeChild,
  theme,
  onChangeTheme,
  dimScreen,
  onToggleDimScreen,
  onChangeLanguage,
  onSignOut,
}: {
  open: boolean;
  onClose: () => void;
  signedIn: boolean;
  activeChild: TopbarChild | null;
  theme: Theme;
  onChangeTheme: (value: Theme) => void;
  dimScreen: boolean;
  onToggleDimScreen: () => void;
  onChangeLanguage: (code: "id" | "en" | "mixed") => void;
  onSignOut: () => void;
}) {
  const { i18n, t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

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

  if (!open) return null;

  const go = (to: string) => {
    onClose();
    void navigate(to);
  };

  const healthItems: DrawerItem[] = [
    {
      id: "vaccines",
      to: "/health/vaccines",
      label: t("drawerVaccines", "Imunisasi"),
      icon: "💉",
    },
    {
      id: "illness",
      to: "/timeline?filter=health",
      label: t("drawerIllnessMedicine", "Sakit & obat"),
      icon: "🩺",
    },
    {
      id: "growth",
      to: "/health/growth",
      label: t("drawerGrowth", "Perkembangan & tumbuh"),
      icon: "📈",
    },
    {
      id: "milestones",
      to: "/health/milestones",
      label: t("drawerMilestones", "Tahap usia"),
      icon: "🌱",
    },
    {
      id: "foods",
      to: "/health/foods",
      label: t("drawerFoods", "MPASI & alergen"),
      icon: "🥣",
    },
    {
      id: "report",
      to: "/health/report",
      label: t("drawerDoctorSummary", "Kunjungan dokter & ringkasan"),
      icon: "📋",
    },
    {
      id: "insights",
      to: "/insights",
      label: t("drawerAiInsights", "Insight AI (Susu, Tidur, Pola)"),
      icon: "✨",
    },
  ];

  const dailyItems: DrawerItem[] = [
    {
      id: "curhat",
      to: "/curhat",
      label: t("drawerCurhat", "Curhat AI & tutup hari"),
      icon: "🌙",
    },
    {
      id: "schedules",
      to: "/daily/schedules",
      label: t("drawerCaregiverTasks", "Tugas & jadwal pengasuh"),
      icon: "☑️",
    },
    {
      id: "asip",
      to: "/daily/asip-stash",
      label: t("drawerAsipStash", "Stok ASIP & pompa"),
      icon: "🍼",
    },
    {
      id: "handover",
      to: "/daily/handover",
      label: t("drawerHandover", "Ritme harian & serah terima"),
      icon: "🔄",
    },
  ];

  const familyItems: DrawerItem[] = [
    {
      id: "children",
      to: "/settings?tab=children",
      label: t("drawerChildProfile", "Profil anak"),
      icon: "👶",
    },
    {
      id: "members",
      to: "/settings?tab=members",
      label: t("drawerFamilyCaregivers", "Keluarga & pengasuh"),
      icon: "👨‍👩‍👧",
    },
    {
      id: "routines",
      to: "/settings?tab=routines",
      label: t("drawerRemindersRoutines", "Pengingat & rutinitas"),
      icon: "🔔",
    },
    {
      id: "account",
      to: "/settings?tab=account",
      label: t("drawerAccount", "Akun"),
      icon: "⚙️",
    },
  ];

  const currentFull = `${location.pathname}${location.search}`;

  const renderGroup = (title: string, items: DrawerItem[]) => (
    <div className="side-drawer-group">
      <p className="side-drawer-group-title">{title}</p>
      <ul className="side-drawer-list">
        {items.map((item) => {
          const isActive =
            currentFull === item.to ||
            (item.to !== "/timeline?filter=health" &&
              location.pathname === item.to);
          return (
            <li key={item.id}>
              <button
                type="button"
                className={`side-drawer-item ${isActive ? "is-active" : ""}`}
                onClick={() => go(item.to)}
              >
                <span className="side-drawer-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="side-drawer-label">{item.label}</span>
                {item.badge && (
                  <span className="side-drawer-badge">{item.badge}</span>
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
      >
        <div className="side-drawer-header">
          <div>
            <h2 className="side-drawer-title">
              {t("drawerMenuTitle", "Menu")}
            </h2>
            {activeChild && (
              <p className="side-drawer-subtitle">
                {t("drawerChildNotes", {
                  defaultValue: "Catatan {{name}}",
                  name: activeChild.name,
                })}
              </p>
            )}
          </div>
          <button
            type="button"
            className="side-drawer-close"
            aria-label={t("close", "Tutup")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="side-drawer-body">
          {signedIn && (
            <>
              {renderGroup(t("drawerSectionHealth", "Kesehatan"), healthItems)}
              {renderGroup(
                t("drawerSectionDaily", "Catatan harian"),
                dailyItems,
              )}
              {renderGroup(
                t("drawerSectionFamily", "Keluarga & pengaturan"),
                familyItems,
              )}
            </>
          )}

          <div className="side-drawer-group side-drawer-prefs">
            <p className="side-drawer-group-title">
              {t("drawerSectionPreferences", "Tampilan & bahasa")}
            </p>
            <div className="side-drawer-pref-block">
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
                    onClick={() => onChangeLanguage(code)}
                    type="button"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="side-drawer-pref-block">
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
                    onClick={() => onChangeTheme(value)}
                    type="button"
                  >
                    {t(labelKey)}
                  </button>
                ))}
              </div>
            </div>
            <button
              aria-pressed={dimScreen}
              className="side-drawer-dim-toggle"
              onClick={onToggleDimScreen}
              type="button"
            >
              <span>{t("dimScreen")}</span>
              <span>{dimScreen ? "ON" : "OFF"}</span>
            </button>
          </div>
        </div>

        {signedIn && (
          <div className="side-drawer-footer">
            <button
              type="button"
              className="side-drawer-signout"
              onClick={() => {
                onClose();
                onSignOut();
              }}
            >
              {t("signOut", "Keluar")}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
