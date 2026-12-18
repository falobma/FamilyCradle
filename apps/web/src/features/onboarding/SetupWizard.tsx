import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  MODULE_PRESETS,
  recommendModulePresetForDob,
} from "@familycradle/shared";
import type { ModulePresetId, TrackableModule } from "@familycradle/shared";
import { ChildAvatar } from "../../components/ChildAvatar";
import { OptionSelector } from "../../components/OptionSelector";
import { formatChildLiveAge } from "../../lib/childAge";
import { apiRequest } from "../family/familyApi";
import type { FamilyDetails } from "../family/familyApi";
import { JoinFamilyPanel } from "../family/JoinFamilyPanel";
import type { Entry } from "../timeline/journalHelpers";

const LANGUAGES = [
  { code: "id", label: "ID" },
  { code: "en", label: "EN" },
  { code: "mixed", label: "MIX" },
] as const;

type WizardPresetOption = {
  id: ModulePresetId;
  icon: string;
  titleKey: string;
  descKey: string;
  chipKeys: string[];
};

const WIZARD_PRESETS: WizardPresetOption[] = [
  {
    id: "newborn",
    icon: "🌙",
    titleKey: "onbPresetNewbornTitle",
    descKey: "onbPresetNewbornDesc",
    chipKeys: [
      "moduleBreastfeed",
      "moduleBottle",
      "modulePumping",
      "moduleDiaper",
      "moduleSleep",
      "moduleIllness",
    ],
  },
  {
    id: "solids_health",
    icon: "🥣",
    titleKey: "onbPresetSolidsTitle",
    descKey: "onbPresetSolidsDesc",
    chipKeys: [
      "moduleMpasi",
      "moduleBreastfeed",
      "moduleBottle",
      "moduleIllness",
    ],
  },
  {
    id: "all",
    icon: "✨",
    titleKey: "onbPresetAllTitle",
    descKey: "onbPresetAllDesc",
    chipKeys: ["onbPresetAllChip"],
  },
];

export type WizardStage =
  | { kind: "step1" }
  | { kind: "step2"; familyId: string }
  | { kind: "step3"; familyId: string; childDob: string | null }
  | { kind: "partner-welcome"; familyId: string };

