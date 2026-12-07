import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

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
              <>
                <label>
                  {t("name")}
                  <input autoComplete="name" name="name" required />
                </label>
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
              </>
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
              <input
                autoComplete={
                  authMode === "sign-up" ? "new-password" : "current-password"
                }
                maxLength={128}
                minLength={8}
                name="password"
                required
                type="password"
              />
            </label>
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
            <input
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              name="newPassword"
              required
              type="password"
            />
          </label>
          <label>
            {t("confirmPassword")}
            <input
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              name="confirmPassword"
              required
              type="password"
            />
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
