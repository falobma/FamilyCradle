import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { QUICK_LOG_ACTIONS } from "@familycradle/shared";
import type { QuickLogAction } from "@familycradle/shared";
import { isParentRole } from "./familyApi";
import type { FamilyDetails } from "./familyApi";

function BottlePresetEditor({ initialValues }: { initialValues: number[] }) {
  const { t } = useTranslation();
  const [presets, setPresets] = useState<number[]>(() =>
    initialValues.length > 0 ? initialValues : [60, 90, 120],
  );
  const [draft, setDraft] = useState("");

  function addPreset() {
    const parsed = Number.parseInt(draft.trim(), 10);
    if (
      !Number.isFinite(parsed) ||
      parsed < 1 ||
      parsed > 400 ||
      presets.length >= 6
    ) {
      return;
    }
    if (!presets.includes(parsed)) {
      setPresets((current) => [...current, parsed].sort((a, b) => a - b));
    }
    setDraft("");
  }

  function removePreset(ml: number) {
    if (presets.length <= 1) return;
    setPresets((current) => current.filter((item) => item !== ml));
  }

  return (
    <div className="bottle-preset-editor">
      <span className="bottle-preset-label">{t("quickBottleShortcuts")}</span>
      <input type="hidden" name="quickBottleMl" value={presets.join(",")} />
      <div className="bottle-preset-chips">
        {presets.map((ml) => (
          <span className="bottle-preset-chip" key={ml}>
            <span>{ml} ml</span>
            {presets.length > 1 && (
              <button
                aria-label={t("removePresetMl", { amount: ml })}
                className="bottle-preset-remove"
                onClick={() => removePreset(ml)}
                type="button"
              >
                ×
              </button>
            )}
          </span>
        ))}
      </div>
      {presets.length < 6 && (
        <div className="bottle-preset-add-row">
          <input
            aria-label={t("quickBottleShortcuts")}
            inputMode="numeric"
            max={400}
            min={1}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addPreset();
              }
            }}
            placeholder={t("bottlePresetPlaceholder")}
            type="number"
            value={draft}
          />
          <button
            className="portal-secondary"
            disabled={
              !draft.trim() ||
              Number.isNaN(Number(draft)) ||
              Number(draft) < 1 ||
              Number(draft) > 400
            }
            onClick={addPreset}
            type="button"
          >
            + {t("addPresetMl")}
          </button>
        </div>
      )}
    </div>
  );
}

export function FamilyQuickLogCard({
  familyDetails,
  busy,
  onSubmitForm,
  onUpdateBottleShortcuts,
}: {
  familyDetails: FamilyDetails;
  busy: boolean;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  onUpdateBottleShortcuts: (form: FormData) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <details
      className="settings-card settings-card-collapsible"
      id="settings-quick-log"
    >
      <summary className="settings-collapsible-summary">
        <div className="settings-section-head">
          <span className="quick-activity-icon is-mpasi" aria-hidden="true">
            ⚡
          </span>
          <div>
            <h3>{t("quickLogSettingsTitle")}</h3>
            <p className="portal-muted">{t("quickLogSettingsDesc")}</p>
          </div>
        </div>
        <span className="disclosure-chevron" aria-hidden="true">
          ▾
        </span>
      </summary>
      <form
        className="portal-form settings-flat-form settings-collapsible-body"
        key={`bottle-${familyDetails.id}-${familyDetails.version}-${familyDetails.quickBottleMl.join(",")}-${(familyDetails.quickLogActions ?? QUICK_LOG_ACTIONS).join(",")}`}
        onSubmit={(event) =>
          void onSubmitForm(event, () =>
            onUpdateBottleShortcuts(new FormData(event.currentTarget)),
          )
        }
      >
        <div className="quick-log-checkbox-grid">
          {QUICK_LOG_ACTIONS.map((action) => {
            const activeActions = familyDetails.quickLogActions ?? [
              ...QUICK_LOG_ACTIONS,
            ];
            const labelMap: Record<QuickLogAction, string> = {
              bottle_shortcuts: `🍼 ${t("quickLogAction_bottle_shortcuts")}`,
              quick_wet: `💧 ${t("quickWet")}`,
              quick_pup: `🧷 ${t("quickPup")}`,
              sleep: `🌙 ${t("sleep")}`,
              breastfeed: `🤱 ${t("recordBreastfeed")}`,
              bottle: `🍼 ${t("recordBottle")}`,
              diaper: `🧷 ${t("recordDiaper")}`,
              pumping: `🫙 ${t("pumping")}`,
              mpasi: `🥣 ${t("recordMpasi")}`,
              medicine: `💊 ${t("recordMedicine")}`,
              symptom: `🌡️ ${t("recordSymptom")}`,
            };
            return (
              <label className="quick-log-checkbox-chip" key={action}>
                <input
                  type="checkbox"
                  name="quickLogActions"
                  value={action}
                  defaultChecked={activeActions.includes(action)}
                />
                <span>{labelMap[action]}</span>
              </label>
            );
          })}
        </div>
        <BottlePresetEditor initialValues={familyDetails.quickBottleMl} />
        <button className="portal-primary" disabled={busy} type="submit">
          {t("save")}
        </button>
      </form>
    </details>
  );
}

