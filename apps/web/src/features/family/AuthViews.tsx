import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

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
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M3 3l18 18M10.58 10.58a2 2 0 1 0 2.84 2.84M9.88 5.09A10.94 10.94 0 0 1 12 4.9c5.05 0 9.27 3.11 10.5 7.1a11.05 11.05 0 0 1-3.16 4.78M6.61 6.61A11.08 11.08 0 0 0 1.5 12c1.23 3.99 5.45 7.1 10.5 7.1 1.55 0 3.03-.3 4.38-.85"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M1.5 12C2.73 8.01 6.95 4.9 12 4.9S21.27 8.01 22.5 12c-1.23 3.99-5.45 7.1-10.5 7.1S2.73 15.99 1.5 12Z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <circle
              cx="12"
              cy="12"
              r="3"
              stroke="currentColor"
              strokeWidth="1.8"
            />
          </svg>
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
