import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIcon } from "../../components/ActivityIcon";
import { types } from "./journalHelpers";

export function ActivityPickerDialog({
  dialogRef,
  open,
  labels,
  onClose,
  onPick,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  open: boolean;
  labels: Record<string, string>;
  onClose: () => void;
  onPick: (type: (typeof types)[number]) => void;
}) {
  const { t } = useTranslation();

  return (
    <dialog
      aria-labelledby="journal-picker-title"
      className="journal-detail-dialog journal-picker-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      ref={dialogRef}
    >
      {open && (
        <div className="journal-sheet">
          <div className="journal-form-header">
            <h3 id="journal-picker-title">{t("pickActivityTitle")}</h3>
            <button
              aria-label={t("close")}
              className="journal-detail-close"
              onClick={onClose}
              type="button"
            >
              ×
            </button>
          </div>
          <div className="journal-picker-grid">
            {types.map((type) => (
              <button
                className={`portal-secondary journal-action-${type}`}
                key={type}
                type="button"
                onClick={() => {
                  onClose();
                  onPick(type);
                }}
              >
                <span className="journal-action-icon" aria-hidden="true">
                  <ActivityIcon kind={type} size={18} />
                </span>
                {labels[type]}
              </button>
            ))}
          </div>
        </div>
      )}
    </dialog>
  );
}
