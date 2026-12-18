import { useState } from "react";
import type { FormEvent, MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { BorderBeam } from "../../components/ui/border-beam";
import { EyeIcon } from "../../components/ui/icons/eye";
import { EyeOffIcon } from "../../components/ui/icons/eye-off";
import { LegalModal } from "../legal/LegalPages";
import type { LegalDocKind } from "../legal/LegalPages";

function GoogleMark() {
  return (
    <svg
      aria-hidden="true"
      className="google-auth-icon"
      height="18"
      viewBox="0 0 18 18"
      width="18"
    >
      <path
        d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4814h4.8436c-.2086 1.125-.8427 2.0782-1.7959 2.7164v2.2581h2.9087c1.7018-1.5668 2.6836-3.874 2.6836-6.615z"
        fill="#4285F4"
      />
      <path
        d="M9 18c2.43 0 4.4673-.806 5.9564-2.1805l-2.9087-2.2581c-.8059.54-1.8368.859-3.0477.859-2.344 0-4.3282-1.5831-5.036-3.7104H.9574v2.3318C2.4382 15.9832 5.4818 18 9 18z"
        fill="#34A853"
      />
      <path
        d="M3.964 10.71c-.18-.54-.2822-1.1168-.2822-1.71s.1023-1.17.2823-1.71V4.9582H.9573A8.9965 8.9965 0 0 0 0 9c0 1.4523.3477 2.8268.9573 4.0418L3.964 10.71z"
        fill="#FBBC05"
      />
      <path
        d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.346l2.5813-2.5814C13.4632.8918 11.426 0 9 0 5.4818 0 2.4382 2.0168.9573 4.9582L3.964 7.29C4.6718 5.1627 6.6559 3.5795 9 3.5795z"
        fill="#EA4335"
      />
    </svg>
  );
}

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

function ConsentCheckboxes({
  onOpenLegal,
}: {
  onOpenLegal: (doc: LegalDocKind) => void;
}) {
  const { t } = useTranslation();

  function handleLegalClick(
    event: MouseEvent<HTMLAnchorElement>,
    doc: LegalDocKind,
  ) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    onOpenLegal(doc);
  }

  return (
    <div className="auth-consent-group">
      <label className="portal-check">
        <input name="termsAndPrivacy" required type="checkbox" />
        <span>
          {t("termsConsent")}{" "}
          <a
            className="portal-inline-link"
            href="/terms"
            onClick={(event) => handleLegalClick(event, "terms")}
          >
            {t("termsOfService")}
          </a>
          {" · "}
          <a
            className="portal-inline-link"
            href="/privacy"
            onClick={(event) => handleLegalClick(event, "privacy")}
          >
            {t("privacyPolicy")}
          </a>
        </span>
      </label>
      <label className="portal-check">
        <input name="adultConfirmed" required type="checkbox" />
        <span>{t("adultConsent")}</span>
      </label>
      <label className="portal-check">
        <input name="authorizedCaregiver" required type="checkbox" />
        <span>{t("caregiverConsent")}</span>
      </label>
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
  googleAuthEnabled,
  busy,
  setError,
  setNotice,
  onSubmitForm,
  onSignIn,
  onSignUp,
  onSignInWithGoogle,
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
  googleAuthEnabled: boolean;
  busy: boolean;
  setError: (msg: string) => void;
  setNotice: (msg: string) => void;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  onSignIn: (form: FormData) => Promise<void>;
  onSignUp: (form: FormData) => Promise<void>;
  onSignInWithGoogle: (requestSignUp: boolean) => Promise<void>;
  onRequestPasswordReset: (email: string) => Promise<void>;
  onResendVerification: (email: string) => Promise<void>;
  runAction: (action: () => Promise<void>) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);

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
          {googleAuthEnabled && (
            <div className="google-auth-section">
              <button
                className="google-auth-button"
                disabled={busy}
                onClick={() =>
                  void runAction(() =>
                    onSignInWithGoogle(authMode === "sign-up"),
                  )
                }
                type="button"
              >
                <GoogleMark />
                <span>
                  {authMode === "sign-up"
                    ? t("signUpWithGoogle")
                    : t("signInWithGoogle")}
                </span>
              </button>
              <div className="auth-divider" role="separator">
                <span>{t("orContinueWithEmail")}</span>
              </div>
            </div>
          )}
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
              <ConsentCheckboxes onOpenLegal={setLegalDoc} />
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
      <LegalModal
        doc={legalDoc}
        onChangeDoc={setLegalDoc}
        onClose={() => setLegalDoc(null)}
      />
    </div>
  );
}

export function LegalConsentCard({
  userName,
  userEmail,
  busy,
  onSubmitForm,
  onAcceptConsent,
  onSignOut,
}: {
  userName: string;
  userEmail: string;
  busy: boolean;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  onAcceptConsent: () => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);

  return (
    <div className="portal-card auth-card">
      <div className="auth-card-brand">
        <span className="auth-card-logo" aria-hidden="true">
          <img src="/icons/familycradle.png" alt="" />
        </span>
        <p className="eyebrow auth-card-eyebrow">{t("consentGateEyebrow")}</p>
        <h1 className="auth-card-title">
          {t("consentGateTitle", { name: userName })}
        </h1>
        <p className="auth-card-subtitle">{t("consentGateSubtitle")}</p>
        {userEmail && <p className="auth-consent-email">{userEmail}</p>}
      </div>
      <form
        className="portal-form"
        onSubmit={(event) => void onSubmitForm(event, onAcceptConsent)}
      >
        <ConsentCheckboxes onOpenLegal={setLegalDoc} />
        <button className="portal-primary" disabled={busy} type="submit">
          {busy ? t("loading") : t("consentGateContinue")}
        </button>
        <button
          className="portal-secondary"
          disabled={busy}
          onClick={() => void onSignOut()}
          type="button"
        >
          {t("signOut")}
        </button>
      </form>
      <LegalModal
        doc={legalDoc}
        onChangeDoc={setLegalDoc}
        onClose={() => setLegalDoc(null)}
      />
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
