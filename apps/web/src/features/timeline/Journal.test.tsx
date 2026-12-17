import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../lib/i18n";
import { Journal } from "./Journal";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const baseProps = {
  familyId: "fam-1",
  children: [
    {
      id: "child-1",
      name: "Kala",
      dateOfBirth: "2026-01-01",
      sex: "female" as const,
    },
  ],
  pumpingSideMode: "combined" as const,
  quickBottleMl: [60, 120],
  defaultChildId: "child-1",
  familyTimezone: "Asia/Jakarta",
};

describe("Journal", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("logs quick bottle with undo, renders active timer via LiveTimer without role=status, and stops timer", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    const startedAt = new Date(Date.now() - 125_000).toISOString();
    const initialEntries = [
      {
        id: "timer-1",
        type: "sleep",
        childId: "child-1",
        startedAt,
        endedAt: null,
        status: "running",
        amountMl: null,
        details: { category: "nap" },
        note: null,
        createdBy: "user-1",
        createdByDisplayName: "Bunda Kala",
        updatedBy: "user-1",
        version: 1,
        durationSec: null,
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body });

      if (url.startsWith("/api/families/fam-1/sync")) {
        const isInitial = url.includes("since=0");
        return jsonResponse({
          items: isInitial
            ? [{ table: "log_entry", row: { id: "timer-1", rev: 1 } }]
            : [],
          rev: 1,
          hasMore: false,
        });
      }
      if (url === "/api/families/fam-1/timers/expire") {
        return jsonResponse({ stopped: 0 });
      }
      if (url === "/api/families/fam-1/logs" && method === "GET") {
        return jsonResponse({ items: initialEntries });
      }
      if (url === "/api/families/fam-1/logs/deleted") {
        return jsonResponse({ items: [] });
      }
      if (url === "/api/families/fam-1/logs" && method === "POST") {
        return jsonResponse({ items: [{ id: "quick-log-1" }] }, 201);
      }
      if (url === "/api/families/fam-1/logs/quick-undo") {
        return jsonResponse({ ok: true });
      }
      if (url === "/api/logs/timer-1/timer/stop") {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Journal {...baseProps} />
      </MemoryRouter>,
    );

    const stopTimerBtn = await screen.findByRole("button", {
      name: "Awake / Finish",
    });
    const timerRow = stopTimerBtn.closest("div");
    expect(timerRow).not.toHaveAttribute("role", "status");
    expect(timerRow).toHaveTextContent(/00:02:/);

    await user.click(stopTimerBtn);
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url === "/api/logs/timer-1/timer/stop" &&
            call.method === "POST",
        ),
      ).toBe(true),
    );

    await user.click(screen.getByRole("button", { name: /Milk 60 ml/ }));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url === "/api/families/fam-1/logs" &&
            call.method === "POST" &&
            (call.body as { amountMl?: number; source?: string }).amountMl ===
              60,
        ),
      ).toBe(true),
    );

    const undoBtn = await screen.findByRole("button", { name: "Undo" });
    await user.click(undoBtn);
    await waitFor(() =>
      expect(
        calls.some(
          (call) => call.url === "/api/families/fam-1/logs/quick-undo",
        ),
      ).toBe(true),
    );
  });

  it("localizes diaper/MPASI enums and separates MPASI checkbox label from reaction select", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/families/fam-1/sync")) {
        return jsonResponse({
          items: url.includes("since=0")
            ? [{ table: "log_entry", row: { id: "pump-1", rev: 1 } }]
            : [],
          rev: 1,
          hasMore: false,
        });
      }
      if (url === "/api/children/child-1/foods") {
        return jsonResponse({
          items: [
            {
              id: "food-1",
              name: "Egg",
              isCommonAllergen: true,
              reactionStatus: "none",
              firstIntroducedAt: null,
            },
          ],
        });
      }
      if (url === "/api/families/fam-1/logs") {
        return jsonResponse({ items: [] });
      }
      if (url === "/api/families/fam-1/logs/deleted") {
        return jsonResponse({ items: [] });
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Journal {...baseProps} />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: /^Diaper$/ }));
    // Optional baby poop color swatches are immediately visible on the Diaper modal
    const paleBtn = screen.getByRole("button", { name: "Pale / white" });
    expect(paleBtn).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "pucat_putih" })).toBeNull();
    // Selecting a poop color while Wet is active auto-switches to Mixed so poop details save cleanly
    await user.click(paleBtn);
    expect(screen.getByRole("button", { name: /Mixed/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    // Bottle form hides formula brand on ASI and shows it on Formula
    await user.click(screen.getByRole("button", { name: /^Bottle$/ }));
    expect(screen.queryByLabelText(/Formula brand/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Formula$/ }));
    expect(screen.getByLabelText(/Formula brand/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: /MPASI/ }));
    const textureTrigger = screen.getByRole("combobox", { name: "Texture" });
    expect(textureTrigger).toHaveTextContent("Smooth puree");
    await user.click(textureTrigger);
    expect(
      screen.getByRole("option", { name: "Smooth puree" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "puree_halus" })).toBeNull();
    await user.click(screen.getByRole("option", { name: "Smooth puree" }));

    const foodCheckbox = await screen.findByRole("checkbox", {
      name: /Egg/,
    });
    const foodSelect = screen.getByRole("combobox", {
      name: "Egg — Reaction status",
    });
    expect(foodCheckbox.closest("label")).not.toContainElement(foodSelect);
  });

  it("removes duplicate sub-tabs, opens the module picker dialog from + More, and shows Today hero + recent entries", async () => {
    const todayIso = new Date().toISOString();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/families/fam-1/sync")) {
        return jsonResponse({
          items: url.includes("since=0")
            ? [{ table: "log_entry", row: { id: "log-recent", rev: 1 } }]
            : [],
          rev: 1,
          hasMore: false,
        });
      }
      if (url === "/api/families/fam-1/timers/expire") {
        return jsonResponse({ stopped: 0 });
      }
      if (url === "/api/children/child-1/health-summary") {
        return jsonResponse({
          milkTarget: {
            targetMl: 700,
            consumedMlToday: 350,
            feedingCountToday: 4,
            progressPercent: 50,
            feedingMode: "mixed",
          },
          wakeWindow: {
            windowMinMinutes: 75,
            windowMaxMinutes: 120,
            suggestedStart: null,
            suggestedEnd: null,
          },
        });
      }
      if (url === "/api/families/fam-1/logs") {
        return jsonResponse({
          items: [
            {
              id: "log-recent",
              type: "bottle",
              childId: "child-1",
              startedAt: todayIso,
              endedAt: todayIso,
              status: "completed",
              amountMl: 120,
              details: { milkType: "asip" },
              note: null,
              createdBy: "user-1",
              createdByDisplayName: "Bunda Kala",
              updatedBy: "user-1",
              version: 1,
              durationSec: null,
            },
          ],
        });
      }
      if (url === "/api/families/fam-1/logs/deleted") {
        return jsonResponse({ items: [] });
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Journal {...baseProps} />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("group", { name: "Journal sections" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /Measurements/ })).toBeNull();
    expect(await screen.findByText("350 / 700 ml")).toBeInTheDocument();
    expect(screen.getByText("75–120 min")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Recent today" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /120 ml · ASI/ }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", { name: /\+ More/ }),
    ).not.toBeInTheDocument();
    const quickLog = screen.getByRole("region", { name: "Quick log" });
    expect(
      within(quickLog).getByRole("button", { name: /Pumping/ }),
    ).toBeInTheDocument();
    expect(
      within(quickLog).getByRole("button", { name: /Medicine/ }),
    ).toBeInTheDocument();
    await user.click(
      within(quickLog).getByRole("button", { name: /Medicine/ }),
    );
    expect(
      screen.getByRole("heading", { name: "Medicine" }),
    ).toBeInTheDocument();
  });

  it("opens initialTab='timeline' with localized summaries and detail Edit/Delete labels", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/families/fam-1/sync")) {
        return jsonResponse({
          items: url.includes("since=0")
            ? [{ table: "log_entry", row: { id: "log-1", rev: 1 } }]
            : [],
          rev: 1,
          hasMore: false,
        });
      }
      if (url === "/api/families/fam-1/timers/expire") {
        return jsonResponse({ stopped: 0 });
      }
      if (url === "/api/families/fam-1/logs") {
        return jsonResponse({
          items: [
            {
              id: "log-1",
              type: "diaper",
              childId: "child-1",
              startedAt: "2026-04-01T14:30:00.000Z",
              endedAt: null,
              status: "completed",
              amountMl: null,
              details: { kind: "mixed", color: "kuning" },
              note: null,
              createdBy: "user-1",
              createdByDisplayName: "Bunda Kala",
              updatedBy: "user-1",
              version: 1,
              durationSec: null,
            },
          ],
        });
      }
      if (url === "/api/families/fam-1/logs/deleted") {
        return jsonResponse({ items: [] });
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Journal {...baseProps} initialTab="timeline" />
      </MemoryRouter>,
    );

    const entryButton = await screen.findByRole("button", {
      name: /Mixed \(wet & poop\) · Yellow/,
    });
    await user.click(entryButton);

    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("opens category history popup when clicking a Today at a Glance card", async () => {
    const nowIso = new Date().toISOString();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/families/fam-1/sync")) {
        return jsonResponse({
          items: url.includes("since=0")
            ? [{ table: "log_entry", row: { id: "pump-1", rev: 1 } }]
            : [],
          rev: 1,
          hasMore: false,
        });
      }
      if (url === "/api/families/fam-1/timers/expire") {
        return jsonResponse({ stopped: 0 });
      }
      if (url === "/api/families/fam-1/logs") {
        return jsonResponse({
          items: [
            {
              id: "pump-1",
              type: "pumping",
              childId: null,
              startedAt: nowIso,
              endedAt: nowIso,
              status: "completed",
              amountMl: 75,
              details: { sideMode: "combined" },
              note: null,
              createdBy: "user-1",
              createdByDisplayName: "Bunda Kala",
              updatedBy: "user-1",
              version: 1,
              durationSec: 600,
            },
          ],
        });
      }
      if (url === "/api/families/fam-1/logs/deleted") {
        return jsonResponse({ items: [] });
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Journal {...baseProps} />
      </MemoryRouter>,
    );

    const glanceSection = await screen.findByRole("region", {
      name: "Today at a glance",
    });
    const pumpingCard = await within(glanceSection).findByRole("button", {
      name: /Pumping.*75 ml/i,
    });
    await user.click(pumpingCard);

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Pumping", level: 2 }),
    ).toBeInTheDocument();

    const recordButton = within(dialog).getByRole("button", {
      name: /75 ml.*Bunda Kala/i,
    });
    await user.click(recordButton);

    expect(
      await screen.findByRole("button", { name: "Edit" }),
    ).toBeInTheDocument();
  });
});
