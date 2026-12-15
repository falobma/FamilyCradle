import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { BorderBeam } from "../../components/ui/border-beam";
import { EyeIcon } from "../../components/ui/icons/eye";
import { EyeOffIcon } from "../../components/ui/icons/eye-off";

function PasswordInput({
  autoComplete,
  name,
  minLength = 8,
  maxLength = 128,
}: {
  autoComplete: string;
  name: string;
  minLength?: number;
  maxLength?: number;
}) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-field">
      <input
        autoComplete={autoComplete}
        maxLength={maxLength}
        minLength={minLength}
        name={name}
        required
        type={visible ? "text" : "password"}
      />
      <button
        aria-label={visible ? t("hidePassword") : t("showPassword")}
        aria-pressed={visible}
        className="password-toggle-button"
        onClick={() => setVisible((prev) => !prev)}
        type="button"
      >
        {visible ? (
          <EyeOffIcon size={18} aria-hidden="true" />
        ) : (
          <EyeIcon size={18} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

export function SignedOutAuthCard({
  authMode,
  setAuthMode,
  authEmail,
  setAuthEmail,
  verificationEmail,
  setVerificationEmail,
  resetRequestOpen,
  setResetRequestOpen,
  busy,
  setError,
  setNotice,
  onSubmitForm,
  onSignIn,
  onSignUp,
  onRequestPasswordReset,
  onResendVerification,
  runAction,
}: {
  authMode: "sign-in" | "sign-up";
  setAuthMode: (mode: "sign-in" | "sign-up") => void;
  authEmail: string;
  setAuthEmail: (email: string) => void;
  verificationEmail: string | null;
  setVerificationEmail: (email: string | null) => void;
  resetRequestOpen: boolean;
  setResetRequestOpen: (open: boolean) => void;
  busy: boolean;
  setError: (msg: string) => void;
  setNotice: (msg: string) => void;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  onSignIn: (form: FormData) => Promise<void>;
  onSignUp: (form: FormData) => Promise<void>;
  onRequestPasswordReset: (email: string) => Promise<void>;
  onResendVerification: (email: string) => Promise<void>;
  runAction: (action: () => Promise<void>) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <div className="portal-card auth-card">
      <BorderBeam
        size={200}
        duration={12}
        colorFrom="#d4a5a5"
        colorTo="#8fbfb0"
        borderWidth={1.5}
      />
      <div className="auth-card-brand">
        <span className="auth-card-logo" aria-hidden="true">
          <img src="/icons/familycradle.png" alt="" />
        </span>
        <p className="eyebrow auth-card-eyebrow">{t("eyebrow")}</p>
        <h1 className="auth-card-title">FamilyCradle</h1>
        <p className="auth-card-subtitle">{t("intro")}</p>
      </div>
      {resetRequestOpen ? (
        <>
          <h2>{t("forgotPassword")}</h2>
          <form
            className="portal-form"
            onSubmit={(event) =>
              void onSubmitForm(event, () =>
                onRequestPasswordReset(authEmail.trim()),
              )
            }
          >
            <label>
              {t("email")}
              <input
                autoComplete="email"
                onChange={(event) => setAuthEmail(event.target.value)}
                required
                type="email"
                value={authEmail}
              />
            </label>
            <button className="portal-primary" disabled={busy} type="submit">
              {busy ? t("loading") : t("sendResetLink")}
            </button>
            <button
              className="portal-secondary"
              disabled={busy}
              onClick={() => setResetRequestOpen(false)}
              type="button"
            >
              {t("backToSignIn")}
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="portal-tabs" role="group" aria-label={t("account")}>
            <button
              aria-pressed={authMode === "sign-in"}
              className="portal-tab"
              disabled={busy}
              onClick={() => {
                setAuthMode("sign-in");
                setError("");
                setNotice("");
                setVerificationEmail(null);
                setResetRequestOpen(false);
              }}
              type="button"
            >
              {t("signIn")}
            </button>
            <button
              aria-pressed={authMode === "sign-up"}
              className="portal-tab"
              disabled={busy}
              onClick={() => {
                setAuthMode("sign-up");
                setError("");
                setNotice("");
                setVerificationEmail(null);
                setResetRequestOpen(false);
              }}
              type="button"
            >
              {t("createAccount")}
            </button>
          </div>
          <form
            className="portal-form"
            onSubmit={(event) =>
              void onSubmitForm(event, () =>
                authMode === "sign-in"
                  ? onSignIn(new FormData(event.currentTarget))
                  : onSignUp(new FormData(event.currentTarget)),
              )
            }
          >
            {authMode === "sign-up" && (
              <label>
                {t("name")}
                <input autoComplete="name" name="name" required />
              </label>
            )}
            <label>
              {t("email")}
              <input
                autoComplete="email"
                name="email"
                onChange={(event) => {
                  setAuthEmail(event.target.value);
                  if (verificationEmail) {
                    setError("");
                    setNotice("");
                  }
                  setVerificationEmail(null);
                }}
                required
                type="email"
                value={authEmail}
              />
            </label>
            <label>
              {t("password")}
              <PasswordInput
                autoComplete={
                  authMode === "sign-up" ? "new-password" : "current-password"
                }
                name="password"
              />
            </label>
            {authMode === "sign-up" && (
              <div className="auth-consent-group">
                <label className="portal-check">
                  <input required type="checkbox" />
                  <span>
                    {t("termsConsent")}{" "}
                    <Link className="portal-inline-link" to="/terms">
                      {t("termsOfService")}
                    </Link>
                    {" · "}
                    <Link className="portal-inline-link" to="/privacy">
                      {t("privacyPolicy")}
                    </Link>
                  </span>
                </label>
                <label className="portal-check">
                  <input required type="checkbox" />
                  <span>{t("adultConsent")}</span>
                </label>
                <label className="portal-check">
                  <input required type="checkbox" />
                  <span>{t("caregiverConsent")}</span>
                </label>
              </div>
            )}
            <button className="portal-primary" disabled={busy} type="submit">
              {busy
                ? t("loading")
                : authMode === "sign-in"
                  ? t("signIn")
                  : t("createAccount")}
            </button>
            {verificationEmail && authEmail.trim() === verificationEmail && (
              <button
                className="portal-secondary"
                disabled={busy}
                onClick={() =>
                  void runAction(() => onResendVerification(verificationEmail))
                }
                type="button"
              >
                {busy ? t("loading") : t("resendVerification")}
              </button>
            )}
            {authMode === "sign-in" && (
              <button
                className="portal-secondary"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setNotice("");
                  setResetRequestOpen(true);
                }}
                type="button"
              >
                {t("forgotPassword")}
              </button>
            )}
          </form>
        </>
      )}
    </div>
  );
}

