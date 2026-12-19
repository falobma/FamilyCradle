import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { OptionSelector } from "../../components/OptionSelector";
import { isParentRole } from "./familyApi";
import type { FamilyDetails, FamilySummary } from "./familyApi";

export function ProfileCard({
  displayNameDraft,
  busy,
  onSubmitForm,
  runAction,
  onSaveDisplayName,
  onRevokeAllSessions,
}: {
  displayNameDraft: string;
  busy: boolean;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onSaveDisplayName: (form: FormData) => Promise<void>;
  onRevokeAllSessions: () => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <div className="settings-card">
      <section className="portal-section">
        <h3>{t("myProfile")}</h3>
        <form
          className="portal-form portal-nested-form"
          key={displayNameDraft}
          onSubmit={(event) =>
            void onSubmitForm(event, () =>
              onSaveDisplayName(new FormData(event.currentTarget)),
            )
          }
        >
          <label>
            {t("displayName")}
            <input
              defaultValue={displayNameDraft}
              maxLength={40}
              name="displayName"
              required
            />
          </label>
          <div className="portal-actions">
            <button className="portal-primary" disabled={busy} type="submit">
              {t("saveProfile")}
            </button>
            <button
              className="portal-secondary"
              disabled={busy}
              onClick={() => void runAction(onRevokeAllSessions)}
              type="button"
            >
              {t("logOutAllDevices")}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function AccountSection({
  view,
  familyDetails,
  familiesCount,
  hasPassword = true,
  supportEnabled = true,
  busy,
  deleteFamilyOpen,
  setDeleteFamilyOpen,
  confirmDeleteFamilyName,
  setConfirmDeleteFamilyName,
  onSubmitForm,
  runAction,
  onSwitchFamily,
  onSignOut,
  onLeaveFamily,
  onDeleteFamily,
  onDeleteAccount,
}: {
  view: string;
  familyDetails: FamilyDetails;
  familiesCount: number;
  hasPassword?: boolean;
  supportEnabled?: boolean;
  busy: boolean;
  deleteFamilyOpen: boolean;
  setDeleteFamilyOpen: (open: boolean) => void;
  confirmDeleteFamilyName: string;
  setConfirmDeleteFamilyName: (name: string) => void;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onSwitchFamily: () => void;
  onSignOut: () => Promise<void>;
  onLeaveFamily: () => Promise<void>;
  onDeleteFamily: (confirmName: string) => Promise<void>;
  onDeleteAccount: (password: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [exporting, setExporting] = useState<"json" | "csv" | null>(null);
  const [importing, setImporting] = useState(false);
  const [importChildId, setImportChildId] = useState(
    () => familyDetails.children[0]?.id ?? "",
  );
  const [importResult, setImportResult] = useState<{
    importedLogs: number;
    importedGrowth: number;
    skipped: number;
    errors: Array<{ row: number; reason: string }>;
  } | null>(null);
  const [importError, setImportError] = useState("");

  async function downloadExport(format: "json" | "csv") {
    setExporting(format);
    try {
      const response = await fetch(
        `/api/families/${familyDetails.id}/export?format=${format}`,
        { credentials: "same-origin" },
      );
      if (!response.ok) return;
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download =
        format === "csv"
          ? `familycradle-full-${stamp}.csv`
          : `familycradle-backup-${stamp}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(null);
    }
  }

  async function handleCsvImport(file: File | undefined) {
    if (!file) return;
    setImportError("");
    setImportResult(null);
    if (file.size > 1_800_000) {
      setImportError(t("importCsvTooLarge"));
      return;
    }
    setImporting(true);
    try {
      const csv = await file.text();
      const response = await fetch(
        `/api/families/${familyDetails.id}/import/csv`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            csv,
            ...(importChildId ? { childId: importChildId } : {}),
          }),
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        importedLogs?: number;
        importedGrowth?: number;
        skipped?: number;
        errors?: Array<{ row: number; reason: string }>;
        error?: { message?: string };
      } | null;
      if (!response.ok) {
        setImportError(payload?.error?.message ?? t("importCsvFailed"));
        return;
      }
      setImportResult({
        importedLogs: payload?.importedLogs ?? 0,
        importedGrowth: payload?.importedGrowth ?? 0,
        skipped: payload?.skipped ?? 0,
        errors: payload?.errors ?? [],
      });
    } catch {
      setImportError(t("importCsvFailed"));
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <div className="settings-card settings-export-card">
        <section className="portal-section">
          <h3>{t("exportDataTitle")}</h3>
          <p className="portal-muted">{t("exportDataHint")}</p>
          <div className="portal-actions">
            <button
              className="portal-secondary"
              disabled={busy || exporting !== null}
              onClick={() => void downloadExport("json")}
              type="button"
            >
              {exporting === "json" ? t("exportingData") : t("exportJson")}
            </button>
            <button
              className="portal-secondary"
              disabled={busy || exporting !== null}
              onClick={() => void downloadExport("csv")}
              type="button"
            >
              {exporting === "csv" ? t("exportingData") : t("exportCsv")}
            </button>
          </div>
          <div className="csv-import-block">
            <h4>{t("importCsvTitle")}</h4>
            <p className="portal-muted">{t("importCsvHint")}</p>
            {familyDetails.children.length > 1 && (
              <label className="csv-import-child-select">
                {t("importCsvDefaultChild")}
                <OptionSelector
                  title={t("importCsvDefaultChild")}
                  value={importChildId}
                  onChange={(next) => setImportChildId(next)}
                  disabled={busy || importing}
                >
                  {familyDetails.children.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </OptionSelector>
              </label>
            )}
            <label className="portal-secondary csv-import-picker">
              {importing ? t("importingCsv") : t("importCsvButton")}
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={busy || importing}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void handleCsvImport(file);
                }}
              />
            </label>
            {importError && (
              <p className="portal-error" role="alert">
                {importError}
              </p>
            )}
            {importResult && (
              <div className="csv-import-summary" role="status">
                <p>
                  {t("importCsvSummary", {
                    logs: importResult.importedLogs,
                    growth: importResult.importedGrowth,
                    skipped: importResult.skipped,
                  })}
                </p>
                {importResult.errors.length > 0 && (
                  <ul className="csv-import-errors">
                    {importResult.errors.slice(0, 5).map((item) => (
                      <li key={`${item.row}-${item.reason}`}>
                        {t("importCsvRowError", {
                          row: item.row,
                          reason: item.reason,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      <div className="settings-card settings-account-card">
        <div className="portal-actions">
          {familiesCount > 1 && (
            <button
              className="portal-secondary"
              onClick={onSwitchFamily}
              type="button"
            >
              {t("switchFamily")}
            </button>
          )}
          <button
            className="portal-secondary"
            disabled={busy}
            onClick={() => void onSignOut()}
            type="button"
          >
            {t("signOut")}
          </button>
          <button
            className="portal-secondary"
            disabled={busy}
            onClick={() => void runAction(onLeaveFamily)}
            type="button"
          >
            {t("leaveFamily")}
          </button>
        </div>
      </div>

      {isParentRole(familyDetails.role) && supportEnabled && (
        <div className="settings-card">
          <section className="portal-section">
            <h3>{t("supportCardTitle", "Support FamilyCradle")}</h3>
            <p className="portal-muted">
              {t(
                "supportCardBody",
                "FamilyCradle is independently built, free, and ad-free. If it brings calm to your home, you can optionally support server & AI costs via QRIS.",
              )}
            </p>
            <div className="portal-actions">
              <Link className="portal-secondary" to="/support">
                {t("supportCardAction", "View QRIS Support Page")}
              </Link>
            </div>
          </section>
        </div>
      )}

      {(isParentRole(familyDetails.role) || view === "settings") && (
        <div className="settings-card settings-danger-card">
          {isParentRole(familyDetails.role) && (
            <section className="portal-section">
              <h3>{t("deleteFamily")}</h3>
              {!deleteFamilyOpen ? (
                <button
                  className="portal-inline-button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmDeleteFamilyName("");
                    setDeleteFamilyOpen(true);
                  }}
                  type="button"
                >
                  {t("deleteFamily")}
                </button>
              ) : (
                <form
                  className="portal-form portal-nested-form"
                  onSubmit={(event) =>
                    void onSubmitForm(event, () =>
                      onDeleteFamily(confirmDeleteFamilyName),
                    )
                  }
                >
                  <label>
                    {t("confirmFamilyName")}
                    <input
                      autoComplete="off"
                      onChange={(event) =>
                        setConfirmDeleteFamilyName(event.target.value)
                      }
                      placeholder={familyDetails.name}
                      required
                      value={confirmDeleteFamilyName}
                    />
                  </label>
                  <div className="portal-actions">
                    <button
                      className="portal-danger-button"
                      disabled={busy || !confirmDeleteFamilyName.trim()}
                      type="submit"
                    >
                      {t("deleteFamily")}
                    </button>
                    <button
                      className="portal-inline-button"
                      onClick={() => setDeleteFamilyOpen(false)}
                      type="button"
                    >
                      {t("cancel")}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
          {view === "settings" && (
            <section className="portal-section portal-danger-zone">
              <h3>{t("deleteAccount")}</h3>
              <p className="portal-muted">{t("deleteAccountExplanation")}</p>
              <form
                className="portal-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  void onDeleteAccount(String(form.get("password") ?? ""));
                }}
              >
                {hasPassword ? (
                  <label>
                    {t("password")}
                    <input
                      autoComplete="current-password"
                      name="password"
                      required
                      type="password"
                    />
                  </label>
                ) : (
                  <p className="portal-muted">{t("deleteAccountGoogleNote")}</p>
                )}
                <label className="ai-consent-label">
                  <input name="confirmDeleteAccount" required type="checkbox" />
                  {t("confirmDeleteAccount")}
                </label>
                <button
                  className="portal-danger-button"
                  disabled={busy}
                  type="submit"
                >
                  {t("deleteAccount")}
                </button>
              </form>
            </section>
          )}
        </div>
      )}
    </>
  );
}

export function DeletedFamiliesList({
  deletedFamilies,
  busy,
  runAction,
  onRestoreFamily,
}: {
  deletedFamilies: FamilySummary[];
  busy: boolean;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onRestoreFamily: (item: FamilySummary) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <div className="portal-section">
      <h3>{t("deletedFamilies")}</h3>
      <ul className="portal-child-list">
        {deletedFamilies.map((item) => (
          <li key={item.id}>
            <span>{item.name}</span>
            <button
              className="portal-inline-button"
              disabled={busy}
              onClick={() => void runAction(() => onRestoreFamily(item))}
              type="button"
            >
              {t("restoreFamily")}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
