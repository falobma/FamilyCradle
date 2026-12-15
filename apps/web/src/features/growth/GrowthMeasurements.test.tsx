import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHealthCache } from "../../lib/healthApi";
import i18n from "../../lib/i18n";
import { GrowthMeasurements } from "./GrowthMeasurements";

vi.mock("./GrowthTrends", () => ({
  default: () => <div data-testid="growth-trends-stub" />,
}));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const childFixture = {
  id: "child-1",
  name: "Kala",
  dateOfBirth: "2026-01-01",
  sex: "female" as const,
};

describe("GrowthMeasurements", () => {
  beforeEach(async () => {
    clearHealthCache();
    await i18n.changeLanguage("en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads growth data, saves a new measurement, and saves a growth target", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    const items: Array<Record<string, unknown>> = [];
    const targets: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body });

      if (url === "/api/children/child-1/growth" && method === "GET") {
        return jsonResponse({
          birthPoint: {
            weightG: 3100,
            lengthMm: 490,
            headCircMm: 340,
          },
          items,
          targets,
        });
      }

      if (url === "/api/children/child-1/growth" && method === "POST") {
        const created = {
          id: "m-1",
          version: 1,
          measuredAt: (body as { measuredAt: string }).measuredAt,
          createdAt: "2026-04-01T00:00:00.000Z",
          weightG: (body as { weightG: number | null }).weightG,
          lengthMm: (body as { lengthMm: number | null }).lengthMm,
          headCircMm: (body as { headCircMm: number | null }).headCircMm,
          place: (body as { place: string | null }).place,
          note: (body as { note: string | null }).note,
          hasPhoto: false,
          createdByName: "Bunda Kala",
          updatedByName: "Bunda Kala",
          previousWeightDeltaG: null,
          daysSincePrevious: null,
          averageWeightDeltaGPerDay: null,
        };
        items.push(created);
        return jsonResponse(created, 201);
      }

      if (url === "/api/children/child-1/growth-targets" && method === "POST") {
        const created = {
          id: "t-1",
          version: 1,
          targetDate: (body as { targetDate: string }).targetDate,
          weightMinG: (body as { weightMinG: number | null }).weightMinG,
          weightMaxG: (body as { weightMaxG: number | null }).weightMaxG,
          lengthMinMm: (body as { lengthMinMm: number | null }).lengthMinMm,
          lengthMaxMm: (body as { lengthMaxMm: number | null }).lengthMaxMm,
        };
        targets.push(created);
        return jsonResponse(created, 201);
      }

      return jsonResponse(
        { error: { code: "NOT_FOUND", message: "Not found" } },
        404,
      );
    });

    const user = userEvent.setup();
    render(<GrowthMeasurements child={childFixture} showTrends />);

    await screen.findByText(/3100 g/);

    await user.click(
      screen.getByRole("button", { name: i18n.t("addMeasurement") }),
    );
    await user.type(screen.getByLabelText(i18n.t("weightKg")), "6,25");
    await user.type(screen.getByLabelText(i18n.t("lengthCm")), "62,0");
    await user.click(
      screen.getByRole("button", { name: i18n.t("saveMeasurement") }),
    );

    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.url === "/api/children/child-1/growth" &&
            call.method === "POST" &&
            (call.body as { weightG?: number; lengthMm?: number })?.weightG ===
              6250 &&
            (call.body as { weightG?: number; lengthMm?: number })?.lengthMm ===
              620,
        ),
      ).toBe(true);
    });

    await user.click(screen.getByText(i18n.t("growthTargets")));
    const targetDateInput = screen.getByLabelText(i18n.t("growthTargetDate"));
    await user.clear(targetDateInput);
    await user.type(targetDateInput, "2026-07-01");
    await user.type(screen.getByLabelText(i18n.t("growthWeightMin")), "6,5");
    await user.type(screen.getByLabelText(i18n.t("growthWeightMax")), "7,0");
    await user.click(
      screen.getByRole("button", { name: i18n.t("growthTargetSave") }),
    );

    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.url === "/api/children/child-1/growth-targets" &&
            call.method === "POST" &&
            (call.body as { weightMinG?: number; weightMaxG?: number })
              ?.weightMinG === 6500 &&
            (call.body as { weightMinG?: number; weightMaxG?: number })
              ?.weightMaxG === 7000,
        ),
      ).toBe(true);
    });
  });
});
