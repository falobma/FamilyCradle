import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../lib/i18n";
import { OptionSelector } from "./OptionSelector";

describe("OptionSelector", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("opens options, selects a new value, and submits via FormData", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(Object.fromEntries(new FormData(event.currentTarget)));
        }}
      >
        <label>
          Measurement place
          <OptionSelector defaultValue="home" name="place">
            <option value="home">Home</option>
            <option value="posyandu">Posyandu</option>
            <option value="hospital">Hospital</option>
          </OptionSelector>
        </label>
        <button type="submit">Save</button>
      </form>,
    );

    const trigger = screen.getByRole("combobox", { name: "Measurement place" });
    expect(trigger).toHaveTextContent("Home");

    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Posyandu" }));
    expect(trigger).toHaveTextContent("Posyandu");

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledWith({ place: "posyandu" });
  });

  it("shows search input for long option lists and filters items", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <OptionSelector
        aria-label="Amount (ml)"
        value="30"
        onChange={onChange}
      >
        {Array.from({ length: 15 }, (_, idx) => {
          const ml = String((idx + 1) * 10);
          return (
            <option key={ml} value={ml}>
              {ml} ml
            </option>
          );
        })}
      </OptionSelector>,
    );

    await user.click(screen.getByRole("combobox", { name: "Amount (ml)" }));
    const search = screen.getByRole("searchbox");
    await user.type(search, "120");
    expect(screen.getByRole("option", { name: "120 ml" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "30 ml" })).toBeNull();

    await user.click(screen.getByRole("option", { name: "120 ml" }));
    expect(onChange).toHaveBeenCalledWith("120");
  });
});
