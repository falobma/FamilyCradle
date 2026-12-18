import {
  CHECKLIST_SNOOZE_DAYS,
  EMPTY_ONBOARDING_STATE,
  computeChecklistVisibility,
  dismissChecklistPermanentlyState,
  markModuleTipSeenState,
  parseOnboardingState,
  recommendModulePresetForDob,
  reopenChecklistState,
  resetAllModuleTipsState,
  snoozeChecklistState,
  unseeModuleTipState,
} from "@familycradle/shared";
import { useEffect } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../lib/i18n";
import type { FamilyDetails } from "../family/familyApi";
import { GettingStartedChecklist } from "./GettingStartedChecklist";
import { ModuleTipBanner } from "./ModuleTipBanner";
import { OnboardingProvider, useOnboarding } from "./OnboardingContext";
import { SettingsQuickMap } from "./SettingsQuickMap";

function HydrateHelper({
  userId = "user-1",
  initialState = null,
}: {
  userId?: string;
  initialState?: unknown;
}) {
  const { hydrateFromProfile, hydrated } = useOnboarding();
  useEffect(() => {
    if (!hydrated) {
      hydrateFromProfile(userId, initialState);
    }
  }, [hydrateFromProfile, hydrated, userId, initialState]);
  return null;
}

describe("onboarding pure helpers", () => {
  it("snoozes checklist for 7 days, stays hidden on Day 4, and resurfaces on Day 8 when unmet items remain", () => {
    const day1 = new Date("2026-06-01T09:00:00.000Z");
    const day4 = new Date("2026-06-04T09:00:00.000Z");
    const day8 = new Date("2026-06-08T09:00:01.000Z");

    expect(CHECKLIST_SNOOZE_DAYS).toBe(7);
    expect(computeChecklistVisibility(EMPTY_ONBOARDING_STATE, 3, day1)).toBe(
      "visible",
    );

    const snoozed = snoozeChecklistState(EMPTY_ONBOARDING_STATE, day1);
    expect(snoozed.checklistSnoozeCount).toBe(1);
    expect(computeChecklistVisibility(snoozed, 3, day4)).toBe("snoozed");
    expect(computeChecklistVisibility(snoozed, 3, day8)).toBe("resurfaced");

    // If all items were met before Day 8, it transitions to completed rather than resurfaced
    expect(computeChecklistVisibility(snoozed, 0, day8)).toBe("completed");

    // Permanent dismiss hides forever even with unmet items
    const perm = dismissChecklistPermanentlyState(snoozed);
    expect(computeChecklistVisibility(perm, 3, day8)).toBe("hidden");

    // Reopening from menu brings it back
    const reopened = reopenChecklistState(perm);
    expect(computeChecklistVisibility(reopened, 3, day8)).toBe("visible");
  });

  it("recommends newborn preset under 6 months and solids_health at 6+ months", () => {
    const now = new Date("2026-06-15T00:00:00.000Z");
    expect(recommendModulePresetForDob("2026-04-01", now)).toBe("newborn");
    expect(recommendModulePresetForDob("2025-10-01", now)).toBe(
      "solids_health",
    );
  });

  it("tracks per-module seen tips independently and supports unsee/reset", () => {
    let st = parseOnboardingState(null);
    st = markModuleTipSeenState(st, "illness");
    expect(st.seenModuleTips).toEqual(["illness"]);
    st = markModuleTipSeenState(st, "settings");
    expect(st.seenModuleTips).toEqual(["illness", "settings"]);
    st = unseeModuleTipState(st, "illness");
    expect(st.seenModuleTips).toEqual(["settings"]);
    st = resetAllModuleTipsState(st);
    expect(st.seenModuleTips).toEqual([]);
  });
});

describe("ModuleTipBanner and SettingsQuickMap", () => {
  beforeEach(async () => {
    try {
      globalThis.localStorage?.clear?.();
    } catch {
      // Node 24 test env may not expose localStorage.clear
    }
    await i18n.changeLanguage("en");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  });

  it("shows a module tip once until Got it is clicked, then lets user reopen it", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <OnboardingProvider>
          <HydrateHelper />
          <ModuleTipBanner tipId="illness" />
        </OnboardingProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("Safe fever & medicine tracking"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Got it" }));

    await waitFor(() => {
      expect(
        screen.queryByText("Safe fever & medicine tracking"),
      ).not.toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: "Show guide tip again" }),
    );
    expect(
      await screen.findByText("Safe fever & medicine tracking"),
    ).toBeInTheDocument();
  });

  it("lets user jump to Settings tabs from SettingsQuickMap and dismiss it", async () => {
    const user = userEvent.setup();
    const onSelectTab = vi.fn();

    render(
      <MemoryRouter>
        <OnboardingProvider>
          <HydrateHelper />
          <SettingsQuickMap activeTab="children" onSelectTab={onSelectTab} />
        </OnboardingProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("Where everything lives"),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /Invite partner or caregiver/i }),
    );
    expect(onSelectTab).toHaveBeenCalledWith("members");

    await user.click(screen.getByRole("button", { name: "Got it" }));
    await waitFor(() => {
      expect(
        screen.queryByText("Where everything lives"),
      ).not.toBeInTheDocument();
    });
  });

  it("auto-checks Curhat via /api/children/:cid/curhat and lets users manually toggle checklist items", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/logs")) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/growth")) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/children/child-1/curhat")) {
        return new Response(
          JSON.stringify({ hasAnyEntry: true, entries: [], recentSummaryDates: [] }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const familyDetails: FamilyDetails = {
      id: "fam-1",
      name: "Keluarga Zoya",
      role: "mom",
      myRole: "mom",
      aiConsent: true,
      timezone: "Asia/Jakarta",
      timezones: ["Asia/Jakarta"],
      pumpingSideMode: "combined",
      quickBottleMl: [60, 90, 120],
      defaultChildId: "child-1",
      version: 1,
      members: [
        {
          id: "m-1",
          userId: "user-1",
          displayName: "Fadhil",
          role: "mom",
          isMe: true,
        },
      ],
      children: [
        {
          id: "child-1",
          name: "Zoya",
          sex: "female",
          dateOfBirth: "2026-12-12",
          birthWeightG: 3130,
          birthLengthMm: 495,
          birthHeadCircMm: 340,
          feedingMode: "mixed",
          milkTargetMode: "auto",
          milkTargetManualMl: null,
          version: 1,
        },
      ],
      deletedChildren: [],
    };

    render(
      <MemoryRouter>
        <OnboardingProvider>
          <HydrateHelper />
          <GettingStartedChecklist familyDetails={familyDetails} invites={[]} />
        </OnboardingProvider>
      </MemoryRouter>,
    );

    const curhatCheckbox = await screen.findByRole("checkbox", {
      name: "Try a 1-minute Curhat note",
    });
    expect(curhatCheckbox).toHaveAttribute("aria-checked", "true");

    // User can manually check & uncheck an unmet item like "Invite partner or caregiver"
    const inviteCheckbox = screen.getByRole("checkbox", {
      name: "Invite partner or caregiver",
    });
    expect(inviteCheckbox).toHaveAttribute("aria-checked", "false");

    await user.click(inviteCheckbox);
    await waitFor(() => {
      expect(inviteCheckbox).toHaveAttribute("aria-checked", "true");
    });

    await user.click(inviteCheckbox);
    await waitFor(() => {
      expect(inviteCheckbox).toHaveAttribute("aria-checked", "false");
    });
  });
});
