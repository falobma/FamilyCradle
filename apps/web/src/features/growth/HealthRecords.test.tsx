import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearHealthCache } from "../../lib/healthApi";
import i18n from "../../lib/i18n";
import { HealthRecords } from "./HealthRecords";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const childFixture = {
  id: "child-1",
  name: "Kala",
  sex: "female" as const,
  dateOfBirth: "2026-01-01",
  birthWeightG: 3100,
  birthLengthMm: 490,
  birthHeadCircMm: 340,
  feedingMode: "mixed" as const,
  milkTargetMode: "auto" as const,
  milkTargetManualMl: null,
  version: 1,
};

function mockHealthEndpoints(
  calls: Array<{ url: string; method: string; body?: unknown }>,
) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body });

      if (url === "/api/children/child-1/health-summary") {
        return jsonResponse({
          today: "2026-04-01",
          ageDays: 90,
          correctedAgeMonths: 3,
          correctedAgeRemainderDays: 0,
          isPremature: false,
          milkTarget: {
            targetMl: 750,
            mode: "auto",
            feedingMode: "mixed",
            ageMonths: 3,
            weightG: 5600,
            weightMeasuredAt: "2026-03-28",
            weightIsStale: false,
            rangeMinMl: 650,
            rangeMaxMl: 850,
            feedsPerDay: 7,
            suggestedPerFeedMl: 110,
            consumedMlToday: 750,
            feedingCountToday: 6,
            progressPercent: 100,
            disclaimer: "Draft medical info.",
          },
          wakeWindow: {
            windowMinMinutes: 75,
            windowMaxMinutes: 120,
            suggestedStart: null,
            suggestedEnd: null,
            typicalNapsPerDay: "3-4",
            typicalSleepHours: "14-15",
          },
        });
      }
      if (url === "/api/children/child-1/growth") {
        return jsonResponse({
          birthPoint: {
            measuredAt: "2026-01-01",
            weightG: 3100,
            lengthMm: 490,
            headCircMm: 340,
          },
          items: [],
          targets: [],
        });
      }
      if (url === "/api/children/child-1/vaccines") {
        return jsonResponse({
          items: [
            {
              id: "vac-1",
              definitionId: "def-1",
              vaccineCode: "DTP",
              customName: null,
              doseLabelId: "DTP 1",
              doseLabelEn: "DTP 1",
              category: "core",
              dueDate: "2026-03-01",
              windowEndDate: "2026-04-15",
              givenDate: null,
              givenPlace: null,
              batchNumber: null,
              note: null,
              statusOverride: null,
              followOptional: false,
              isCustom: false,
              version: 1,
              status: "due",
              notesId: null,
              notesEn: null,
              comboHintId: null,
              comboHintEn: null,
            },
          ],
          options: { DTP_SCHEDULE: "2-3-4", ROTA_PRODUCT: "RV1" },
          counts: { done: 0, total: 1, late: 0, optional: 0 },
          disclaimer: "Draft vaccine schedule.",
        });
      }
      if (
        url === "/api/children/child-1/milestones/ms-1" &&
        method === "PATCH"
      ) {
        const body = (calls[calls.length - 1]?.body ?? {}) as {
          achieved?: boolean;
          achievedOn?: string | null;
        };
        return jsonResponse({
          id: "ms-1",
          achieved: Boolean(body.achieved),
          achievedOn: body.achievedOn ?? null,
          note: null,
          version: 2,
        });
      }
      if (url === "/api/children/child-1/milestones") {
        return jsonResponse({
          ageMonths: 3,
          isPremature: false,
          currentCheckpoint: 2,
          previousCheckpoint: null,
          items: [
            {
              id: "ms-1",
              ageMonths: 2,
              domain: "social_emotional",
              textId: "Tersenyum saat diajak bicara",
              textEn: "Smiles when spoken to",
              achieved: false,
              achievedOn: null,
              note: null,
              version: 1,
            },
          ],
          skillLossInfo: "Tell your doctor if skills are lost.",
        });
      }
      return jsonResponse({});
    });
}

describe("HealthRecords", () => {
  beforeEach(async () => {
    clearHealthCache();
    await i18n.changeLanguage("en");
  });

  it("loads health overview, handles vaccine option updates and milestone saves, and survives throwing localStorage", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    mockHealthEndpoints(calls);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("Storage blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Storage blocked");
    });

    const user = userEvent.setup();
    render(
      <HealthRecords
        children={[childFixture]}
        role="mom"
        onChildUpdated={async () => undefined}
      />,
    );

    expect(await screen.findByText("750 ml / day")).toBeInTheDocument();
    expect(screen.getByText(/75–120 minutes after waking/)).toBeInTheDocument();

    // Navigate from Health Hub to Growth sub-page
    await user.click(screen.getByRole("button", { name: /Growth/i }));
    expect(
      await screen.findByRole("button", { name: "Doctor visit summary" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Recent growth", {}, { timeout: 3000 }),
    ).toBeInTheDocument();

    // Return to Health Hub via back button, then open Vaccines
    await user.click(screen.getByRole("button", { name: /Health/i }));
    await user.click(screen.getByRole("button", { name: /Vaccines/i }));
    expect(await screen.findByText("DTP 1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /⚙️ Schedule/i }));
    await user.click(screen.getByLabelText("DTP schedule"));
    await user.click(screen.getByRole("option", { name: "2–4–6" }));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url === "/api/children/child-1/vaccine-options" &&
            call.method === "PUT" &&
            (call.body as { value?: string }).value === "2-4-6",
        ),
      ).toBe(true),
    );

    // Return to Health Hub and open Milestones
    await user.click(screen.getByRole("button", { name: /Health/i }));
    await user.click(screen.getByRole("button", { name: /Milestones/i }));
    const milestoneCheckbox = await screen.findByLabelText(
      "Smiles when spoken to",
    );
    await user.click(milestoneCheckbox);
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url === "/api/children/child-1/milestones/ms-1" &&
            call.method === "PATCH" &&
            (call.body as { achieved?: boolean }).achieved === true,
        ),
      ).toBe(true),
    );
    await user.click(screen.getByRole("button", { name: /Health/i }));
    expect(
      screen.getByRole("button", { name: /AI Insights/i }),
    ).toBeInTheDocument();
  });
});