export function ResetPasswordCard({
  resetToken,
  busy,
  onSubmitForm,
  onResetPassword,
  onReturnToSignIn,
}: {
  resetToken: string | null | undefined;
  busy: boolean;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  onResetPassword: (form: FormData) => Promise<void>;
  onReturnToSignIn: (() => void) | undefined;
}) {
  const { t } = useTranslation();

  return (
    <div className="portal-card auth-card">
      <h2>{t("resetPassword")}</h2>
      {resetToken ? (
        <form
          className="portal-form"
          onSubmit={(event) =>
            void onSubmitForm(event, () =>
              onResetPassword(new FormData(event.currentTarget)),
            )
          }
        >
          <label>
            {t("newPassword")}
            <PasswordInput autoComplete="new-password" name="newPassword" />
          </label>
          <label>
            {t("confirmPassword")}
            <PasswordInput autoComplete="new-password" name="confirmPassword" />
          </label>
          <button className="portal-primary" disabled={busy} type="submit">
            {busy ? t("loading") : t("resetPassword")}
          </button>
        </form>
      ) : (
        <p className="portal-message portal-error" role="alert">
          {t("resetLinkInvalid")}
        </p>
      )}
      <button
        className="portal-secondary"
        disabled={busy}
        onClick={onReturnToSignIn}
        type="button"
      >
        {t("backToSignIn")}
      </button>
    </div>
  );
}
