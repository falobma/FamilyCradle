import { useState } from "react";
import { incrementPumpingAmount } from "./journalHelpers";

const COMBINED_PRESETS = [30, 60, 90, 120, 150, 180];
const SIDE_PRESETS = [20, 40, 60, 80, 100];

export function PumpingAmount({
  name,
  label,
  initialValue,
  maximum,
  compact = false,
  onValueChange,
}: {
  name: string;
  label: string;
  initialValue: number;
  maximum: number;
  compact?: boolean;
  onValueChange?: (val: number) => void;
}) {
  const [value, setValue] = useState(String(initialValue));
  const numericVal = Math.max(0, Number(value) || 0);
  const presets = compact ? SIDE_PRESETS : COMBINED_PRESETS;

  function commit(nextStr: string) {
    setValue(nextStr);
    onValueChange?.(Math.max(0, Number(nextStr) || 0));
  }

  function stepBy(delta: number) {
    if (delta < 0) {
      const next = Math.max(0, numericVal + delta);
      commit(String(next));
      return;
    }
    const next = incrementPumpingAmount(value, delta, maximum);
    if (next !== null) commit(next);
  }

  return (
    <div className={`pump-amount-card ${compact ? "is-compact" : ""}`}>
      <span className="pump-amount-label">{label}</span>

      <div className="pump-stepper-row">
        {!compact && (
          <button
            type="button"
            className="pump-step-btn"
            disabled={numericVal <= 0}
            aria-label={`${label} -10 ml`}
            onClick={() => stepBy(-10)}
          >
            −10
          </button>
        )}
        <button
          type="button"
          className="pump-step-btn"
          disabled={numericVal <= 0}
          aria-label={`${label} -5 ml`}
          onClick={() => stepBy(-5)}
        >
          −5
        </button>

        <div className="pump-value-box">
          <input
            name={name}
            type="number"
            inputMode="numeric"
            min="0"
            max={maximum}
            aria-label={label}
            className="pump-value-input"
            value={value}
            onChange={(event) => commit(event.target.value)}
          />
          <span className="pump-value-unit" aria-hidden="true">
            ml
          </span>
        </div>

        <button
          type="button"
          className="pump-step-btn"
          disabled={incrementPumpingAmount(value, 5, maximum) === null}
          aria-label={`${label} +5 ml`}
          onClick={() => stepBy(5)}
        >
          +5
        </button>
        {!compact && (
          <button
            type="button"
            className="pump-step-btn"
            disabled={incrementPumpingAmount(value, 10, maximum) === null}
            aria-label={`${label} +10 ml`}
            onClick={() => stepBy(10)}
          >
            +10
          </button>
        )}
      </div>

      <div
        className="pump-preset-row"
        role="group"
        aria-label={`${label} presets`}
      >
        {presets.map((ml) => {
          const active = numericVal === ml;
          return (
            <button
              key={ml}
              type="button"
              className={`pump-preset-chip ${active ? "is-active" : ""}`}
              aria-pressed={active}
              onClick={() => commit(String(ml))}
            >
              {ml}
            </button>
          );
        })}
      </div>
    </div>
  );
}
