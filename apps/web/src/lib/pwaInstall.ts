export type IosBrowserKind = "safari" | "chrome" | "in-app" | "other-ios";

export const INSTALL_DISMISSED_FOREVER_KEY = "familycradle.installDismissed";
export const INSTALL_SNOOZED_UNTIL_KEY = "familycradle.installSnoozedUntil";
export const INSTALL_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore restricted storage environments (e.g., private browsing quota)
  }
}

export function isStandaloneApp(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof window.matchMedia === "function") {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
    if (window.matchMedia("(display-mode: minimal-ui)").matches) return true;
  }
  return false;
}

export function detectIosBrowser(
  uaOverride?: string,
  platformOverride?: string,
  maxTouchPointsOverride?: number,
): IosBrowserKind | null {
  if (typeof navigator === "undefined" && uaOverride === undefined) {
    return null;
  }
  const ua = uaOverride ?? navigator.userAgent ?? "";
  const platform = platformOverride ?? navigator.platform ?? "";
  const maxTouchPoints = maxTouchPointsOverride ?? navigator.maxTouchPoints ?? 0;

  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    (platform === "MacIntel" && maxTouchPoints > 1);
  if (!isIosDevice) return null;

  if (
    /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Musical_ly|TikTok|Snapchat|Twitter|LinkedInApp|WhatsApp/i.test(
      ua,
    )
  ) {
    return "in-app";
  }
  if (/CriOS|EdgiOS|FxiOS/i.test(ua)) {
    return "chrome";
  }
  if (/Safari/i.test(ua)) {
    return "safari";
  }
  return "other-ios";
}

export function isInstallBannerSuppressed(nowMs = Date.now()): boolean {
  if (readLocal(INSTALL_DISMISSED_FOREVER_KEY) === "1") return true;
  const snoozedRaw = readLocal(INSTALL_SNOOZED_UNTIL_KEY);
  if (!snoozedRaw) return false;
  const snoozedUntil = Number(snoozedRaw);
  return Number.isFinite(snoozedUntil) && snoozedUntil > nowMs;
}

export function snoozeInstallBannerOneWeek(nowMs = Date.now()): void {
  writeLocal(INSTALL_SNOOZED_UNTIL_KEY, String(nowMs + INSTALL_SNOOZE_MS));
}

export function dismissInstallBannerPermanently(): void {
  writeLocal(INSTALL_DISMISSED_FOREVER_KEY, "1");
}
