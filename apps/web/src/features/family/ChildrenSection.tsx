import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { isParentRole } from "./familyApi";
import type { Child, FamilyDetails } from "./familyApi";

export function ChildrenSection({
  familyDetails,
  busy,
  childFormOpen,
  setChildFormOpen,
  editingChildId,
  setEditingChildId,
  dateBounds,
  onSubmitForm,
  runAction,
  onCreateChild,
  onUpdateChild,
  onDeleteChild,
  onRestoreChild,
  onPermanentDeleteChild,
  onReorderChild,
}: {
  familyDetails: FamilyDetails;
  busy: boolean;
  childFormOpen: boolean;
  setChildFormOpen: (open: boolean) => void;
  editingChildId: string | null;
  setEditingChildId: (id: string | null) => void;
  dateBounds: { min: string; max: string };
  onSubmitForm: (
    event: FormEvent<HTMLFormElement>,
    action: () => Promise<void>,
  ) => Promise<void>;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onCreateChild: (form: FormData) => Promise<void>;
  onUpdateChild: (
    event: FormEvent<HTMLFormElement>,
    item: Child,
  ) => Promise<void>;
  onDeleteChild: (item: Child) => Promise<void>;
  onRestoreChild: (item: Child) => Promise<void>;
  onPermanentDeleteChild: (item: Child) => Promise<void>;
  onReorderChild: (item: Child, offset: -1 | 1) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <div className="portal-section">
      <div className="portal-section-title">
        <div className="settings-section-head">
          <span className="quick-activity-icon is-bottle" aria-hidden="true">
            👶
          </span>
          <h3>{t("children")}</h3>
        </div>
        {isParentRole(familyDetails.role) && (
          <button
            className="portal-inline-button"
            onClick={() => setChildFormOpen(!childFormOpen)}
            type="button"
          >
            {childFormOpen ? t("cancel") : `+ ${t("addChild")}`}
          </button>
        )}
      </div>
      {familyDetails.children.length > 0 ? (
        <ul className="portal-child-list">
          {familyDetails.children.map((child) => (
            <li key={child.id}>
              <div className="portal-child-summary">
                <strong>{child.name}</strong>
                <span>
                  {child.dateOfBirth} · {child.birthWeightG} g
                </span>
              </div>
              {isParentRole(familyDetails.role) && (
                <div className="portal-child-actions">
                  <button
                    className="portal-inline-button"
                    disabled={
                      busy || familyDetails.children[0]?.id === child.id
                    }
                    onClick={() =>
                      void runAction(() => onReorderChild(child, -1))
                    }
                    type="button"
                    aria-label={t("moveUp")}
                  >
                    ↑
                  </button>
                  <button
                    className="portal-inline-button"
                    disabled={
                      busy || familyDetails.children.at(-1)?.id === child.id
                    }
                    onClick={() =>
                      void runAction(() => onReorderChild(child, 1))
                    }
                    type="button"
                    aria-label={t("moveDown")}
                  >
                    ↓
                  </button>
                  <button
                    className="portal-inline-button"
                    onClick={() =>
                      setEditingChildId(
                        editingChildId === child.id ? null : child.id,
                      )
                    }
                    type="button"
                  >
                    {editingChildId === child.id ? t("cancel") : t("editChild")}
                  </button>
                  <button
                    className="portal-inline-button"
                    disabled={busy}
                    onClick={() => void runAction(() => onDeleteChild(child))}
                    type="button"
                  >
                    {t("deleteChild")}
                  </button>
                </div>
              )}
              {editingChildId === child.id && (
                <form
                  className="portal-child-edit"
                  onSubmit={(event) =>
                    void onSubmitForm(event, () => onUpdateChild(event, child))
                  }
                >
                  <label>
                    {t("childName")}
                    <input
                      autoComplete="off"
                      defaultValue={child.name}
                      name="name"
                      required
                    />
                  </label>
                  <div className="portal-form-row">
                    <label>
                      {t("sex")}
                      <select name="sex" defaultValue={child.sex}>
                        <option value="female">{t("female")}</option>
                        <option value="male">{t("male")}</option>
                      </select>
                    </label>
                    <label>
                      {t("dateOfBirth")}
                      <input
                        name="dateOfBirth"
                        type="date"
                        min={dateBounds.min}
                        max={dateBounds.max}
                        defaultValue={child.dateOfBirth}
                        required
                      />
                    </label>
                  </div>
                  <div className="portal-form-row">
                    <label>
                      {t("birthWeight")}
                      <input
                        name="birthWeightG"
                        type="number"
                        min={400}
                        max={7000}
                        defaultValue={child.birthWeightG}
                        required
                      />
                    </label>
                    <label>
                      {t("feedingModeLabel")}
                      <select
                        defaultValue={child.feedingMode}
                        name="feedingMode"
                      >
                        <option value="breastmilk">
                          {t("feedingMode_breastmilk")}
                        </option>
                        <option value="formula">
                          {t("feedingMode_formula")}
                        </option>
                        <option value="mixed">{t("feedingMode_mixed")}</option>
                      </select>
                    </label>
                  </div>
                  <div className="portal-form-row">
                    <label>
                      {t("birthLengthCm")}
                      <input
                        name="birthLengthCm"
                        type="number"
                        step="0.1"
                        min={30}
                        max={65}
                        defaultValue={
                          child.birthLengthMm !== null
                            ? child.birthLengthMm / 10
                            : ""
                        }
                      />
                    </label>
                    <label>
                      {t("birthHeadCircCm")}
                      <input
                        name="birthHeadCircCm"
                        type="number"
                        step="0.1"
                        min={20}
                        max={45}
                        defaultValue={
                          child.birthHeadCircMm !== null
                            ? child.birthHeadCircMm / 10
                            : ""
                        }
                      />
                    </label>
                  </div>
                  <div className="portal-form-row">
                    <label>
                      {t("gestationalWeeks")}
                      <input
                        name="gestationalAgeWeeks"
                        type="number"
                        min={22}
                        max={44}
                        defaultValue={child.gestationalAgeWeeks ?? ""}
                      />
                    </label>
                    <label>
                      {t("gestationalDays")}
                      <input
                        name="gestationalAgeDays"
                        type="number"
                        min={0}
                        max={6}
                        defaultValue={child.gestationalAgeDays ?? ""}
                      />
                    </label>
                  </div>
                  <label>
                    {t("allergiesNote")}
                    <input
                      name="allergiesNote"
                      maxLength={300}
                      defaultValue={child.allergiesNote ?? ""}
                    />
                  </label>
                  <button
                    className="portal-primary"
                    disabled={busy}
                    type="submit"
                  >
                    {t("saveChild")}
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="portal-muted">{t("noChildren")}</p>
      )}
      {childFormOpen && isParentRole(familyDetails.role) && (
        <form
          className="portal-form portal-nested-form"
          onSubmit={(event) =>
            void onSubmitForm(event, () =>
              onCreateChild(new FormData(event.currentTarget)),
            )
          }
        >
          <label>
            {t("childName")}
            <input autoComplete="off" name="childName" required />
          </label>
          <div className="portal-form-row">
            <label>
              {t("sex")}
              <select defaultValue="female" name="sex">
                <option value="female">{t("female")}</option>
                <option value="male">{t("male")}</option>
              </select>
            </label>
            <label>
              {t("dateOfBirth")}
              <input
                max={dateBounds.max}
                min={dateBounds.min}
                name="dateOfBirth"
                required
                type="date"
              />
            </label>
          </div>
          <div className="portal-form-row">
            <label>
              {t("birthWeight")}
              <input
                max={7000}
                min={400}
                name="birthWeightG"
                required
                type="number"
              />
            </label>
            <label>
              {t("feedingModeLabel")}
              <select defaultValue="mixed" name="feedingMode">
                <option value="breastmilk">
                  {t("feedingMode_breastmilk")}
                </option>
                <option value="formula">{t("feedingMode_formula")}</option>
                <option value="mixed">{t("feedingMode_mixed")}</option>
              </select>
            </label>
          </div>
          <div className="portal-form-row">
            <label>
              {t("birthLengthCm")}
              <input
                max={65}
                min={30}
                name="birthLengthCm"
                step="0.1"
                type="number"
              />
            </label>
            <label>
              {t("birthHeadCircCm")}
              <input
                max={45}
                min={20}
                name="birthHeadCircCm"
                step="0.1"
                type="number"
              />
            </label>
          </div>
          <div className="portal-form-row">
            <label>
              {t("gestationalWeeks")}
              <input
                max={44}
                min={22}
                name="gestationalAgeWeeks"
                type="number"
              />
            </label>
            <label>
              {t("gestationalDays")}
              <input max={6} min={0} name="gestationalAgeDays" type="number" />
            </label>
          </div>
          <label>
            {t("allergiesNote")}
            <input maxLength={300} name="allergiesNote" />
          </label>
          <button className="portal-primary" disabled={busy} type="submit">
            {t("saveChild")}
          </button>
        </form>
      )}
      {familyDetails.deletedChildren.length > 0 &&
        isParentRole(familyDetails.role) && (
          <details className="portal-deleted-children settings-deleted-drawer">
            <summary>
              <strong>{t("recentlyDeleted")}</strong>
              <span className="schedule-progress-pill">
                {familyDetails.deletedChildren.length}
              </span>
            </summary>
            <ul className="portal-child-list">
              {familyDetails.deletedChildren.map((child) => (
                <li key={child.id}>
                  <div className="portal-child-summary">
                    <strong>{child.name}</strong>
                    <span>{child.dateOfBirth}</span>
                  </div>
                  <div className="portal-child-actions">
                    <button
                      className="portal-inline-button"
                      disabled={busy}
                      onClick={() => void runAction(() => onRestoreChild(child))}
                      type="button"
                    >
                      {t("restoreChild")}
                    </button>
                    <button
                      className="portal-inline-button portal-danger-inline"
                      disabled={busy}
                      onClick={() =>
                        void runAction(() => onPermanentDeleteChild(child))
                      }
                      type="button"
                    >
                      {t("deletePermanently")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
    </div>
  );
}
