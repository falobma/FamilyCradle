import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { OptionSelector } from "../../components/OptionSelector";
import {
  isModuleEnabled,
  MODULE_PRESETS,
  moduleForQuickAction,
  parseEnabledModules,
  QUICK_LOG_ACTIONS,
  TRACKABLE_MODULES,
} from "@familycradle/shared";
import type {
  ModulePresetId,
  QuickLogAction,
  TrackableModule,
} from "@familycradle/shared";
import { isParentRole } from "./familyApi";
import type { FamilyDetails } from "./familyApi";

const MODULE_META: Record<TrackableModule, { icon: string; tone: string }> = {
  breastfeed: { icon: "🤱", tone: "is-breastfeed" },
  bottle: { icon: "🍼", tone: "is-bottle" },
  pumping: { icon: "🫙", tone: "is-pumping" },
  diaper: { icon: "🧷", tone: "is-diaper" },
  sleep: { icon: "🌙", tone: "is-sleep" },
  mpasi: { icon: "🥣", tone: "is-mpasi" },
  illness: { icon: "🩺", tone: "is-illness" },
};

const PRESET_META: Array<{ id: ModulePresetId; icon: string }> = [
  { id: "all", icon: "✨" },
  { id: "breastfeed_pumping", icon: "🤱" },
  { id: "newborn", icon: "🍼" },
  { id: "solids_health", icon: "🥣" },
  { id: "health_only", icon: "🩺" },
];

