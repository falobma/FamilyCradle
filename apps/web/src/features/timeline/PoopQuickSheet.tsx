import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIcon } from "../../components/ActivityIcon";
import type { Child } from "./journalHelpers";
import { localDateTimeInput } from "./journalHelpers";
import { PoopSelectorFields } from "./PoopSelectorFields";
import { TimeFieldPicker } from "./TimeFieldPicker";

export function PoopQuickSheet({
  open,
  child,
  busy,
  onClose,
  onSave,
}: {
  open: boolean;
  child: Child | undefined;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: {
    color?: string;
    consistency?: string;
    startedAt: string;
  }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [color, setColor] = useState("");
  const [consistency, setConsistency] = useState("");
  const [timeValue, setTimeValue] = useState(() =>
    localDateTimeInput(new Date()),
  );
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setColor("");
      setConsistency("");
      setTimeValue(localDateTimeInput(new Date()));
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const showWarning = (() => {
    if (color === "merah" || color === "pucat_putih") return true;
    if (color !== "hitam") return false;
    if (!child) return true;
    const entryDay = timeValue.slice(0, 10);
    const ageDays = Math.floor(
      (Date.parse(`${entryDay}T00:00:00Z`) -
        Date.parse(`${child.dateOfBirth}T00:00:00Z`)) /
        86_400_000,
    );
    return ageDays > 5;
  })();

  async function handleTextureTap(nextTexture: string) {
    if (busy) return;
    setConsistency(nextTexture);
    await onSave({
      ...(color ? { color } : {}),
      consistency: nextTexture,
      startedAt: new Date(timeValue).toISOString(),
    });
  }

  return (
    <dialog
      ref={dialogRef}
      className="journal-detail-dialog poop-quick-sheet"
      aria-labelledby="poop-quick-sheet-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="poop-quick-sheet-inner">
          <div className="poop-quick-sheet-handle" aria-hidden="true" />
          <header className="poop-quick-sheet-header">
            <div className="poop-quick-sheet-title-wrap">
              <span
                className="quick-activity-icon is-diaper"
                aria-hidden="true"
              >
                <ActivityIcon kind="diaper" size={20} />
              </span>
              <h3 id="poop-quick-sheet-title">
                {child
                  ? t("poopSheetTitle", {
                      defaultValue: "Pup {{name}} seperti apa?",
                      name: child.name,
                    })
                  : t("poopSheetTitleGeneric", "Pup si kecil seperti apa?")}
              </h3>
            </div>
            <button
              type="button"
              className="poop-sheet-close"
              aria-label={t("close")}
              onClick={onClose}
            >
              ✕
            </button>
          </header>

          <PoopSelectorFields
            color={color}
            onColorChange={setColor}
            consistency={consistency}
            onConsistencyChange={(next) => void handleTextureTap(next)}
            showWarning={showWarning}
            quickSaveHint
          />

          <div className="poop-quick-sheet-footer">
            <TimeFieldPicker
              name="poopTime"
              value={timeValue}
              onChange={setTimeValue}
              compactToggleLabel={t("otherTimeLink", "jam lain")}
            />
          </div>
        </div>
      )}
    </dialog>
  );
}
