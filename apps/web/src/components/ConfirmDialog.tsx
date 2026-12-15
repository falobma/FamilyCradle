import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

export type ConfirmDialogState = {
  title?: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
};

export function ConfirmDialog({
  state,
  busy = false,
  onClose,
}: {
  state: ConfirmDialogState | null;
  busy?: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (state && !dialog.open) dialog.showModal();
    else if (!state && dialog.open) dialog.close();
  }, [state]);

  return (
    <dialog
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
      className="journal-detail-dialog confirm-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      ref={dialogRef}
    >
      {state && (
        <div className="confirm-dialog-body">
          <h2 id="confirm-dialog-title">
            {state.title ?? t("confirmAction")}
          </h2>
          <p id="confirm-dialog-message" className="confirm-dialog-message">
            {state.message}
          </p>
          <footer className="confirm-dialog-actions">
            <button
              className="portal-secondary"
              disabled={busy}
              onClick={onClose}
              type="button"
            >
              {t("cancel")}
            </button>
            <button
              className={
                state.danger ? "portal-danger-button" : "portal-primary"
              }
              disabled={busy}
              onClick={() => {
                const fn = state.onConfirm;
                onClose();
                void fn();
              }}
              type="button"
            >
              {state.confirmLabel ?? t("confirm")}
            </button>
          </footer>
        </div>
      )}
    </dialog>
  );
}
