import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { FamilyInvite } from "./familyApi";

export function InvitesSection({
  invites,
  inviteCode,
  inviteFormOpen,
  setInviteFormOpen,
  busy,
  onSubmitForm,
  onCreateInvite,
  onRevokeInvite,
  onCopyInvite,
}: {
  invites: FamilyInvite[];
  inviteCode: string;
  inviteFormOpen: boolean;
  setInviteFormOpen: (open: boolean) => void;
  busy: boolean;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  onCreateInvite: (form: FormData) => Promise<void>;
  onRevokeInvite: (inviteId: string) => Promise<void>;
  onCopyInvite: () => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <div className="portal-section">
      <div className="portal-section-title">
        <h3>{t("inviteFamily")}</h3>
        <button
          className="portal-inline-button"
          onClick={() => setInviteFormOpen(!inviteFormOpen)}
          type="button"
        >
          {inviteFormOpen ? t("cancel") : t("createInvite")}
        </button>
      </div>
      {inviteFormOpen && (
        <form
          className="portal-form portal-nested-form"
          onSubmit={(event) =>
            void onSubmitForm(event, () =>
              onCreateInvite(new FormData(event.currentTarget)),
            )
          }
        >
          <label>
            {t("inviteRole")}
            <select defaultValue="caregiver" name="targetRole">
              <option value="caregiver">{t("caregiver")}</option>
              <option value="parent">{t("parent")}</option>
            </select>
          </label>
          <button className="portal-primary" disabled={busy} type="submit">
            {t("createInvite")}
          </button>
        </form>
      )}
      {invites.length > 0 && (
        <ul className="portal-invite-list">
          {invites.map((invite) => (
            <li key={invite.id}>
              <div>
                <strong>{t(invite.targetRole)}</strong>
                <span>
                  {t("expires")}{" "}
                  {new Date(invite.expiresAt).toLocaleDateString()}
                  {invite.createdBy
                    ? ` · ${t("createdBy")} ${invite.createdBy}`
                    : ""}
                </span>
              </div>
              <button
                className="portal-inline-button"
                disabled={busy}
                onClick={() => void onRevokeInvite(invite.id)}
                type="button"
              >
                {t("revoke")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {inviteCode && (
        <div className="portal-invite-code">
          <code>{inviteCode}</code>
          <button
            className="portal-secondary"
            onClick={() => void onCopyInvite()}
            type="button"
          >
            {t("copyCode")}
          </button>
        </div>
      )}
    </div>
  );
}
