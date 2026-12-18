import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../lib/i18n";
import { ScheduleChecklist } from "./ScheduleChecklist";
import { CreateLogEntrySchema } from "@familycradle/shared";
import type {
  CareScheduleCheckItem,
  CareScheduleItem,
} from "../family/familyApi";
import type { Entry } from "./journalHelpers";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("ScheduleChecklist", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("prioritizes the earliest unfinished schedule for today", () => {
    const schedules: CareScheduleItem[] = [
      {
        id: "feed",
        childId: "child-1",
        childName: "Kala",
        kind: "feeding",
        enabled: true,
        dailyCount: 2,
        intervalMinutes: 180,
        startTime: "10:00",
        carryOverOvernight: false,
        version: 1,
      },
      {
        id: "pump",
        childId: null,
        childName: null,
        kind: "pumping",
        enabled: true,
        dailyCount: 2,
        intervalMinutes: 180,
        startTime: "09:30",
        carryOverOvernight: false,
        version: 1,
      },
    ];
    const { container } = render(
      <ScheduleChecklist
        familyId="fam-1"
        selectedChild={{
          id: "child-1",
          name: "Kala",
          dateOfBirth: "2026-01-01",
          sex: "female",
        }}
        selectedDate="2026-06-15"
        familyTimezone="Asia/Jakarta"
        serverNow={Date.parse("2026-06-15T02:00:00.000Z")}
        entries={[]}
        schedules={schedules}
        checks={[]}
        quickBottleMl={[60]}
        pumpingSideMode="combined"
        busy={false}
        onChanged={vi.fn()}
        onOpenSettings={vi.fn()}
        onSelectEntry={vi.fn()}
      />,
    );

    const cards = container.querySelectorAll(".schedule-card");
    expect(cards[0]).toHaveAccessibleName("Mom's pumping schedule");
    expect(cards[0]).toHaveClass("is-priority");
    expect(cards[1]).toHaveAccessibleName("Feeding schedule · Kala");
    expect(cards[1]).not.toHaveClass("is-priority");
    expect(
      screen.getAllByRole("button", { name: "Set up schedules" }),
    ).toHaveLength(1);
    expect(screen.queryByText(/2x · every 3h/)).not.toBeInTheDocument();
  });

  it("renders separate feeding and pumping checklists and cascades remaining times after checking actual time", async () => {
    const schedules: CareScheduleItem[] = [
      {
        id: "sched-feed",
        childId: "child-1",
        childName: "Kala",
        kind: "feeding",
        enabled: true,
        dailyCount: 4,
        intervalMinutes: 180,
        startTime: "06:00",
        carryOverOvernight: false,
        version: 1,
      },
      {
        id: "sched-pump",
        childId: null,
        childName: null,
        kind: "pumping",
        enabled: true,
        dailyCount: 3,
        intervalMinutes: 150,
        startTime: "07:00",
        carryOverOvernight: false,
        version: 1,
      },
    ];

    const checks: CareScheduleCheckItem[] = [];
    const entries: Entry[] = [
      {
        id: "pump-1",
        type: "pumping",
        childId: null,
        startedAt: "2026-06-15T00:15:00.000Z", // 07:15 Asia/Jakarta
        endedAt: "2026-06-15T00:30:00.000Z",
        status: "completed",
        amountMl: 110,
        details: { sideMode: "combined" },
        note: null,
        createdBy: "u1",
        updatedBy: "u1",
        version: 1,
        durationSec: 900,
      },
    ];

    const posted: Array<{ url: string; body: unknown }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      posted.push({ url, body });
      return jsonResponse({ item: { id: "chk-1", version: 1 } }, 201);
    });

    const onChanged = vi.fn().mockResolvedValue(undefined);
    const serverNow = Date.parse("2026-06-15T02:00:00.000Z"); // 09:00 Asia/Jakarta

    const { rerender } = render(
      <ScheduleChecklist
        familyId="fam-1"
        selectedChild={{
          id: "child-1",
          name: "Kala",
          dateOfBirth: "2026-01-01",
          sex: "female",
        }}
        selectedDate="2026-06-15"
        familyTimezone="Asia/Jakarta"
        serverNow={serverNow}
        entries={entries}
        schedules={schedules}
        checks={checks}
        quickBottleMl={[60, 90, 120]}
        pumpingSideMode="combined"
        busy={false}
        onChanged={onChanged}
        onSelectEntry={vi.fn()}
      />,
    );

    // Pumping log at 07:15 automatically checked slot #1 and cascaded #2 -> 09:45 (compact view shows next only)
    expect(screen.getByText("Mom's pumping schedule")).toBeInTheDocument();
    expect(screen.getByText("09:45")).toBeInTheDocument();
    expect(screen.queryByText("12:15")).not.toBeInTheDocument();

    // Feeding starts at 06:00 (compact view shows next slot #1)
    expect(
      screen.getByRole("article", { name: "Feeding schedule · Kala" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Feeding schedule")).toBeInTheDocument();
    expect(screen.getByText("Kala")).toBeInTheDocument();
    expect(screen.getByText("06:00")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByText("06:00").closest("button")!);

    const timeField = screen.getByLabelText("Actual time");
    await user.clear(timeField);
    await user.type(timeField, "06:25");
    await user.click(screen.getByRole("button", { name: "Mark done" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(posted[0]?.url).toBe("/api/families/fam-1/schedule-checks");
    expect(posted[0]?.body).toMatchObject({
      childId: "child-1",
      kind: "feeding",
      checkedAt: "2026-06-14T23:25:00.000Z", // 06:25 Asia/Jakarta
    });

    // Simulate refreshed check -> compact view shows next cascaded slot 09:25; expanding reveals all slots
    rerender(
      <ScheduleChecklist
        familyId="fam-1"
        selectedChild={{
          id: "child-1",
          name: "Kala",
          dateOfBirth: "2026-01-01",
          sex: "female",
        }}
        selectedDate="2026-06-15"
        familyTimezone="Asia/Jakarta"
        serverNow={serverNow}
        entries={entries}
        schedules={schedules}
        checks={[
          {
            id: "chk-1",
            familyId: "fam-1",
            childId: "child-1",
            kind: "feeding",
            checkedAt: "2026-06-14T23:25:00.000Z",
            note: null,
            createdBy: "u1",
            version: 1,
          },
        ]}
        quickBottleMl={[60, 90, 120]}
        pumpingSideMode="combined"
        busy={false}
        onChanged={onChanged}
        onSelectEntry={vi.fn()}
      />,
    );

    expect(screen.getByText("09:25")).toBeInTheDocument();
    expect(screen.queryByText(/4x · every 3h/)).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /View full schedule \(1\/4\)/ }),
    );
    expect(screen.getByText(/4x · every 3h/)).toBeInTheDocument();
    expect(screen.getByText("06:25")).toBeInTheDocument();
    expect(screen.getByText("12:25")).toBeInTheDocument();
    expect(screen.getByText("15:25")).toBeInTheDocument();
  });

  it("supports pumping log with quick picks, start timer, and checked-only modes for pumping slots", async () => {
    const schedules: CareScheduleItem[] = [
      {
        id: "sched-pump",
        childId: null,
        childName: null,
        kind: "pumping",
        enabled: true,
        dailyCount: 4,
        intervalMinutes: 180,
        startTime: "07:00",
        carryOverOvernight: false,
        version: 1,
      },
    ];

    const posted: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const body =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : {};
      posted.push({ url, body });
      return jsonResponse({ id: "pump-log-1", status: "completed" }, 201);
    });

    const onChanged = vi.fn().mockResolvedValue(undefined);
    const serverNow = Date.parse("2026-06-15T13:44:00.000Z"); // 20:44 Asia/Jakarta

    render(
      <ScheduleChecklist
        familyId="fam-1"
        selectedChild={undefined}
        selectedDate="2026-06-15"
        familyTimezone="Asia/Jakarta"
        serverNow={serverNow}
        entries={[]}
        schedules={schedules}
        checks={[]}
        quickBottleMl={[60, 90, 120]}
        pumpingSideMode="combined"
        busy={false}
        onChanged={onChanged}
        onSelectEntry={vi.fn()}
      />,
    );

    const user = userEvent.setup();

    // 1) Default Pumping mode with quick-pick chip (120 ml)
    await user.click(screen.getByText("07:00").closest("button")!);
    expect(screen.getByRole("tab", { name: "Pumping" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Start timer" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Checked" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "120" }));
    await user.click(screen.getByRole("button", { name: "Mark done" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(posted[0]?.url).toBe("/api/families/fam-1/logs");
    expect(posted[0]?.body).toMatchObject({
      type: "pumping",
      startedAt: "2026-06-15T13:44:00.000Z",
      endedAt: "2026-06-15T13:44:00.000Z",
      amountMl: 120,
      source: "quick",
      details: { sideMode: "combined" },
    });

    // 2) Start timer mode (starts running timer without endedAt)
    await user.click(screen.getByText("07:00").closest("button")!);
    await user.click(screen.getByRole("tab", { name: "Start timer" }));
    expect(screen.queryByLabelText("Actual time")).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Start pumping timer" }),
    );

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    expect(posted[1]?.url).toBe("/api/families/fam-1/logs");
    expect(posted[1]?.body).toMatchObject({
      type: "pumping",
      amountMl: 0,
      details: { sideMode: "combined" },
    });
    expect(posted[1]?.body).not.toHaveProperty("endedAt");

    // 3) Checked mode (schedule check only, no log entry)
    await user.click(screen.getByText("07:00").closest("button")!);
    await user.click(screen.getByRole("tab", { name: "Checked" }));
    await user.click(screen.getByRole("button", { name: "Mark done" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(3));
    expect(posted[2]?.url).toBe("/api/families/fam-1/schedule-checks");
    expect(posted[2]?.body).toMatchObject({
      kind: "pumping",
      checkedAt: "2026-06-15T13:44:00.000Z",
    });
  });

  it("splits odd-minute both-sides breastfeed check-off into whole minutes matching CreateLogEntrySchema", async () => {
    const childId = "019ac800-0000-7000-8000-000000000010";
    const schedules: CareScheduleItem[] = [
      {
        id: "sched-bf",
        childId,
        childName: "Kala",
        kind: "feeding",
        enabled: true,
        dailyCount: 4,
        intervalMinutes: 180,
        startTime: "07:00",
        carryOverOvernight: false,
        version: 1,
      },
    ];

    const posted: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const body =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : {};
      posted.push({ url, body });
      return jsonResponse({ id: "bf-log-1", status: "completed" }, 201);
    });

    const onChanged = vi.fn().mockResolvedValue(undefined);
    const serverNow = Date.parse("2026-06-15T01:00:00.000Z");

    render(
      <ScheduleChecklist
        familyId="fam-1"
        selectedChild={{
          id: childId,
          name: "Kala",
          dateOfBirth: "2026-01-01",
          sex: "female",
        }}
        selectedDate="2026-06-15"
        familyTimezone="Asia/Jakarta"
        serverNow={serverNow}
        entries={[]}
        schedules={schedules}
        checks={[]}
        quickBottleMl={[60, 90, 120]}
        pumpingSideMode="combined"
        busy={false}
        onChanged={onChanged}
        onSelectEntry={vi.fn()}
      />,
    );

    const user = userEvent.setup();
    await user.click(screen.getByText("07:00").closest("button")!);
    await user.click(screen.getByRole("tab", { name: "Breastfeed" }));
    // Default is "both" sides and 15 minutes
    await user.click(screen.getByRole("button", { name: "Mark done" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(posted[0]?.url).toBe("/api/families/fam-1/logs");
    const parsed = CreateLogEntrySchema.safeParse(posted[0]?.body);
    expect(parsed.success).toBe(true);
    expect(posted[0]?.body).toMatchObject({
      type: "breastfeed",
      details: { leftSec: 480, rightSec: 420 },
    });
  });
});
