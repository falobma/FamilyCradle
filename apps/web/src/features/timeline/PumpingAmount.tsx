import { useState } from "react";
import { incrementPumpingAmount } from "./journalHelpers";

export function PumpingAmount({
  name,
  label,
  initialValue,
  maximum,
}: {
  name: string;
  label: string;
  initialValue: number;
  maximum: number;
}) {
  const [value, setValue] = useState(String(initialValue));
  return (
    <div>
      <label>
        {label}
        <input
          name={name}
          type="number"
          min="0"
          max={maximum}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <div className="journal-dbf-increments">
        {[5, 10].map((increment) => {
          const next = incrementPumpingAmount(value, increment, maximum);
          return (
            <button
              key={increment}
              type="button"
              className="journal-sleep-shortcut"
              disabled={next === null}
              aria-label={`${label} +${increment} ml`}
              onClick={() => {
                if (next !== null) setValue(next);
              }}
            >
              +{increment} ml
            </button>
          );
        })}
      </div>
    </div>
  );
}
