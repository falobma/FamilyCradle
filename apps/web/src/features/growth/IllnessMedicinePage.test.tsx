import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateLogEntrySchema } from "@familycradle/shared";
import i18n from "../../lib/i18n";
import { IllnessMedicinePage } from "./IllnessMedicinePage";
import type { TimelineVaccineItem } from "./VaccineTimeline";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const childFixture = {
  id: "019ac600-0000-7000-8000-000000000010",
  name: "Kala",
  sex: "female" as const,
  dateOfBirth: "2026-02-20",
};

const summaryFixture = {
  today: "2026-04-10",
  ageDays: 49,
  correctedAgeMonths: 1,
  correctedAgeRemainderDays: 19,
  isPremature: false,
  milkTarget: {
    targetMl: 700,
    weightG: 4800,
    weightMeasuredAt: "2026-04-05",
    weightIsStale: false,
  },
};

const recentVaccineFixture: TimelineVaccineItem = {
  id: "vac-1",
  definitionId: "def-1",
  vaccineCode: "DTP",
  customName: null,
  doseLabelId: "DTP 1",
  doseLabelEn: "DTP 1",
  category: "core",
  dueDate: "2026-04-09",
  windowEndDate: "2026-04-30",
  givenDate: "2026-04-09",
  givenPlace: null,
  batchNumber: null,
  note: null,
  statusOverride: null,
  followOptional: false,
  isCustom: false,
  version: 1,
  status: "done",
  notesId: null,
  notesEn: null,
  comboHintId: null,
  comboHintEn: null,
};

describe("IllnessMedicinePage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    // jsdom doesn't implement showModal/close on HTMLDialogElement by default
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

  it("renders hero status, post-vaccine banner, hydration strip, countdown, quick temp log, and log filters", async () => {
    const now = Date.now();
    const h = 3600_000;
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];

    const initialItems = [
      {
        id: "entry-temp-1",
        childId: childFixture.id,
        type: "symptom",
        status: "completed",
        startedAt: new Date(now - 1 * h).toISOString(),
        endedAt: new Date(now - 1 * h).toISOString(),
        durationSec: null,
        amountMl: null,
        note: "Warm forehead",
        details: {
          temperatureC: 38.6,
          measurementSite: "armpit",
          symptoms: ["fever", "fussy"],
        },
        version: 1,
        createdByDisplayName: "Mom",
      },
      {
        id: "entry-med-1",
        childId: childFixture.id,
        type: "medicine",
        status: "completed",
        startedAt: new Date(now - 2 * h).toISOString(),
        endedAt: new Date(now - 2 * h).toISOString(),
        durationSec: null,
        amountMl: null,
        note: null,
        details: {
          name: "Paracetamol",
          dose: 1.5,
          unit: "ml",
          route: "oral",
          nextDoseInHours: 4,
        },
        version: 1,
        createdByDisplayName: "Dad",
      },
      {
        id: "entry-diaper-1",
        childId: childFixture.id,
        type: "diaper",
        status: "completed",
        startedAt: new Date(now - 3 * h).toISOString(),
        endedAt: new Date(now - 3 * h).toISOString(),
        durationSec: null,
        amountMl: null,
        note: null,
        details: { kind: "wet" },
        version: 1,
        createdByDisplayName: "Mom",
      },
      {
        id: "entry-bottle-1",
        childId: childFixture.id,
        type: "bottle",
        status: "completed",
        startedAt: new Date(now - 2 * h).toISOString(),
        endedAt: new Date(now - 2 * h).toISOString(),
        durationSec: null,
        amountMl: 350,
        note: null,
        details: { milkType: "asip" },
        version: 1,
        createdByDisplayName: "Mom",
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body });

      if (url.includes("/logs") && method === "GET") {
        return jsonResponse({ items: initialItems });
      }
      if (url.includes("/logs") && method === "POST") {
        return jsonResponse({ id: "entry-new" }, 201);
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <IllnessMedicinePage
          familyId="fam-1"
          child={childFixture}
          childrenList={[childFixture]}
          summary={summaryFixture}
          vaccines={[recentVaccineFixture]}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("38.6°C")).toBeInTheDocument();
    });

    // Post-vaccine context & newborn urgent safety notice
    expect(screen.getByText(/Recent vaccine: DTP 1/i)).toBeInTheDocument();
    expect(screen.getByText(/Infant under 3 months/i)).toBeInTheDocument();

    // Countdown card shows caregiver & Paracetamol
    expect(screen.getAllByText("Paracetamol").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Last by Dad/i)).toBeInTheDocument();

    // Hydration card shows 24h milk intake & wet diaper count
    expect(screen.getByText("350 ml")).toBeInTheDocument();
    expect(screen.getByText(/50% of 700 ml/i)).toBeInTheDocument();

    // Quick inline temperature log submits POST
    const tempInput = screen.getByPlaceholderText("37.8");
    await user.type(tempInput, "37.4");
    await user.click(screen.getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      const postCall = calls.find((c) => c.method === "POST");
      expect(postCall).toBeDefined();
      const parsed = CreateLogEntrySchema.safeParse(postCall?.body);
      expect(parsed.success).toBe(true);
      expect(postCall?.body).toMatchObject({
        childId: childFixture.id,
        type: "symptom",
        source: "quick",
        details: expect.objectContaining({ temperatureC: 37.4 }),
      });
    });

    // Doctor summary preview includes child weight, peak temp, vaccine, and medicine
    await user.click(
      screen.getByRole("button", { name: /Preview summary text/i }),
    );
    const preview = screen.getByText(/Illness & Medicine Summary — Kala/i);
    expect(preview.textContent).toContain("4.80 kg");
    expect(preview.textContent).toContain("38.6°C");
    expect(preview.textContent).toContain("Paracetamol 1.5 ml");
    expect(preview.textContent).toContain("DTP 1");

    // Chronological log filter pills work
    await user.click(screen.getByRole("button", { name: /^Medicines$/i }));
    expect(screen.queryByText(/Warm forehead/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Paracetamol · 1.5 ml/i)).toBeInTheDocument();
  });
});
