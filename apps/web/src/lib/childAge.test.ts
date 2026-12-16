import { describe, expect, it } from "vitest";
import { computeChildAge, formatChildLiveAge } from "./childAge";

describe("childAge", () => {
  it("formats newborn age in days under 30 days", () => {
    const now = new Date("2026-12-16T05:00:00.000Z"); // 12:00 WIB on 2026-12-16
    expect(computeChildAge("2026-12-12", "Asia/Jakarta", now)).toEqual({
      totalDays: 4,
      years: 0,
      months: 0,
      days: 4,
    });
    expect(formatChildLiveAge("2026-12-12", "id", "Asia/Jakarta", now)).toBe(
      "4 hari",
    );
    expect(formatChildLiveAge("2026-12-12", "en", "Asia/Jakarta", now)).toBe(
      "4 days",
    );
  });

  it("formats months and remainder days cleanly", () => {
    const now = new Date("2026-12-16T05:00:00.000Z");
    expect(formatChildLiveAge("2026-10-11", "id", "Asia/Jakarta", now)).toBe(
      "2 bln 5 hr",
    );
    expect(formatChildLiveAge("2026-10-16", "id", "Asia/Jakarta", now)).toBe(
      "2 bulan",
    );
    expect(formatChildLiveAge("2026-10-11", "en", "Asia/Jakarta", now)).toBe(
      "2 mo 5d",
    );
  });

  it("formats years and months for toddlers", () => {
    const now = new Date("2026-12-16T05:00:00.000Z");
    expect(formatChildLiveAge("2025-09-10", "id", "Asia/Jakarta", now)).toBe(
      "1 thn 3 bln",
    );
    expect(formatChildLiveAge("2025-12-16", "id", "Asia/Jakarta", now)).toBe(
      "1 tahun",
    );
    expect(formatChildLiveAge("2025-09-10", "en", "Asia/Jakarta", now)).toBe(
      "1y 3m",
    );
  });
});
