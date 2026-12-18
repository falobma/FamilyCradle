import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../lib/i18n";
import { DateFieldPicker } from "./DateFieldPicker";

describe("DateFieldPicker", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("opens calendar, enforces min/max bounds, selects a date, and submits via FormData", async () => {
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
          Measurement date
          <DateFieldPicker
            name="measuredAt"
            defaultValue="2026-04-10"
            min="2026-04-05"
            max="2026-04-12"
            required
          />
        </label>
        <button type="submit">Save</button>
      </form>,
    );

    const trigger = screen.getByRole("button", { name: /Measurement date/i });
    expect(trigger).toHaveTextContent("Apr 10, 2026");

    await user.click(trigger);

    // Out-of-bounds days should be disabled
    expect(screen.getByRole("button", { name: "Apr 4, 2026" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Apr 13, 2026" })).toBeDisabled();

    // In-bounds day should select and close
    await user.click(screen.getByRole("button", { name: "Apr 8, 2026" }));
    expect(trigger).toHaveTextContent("Apr 8, 2026");

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledWith({ measuredAt: "2026-04-08" });
  });

  it("supports quick month/year jump and clearing optional controlled dates", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <DateFieldPicker
        aria-label="Achieved on"
        value="2026-04-10"
        min="2025-01-01"
        max="2026-12-31"
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Achieved on" }));

    // Open month/year jump view
    await user.click(screen.getByRole("button", { name: /April 2026/i }));
    await user.click(screen.getByRole("button", { name: "2025" }));
    await user.click(screen.getByRole("button", { name: "Jun" }));

    // Pick June 15, 2025
    await user.click(screen.getByRole("button", { name: "Jun 15, 2025" }));
    expect(onChange).toHaveBeenCalledWith("2025-06-15");

    // Reopen and clear optional value
    await user.click(screen.getByRole("button", { name: "Achieved on" }));
    await user.click(screen.getByRole("button", { name: /Clear/i }));
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("blocks form submission and opens picker when required date is empty", async () => {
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
          Due date
          <DateFieldPicker name="dueDate" required />
        </label>
        <button type="submit">Save</button>
      </form>,
    );

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