export function FamilySettingsSection({
  familyDetails,
  busy,
  onSubmitForm,
  runAction,
  onUpdateFamily,
  onChangeMyRole,
  onUpdateAiConsent,
}: {
  familyDetails: FamilyDetails;
  busy: boolean;
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onUpdateFamily: (form: FormData) => Promise<void>;
  onChangeMyRole: (role: "mom" | "dad") => Promise<void>;
  onUpdateAiConsent: (enabled: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <div className="settings-card" id="settings-preferences">
      {isParentRole(familyDetails.role) && (
        <div className="portal-family-management">
          <div className="settings-section-head">
            <span className="quick-activity-icon is-sleep" aria-hidden="true">
              🏡
            </span>
            <h3>{t("familySettings")}</h3>
          </div>
          <form
            className="portal-form portal-nested-form"
            key={`family-${familyDetails.id}-${familyDetails.version}`}
            onSubmit={(event) =>
              void onSubmitForm(event, () =>
                onUpdateFamily(new FormData(event.currentTarget)),
              )
            }
          >
            <label>
              {t("familyName")}
              <input
                name="familyName"
                defaultValue={familyDetails.name}
                required
                maxLength={60}
              />
            </label>
            <label>
              {t("timezone")}
              <select
                name="timezone"
                defaultValue={familyDetails.timezone}
                required
              >
                {familyDetails.timezones.map((timezone) => (
                  <option key={timezone} value={timezone}>
                    {timezone.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("pumpingMode")}
              <select
                name="pumpingSideMode"
                defaultValue={familyDetails.pumpingSideMode}
              >
                <option value="combined">{t("combined")}</option>
                <option value="separate">{t("separate")}</option>
              </select>
            </label>
            <label>
              {t("defaultChild")}
              <select
                name="defaultChildId"
                defaultValue={familyDetails.defaultChildId ?? ""}
              >
                <option value="">{t("defaultChildFirst")}</option>
                {familyDetails.children.map((child) => (
                  <option key={child.id} value={child.id}>
                    {child.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="portal-primary" disabled={busy} type="submit">
              {t("saveFamily")}
            </button>
          </form>
          <label className="portal-role-field">
            {t("myRole")}
            <select
              value={familyDetails.role}
              onChange={(event) =>
                void runAction(() =>
                  onChangeMyRole(event.target.value as "mom" | "dad"),
                )
              }
            >
              <option value="mom">{t("mom")}</option>
              <option value="dad">{t("dad")}</option>
            </select>
          </label>
          <section
            className="portal-section ai-consent-settings"
            aria-labelledby="ai-consent-title"
          >
            <h4 id="ai-consent-title">{t("aiConsentHeading")}</h4>
            <p>{t("aiConsentExplanation")}</p>
            <form
              key={`${familyDetails.id}:${familyDetails.aiConsent}`}
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void runAction(() =>
                  onUpdateAiConsent(form.get("enabled") === "on"),
                );
              }}
            >
              <label className="ai-consent-label">
                <input
                  name="enabled"
                  type="checkbox"
                  defaultChecked={familyDetails.aiConsent}
                />
                {t("aiConsentToggle")}
              </label>
              <button
                className="portal-secondary"
                disabled={busy}
                type="submit"
              >
                {t("saveAiConsent")}
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
