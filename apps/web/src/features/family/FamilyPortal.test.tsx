import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../lib/i18n";
import { FamilyPortal } from "./FamilyPortal";
import { ApiRequestError, apiRequest } from "./familyApi";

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
  dateOfBirth: "2026-01-15",
  birthWeightG: 3200,
  birthLengthMm: 495,
  birthHeadCircMm: 340,
  gestationalAgeWeeks: 39,
  gestationalAgeDays: 2,
  feedingMode: "mixed" as const,
  milkTargetMode: "auto" as const,
  milkTargetManualMl: null,
  allergiesNote: null,
  version: 1,
};

const familyDetailsFixture = {
  id: "fam-1",
  name: "Keluarga Kala",
  role: "mom" as const,
  myRole: "mom" as const,
  aiConsent: false,
  timezone: "Asia/Jakarta",
  timezones: ["Asia/Jakarta", "Asia/Makassar"],
  pumpingSideMode: "combined" as const,
  quickBottleMl: [60, 90, 120],
  defaultChildId: "child-1",
  version: 1,
  members: [
    {
      id: "mem-1",
      userId: "user-1",
      displayName: "Bunda Kala",
      role: "mom" as const,
      isMe: true,
    },
  ],
  children: [childFixture],
  deletedChildren: [],
};

