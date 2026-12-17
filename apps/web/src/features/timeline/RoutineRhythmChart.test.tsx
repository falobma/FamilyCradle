import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../lib/i18n";
import { RoutineRhythmChart } from "./RoutineRhythmChart";
import type { Entry } from "./journalHelpers";

function mockMatchMedia(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

const sampleEntry: Entry = {
  id: "feed-1",
  version: 1,
  type: "bottle",
  childId: "child-1",
  startedAt: "2026-12-17T08:00:00.000Z",
  endedAt: null,
  status: "completed",
  amountMl: 90,
  durationSec: null,
  note: null,
  details: { milkType: "asi" },
  createdBy: "user-1",
  createdByDisplayName: "Mom",
  updatedBy: "user-1",
  updatedByDisplayName: "Mom",
};

describe("RoutineRhythmChart", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows hover details and opens the popup on click on PC", () => {
    mockMatchMedia(false);
    const onSelectEntry = vi.fn();

    render(
      <RoutineRhythmChart
        entries={[sampleEntry]}
        timeLocale="en-US"
        nowMs={Date.parse("2026-12-17T12:00:00.000Z")}
        onSelectEntry={onSelectEntry}
      />,
    );

    const block = screen.getByRole("button", { name: /90 ml/i });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    fireEvent.mouseEnter(block);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(onSelectEntry).not.toHaveBeenCalled();

    fireEvent.pointerDown(block, { pointerType: "mouse" });
    fireEvent.click(block);
    expect(onSelectEntry).toHaveBeenCalledTimes(1);
    expect(onSelectEntry).toHaveBeenCalledWith("feed-1");
  });

  it("shows only the detail tooltip and does not open the popup on mobile/touch", () => {
    mockMatchMedia(true);
    const onSelectEntry = vi.fn();

    render(
      <RoutineRhythmChart
        entries={[sampleEntry]}
        timeLocale="en-US"
        nowMs={Date.parse("2026-12-17T12:00:00.000Z")}
        onSelectEntry={onSelectEntry}
      />,
    );

    const block = screen.getByRole("button", { name: /90 ml/i });

    // First tap shows tooltip, does NOT open popup
    fireEvent.pointerDown(block, { pointerType: "touch" });
    fireEvent.click(block);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(onSelectEntry).not.toHaveBeenCalled();

    // Second tap toggles tooltip off, STILL does NOT open popup
    fireEvent.pointerDown(block, { pointerType: "touch" });
    fireEvent.click(block);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(onSelectEntry).not.toHaveBeenCalled();
  });
});
