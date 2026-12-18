import { useEffect, useState } from "react";
import { Link } from "react-router";
import "./SystemAnnouncementBanner.css";

export type AnnouncementBannerData = {
  enabled: boolean;
  tone: "info" | "warning" | "maintenance" | "release";
  title: string;
  message: string;
  linkLabel: string | null;
  linkUrl: string | null;
  dismissible: boolean;
  updatedAt: string;
};

const DISMISSED_STORAGE_KEY = "familycradle.dismissedBannerAt";

function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISSED_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeDismissed(value: string) {
  try {
    localStorage.setItem(DISMISSED_STORAGE_KEY, value);
  } catch {
    // Ignore storage restrictions
  }
}

export function SystemAnnouncementBanner() {
  const [banner, setBanner] = useState<AnnouncementBannerData | null>(null);
  const [dismissedAt, setDismissedAt] = useState<string | null>(() =>
    readDismissed(),
  );

  useEffect(() => {
    let active = true;
    const loadBanner = () => {
      void fetch("/api/announcement", { credentials: "same-origin" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { banner?: AnnouncementBannerData | null } | null) => {
          if (!active) return;
          setBanner(data?.banner ?? null);
        })
        .catch(() => undefined);
    };

    loadBanner();
    window.addEventListener("familycradle:banner-updated", loadBanner);
    return () => {
      active = false;
      window.removeEventListener("familycradle:banner-updated", loadBanner);
    };
  }, []);

  if (!banner || !banner.enabled) return null;
  if (banner.dismissible && dismissedAt === banner.updatedAt) return null;

  const isInternalLink = Boolean(
    banner.linkUrl && banner.linkUrl.startsWith("/"),
  );
  const isExternalLink = Boolean(
    banner.linkUrl &&
      (banner.linkUrl.startsWith("https://") ||
        banner.linkUrl.startsWith("http://")),
  );

  return (
    <div
      className={`sys-banner is-${banner.tone}`}
      role={banner.tone === "maintenance" || banner.tone === "warning" ? "alert" : "status"}
    >
      <div className="sys-banner-inner">
        <div className="sys-banner-copy">
          {banner.title && <strong className="sys-banner-title">{banner.title}</strong>}
          {banner.message && <span className="sys-banner-msg">{banner.message}</span>}
          {isInternalLink && banner.linkUrl && (
            <Link className="sys-banner-link" to={banner.linkUrl}>
              {banner.linkLabel || "Learn more"}
            </Link>
          )}
          {isExternalLink && banner.linkUrl && (
            <a
              className="sys-banner-link"
              href={banner.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {banner.linkLabel || "Learn more"}
            </a>
          )}
        </div>
        {banner.dismissible && (
          <button
            type="button"
            className="sys-banner-close"
            aria-label="Dismiss announcement"
            onClick={() => {
              writeDismissed(banner.updatedAt);
              setDismissedAt(banner.updatedAt);
            }}
          >
            ✕
          </button>
        )}
      </div>
    </div>
  );
}
