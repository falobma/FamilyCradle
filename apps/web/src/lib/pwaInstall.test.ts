import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  detectIosBrowser,
  dismissInstallBannerPermanently,
  INSTALL_SNOOZE_MS,
  isInstallBannerSuppressed,
  isStandaloneApp,
  snoozeInstallBannerOneWeek,
} from "./pwaInstall";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", createMemoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("pwaInstall helpers", () => {
  it("detects Safari, Chrome, in-app browsers, and iPadOS on iOS while ignoring Android/desktop", () => {
    expect(
      detectIosBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
        "iPhone",
        5,
      ),
    ).toBe("safari");

    expect(
      detectIosBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1",
        "iPhone",
        5,
      ),
    ).toBe("chrome");

    expect(
      detectIosBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0",
        "iPhone",
        5,
      ),
    ).toBe("in-app");

    expect(
      detectIosBrowser(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
        "MacIntel",
        5,
      ),
    ).toBe("safari");

    expect(
      detectIosBrowser(
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
        "Linux armv81",
        5,
      ),
    ).toBeNull();
  });

  it("snoozes the install banner for 7 days and supports permanent dismissal", () => {
    const t0 = Date.parse("2026-12-19T00:00:00.000Z");
    expect(isInstallBannerSuppressed(t0)).toBe(false);

    snoozeInstallBannerOneWeek(t0);
    expect(isInstallBannerSuppressed(t0 + INSTALL_SNOOZE_MS - 1000)).toBe(true);
    expect(isInstallBannerSuppressed(t0 + INSTALL_SNOOZE_MS + 1000)).toBe(false);

    dismissInstallBannerPermanently();
    expect(isInstallBannerSuppressed(t0 + INSTALL_SNOOZE_MS * 52)).toBe(true);
  });

  it("detects standalone installed mode via matchMedia", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query === "(display-mode: standalone)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    expect(isStandaloneApp()).toBe(true);
  });
});
