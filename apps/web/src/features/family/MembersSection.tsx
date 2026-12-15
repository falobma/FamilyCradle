import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { isParentRole } from "./familyApi";
import type { FamilyDetails, FamilyInvite } from "./familyApi";
import { InvitesSection } from "./InvitesSection";
import { JoinFamilyPanel } from "./JoinFamilyPanel";

export function MembersSection({
  familyDetails,
  invites,
  inviteCode,
  inviteFormOpen,
  setInviteFormOpen,
  busy,
  onSubmitForm,
  runAction,
  onRemoveMember,
  onCreateInvite,
  onRevokeInvite,
  onCopyInvite,
  onJoinFamily,
}: {
  familyDetails: FamilyDetails;
  invites: FamilyInvite[];
  inviteCode: string;
  inviteFormOpen: boolean;
  setInviteFormOpen: (open: boolean) => void;
  busy: boolean;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onRemoveMember: (id: string) => Promise<void>;
  onCreateInvite: (form: FormData) => Promise<void>;
  onRevokeInvite: (inviteId: string) => Promise<void>;
  onCopyInvite: () => Promise<void>;
  onJoinFamily: (familyId: string) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <div className="settings-card" id="settings-members">
      <div className="portal-section">
        <div className="settings-section-head">
          <span className="quick-activity-icon is-dbf" aria-hidden="true">
            👨‍👩‍👧
          </span>
          <h3>{t("familyMembers")}</h3>
        </div>
        <ul className="portal-member-list">
          {familyDetails.members.map((member) => (
            <li key={member.id}>
              <span>{member.displayName}</span>
              <span className="portal-role">
                {t(member.role)}
                {member.isMe ? ` · ${t("you")}` : ""}
              </span>
              {!member.isMe &&
                member.role === "caregiver" &&
                isParentRole(familyDetails.role) && (
                  <button
                    className="portal-inline-button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(() => onRemoveMember(member.id))
                    }
                    type="button"
                  >
                    {t("removeMember")}
                  </button>
                )}
            </li>
          ))}
        </ul>
      </div>
      {isParentRole(familyDetails.role) && (
        <InvitesSection
          invites={invites}
          inviteCode={inviteCode}
          inviteFormOpen={inviteFormOpen}
          setInviteFormOpen={setInviteFormOpen}
          busy={busy}
          onSubmitForm={onSubmitForm}
          onCreateInvite={onCreateInvite}
          onRevokeInvite={onRevokeInvite}
          onCopyInvite={onCopyInvite}
        />
      )}
      <div className="portal-section">
        <JoinFamilyPanel onJoined={onJoinFamily} />
      </div>
    </div>
  );
}
