import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { OptionSelector } from "../../components/OptionSelector";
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
  const [linkCopied, setLinkCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  const inviteUrl =
    inviteCode && typeof window !== "undefined"
      ? `${window.location.origin}/join?code=${encodeURIComponent(inviteCode)}`
      : "";

  useEffect(() => {
    if (!inviteUrl) return;
    let active = true;
    void import("qrcode")
      .then((module) =>
        module.default.toDataURL(inviteUrl, {
          width: 184,
          margin: 2,
          color: { dark: "#3f2d21", light: "#ffffff" },
        }),
      )
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [inviteUrl]);

  async function copyInviteLink() {
    if (!inviteUrl || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 3000);
    } catch {
      // Ignore clipboard denials.
    }
  }

  async function shareInviteLink() {
    if (!inviteUrl) return;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: "FamilyCradle",
          text: `${t("inviteShareMessage")} ${inviteCode}`,
          url: inviteUrl,
        });
        return;
      }
      await copyInviteLink();
    } catch {
      // Ignore cancelled share sheets.
    }
  }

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
            <OptionSelector
              defaultValue="caregiver"
              name="targetRole"
              title={t("inviteRole")}
            >
              <option value="caregiver">{t("caregiver")}</option>
              <option value="parent">{t("parent")}</option>
            </OptionSelector>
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
          <div className="portal-invite-code-actions">
            <code>{inviteCode}</code>
            <button
              className="portal-secondary"
              onClick={() => void onCopyInvite()}
              type="button"
            >
              {t("copyCode")}
            </button>
            <button
              className="portal-secondary"
              onClick={() => void copyInviteLink()}
              type="button"
            >
              {linkCopied ? t("inviteLinkCopied") : t("copyInviteLink")}
            </button>
            {typeof navigator !== "undefined" &&
              typeof navigator.share === "function" && (
                <button
                  className="portal-primary"
                  onClick={() => void shareInviteLink()}
                  type="button"
                >
                  {t("shareInviteLink")}
                </button>
              )}
          </div>
          {qrDataUrl && (
            <div className="portal-invite-qr">
              <img
                src={qrDataUrl}
                alt={inviteCode}
                width={168}
                height={168}
              />
              <small>{t("inviteQrHint")}</small>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
