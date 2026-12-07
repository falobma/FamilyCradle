import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { apiRequest } from "./familyApi";

export function JoinFamilyPanel({
  onJoined,
}: {
  onJoined: (familyId: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<{
    familyName: string;
    targetRole: "parent" | "caregiver";
  } | null>(null);
  const [role, setRole] = useState<"mom" | "dad">("mom");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
    action: (inviteCode: string) => Promise<void>,
  ) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const inviteCode = String(formData.get("inviteCode") ?? "");
    setBusy(true);
    setError("");
    try {
      await action(inviteCode);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="portal-card">
      <h2>{t("joinFamily")}</h2>
      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}
      <form
        className="portal-form"
        onSubmit={(event) =>
          void handleSubmit(event, async (inviteCode) => {
            setCode(inviteCode);
            const result = await apiRequest<{
              familyName: string;
              targetRole: "parent" | "caregiver";
            }>("/api/invites/preview", "POST", { code: inviteCode });
            setPreview(result);
          })
        }
      >
        <label>
          {t("inviteCode")}
          <input
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={9}
            name="inviteCode"
            onChange={(event) =>
              setCode(event.currentTarget.value.toUpperCase())
            }
            pattern="[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}"
            placeholder="ABCD-EFGH"
            required
            value={code}
          />
        </label>
        <button className="portal-secondary" disabled={busy} type="submit">
          {t("previewInvite")}
        </button>
      </form>
      {preview && (
        <div className="portal-invite-preview">
          <p>
            {t("joiningFamily")} <strong>{preview.familyName}</strong>
          </p>
          {preview.targetRole === "parent" && (
            <label className="portal-role-field">
              {t("yourRole")}
              <select
                onChange={(event) => {
                  const selectedRole = event.currentTarget.value;
                  if (selectedRole === "mom" || selectedRole === "dad") {
                    setRole(selectedRole);
                  }
                }}
                value={role}
              >
                <option value="mom">{t("mom")}</option>
                <option value="dad">{t("dad")}</option>
              </select>
            </label>
          )}
          <button
            className="portal-primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError("");
              void apiRequest<{ familyId: string }>(
                "/api/invites/redeem",
                "POST",
                {
                  code,
                  ...(preview.targetRole === "parent" ? { role } : {}),
                },
              )
                .then((result) => onJoined(result.familyId))
                .catch((requestError: unknown) =>
                  setError(
                    requestError instanceof Error
                      ? requestError.message
                      : t("requestError"),
                  ),
                )
                .finally(() => setBusy(false));
            }}
            type="button"
          >
            {t("joinFamily")}
          </button>
        </div>
      )}
    </div>
  );
}
