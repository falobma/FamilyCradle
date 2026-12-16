import { useTranslation } from "react-i18next";

export const POOP_COLOR_SWATCHES = [
  { value: "kuning", hex: "#F4DF4E", border: "#D5BF28", darkCheck: true },
  { value: "coklat", hex: "#9E682E", border: "#7D4F1E", darkCheck: false },
  { value: "hijau", hex: "#9FA842", border: "#7E862D", darkCheck: false },
  { value: "pucat_putih", hex: "#F6F1BA", border: "#CFC78E", darkCheck: true },
  { value: "hitam", hex: "#2A2826", border: "#11100F", darkCheck: false },
  { value: "merah", hex: "#BE2B20", border: "#911C13", darkCheck: false },
] as const;

export const POOP_TEXTURE_OPTIONS = [
  "normal",
  "lembek",
  "cair",
  "keras",
] as const;

export function PoopSelectorFields({
  color,
  onColorChange,
  consistency,
  onConsistencyChange,
  showWarning,
  quickSaveHint = false,
  includeHiddenInputs = false,
  showTexture = true,
  headerHint,
}: {
  color: string;
  onColorChange: (next: string) => void;
  consistency: string;
  onConsistencyChange: (next: string) => void;
  showWarning: boolean;
  quickSaveHint?: boolean;
  includeHiddenInputs?: boolean;
  showTexture?: boolean;
  headerHint?: string | undefined;
}) {
  const { t } = useTranslation();

  return (
    <div className="poop-visual-fields">
      {includeHiddenInputs && (
        <>
          <input type="hidden" name="color" value={color} />
          <input type="hidden" name="consistency" value={consistency} />
        </>
      )}
      <div className="poop-color-section">
        <div className="poop-header-row">
          <span className="poop-section-label">
            {t("poopColorOptional", "Warna (opsional)")}
          </span>
          {headerHint && <span className="poop-header-hint">{headerHint}</span>}
        </div>
        <div
          className="poop-swatch-row"
          role="group"
          aria-label={t("poopColorOptional", "Warna (opsional)")}
        >
          {POOP_COLOR_SWATCHES.map((swatch) => {
            const active = color === swatch.value;
            const label = t(`diaperColor_${swatch.value}`);
            return (
              <button
                key={swatch.value}
                type="button"
                className={`poop-swatch-btn ${active ? "is-selected" : ""}`}
                aria-label={label}
                title={label}
                aria-pressed={active}
                onClick={() => onColorChange(active ? "" : swatch.value)}
              >
                <span
                  className="poop-swatch-circle"
                  style={{
                    backgroundColor: swatch.hex,
                    borderColor: swatch.border,
                  }}
                >
                  {active && (
                    <svg
                      viewBox="0 0 16 16"
                      width="15"
                      height="15"
                      fill="none"
                      aria-hidden="true"
                      className="poop-swatch-check"
                    >
                      <path
                        d="M3.5 8.5L6.5 11.5L12.5 4.5"
                        stroke={swatch.darkCheck ? "#3D2A1E" : "#FFFFFF"}
                        strokeWidth="2.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </span>
                <span className="poop-swatch-name">{label}</span>
              </button>
            );
          })}
        </div>
        <p className="poop-kia-note">
          <svg
            viewBox="0 0 16 16"
            width="13"
            height="13"
            fill="none"
            aria-hidden="true"
            className="poop-kia-icon"
          >
            <circle
              cx="8"
              cy="8"
              r="6.5"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <path
              d="M8 7.2V11"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <circle cx="8" cy="5" r="0.85" fill="currentColor" />
          </svg>
          <span>
            {t(
              "poopKiaPaleNote",
              "Pucat = no. 1–3 pada kartu warna tinja Buku KIA",
            )}
          </span>
        </p>
        {showWarning && (
          <p className="portal-message portal-error" role="note">
            {t("diaperColorWarning")}
          </p>
        )}
      </div>

      {showTexture && (
        <div className="poop-texture-section">
          <span className="poop-section-label">
            {quickSaveHint
              ? t("poopTextureTapToSave", "Tekstur (ketuk untuk menyimpan)")
              : t("consistency")}
          </span>
          <div
            className={`poop-texture-grid ${quickSaveHint ? "" : "is-compact"}`}
            role="group"
            aria-label={t("consistency")}
          >
            {POOP_TEXTURE_OPTIONS.map((opt) => {
              const active = consistency === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  className={`poop-texture-card ${active ? "is-selected" : ""}`}
                  aria-pressed={active}
                  onClick={() =>
                    onConsistencyChange(!quickSaveHint && active ? "" : opt)
                  }
                >
                  {t(`consistency_${opt}`)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