describe("FamilyPortal", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("switches to sign-up, renders /terms and /privacy links, and caps password at 128 chars", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse(null));
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <FamilyPortal view="account" />
      </MemoryRouter>,
    );

    const signUpTab = await screen.findByRole("button", {
      name: "Create account",
    });
    await user.click(signUpTab);

    expect(
      screen.getByRole("link", { name: "Terms of Service" }),
    ).toHaveAttribute("href", "/terms");
    expect(
      screen.getByRole("link", { name: "Privacy Policy" }),
    ).toHaveAttribute("href", "/privacy");

    const passwordInput = screen.getByLabelText("Password");
    expect(passwordInput).toHaveAttribute("maxlength", "128");
    expect(passwordInput).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(passwordInput).toHaveAttribute("type", "text");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/get-session",
      expect.any(Object),
    );
  });

  it("handles profile update, reminder ignoreQuietHours, child creation, inline delete family, and revoke-sessions", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const parsedBody =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body: parsedBody });

      if (url === "/api/auth/get-session") {
        return jsonResponse({
          user: {
            id: "user-1",
            name: "Bunda Kala",
            email: "bunda@example.com",
          },
        });
      }
      if (url === "/api/me" && method === "GET") {
        return jsonResponse({ profile: { displayName: "Bunda Kala" } });
      }
      if (url === "/api/me" && method === "PATCH") {
        return jsonResponse({ ok: true });
      }
      if (url === "/api/families" && method === "GET") {
        return jsonResponse({
          items: [{ id: "fam-1", name: "Keluarga Kala", role: "mom" }],
        });
      }
      if (url === "/api/families/deleted") {
        return jsonResponse({ items: [] });
      }
      if (url === "/api/families/fam-1/select") {
        return jsonResponse({});
      }
      if (url === "/api/families/fam-1" && method === "GET") {
        return jsonResponse(familyDetailsFixture);
      }
      if (url === "/api/families/fam-1" && method === "DELETE") {
        return jsonResponse({});
      }
      if (url === "/api/families/fam-1/invites") {
        return jsonResponse({ items: [] });
      }
      if (url === "/api/reminders?familyId=fam-1" && method === "GET") {
        return jsonResponse({
          vapidPublicKey: null,
          pushEnabled: false,
          settings: [
            {
              childId: "child-1",
              childName: "Kala",
              kind: "feed_interval",
              enabled: false,
              intervalHours: 3,
              quietStart: "22:00",
              quietEnd: "06:00",
              ignoreQuietHours: false,
              hideDetails: true,
            },
            {
              childId: "child-1",
              childName: "Kala",
              kind: "medicine",
              enabled: true,
              intervalHours: null,
              quietStart: "22:00",
              quietEnd: "06:00",
              ignoreQuietHours: false,
              hideDetails: true,
            },
          ],
        });
      }
      if (url === "/api/reminders" && method === "PUT") {
        return jsonResponse({});
      }
      if (url === "/api/families/fam-1/children" && method === "POST") {
        return jsonResponse({ id: "child-2" }, 201);
      }
      if (url === "/api/auth/revoke-sessions" || url === "/api/auth/sign-out") {
        return jsonResponse({});
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <FamilyPortal view="settings" />
      </MemoryRouter>,
    );

    const accountTab = await screen.findByRole("tab", {
      name: "Preferences & Account",
    });
    await user.click(accountTab);

    const displayNameInput = await screen.findByLabelText("Display name");
    await user.clear(displayNameInput);
    await user.type(displayNameInput, "Ibu Kala");
    await user.click(screen.getByRole("button", { name: "Save my profile" }));

    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url === "/api/me" &&
            call.method === "PATCH" &&
            (call.body as { displayName?: string }).displayName === "Ibu Kala",
        ),
      ).toBe(true),
    );

    await user.click(
      screen.getByRole("tab", { name: "Routines & Quick Log" }),
    );
    expect(screen.queryByText(/Medicine schedule/)).not.toBeInTheDocument();
    const enabledCheckbox = await screen.findByLabelText("Enabled");
    await user.click(enabledCheckbox);
    const saveButtons = screen.getAllByRole("button", { name: "Save" });
    await user.click(saveButtons[0]!);

    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url === "/api/reminders" &&
            call.method === "PUT" &&
            (
              call.body as {
                settings: Array<{
                  enabled: boolean;
                  childName?: string;
                }>;
              }
            ).settings[0]?.enabled === true &&
            !("childName" in (call.body as { settings: Array<object> }).settings[0]!),
        ),
      ).toBe(true),
    );

    await user.click(screen.getByRole("tab", { name: "Children" }));
    await user.click(screen.getByRole("button", { name: "+ Add child" }));
    await user.type(screen.getByLabelText("Child’s name"), "Raka");
    await user.click(screen.getByLabelText("Date of birth"));
    await user.click(screen.getByRole("button", { name: "Today" }));
    await user.type(screen.getByLabelText("Birth weight (grams)"), "3100");
    await user.type(screen.getByLabelText("Birth length (cm)"), "48.5");
    await user.click(screen.getByRole("combobox", { name: "Feeding mode" }));
    await user.click(screen.getByRole("option", { name: "Breastmilk only" }));
    await user.type(screen.getByLabelText("Gestational age (weeks)"), "38");
    await user.type(screen.getByLabelText("Allergies note"), "Egg");
    await user.click(screen.getByRole("button", { name: "Save profile" }));

    await waitFor(() => {
      const childCreate = calls.find(
        (call) =>
          call.url === "/api/families/fam-1/children" && call.method === "POST",
      );
      expect(childCreate?.body).toMatchObject({
        name: "Raka",
        birthWeightG: 3100,
        birthLengthMm: 485,
        feedingMode: "breastmilk",
        gestationalAgeWeeks: 38,
        allergiesNote: "Egg",
      });
    });

    const promptSpy = vi.spyOn(window, "prompt");
    await user.click(
      screen.getByRole("tab", { name: "Preferences & Account" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete family" }));
    const confirmInput = screen.getByLabelText(
      "Type the family name to temporarily delete it:",
    );
    await user.type(confirmInput, "Keluarga Kala");
    await user.click(screen.getByRole("button", { name: "Delete family" }));

    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url === "/api/families/fam-1" &&
            call.method === "DELETE" &&
            (call.body as { confirmName?: string }).confirmName ===
              "Keluarga Kala",
        ),
      ).toBe(true),
    );
    expect(promptSpy).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Log out from all devices" }),
    );
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url === "/api/auth/revoke-sessions" && call.method === "POST",
        ),
      ).toBe(true),
    );
  });

  it("renders HealthRecords when view is health", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/get-session") {
        return jsonResponse({
          user: { id: "user-1", name: "Bunda", email: "b@example.com" },
        });
      }
      if (url === "/api/me") {
        return jsonResponse({ profile: { displayName: "Bunda" } });
      }
      if (url === "/api/families") {
        return jsonResponse({
          items: [{ id: "fam-1", name: "Keluarga Kala", role: "mom" }],
        });
      }
      if (url === "/api/families/deleted") return jsonResponse({ items: [] });
      if (url === "/api/families/fam-1/select") return jsonResponse({});
      if (url === "/api/families/fam-1") {
        return jsonResponse(familyDetailsFixture);
      }
      if (url === "/api/families/fam-1/invites") {
        return jsonResponse({ items: [] });
      }
      if (url === "/api/children/child-1/health-summary") {
        return jsonResponse({
          today: "2026-04-01",
          ageDays: 76,
          correctedAgeMonths: 2,
          correctedAgeRemainderDays: 15,
          isPremature: false,
          milkTarget: {
            targetMl: 700,
            mode: "auto",
            feedingMode: "mixed",
            ageMonths: 2,
            weightG: 5000,
            weightMeasuredAt: "2026-03-30",
            weightIsStale: false,
            rangeMinMl: 600,
            rangeMaxMl: 800,
            feedsPerDay: 8,
            suggestedPerFeedMl: 90,
            consumedMlToday: 300,
            feedingCountToday: 4,
            progressPercent: 43,
            disclaimer: "Reference only.",
          },
          wakeWindow: {
            windowMinMinutes: 60,
            windowMaxMinutes: 90,
            suggestedStart: null,
            suggestedEnd: null,
            typicalNapsPerDay: "4",
            typicalSleepHours: "14-16",
          },
        });
      }
      if (url === "/api/children/child-1/growth") {
        return jsonResponse({
          birthPoint: {
            measuredAt: "2026-01-15",
            weightG: 3200,
            lengthMm: 495,
            headCircMm: 340,
          },
          items: [],
        });
      }
      if (url === "/api/children/child-1/vaccines") {
        return jsonResponse({
          items: [],
          options: { DTP_SCHEDULE: "2-3-4", ROTA_PRODUCT: "RV1" },
          counts: { done: 0, total: 10, late: 0, optional: 0 },
          disclaimer: "Draft schedule.",
        });
      }
      if (url === "/api/children/child-1/milestones") {
        return jsonResponse({
          ageMonths: 2,
          isPremature: false,
          currentCheckpoint: 2,
          previousCheckpoint: null,
          items: [],
          skillLossInfo: "Seek help if skills are lost.",
        });
      }
      return jsonResponse({});
    });

    render(
      <MemoryRouter>
        <FamilyPortal view="health" />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { name: "Health" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("700 ml / day")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /AI Insights/i }),
    ).toBeInTheDocument();
  });

  it("opens AI Insights tab inside HealthRecords when view is ai-insights", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/get-session") {
        return jsonResponse({
          user: { id: "user-1", name: "Bunda", email: "b@example.com" },
        });
      }
      if (url === "/api/me") {
        return jsonResponse({ profile: { displayName: "Bunda" } });
      }
      if (url === "/api/families") {
        return jsonResponse({
          items: [{ id: "fam-1", name: "Keluarga Kala", role: "mom" }],
        });
      }
      if (url === "/api/families/deleted") return jsonResponse({ items: [] });
      if (url === "/api/families/fam-1/select") return jsonResponse({});
      if (url === "/api/families/fam-1") {
        return jsonResponse(familyDetailsFixture);
      }
      if (url === "/api/families/fam-1/invites") {
        return jsonResponse({ items: [] });
      }
      if (url === "/api/children/child-1/health-summary") {
        return jsonResponse({
          today: "2026-04-01",
          ageDays: 76,
          correctedAgeMonths: 2,
          correctedAgeRemainderDays: 15,
          isPremature: false,
          milkTarget: {
            targetMl: 700,
            mode: "auto",
            feedingMode: "mixed",
            ageMonths: 2,
            weightG: 5000,
            weightMeasuredAt: "2026-03-30",
            weightIsStale: false,
            rangeMinMl: 600,
            rangeMaxMl: 800,
            feedsPerDay: 8,
            suggestedPerFeedMl: 90,
            consumedMlToday: 300,
            feedingCountToday: 4,
            progressPercent: 43,
            disclaimer: "Reference only.",
          },
          wakeWindow: {
            windowMinMinutes: 60,
            windowMaxMinutes: 90,
            suggestedStart: null,
            suggestedEnd: null,
            typicalNapsPerDay: "4",
            typicalSleepHours: "14-16",
          },
        });
      }
      if (url === "/api/children/child-1/growth") {
        return jsonResponse({
          birthPoint: {
            measuredAt: "2026-01-15",
            weightG: 3200,
            lengthMm: 495,
            headCircMm: 340,
          },
          items: [],
        });
      }
      if (url === "/api/children/child-1/vaccines") {
        return jsonResponse({
          items: [],
          options: { DTP_SCHEDULE: "2-3-4", ROTA_PRODUCT: "RV1" },
          counts: { done: 0, total: 10, late: 0, optional: 0 },
          disclaimer: "Draft schedule.",
        });
      }
      if (url === "/api/children/child-1/milestones") {
        return jsonResponse({
          ageMonths: 2,
          isPremature: false,
          currentCheckpoint: 2,
          previousCheckpoint: null,
          items: [],
          skillLossInfo: "Seek help if skills are lost.",
        });
      }
      if (url === "/api/children/child-1/insights") {
        return jsonResponse({
          childId: "child-1",
          consentEnabled: false,
          week: {
            start: "2026-03-25",
            end: "2026-03-31",
            daysWithLogs: 4,
            feeding: {
              bottleSessions: 5,
              bottleMl: 450,
              breastfeedingSessions: 6,
              pumpingSessions: 2,
              pumpingMl: 180,
            },
            sleep: {
              sessions: 8,
              totalMinutes: 600,
              naps: 5,
              nights: 3,
            },
            mpasiMeals: 0,
            growth: {
              measurementCount: 1,
              weightChangeG: 120,
              lengthChangeMm: null,
            },
          },
          insights: [],
        });
      }
      return jsonResponse({});
    });

    render(
      <MemoryRouter>
        <FamilyPortal view="ai-insights" />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { name: /AI Insights/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Insights and suggestions" }),
    ).toBeInTheDocument();
  });

  it("opens Terms and Privacy in a popup modal during sign-up and renders Continue with Google when enabled", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth-providers") {
        return jsonResponse({ google: true });
      }
      return jsonResponse(null);
    });
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <FamilyPortal view="account" />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("button", { name: "Sign in with Google" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      screen.getByRole("button", { name: "Sign up with Google" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Terms of Service" }));

    expect(
      screen.getByRole("heading", { name: "Terms of Service" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/1\. Eligibility/i)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Privacy Policy" }));
    expect(
      screen.getByRole("heading", { name: "Privacy Policy" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/1\. Data we collect/i)).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    expect(screen.queryByText(/1\. Data we collect/i)).not.toBeInTheDocument();
  });

  it("shows legal consent gate for new Google users until accepted", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push({ url, method: init?.method ?? "GET" });
      if (url === "/api/auth/get-session") {
        return jsonResponse({
          user: {
            id: "google-user-1",
            name: "Ayah Raka",
            email: "raka@gmail.com",
          },
        });
      }
      if (url === "/api/me") {
        return jsonResponse({
          user: {
            id: "google-user-1",
            name: "Ayah Raka",
            email: "raka@gmail.com",
          },
          profile: { displayName: "Ayah Raka", onboardingState: null },
          memberships: [],
          consentRequired: true,
          hasPassword: false,
        });
      }
      if (url === "/api/me/consent") {
        return jsonResponse({ ok: true, consentRequired: false });
      }
      if (url === "/api/families" || url === "/api/families/deleted") {
        return jsonResponse({ items: [] });
      }
      return jsonResponse({});
    });
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <FamilyPortal view="today" />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { name: "Welcome, Ayah Raka" }),
    ).toBeInTheDocument();
    expect(screen.getByText("raka@gmail.com")).toBeInTheDocument();

    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(3);
    for (const box of checkboxes) {
      await user.click(box);
    }

    await user.click(screen.getByRole("button", { name: "Agree & continue" }));

    await waitFor(() => {
      expect(calls).toContainEqual({ url: "/api/me/consent", method: "POST" });
      expect(calls).toContainEqual({ url: "/api/families", method: "GET" });
    });
  });

  it("alerts unregistered Google users and switches to Create account on signup_disabled", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth-providers") {
        return jsonResponse({ google: true });
      }
      return jsonResponse(null);
    });

    render(
      <MemoryRouter initialEntries={["/account?error=signup_disabled"]}>
        <FamilyPortal view="account" />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("alert"),
    ).toHaveTextContent(/No FamilyCradle account was found/i);
    expect(
      await screen.findByRole("button", { name: "Sign up with Google" }),
    ).toBeInTheDocument();
  });

  it("extracts nested error.code from FamilyCradle API errors in apiRequest", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "ACTIVE_TIMERS",
            message: "Stop running timers before disabling this module.",
          },
        },
        409,
      ),
    );

    await expect(
      apiRequest("/api/families/fam-1", "PATCH", { enabledModules: ["bottle"] }),
    ).rejects.toMatchObject({
      status: 409,
      code: "ACTIVE_TIMERS",
      message: "Stop running timers before disabling this module.",
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "ACTIVE_TIMERS",
            message: "Active timers",
          },
        },
        409,
      ),
    );
    try {
      await apiRequest("/api/families/fam-1", "PATCH", {});
      expect.unreachable();
    } catch (caught) {
      expect(caught).toBeInstanceOf(ApiRequestError);
      expect((caught as ApiRequestError).code).toBe("ACTIVE_TIMERS");
    }
  });
});