export function SetupWizard({
  stage,
  familyDetails,
  dateBounds,
  busy,
  onChangeLanguage,
  onCreateFamily,
  onJoinedFamily,
  onCreateChild,
  onSkipChild,
  onQuickCreateInvite,
  onFinishCreator,
  onFinishPartner,
}: {
  stage: WizardStage;
  familyDetails: FamilyDetails | null;
  dateBounds: { min: string; max: string };
  busy: boolean;
  onChangeLanguage: (code: "id" | "en" | "mixed") => void;
  onCreateFamily: (form: FormData) => Promise<void>;
  onJoinedFamily: (familyId: string) => Promise<void>;
  onCreateChild: (form: FormData) => Promise<string | null>;
  onSkipChild: () => void;
  onQuickCreateInvite: () => Promise<string | null>;
  onFinishCreator: (options: {
    modules: TrackableModule[];
    invitedPartner: boolean;
  }) => Promise<void>;
  onFinishPartner: (startSpotlight: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const [step1Mode, setStep1Mode] = useState<"create" | "join">("create");
  const [role, setRole] = useState<"mom" | "dad">("mom");
  const [sex, setSex] = useState<"male" | "female">("female");
  const [birthWeightG, setBirthWeightG] = useState("3200");
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);

  const recommendedPreset = useMemo<ModulePresetId>(() => {
    if (stage.kind !== "step3" || !stage.childDob) return "newborn";
    return recommendModulePresetForDob(stage.childDob);
  }, [stage]);

  const [selectedPresetOverride, setSelectedPresetOverride] =
    useState<ModulePresetId | null>(null);
  const selectedPreset = selectedPresetOverride ?? recommendedPreset;

  const currentLang = (i18n.resolvedLanguage ?? i18n.language ?? "en") as
    | "id"
    | "en"
    | "mixed";

  const renderTopBar = (stepNum: 1 | 2 | 3) => (
    <div className="onb-wizard-top">
      <div
        className="onb-step-dots"
        aria-label={t("onbStepProgress", { current: stepNum, total: 3 })}
      >
        {[1, 2, 3].map((idx) => (
          <span
            key={idx}
            className={`onb-step-dot ${
              idx < stepNum ? "is-done" : idx === stepNum ? "is-active" : ""
            }`}
          />
        ))}
      </div>
      <div className="onb-lang-pill" role="group" aria-label={t("language")}>
        {LANGUAGES.map((lang) => (
          <button
            key={lang.code}
            type="button"
            className={currentLang === lang.code ? "is-active" : ""}
            onClick={() => onChangeLanguage(lang.code)}
          >
            {lang.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (stage.kind === "partner-welcome") {
    return (
      <PartnerWelcomeView
        familyDetails={familyDetails}
        currentLang={currentLang}
        onChangeLanguage={onChangeLanguage}
        onContinue={(startSpotlight) => onFinishPartner(startSpotlight)}
      />
    );
  }

  if (stage.kind === "step1") {
    const handleCreateSubmit = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void onCreateFamily(new FormData(event.currentTarget));
    };

    return (
      <div className="onb-wizard-shell">
        {renderTopBar(1)}
        <div className="onb-wizard-hero">
          <div className="onb-wizard-emoji" aria-hidden="true">
            🏡
          </div>
          <h2>{t("onbStep1Title")}</h2>
          <p>{t("onbStep1Sub")}</p>
        </div>

        <div className="onb-choice-grid" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={step1Mode === "create"}
            className={`onb-choice-tile ${step1Mode === "create" ? "is-selected" : ""}`}
            onClick={() => setStep1Mode("create")}
          >
            <strong>🌱 {t("onbStartNewFamily")}</strong>
            <span>{t("onbStartNewFamilySub")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={step1Mode === "join"}
            className={`onb-choice-tile ${step1Mode === "join" ? "is-selected" : ""}`}
            onClick={() => setStep1Mode("join")}
          >
            <strong>🎟️ {t("onbHaveInviteCode")}</strong>
            <span>{t("onbHaveInviteCodeSub")}</span>
          </button>
        </div>

        {step1Mode === "create" ? (
          <div className="portal-card onb-wizard-card">
            <form className="portal-form" onSubmit={handleCreateSubmit}>
              <label>
                {t("familyName")}
                <input
                  autoComplete="organization"
                  name="familyName"
                  placeholder={t("onbFamilyNamePlaceholder")}
                  required
                />
              </label>
              <label>
                {t("yourRole")}
                <OptionSelector
                  value={role}
                  onChange={(val) =>
                    setRole(val === "dad" ? "dad" : "mom")
                  }
                  name="role"
                  title={t("yourRole")}
                >
                  <option value="mom">{t("mom")}</option>
                  <option value="dad">{t("dad")}</option>
                </OptionSelector>
              </label>
              <button className="portal-primary" disabled={busy} type="submit">
                {busy ? t("loading") : t("onbContinue")}
              </button>
            </form>
          </div>
        ) : (
          <JoinFamilyPanel onJoined={onJoinedFamily} />
        )}
      </div>
    );
  }

  if (stage.kind === "step2") {
    const handleChildSubmit = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void onCreateChild(new FormData(event.currentTarget));
    };

    const weightKgHint =
      Number(birthWeightG) >= 500
        ? `${(Number(birthWeightG) / 1000).toFixed(2)} kg`
        : "";

    return (
      <div className="onb-wizard-shell">
        {renderTopBar(2)}
        <div className="onb-wizard-hero">
          <div className="onb-wizard-emoji is-mint" aria-hidden="true">
            👶
          </div>
          <h2>{t("onbStep2Title")}</h2>
          <p>{t("onbStep2Sub")}</p>
        </div>

        <div className="portal-card onb-wizard-card">
          <form className="portal-form" onSubmit={handleChildSubmit}>
            <label>
              {t("childName")}
              <input
                name="childName"
                placeholder={t("onbChildNamePlaceholder")}
                maxLength={40}
                required
              />
            </label>
            <div className="onb-two-col">
              <label>
                {t("dateOfBirth")}
                <input
                  type="date"
                  name="dateOfBirth"
                  min={dateBounds.min}
                  max={dateBounds.max}
                  defaultValue={dateBounds.max}
                  required
                />
              </label>
              <label>
                {t("sex")}
                <OptionSelector
                  value={sex}
                  onChange={(val) =>
                    setSex(val === "male" ? "male" : "female")
                  }
                  name="sex"
                  title={t("sex")}
                >
                  <option value="female">{t("female")}</option>
                  <option value="male">{t("male")}</option>
                </OptionSelector>
              </label>
            </div>
            <div className="onb-two-col">
              <label>
                {t("birthWeight")}
                <input
                  type="number"
                  name="birthWeightG"
                  min={400}
                  max={7000}
                  step={10}
                  value={birthWeightG}
                  onChange={(e) => setBirthWeightG(e.target.value)}
                  required
                />
                {weightKgHint && (
                  <span className="onb-field-hint">{weightKgHint}</span>
                )}
              </label>
              <label>
                {t("birthLengthCm")}
                <input
                  type="number"
                  name="birthLengthCm"
                  min={30}
                  max={65}
                  step="0.1"
                  placeholder="49.5"
                />
              </label>
            </div>
            <input type="hidden" name="feedingMode" value="mixed" />
            <div className="onb-wizard-actions">
              <button className="portal-primary" disabled={busy} type="submit">
                {busy ? t("loading") : t("onbContinue")}
              </button>
              <button
                type="button"
                className="onb-link-btn"
                disabled={busy}
                onClick={onSkipChild}
              >
                {t("onbSkipForNow")}
              </button>
            </div>
          </form>
        </div>

        <p className="onb-wizard-footnote">{t("onbMultiChildHint")}</p>
      </div>
    );
  }

  // Step 3: Smart Module Preset + Optional Partner Invite
  const handleQuickInvite = async () => {
    setInviteBusy(true);
    try {
      const code = inviteCode ?? (await onQuickCreateInvite());
      if (code) {
        setInviteCode(code);
        const shareText = `${window.location.origin}/join?code=${encodeURIComponent(code)}`;
        await navigator.clipboard?.writeText(shareText).catch(() => undefined);
        setInviteCopied(true);
      }
    } finally {
      setInviteBusy(false);
    }
  };

  return (
    <div className="onb-wizard-shell">
      {renderTopBar(3)}
      <div className="onb-wizard-hero">
        <div className="onb-wizard-emoji is-lilac" aria-hidden="true">
          🎛️
        </div>
        <h2>{t("onbStep3Title")}</h2>
        <p>{t("onbStep3Sub")}</p>
      </div>

      <div className="onb-preset-list" role="radiogroup" aria-label={t("onbStep3Title")}>
        {WIZARD_PRESETS.map((preset) => {
          const isSelected = selectedPreset === preset.id;
          const isRec = recommendedPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`onb-preset-card ${isSelected ? "is-selected" : ""}`}
              onClick={() => setSelectedPresetOverride(preset.id)}
            >
              <div className="onb-preset-head">
                <span className="onb-preset-title">
                  {preset.icon} {t(preset.titleKey)}
                </span>
                {isRec && (
                  <span className="onb-rec-badge">★ {t("onbRecommended")}</span>
                )}
              </div>
              <p className="onb-preset-desc">{t(preset.descKey)}</p>
              <div className="onb-chip-row">
                {preset.chipKeys.map((ck) => (
                  <span key={ck} className="onb-mini-chip">
                    {t(ck)}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>

      <div className="onb-invite-box">
        <div>
          <strong>💌 {t("onbInviteNowTitle")}</strong>
          <p>
            {inviteCode
              ? t("onbInviteReadyCode", { code: inviteCode })
              : t("onbInviteNowSub")}
          </p>
        </div>
        <button
          type="button"
          className="onb-invite-btn"
          disabled={inviteBusy || busy}
          onClick={() => void handleQuickInvite()}
        >
          {inviteCopied ? t("onbCopied") : t("onbCopyInvite")}
        </button>
      </div>

      <div className="onb-wizard-actions" style={{ marginTop: 14 }}>
        <button
          type="button"
          className="portal-primary"
          disabled={busy}
          onClick={() =>
            void onFinishCreator({
              modules: [...MODULE_PRESETS[selectedPreset]],
              invitedPartner: Boolean(inviteCode),
            })
          }
        >
          {busy ? t("loading") : t("onbOpenToday")}
        </button>
      </div>
    </div>
  );
}

function PartnerWelcomeView({
  familyDetails,
  currentLang,
  onChangeLanguage,
  onContinue,
}: {
  familyDetails: FamilyDetails | null;
  currentLang: "id" | "en" | "mixed";
  onChangeLanguage: (code: "id" | "en" | "mixed") => void;
  onContinue: (startSpotlight: boolean) => void;
}) {
  const { t } = useTranslation();
  const [recentEntries, setRecentEntries] = useState<Entry[]>([]);
  const activeChild = familyDetails?.children[0] ?? null;

  useEffect(() => {
    if (!familyDetails?.id) return;
    let active = true;
    void apiRequest<{ items?: Entry[] }>(
      `/api/families/${familyDetails.id}/logs`,
    )
      .then((res) => {
        if (!active || !Array.isArray(res?.items)) return;
        setRecentEntries(res.items.slice(0, 20));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [familyDetails?.id]);

  const latestFeed = recentEntries.find(
    (e) => e.type === "breastfeed" || e.type === "bottle" || e.type === "mpasi",
  );
  const latestSleep = recentEntries.find((e) => e.type === "sleep");

  const formatTime = (iso?: string | null) => {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat(currentLang === "id" ? "id-ID" : "en-US", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: familyDetails?.timezone,
      }).format(new Date(iso));
    } catch {
      return "";
    }
  };

  return (
    <div className="onb-wizard-shell">
      <div className="onb-wizard-top">
        <span className="onb-rec-badge">🤝 {t("onbJoinedBadge")}</span>
        <div className="onb-lang-pill" role="group" aria-label={t("language")}>
          {LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              type="button"
              className={currentLang === lang.code ? "is-active" : ""}
              onClick={() => onChangeLanguage(lang.code)}
            >
              {lang.label}
            </button>
          ))}
        </div>
      </div>

      <div className="onb-wizard-hero">
        <div className="onb-wizard-emoji is-mint" aria-hidden="true">
          🤝
        </div>
        <h2>
          {t("onbPartnerWelcomeTitle", {
            family: familyDetails?.name ?? "FamilyCradle",
          })}
        </h2>
        <p>{t("onbPartnerWelcomeSub")}</p>
      </div>

      {activeChild && (
        <div className="portal-card onb-wizard-card">
          <div className="onb-partner-child-row">
            <ChildAvatar child={activeChild} size={48} />
            <div>
              <strong>{activeChild.name}</strong>
              <p className="onb-partner-age">
                {formatChildLiveAge(
                  activeChild.dateOfBirth,
                  currentLang,
                  familyDetails?.timezone,
                  new Date(),
                  true,
                )}
              </p>
            </div>
          </div>

          <div className="onb-handover-mini">
            <div className="onb-handover-mini-item">
              <span>🍼 {t("onbLatestFeed")}</span>
              <strong>
                {latestFeed
                  ? formatTime(latestFeed.startedAt)
                  : t("onbNoneYet")}
              </strong>
            </div>
            <div className="onb-handover-mini-item">
              <span>😴 {t("onbLatestSleep")}</span>
              <strong>
                {latestSleep
                  ? formatTime(latestSleep.startedAt)
                  : t("onbNoneYet")}
              </strong>
            </div>
          </div>
        </div>
      )}

      <div className="onb-wizard-actions" style={{ marginTop: 14 }}>
        <button
          type="button"
          className="portal-primary"
          onClick={() => onContinue(true)}
        >
          {t("onbPartnerStartTour")}
        </button>
        <button
          type="button"
          className="onb-link-btn"
          onClick={() => onContinue(false)}
        >
          {t("onbSkipTourGoToday")}
        </button>
      </div>
    </div>
  );
}
