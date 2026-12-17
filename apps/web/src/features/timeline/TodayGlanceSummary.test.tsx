import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import i18n from "../../lib/i18n";
import { TodayGlanceSummary } from "./TodayGlanceSummary";

describe("TodayGlanceSummary", () => {
  it("labels a suggested wake window as upcoming, current, or past", async () => {
    await i18n.changeLanguage("en");
    const renderSummary = (serverNow: number) => (
      <MemoryRouter>
        <TodayGlanceSummary
          visible
          serverNow={serverNow}
          childrenList={[]}
          labels={{}}
          dayEntries={[]}
          currentHealthSummary={{
            milkTarget: {
              targetMl: 500,
              consumedMlToday: 0,
              feedingCountToday: 0,
              progressPercent: 0,
              feedingMode: "mixed",
            },
            wakeWindow: {
              windowMinMinutes: 60,
              windowMaxMinutes: 90,
              suggestedStart: "2026-06-15T10:00:00Z",
              suggestedEnd: "2026-06-15T10:30:00Z",
            },
          }}
          bottleMl={0}
          latestBottle={undefined}
          latestSleep={undefined}
          latestCompletedSleep={undefined}
          sleepTotal={0}
          latestBreastfeed={undefined}
          wetCount={0}
          pupCount={0}
          latestPup={undefined}
          pumpTotal={0}
          pumpingCount={0}
          nextMedicine={undefined}
          nextMedicineAt={null}
          handoverEntries={[]}
          formatTime={() => "10:00"}
          formatTimeAgo={() => ""}
          breastfeedSummary={() => ""}
          detailSummary={() => ""}
          onSelectEntry={vi.fn()}
        />
      </MemoryRouter>
    );
    const { rerender } = render(
      renderSummary(Date.parse("2026-06-15T09:00:00Z")),
    );
    expect(screen.getByText(/Upcoming ·/)).toBeInTheDocument();
    rerender(renderSummary(Date.parse("2026-06-15T10:15:00Z")));
    expect(screen.getByText(/Current window ·/)).toBeInTheDocument();
    rerender(renderSummary(Date.parse("2026-06-15T11:00:00Z")));
    expect(screen.getByText(/Window passed ·/)).toBeInTheDocument();
  });

  it("opens the matching log form from the glance category popup", async () => {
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

    const onLogActivity = vi.fn();
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <TodayGlanceSummary
          visible
          serverNow={Date.parse("2026-06-15T10:00:00Z")}
          childrenList={[]}
          labels={{ bottle: "Bottle", diaper: "Diaper" }}
          dayEntries={[]}
          currentHealthSummary={null}
          bottleMl={120}
          latestBottle={undefined}
          latestSleep={undefined}
          latestCompletedSleep={undefined}
          sleepTotal={0}
          latestBreastfeed={undefined}
          wetCount={0}
          pupCount={0}
          latestPup={undefined}
          pumpTotal={0}
          pumpingCount={0}
          nextMedicine={undefined}
          nextMedicineAt={null}
          handoverEntries={[]}
          formatTime={() => "10:00"}
          formatTimeAgo={() => ""}
          breastfeedSummary={() => ""}
          detailSummary={() => ""}
          onSelectEntry={vi.fn()}
          onLogActivity={onLogActivity}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: /Bottle total/i }));
    await user.click(screen.getByRole("button", { name: "+ Bottle" }));
    expect(onLogActivity).toHaveBeenCalledWith("bottle");
  });
});
