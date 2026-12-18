import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateLogEntrySchema } from "@familycradle/shared";
import type { MedicinePlanRecord } from "@familycradle/shared";
import i18n from "../../lib/i18n";
import { MedicineChecklistCard } from "./MedicineChecklistCard";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const childFixture = {
  id: "019ac800-0000-7000-8000-000000000010",
  name: "Kala",
  dateOfBirth: "2026-01-01",
  sex: "female" as const,
};

const planFixture: MedicinePlanRecord = {
  id: "019ac800-0000-7000-8000-000000000099",
  familyId: "fam-1",
  childId: childFixture.id,
  name: "Amoxicillin",
  dose: 5,
  unit: "ml",
  route: "oral",
  concentration: "125mg/5ml",
  mealTiming: "after_meal",
  scheduleMode: "fixed_times",
  timesOfDay: ["07:00", "15:00", "23:00"],
  intervalHours: null,
  maxDosesPer24h: 3,
  startDate: "2026-04-09",
  durationDays: 5,
  instructions: "Shake well",
  status: "active",
  version: 1,
};

describe("MedicineChecklistCard", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.removeAttribute("open");
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders fixed-time slots with caregiver status and logs a real medicine entry on 1-tap check-off", async () => {
    // 2026-04-10 15:05 WIB = 2026-04-10T08:05:00Z
    const serverNow = Date.parse("2026-04-10T08:05:00.000Z");
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body });
      return jsonResponse({ id: "entry-new" }, 201);
    });

    const onChanged = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <MedicineChecklistCard
          familyId="fam-1"
          selectedChild={childFixture}
          selectedDate="2026-04-10"
          familyTimezone="Asia/Jakarta"
          serverNow={serverNow}
          entries={[
            {
              id: "entry-morning",
              childId: childFixture.id,
              type: "medicine",
              status: "completed",
              startedAt: "2026-04-10T00:08:00.000Z", // 07:08 WIB
              endedAt: "2026-04-10T00:08:00.000Z",
              durationSec: null,
              amountMl: null,
              note: null,
              details: {
                name: "Amoxicillin",
                dose: 5,
                unit: "ml",
                planId: planFixture.id,
                slotTime: "07:00",
              },
              version: 1,
              createdBy: "u1",
              updatedBy: "u1",
              createdByDisplayName: "Mom",
            },
          ]}
          plans={[planFixture]}
          canManagePlans={false}
          onChanged={onChanged}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Amoxicillin")).toBeInTheDocument();
    expect(screen.getByText(/After meal/i)).toBeInTheDocument();
    expect(screen.getByText(/Day 2 of 5/i)).toBeInTheDocument();
    expect(screen.getByText(/1\/3 done today/i)).toBeInTheDocument();
    expect(screen.getByText(/Mom/i)).toBeInTheDocument();
    // Caregiver cannot add/edit plans
    expect(screen.queryByRole("button", { name: /Add schedule/i })).not.toBeInTheDocument();

    // Tap the 15:00 Due now slot
    await user.click(screen.getByRole("button", { name: /15:00/i }));
    await user.click(
      screen.getByRole("button", { name: /Confirm & log dose/i }),
    );

    await waitFor(() => {
      const postCall = calls.find((c) => c.method === "POST");
      expect(postCall).toBeDefined();
      const parsed = CreateLogEntrySchema.safeParse(postCall?.body);
      expect(parsed.success).toBe(true);
      expect(postCall?.body).toMatchObject({
        childId: childFixture.id,
        type: "medicine",
        source: "quick",
        details: expect.objectContaining({
          name: "Amoxicillin",
          dose: 5,
          unit: "ml",
          planId: planFixture.id,
          slotTime: "15:00",
        }),
      });
      expect(onChanged).toHaveBeenCalled();
    });
  });
});
