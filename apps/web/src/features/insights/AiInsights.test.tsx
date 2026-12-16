import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "../../lib/i18n";
import { AiInsights } from "./AiInsights";

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const baseWeek = {
  start: "2026-03-09",
  end: "2026-03-15",
  daysWithLogs: 5,
  feeding: {
    bottleSessions: 12,
    bottleMl: 1400,
    breastfeedingSessions: 6,
    pumpingSessions: 4,
    pumpingMl: 480,
  },
  sleep: {
    sessions: 14,
    totalMinutes: 4200,
    naps: 7,
    nights: 7,
  },
  mpasiMeals: 10,
  growth: {
    measurementCount: 1,
    weightChangeG: 120,
    lengthChangeMm: 5,
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AiInsights", () => {
  it("shows weekly quota, renders model and input/output/thinking tokens at the bottom of insight cards, and updates quota on success", async () => {
    await i18n.changeLanguage("en");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (
        url === "/api/children/child-1/insights" &&
        (!init || init.method === "GET")
      ) {
        return jsonResponse({
          childId: "child-1",
          consentEnabled: true,
          weeklyQuota: {
            used: 2,
            limit: 10,
            remaining: 8,
            resetsAt: "2026-03-22T17:00:00.000Z",
          },
          week: baseWeek,
          insights: [],
        });
      }
      if (url === "/api/children/child-1/insights" && init?.method === "POST") {
        return jsonResponse({
          id: "insight-1",
          kind: "pattern",
          model: "openai/gpt-6-luna",
          content: {
            headline: "Feeding rhythm looks steady",
            highlights: [],
            suggestions: [],
            askYourDoctor: [],
          },
          createdAt: "2026-03-16T12:00:00.000Z",
          feedback: null,
          tokenUsage: {
            prompt: 1250,
            completion: 340,
            thinking: 185,
            total: 1590,
          },
          cached: false,
          weeklyQuota: {
            used: 3,
            limit: 10,
            remaining: 7,
            resetsAt: "2026-03-22T17:00:00.000Z",
          },
        });
      }
      return jsonResponse({});
    });

    render(
      <AiInsights
        children={[{ id: "child-1", name: "Aira" }]}
        defaultChildId="child-1"
        consentEnabled
        onOpenSettings={vi.fn()}
      />,
    );

    expect(
      await screen.findByText("8 of 10 AI insights left this week"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/2 used · Only successful insights count · Resets/),
    ).toBeInTheDocument();

    const generateButtons = screen.getAllByRole("button", {
      name: "Generate insight",
    });
    fireEvent.click(generateButtons[0]!);

    expect(
      await screen.findByText("Feeding rhythm looks steady"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("7 of 10 AI insights left this week"),
    ).toBeInTheDocument();

    const article = screen
      .getByText("Feeding rhythm looks steady")
      .closest("article");
    expect(article).not.toBeNull();
    const footer = article!.querySelector("footer.ai-insight-footer");
    expect(footer).not.toBeNull();
    expect(article!.lastElementChild).toBe(footer);
    expect(footer).toHaveTextContent("Model: openai/gpt-6-luna");
    expect(footer).toHaveTextContent(
      "Tokens — Input: 1,250 · Output: 340 · Thinking: 185",
    );
  });

  it("disables generate buttons and displays a notice when the weekly family limit is reached", async () => {
    await i18n.changeLanguage("en");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        childId: "child-1",
        consentEnabled: true,
        weeklyQuota: {
          used: 10,
          limit: 10,
          remaining: 0,
          resetsAt: "2026-03-22T17:00:00.000Z",
        },
        week: baseWeek,
        insights: [],
      }),
    );

    render(
      <AiInsights
        children={[{ id: "child-1", name: "Aira" }]}
        defaultChildId="child-1"
        consentEnabled
        onOpenSettings={vi.fn()}
      />,
    );

    expect(
      await screen.findByText("0 of 10 AI insights left this week"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Your family has reached the weekly limit of 10 successful AI insights/,
      ),
    ).toBeInTheDocument();
    for (const button of screen.getAllByRole("button", {
      name: "Generate insight",
    })) {
      expect(button).toBeDisabled();
    }
  });
});
