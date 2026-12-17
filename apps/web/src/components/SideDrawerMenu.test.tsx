import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "../lib/i18n";
import { clearOfflineCache, saveFamilySnapshot } from "../lib/offlineCache";
import { SideDrawerMenu } from "./SideDrawerMenu";
import type { TopbarChild } from "./TopbarChildPill";

const child: TopbarChild = {
  id: "01950000-0000-7000-8000-000000000001",
  name: "Baby Zoya",
  sex: "female",
  dateOfBirth: "2026-08-05",
};

describe("SideDrawerMenu", () => {
  afterEach(async () => {
    cleanup();
    await clearOfflineCache();
  });

  it("renders personal baby header, 2 AM night controls, and parent footer", async () => {
    await i18n.changeLanguage("en");
    const onClose = vi.fn();
    const onChangeTheme = vi.fn();
    const onToggleDimScreen = vi.fn();
    const onChangeLanguage = vi.fn();
    const onSignOut = vi.fn();

    render(
      <MemoryRouter initialEntries={["/health/illness"]}>
        <SideDrawerMenu
          open
          onClose={onClose}
          signedIn
          activeChild={child}
          familyId="fam-1"
          familyTimezone="Asia/Jakarta"
          role="mom"
          theme="light"
          onChangeTheme={onChangeTheme}
          dimScreen={false}
          onToggleDimScreen={onToggleDimScreen}
          onChangeLanguage={onChangeLanguage}
          onSignOut={onSignOut}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Baby Zoya")).toBeTruthy();
    expect(screen.getByText(/Bunda/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Health hub/i })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Settings & family/i }),
    ).toBeTruthy();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Toggle dark theme/i }));
    expect(onChangeTheme).toHaveBeenCalledWith("dark");

    await user.click(screen.getByRole("button", { name: /Dim screen/i }));
    expect(onToggleDimScreen).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "ID" }));
    expect(onChangeLanguage).toHaveBeenCalledWith("id");

    await user.click(screen.getByRole("button", { name: /Sign out/i }));
    expect(onClose).toHaveBeenCalled();
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it("hides parent settings and shows caregiver notice for caregiver role", async () => {
    await i18n.changeLanguage("en");

    render(
      <MemoryRouter>
        <SideDrawerMenu
          open
          onClose={vi.fn()}
          signedIn
          activeChild={child}
          familyId="fam-1"
          role="caregiver"
          theme="dark"
          onChangeTheme={vi.fn()}
          dimScreen
          onToggleDimScreen={vi.fn()}
          onChangeLanguage={vi.fn()}
          onSignOut={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", { name: /Settings & family/i }),
    ).toBeNull();
    expect(
      screen.getByText(/Caregiver mode: Family settings are hidden/i),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sign out/i })).toBeTruthy();
  });

  it("respects enabledModules and renders live glance badges from cached snapshot", async () => {
    await i18n.changeLanguage("en");
    const nowIso = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString();
    await saveFamilySnapshot("fam-badges", {
      rev: 1,
      medicinePlans: [],
      schedules: [],
      checks: [],
      entries: [
        {
          id: "med-1",
          childId: child.id,
          type: "medicine",
          startedAt: nowIso,
          details: { name: "Paracetamol", nextDoseInHours: 4 },
        },
        {
          id: "pump-1",
          childId: child.id,
          type: "pumping",
          startedAt: nowIso,
          amountMl: 420,
          details: {},
        },
      ],
    });

    render(
      <MemoryRouter>
        <SideDrawerMenu
          open
          onClose={vi.fn()}
          signedIn
          activeChild={child}
          familyId="fam-badges"
          familyTimezone="Asia/Jakarta"
          role="dad"
          enabledModules={["illness", "pumping"]}
          theme="light"
          onChangeTheme={vi.fn()}
          dimScreen={false}
          onToggleDimScreen={vi.fn()}
          onChangeLanguage={vi.fn()}
          onSignOut={vi.fn()}
        />
      </MemoryRouter>,
    );

    // MPASI disabled -> hidden
    expect(screen.queryByText(/MPASI & allergens/i)).toBeNull();

    // Live badges hydrate from snapshot
    await waitFor(() => {
      expect(screen.getByText("1 due")).toBeTruthy();
      expect(screen.getByText("420 ml")).toBeTruthy();
    });
  });
});
