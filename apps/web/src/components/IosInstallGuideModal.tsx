import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { IosBrowserKind } from "../lib/pwaInstall";
import "./IosInstallGuideModal.css";

function IosShareIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m7 8 5-5 5 5" />
      <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </svg>
  );
}

function IosAddSquareIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M12 8v8" />
      <path d="M8 12h8" />
    </svg>
  );
}

function IosCheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function SafariCompassIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </svg>
  );
}

export function IosInstallGuideModal({
  open,
  browser,
  onClose,
  onDismissBannerForever,
}: {
  open: boolean;
  browser: IosBrowserKind;
  onClose: () => void;
  onDismissBannerForever?: (() => void) | undefined;
}) {
  const { i18n } = useTranslation();
  const isId = i18n.resolvedLanguage === "id";
  const [copied, setCopied] = useState(false);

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

  const isInApp = browser === "in-app";
  const isChrome = browser === "chrome";

  const handleCopyUrl = () => {
    const url =
      typeof window !== "undefined" ? window.location.origin : "";
    if (!url || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    });
  };

  return (
    <div
      className="ios-install-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="ios-install-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ios-install-title"
      >
        <div className="ios-install-head">
          <div>
            <span className="ios-install-eyebrow">
              {isId ? "iPhone & iPad" : "iPhone & iPad"}
            </span>
            <h2 id="ios-install-title">
              {isInApp
                ? isId
                  ? "Buka di Safari untuk memasang"
                  : "Open in Safari to install"
                : isId
                  ? "Pasang FamilyCradle di Layar Utama"
                  : "Add FamilyCradle to Home Screen"}
            </h2>
          </div>
          <button
            type="button"
            className="ios-install-close"
            aria-label={isId ? "Tutup panduan" : "Close guide"}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <p className="ios-install-sub">
          {isInApp
            ? isId
              ? "Browser bawaan aplikasi (Instagram, WhatsApp, TikTok) tidak mendukung pemasangan ke Layar Utama. Buka tautan ini di Safari terlebih dahulu."
              : "In-app browsers (Instagram, WhatsApp, TikTok) don’t support Add to Home Screen. Open this link in Safari first."
            : isId
              ? "Buka penuh tanpa bilah browser — seperti aplikasi biasa, lebih cepat untuk catatan tengah malam."
              : "Opens full-screen like a native app for faster 3 AM logging and instant access from your Home Screen."}
        </p>

        {isInApp ? (
          <ol className="ios-install-steps">
            <li>
              <span className="ios-install-step-icon is-sky">
                <SafariCompassIcon />
              </span>
              <div>
                <strong>
                  {isId
                    ? "Ketuk tombol ⋯ atau ikon Safari"
                    : "Tap ⋯ or the Safari compass icon"}
                </strong>
                <span>
                  {isId
                    ? "Pilih “Buka di Safari” (Open in Safari), atau salin tautan di bawah lalu tempel di Safari."
                    : "Choose “Open in Safari”, or copy the link below and paste it into Safari."}
                </span>
              </div>
            </li>
            <li>
              <span className="ios-install-step-icon is-sage">
                <IosAddSquareIcon />
              </span>
              <div>
                <strong>
                  {isId
                    ? "Di Safari: Bagikan → Tambah ke Layar Utama"
                    : "In Safari: Share → Add to Home Screen"}
                </strong>
                <span>
                  {isId
                    ? "Ketuk ikon Bagikan di bagian bawah Safari, lalu pilih “Tambah ke Layar Utama”."
                    : "Tap the Share icon at the bottom of Safari, then tap “Add to Home Screen”."}
                </span>
              </div>
            </li>
          </ol>
        ) : (
          <ol className="ios-install-steps">
            <li>
              <span className="ios-install-step-icon is-sky">
                <IosShareIcon />
              </span>
              <div>
                <strong>
                  {isChrome
                    ? isId
                      ? "1. Ketuk ikon Bagikan di kanan atas"
                      : "1. Tap the Share icon at the top right"
                    : isId
                      ? "1. Ketuk ikon Bagikan di bawah Safari"
                      : "1. Tap the Share icon at the bottom of Safari"}
                </strong>
                <span>
                  {isChrome
                    ? isId
                      ? "Cari ikon kotak dengan panah ke atas di bilah alamat (atau buka di Safari)."
                      : "Look for the square with an upward arrow in the address bar (Safari works too)."
                    : isId
                      ? "Ikon kotak dengan panah ke atas di tengah bilah bawah."
                      : "The square with an upward arrow in the bottom toolbar."}
                </span>
              </div>
            </li>
            <li>
              <span className="ios-install-step-icon is-amber">
                <IosAddSquareIcon />
              </span>
              <div>
                <strong>
                  {isId
                    ? "2. Pilih “Tambah ke Layar Utama”"
                    : "2. Tap “Add to Home Screen”"}
                </strong>
                <span>
                  {isId
                    ? "Geser sedikit ke bawah di menu Bagikan lalu ketuk ikon tanda plus."
                    : "Scroll down in the Share sheet and tap the plus square icon."}
                </span>
              </div>
            </li>
            <li>
              <span className="ios-install-step-icon is-sage">
                <IosCheckIcon />
              </span>
              <div>
                <strong>
                  {isId ? "3. Ketuk “Tambah” di kanan atas" : "3. Tap “Add” at the top right"}
                </strong>
                <span>
                  {isId
                    ? "Ikon FamilyCradle akan muncul di Layar Utama iPhone Anda."
                    : "The FamilyCradle icon will appear right on your iPhone Home Screen."}
                </span>
              </div>
            </li>
          </ol>
        )}

        <div className="ios-install-footer">
          {isInApp && (
            <button
              type="button"
              className="portal-secondary"
              onClick={handleCopyUrl}
            >
              {copied
                ? isId
                  ? "✓ Tautan disalin"
                  : "✓ Link copied"
                : isId
                  ? "Salin tautan"
                  : "Copy link"}
            </button>
          )}
          <button type="button" className="portal-primary" onClick={onClose}>
            {isId ? "Mengerti" : "Got it"}
          </button>
        </div>

        {onDismissBannerForever && (
          <div className="ios-install-never-row">
            <button
              type="button"
              className="ios-install-never-btn"
              onClick={onDismissBannerForever}
            >
              {isId
                ? "Jangan tampilkan pengingat ini lagi"
                : "Don’t show this reminder again"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
