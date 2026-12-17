import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { OptionSelector } from "../../components/OptionSelector";
import { apiRequest } from "./familyApi";

const INVITE_CODE_PATTERN = /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;
export const PENDING_INVITE_STORAGE_KEY = "familycradle.pendingInviteCode";

function readInitialInviteCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("code")?.trim().toUpperCase() ?? "";
    if (INVITE_CODE_PATTERN.test(fromUrl)) {
      sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const stored =
      sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)?.trim().toUpperCase() ??
      "";
    return INVITE_CODE_PATTERN.test(stored) ? stored : "";
  } catch {
    return "";
  }
}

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
  const [code, setCode] = useState(() => readInitialInviteCode());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(() => INVITE_CODE_PATTERN.test(code));

  useEffect(() => {
    if (!code || !INVITE_CODE_PATTERN.test(code)) return;
    let active = true;
    void apiRequest<{
      familyName: string;
      targetRole: "parent" | "caregiver";
    }>("/api/invites/preview", "POST", { code })
      .then((result) => {
        if (active) setPreview(result);
      })
      .catch(() => {
        // Keep manual preview button available if code expired or invalid.
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
    // Auto-preview once when mounted with a pre-filled invite link code.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
              <OptionSelector
                title={t("yourRole")}
                onChange={(selectedRole) => {
                  if (selectedRole === "mom" || selectedRole === "dad") {
                    setRole(selectedRole);
                  }
                }}
                value={role}
              >
                <option value="mom">{t("mom")}</option>
                <option value="dad">{t("dad")}</option>
              </OptionSelector>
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
                .then((result) => {
                  try {
                    sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
                  } catch {
                    // Ignore storage restrictions.
                  }
                  return onJoined(result.familyId);
                })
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