export function TrackedModulesCard({
  familyDetails,
  busy,
  onSaveModules,
}: {
  familyDetails: FamilyDetails;
  busy: boolean;
  onSaveModules: (modules: TrackableModule[]) => Promise<void>;
}) {
  const { t } = useTranslation();
  const canEdit = isParentRole(familyDetails.role);
  const savedModules = parseEnabledModules(familyDetails.enabledModules);
  const savedKey = savedModules.join(",");
  const [draft, setDraft] = useState<TrackableModule[]>(savedModules);
  const [trackedKey, setTrackedKey] = useState(savedKey);
  if (trackedKey !== savedKey) {
    setTrackedKey(savedKey);
    setDraft(savedModules);
  }

  const isDirty = draft.join(",") !== savedKey;

  function toggleModule(mod: TrackableModule) {
    if (!canEdit) return;
    setDraft((current) =>
      current.includes(mod)
        ? current.filter((item) => item !== mod)
        : TRACKABLE_MODULES.filter(
            (item) => item === mod || current.includes(item),
          ),
    );
  }

  function applyPreset(presetId: ModulePresetId) {
    if (!canEdit) return;
    setDraft([...MODULE_PRESETS[presetId]]);
  }

  return (
    <section
      className="settings-card tracked-modules-card"
      id="settings-modules"
      aria-labelledby="tracked-modules-heading"
    >
      <header className="tracked-modules-hero">
        <div className="tracked-modules-hero-left">
          <span className="tracked-modules-hero-badge" aria-hidden="true">
            🎛️
          </span>
          <div>
            <div className="tracked-modules-title-row">
              <h3 id="tracked-modules-heading">{t("trackedModulesTitle")}</h3>
              <span className="tracked-modules-count-pill">
                {t("trackedModulesActiveCount", {
                  active: draft.length,
                  total: TRACKABLE_MODULES.length,
                })}
              </span>
            </div>
            <p className="portal-muted">{t("trackedModulesDesc")}</p>
          </div>
        </div>
      </header>

      {!canEdit && (
        <p className="tracked-modules-readonly-note">
          🔒 {t("trackedModulesParentOnly")}
        </p>
      )}

      {canEdit && (
        <div className="tracked-modules-presets-wrap">
          <span className="tracked-modules-section-label">
            {t("trackedModulesPresetsLabel")}
          </span>
          <div
            className="tracked-modules-presets"
            role="group"
            aria-label={t("trackedModulesPresetsLabel")}
          >
            {PRESET_META.map(({ id: presetId, icon }) => {
              const presetMods = MODULE_PRESETS[presetId];
              const isSelected = presetMods.join(",") === draft.join(",");
              return (
                <button
                  key={presetId}
                  type="button"
                  aria-pressed={isSelected}
                  className={`tracked-preset-pill${isSelected ? " is-active" : ""}`}
                  onClick={() => applyPreset(presetId)}
                >
                  <span aria-hidden="true">{icon}</span>
                  <span>{t(`trackedPreset_${presetId}`)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="tracked-modules-grid">
        {TRACKABLE_MODULES.map((mod) => {
          const active = draft.includes(mod);
          const meta = MODULE_META[mod];
          return (
            <label
              key={mod}
              className={`tracked-module-tile${active ? " is-active" : " is-off"}${
                !canEdit ? " is-readonly" : ""
              }`}
            >
              <span
                className={`tracked-module-icon-badge ${meta.tone}`}
                aria-hidden="true"
              >
                {meta.icon}
              </span>
              <span className="tracked-module-text">
                <strong>{t(`trackedModule_${mod}`)}</strong>
                <small>{t(`trackedModuleDesc_${mod}`)}</small>
              </span>
              <span className="tracked-module-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={active}
                  disabled={!canEdit || busy}
                  onChange={() => toggleModule(mod)}
                />
                <span className="tracked-switch-track" aria-hidden="true">
                  <span className="tracked-switch-thumb" />
                </span>
              </span>
            </label>
          );
        })}
      </div>

      <footer className="tracked-modules-footer">
        <p className="tracked-modules-safe-note">
          <span aria-hidden="true">🔒</span>
          <span>{t("trackedModulesDataSafeNote")}</span>
        </p>

        {canEdit && (
          <div className="tracked-modules-actions">
            {isDirty && (
              <button
                type="button"
                className="portal-secondary"
                disabled={busy}
                onClick={() => setDraft(savedModules)}
              >
                {t("cancel")}
              </button>
            )}
            <button
              type="button"
              className="portal-primary"
              disabled={busy || !isDirty}
              onClick={() => void onSaveModules(draft)}
            >
              {t("trackedSaveBtn", "Save trackers")}
            </button>
          </div>
        )}
      </footer>
    </section>
  );
}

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
        key={`bottle-${familyDetails.id}-${familyDetails.version}-${familyDetails.quickBottleMl.join(",")}-${(familyDetails.quickLogActions ?? QUICK_LOG_ACTIONS).join(",")}-${parseEnabledModules(familyDetails.enabledModules).join(",")}`}
        onSubmit={(event) =>
          void onSubmitForm(event, () =>
            onUpdateBottleShortcuts(new FormData(event.currentTarget)),
          )
        }
      >
        {(() => {
          const enabledMods = parseEnabledModules(familyDetails.enabledModules);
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
          const visibleActions = QUICK_LOG_ACTIONS.filter((action) =>
            isModuleEnabled(enabledMods, moduleForQuickAction(action)),
          );
          const preservedHidden = activeActions.filter(
            (action) =>
              !isModuleEnabled(enabledMods, moduleForQuickAction(action)),
          );
          return (
            <>
              {preservedHidden.map((action) => (
                <input
                  key={`hidden-${action}`}
                  type="hidden"
                  name="quickLogActions"
                  value={action}
                />
              ))}
              {visibleActions.length > 0 ? (
                <div className="quick-log-checkbox-grid">
                  {visibleActions.map((action) => (
                    <label className="quick-log-checkbox-chip" key={action}>
                      <input
                        type="checkbox"
                        name="quickLogActions"
                        value={action}
                        defaultChecked={activeActions.includes(action)}
                      />
                      <span>{labelMap[action]}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="portal-muted">{t("trackedModulesAllOffHint")}</p>
              )}
              {isModuleEnabled(enabledMods, "bottle") ? (
                <BottlePresetEditor
                  initialValues={familyDetails.quickBottleMl}
                />
              ) : (
                <input
                  type="hidden"
                  name="quickBottleMl"
                  value={familyDetails.quickBottleMl.join(",")}
                />
              )}
            </>
          );
        })()}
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
              <OptionSelector
                name="timezone"
                title={t("timezone")}
                defaultValue={familyDetails.timezone}
              >
                {familyDetails.timezones.map((timezone) => (
                  <option key={timezone} value={timezone}>
                    {timezone.replaceAll("_", " ")}
                  </option>
                ))}
              </OptionSelector>
            </label>
            <label>
              {t("pumpingMode")}
              <OptionSelector
                name="pumpingSideMode"
                title={t("pumpingMode")}
                defaultValue={familyDetails.pumpingSideMode}
              >
                <option value="combined">{t("combined")}</option>
                <option value="separate">{t("separate")}</option>
              </OptionSelector>
            </label>
            <label>
              {t("defaultChild")}
              <OptionSelector
                name="defaultChildId"
                title={t("defaultChild")}
                defaultValue={familyDetails.defaultChildId ?? ""}
              >
                <option value="">{t("defaultChildFirst")}</option>
                {familyDetails.children.map((child) => (
                  <option key={child.id} value={child.id}>
                    {child.name}
                  </option>
                ))}
              </OptionSelector>
            </label>
            <button className="portal-primary" disabled={busy} type="submit">
              {t("saveFamily")}
            </button>
          </form>
          <label className="portal-role-field">
            {t("myRole")}
            <OptionSelector
              title={t("myRole")}
              value={familyDetails.role}
              onChange={(next) =>
                void runAction(() => onChangeMyRole(next as "mom" | "dad"))
              }
            >
              <option value="mom">{t("mom")}</option>
              <option value="dad">{t("dad")}</option>
            </OptionSelector>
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
