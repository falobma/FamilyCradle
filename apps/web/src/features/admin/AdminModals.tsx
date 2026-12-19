import { useState } from "react";
import {
  applyFamilyAiUsageAction,
  deleteUserAccount,
  resetFamilyAiOverride,
  saveFamilyAiOverride,
  saveFamilyStatus,
  saveUserStatus,
  type AdminFamilyRow,
  type AdminOverviewResponse,
  type AdminUserRow,
  type AiOnExpiryBehavior,
} from "./adminApi";

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

function addDaysIsoDate(days: number, baseIso?: string | null): string {
  const baseMs =
    baseIso && !Number.isNaN(Date.parse(baseIso))
      ? Math.max(Date.now(), Date.parse(baseIso))
      : Date.now();
  return new Date(baseMs + days * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

export function AiOverrideModal({
  family,
  aiDefaults,
  onClose,
  onSaved,
}: {
  family: AdminFamilyRow;
  aiDefaults: AdminOverviewResponse["aiDefaults"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [aiPaused, setAiPaused] = useState(
    family.aiOverride?.aiPaused ?? false,
  );
  const [dailyOnDemand, setDailyOnDemand] = useState(
    family.aiOverride?.dailyOnDemandLimit !== null &&
      family.aiOverride?.dailyOnDemandLimit !== undefined
      ? String(family.aiOverride.dailyOnDemandLimit)
      : "",
  );
  const [dailyGlobal, setDailyGlobal] = useState(
    family.aiOverride?.dailyGlobalLimit !== null &&
      family.aiOverride?.dailyGlobalLimit !== undefined
      ? String(family.aiOverride.dailyGlobalLimit)
      : "",
  );
  const [weeklyInsight, setWeeklyInsight] = useState(
    family.aiOverride?.weeklyInsightLimit !== null &&
      family.aiOverride?.weeklyInsightLimit !== undefined
      ? String(family.aiOverride.weeklyInsightLimit)
      : "",
  );
  const [expiryDate, setExpiryDate] = useState(
    toDateInputValue(family.aiOverride?.aiExpiresAt),
  );
  const [onExpiry, setOnExpiry] = useState<AiOnExpiryBehavior>(
    family.aiOverride?.onExpiry ?? "disable_ai",
  );
  const [note, setNote] = useState(family.aiOverride?.note ?? "");
  const [customCreditDelta, setCustomCreditDelta] = useState("");
  const [saving, setSaving] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function parseOptionalInt(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0) return Number.NaN;
    return parsed;
  }

  async function handleQuickUsage(payload: {
    deltaBonusCredits?: number;
    resetTodayCounters?: boolean;
    resetWeeklyInsights?: boolean;
  }, successLabel: string) {
    setQuickBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      await applyFamilyAiUsageAction(family.id, payload);
      setStatusMsg(successLabel);
      setCustomCreditDelta("");
      onSaved();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update AI usage.",
      );
    } finally {
      setQuickBusy(false);
    }
  }

  function applyDurationPreset(days: number) {
    const nextDate = addDaysIsoDate(days, family.aiOverride?.aiExpiresAt);
    setExpiryDate(nextDate);
    setAiPaused(false);
  }

  function applyTierPreset(
    preset: "default" | "light" | "pro" | "zero",
  ) {
    if (preset === "default") {
      setDailyOnDemand("");
      setDailyGlobal("");
      setWeeklyInsight("");
      setAiPaused(false);
    } else if (preset === "light") {
      setWeeklyInsight("3");
      setDailyOnDemand("15");
      setDailyGlobal("60");
      setAiPaused(false);
    } else if (preset === "pro") {
      setWeeklyInsight("50");
      setDailyOnDemand("200");
      setDailyGlobal("500");
      setAiPaused(false);
    } else {
      setWeeklyInsight("0");
      setDailyOnDemand("0");
      setDailyGlobal("0");
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsedOnDemand = parseOptionalInt(dailyOnDemand);
    const parsedGlobal = parseOptionalInt(dailyGlobal);
    const parsedWeekly = parseOptionalInt(weeklyInsight);
    if (
      Number.isNaN(parsedOnDemand) ||
      Number.isNaN(parsedGlobal) ||
      Number.isNaN(parsedWeekly)
    ) {
      setError("Custom quota limits must be valid whole numbers (0 or higher).");
      return;
    }
    if (
      parsedOnDemand !== null &&
      parsedGlobal !== null &&
      parsedGlobal < parsedOnDemand
    ) {
      setError(
        "Daily global limit must be greater than or equal to daily on-demand limit.",
      );
      return;
    }

    const aiExpiresAt = expiryDate.trim()
      ? `${expiryDate.trim()}T23:59:59.000Z`
      : null;

    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      await saveFamilyAiOverride(family.id, {
        aiPaused,
        dailyOnDemandLimit: parsedOnDemand,
        dailyGlobalLimit: parsedGlobal,
        weeklyInsightLimit: parsedWeekly,
        aiExpiresAt,
        onExpiry,
        note: note.trim() || null,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save override.");
    } finally {
      setSaving(false);
    }
  }

  async function handleResetOverride() {
    setSaving(true);
    setError(null);
    try {
      await resetFamilyAiOverride(family.id);
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not reset override.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="sa-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sa-modal sa-modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sa-override-title"
      >
        <div className="sa-modal-head">
          <div>
            <h2 id="sa-override-title" className="sa-panel-title">
              Manage AI Usage &amp; Access · {family.name}
            </h2>
            <p className="sa-panel-sub">
              {family.aiEffectivePaused
                ? `AI is currently OFF · Saved bonus credits on hold: +${family.aiBonusCredits}`
                : `Today: ${family.aiQuotaToday.onDemandCalls}/${family.aiQuotaToday.dailyOnDemandLimit} AI messages · This week: ${family.aiInsightsThisWeek.used}/${family.aiInsightsThisWeek.limit} insights · Bonus: +${family.aiBonusCredits}`}
            </p>
          </div>
          <button
            type="button"
            className="sa-inline-btn"
            aria-label="Close dialog"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {/* Crystal-clear Effective AI Status Banner */}
        <div
          className={`sa-ai-status-banner ${family.aiEffectivePaused ? "is-off" : "is-on"}`}
          role="status"
        >
          <strong>
            {family.aiEffectivePaused
              ? family.aiOverride?.aiPaused
                ? "AI IS CURRENTLY OFF — Manually paused"
                : family.aiOverride?.aiExpiresAt &&
                    family.aiOverride.isExpired &&
                    family.aiOverride.onExpiry === "disable_ai"
                  ? `AI IS CURRENTLY OFF — Timed pass expired on ${toDateInputValue(family.aiOverride.aiExpiresAt)}`
                  : "AI IS CURRENTLY OFF — Global Free AI is disabled (no active pass)"
              : family.aiOverride?.aiExpiresAt
                ? `AI IS ACTIVE — Timed pass valid until ${toDateInputValue(family.aiOverride.aiExpiresAt)}`
                : "AI IS ACTIVE — Using current family limits"}
          </strong>
          <span>
            {family.aiEffectivePaused
              ? "This family currently has NO AI access (AI Insights, Curhat AI replies, AI summaries & voice transcription are blocked). To re-enable AI, set a future expiry date (e.g. +30 Days), clear expiry, or unpause below and click Save."
              : "AI Insights and Curhat AI are available for this family up to their daily/weekly limits (plus any bonus credits)."}
          </span>
        </div>

        {/* Instant Usage Controls: Non-expiring bonus credits + daily/weekly resets */}
        <div className="sa-modal-section">
          <div className="sa-modal-section-head">
            <h3>Add Non-Expiring Credits &amp; Reset Counters</h3>
            <span className="sa-pill is-mint">
              Balance: +{family.aiBonusCredits} bonus
            </span>
          </div>
          <p className="sa-panel-sub">
            Normal daily/weekly quota burns first. Bonus credits never expire
            and automatically unlock extra calls once caps are reached (held
            safely while AI is OFF).
          </p>
          <div className="sa-chip-bar">
            {[5, 10, 25, 50].map((amt) => (
              <button
                key={amt}
                type="button"
                className="sa-inline-btn"
                disabled={quickBusy}
                onClick={() =>
                  void handleQuickUsage(
                    { deltaBonusCredits: amt },
                    `Added +${amt} non-expiring bonus credits.`,
                  )
                }
              >
                +{amt} Credits
              </button>
            ))}
            {family.aiBonusCredits > 0 && (
              <button
                type="button"
                className="sa-inline-btn"
                disabled={quickBusy}
                onClick={() =>
                  void handleQuickUsage(
                    { deltaBonusCredits: -family.aiBonusCredits },
                    "Cleared bonus credit balance to 0.",
                  )
                }
              >
                Clear Bonus
              </button>
            )}
          </div>
          <div className="sa-quick-inline-row">
            <input
              type="number"
              className="sa-search-input"
              placeholder="Custom +/- credits (e.g. 15 or -5)"
              aria-label="Custom bonus credit delta"
              value={customCreditDelta}
              onChange={(e) => setCustomCreditDelta(e.target.value)}
            />
            <button
              type="button"
              className="sa-inline-btn"
              disabled={quickBusy || !customCreditDelta.trim()}
              onClick={() => {
                const delta = Number(customCreditDelta.trim());
                if (!Number.isInteger(delta) || delta === 0) {
                  setError("Enter a non-zero whole number for bonus credits.");
                  return;
                }
                void handleQuickUsage(
                  { deltaBonusCredits: delta },
                  `Adjusted bonus credits by ${delta > 0 ? `+${delta}` : delta}.`,
                );
              }}
            >
              Apply Delta
            </button>
            <button
              type="button"
              className="sa-inline-btn"
              disabled={quickBusy}
              onClick={() =>
                void handleQuickUsage(
                  { resetTodayCounters: true },
                  "Reset today's daily AI call counter to 0.",
                )
              }
            >
              Reset Today
            </button>
            <button
              type="button"
              className="sa-inline-btn"
              disabled={quickBusy}
              onClick={() =>
                void handleQuickUsage(
                  { resetWeeklyInsights: true },
                  "Reset this week's insight counter to 0 (saved insights preserved).",
                )
              }
            >
              Reset This Week
            </button>
          </div>
        </div>

        <form className="sa-form" onSubmit={(e) => void handleSubmit(e)}>
          {/* Timed AI Access Pass / Expiry Date */}
          <div className="sa-modal-section">
            <div className="sa-modal-section-head">
              <h3>AI Capability Expiry Date (Paid Pass / Trial)</h3>
              {family.aiOverride?.aiExpiresAt && (
                <span
                  className={`sa-pill ${family.aiOverride.isExpired ? "is-coral" : "is-lilac"}`}
                >
                  {family.aiOverride.isExpired
                    ? `Expired ${toDateInputValue(family.aiOverride.aiExpiresAt)}`
                    : `Active until ${toDateInputValue(family.aiOverride.aiExpiresAt)}`}
                </span>
              )}
            </div>
            <div className="sa-chip-bar">
              <button
                type="button"
                className="sa-inline-btn"
                onClick={() => applyDurationPreset(7)}
              >
                +7 Days
              </button>
              <button
                type="button"
                className="sa-inline-btn"
                onClick={() => applyDurationPreset(30)}
              >
                +30 Days
              </button>
              <button
                type="button"
                className="sa-inline-btn"
                onClick={() => applyDurationPreset(90)}
              >
                +90 Days
              </button>
              <button
                type="button"
                className="sa-inline-btn"
                onClick={() => applyDurationPreset(365)}
              >
                +1 Year
              </button>
              {expiryDate && (
                <button
                  type="button"
                  className="sa-inline-btn"
                  onClick={() => setExpiryDate("")}
                >
                  Clear Expiry
                </button>
              )}
            </div>
            <div className="sa-field-row">
              <label className="sa-field">
                <span>AI Access Expiry Date (UTC end of day)</span>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                />
              </label>
              <label className="sa-field">
                <span>When Expiry Date Reached</span>
                <select
                  value={onExpiry}
                  onChange={(e) =>
                    setOnExpiry(e.target.value as AiOnExpiryBehavior)
                  }
                >
                  <option value="disable_ai">Disable AI on expiry</option>
                  <option value="revert_to_default">
                    Revert to free defaults
                  </option>
                </select>
              </label>
            </div>
          </div>

          {/* Recurring Quota Limits & Kill-Switch */}
          <div className="sa-modal-section">
            <div className="sa-modal-section-head">
              <h3>Recurring Limits &amp; Kill-Switch</h3>
              <div className="sa-chip-bar">
                <button
                  type="button"
                  className="sa-inline-btn"
                  onClick={() => applyTierPreset("default")}
                >
                  Default
                </button>
                <button
                  type="button"
                  className="sa-inline-btn"
                  onClick={() => applyTierPreset("light")}
                >
                  Light (3/wk)
                </button>
                <button
                  type="button"
                  className="sa-inline-btn"
                  onClick={() => applyTierPreset("pro")}
                >
                  Pro Pass (50/wk)
                </button>
                <button
                  type="button"
                  className="sa-inline-btn"
                  onClick={() => applyTierPreset("zero")}
                >
                  Zero Cap
                </button>
              </div>
            </div>

            <label className="sa-checkbox-row">
              <input
                type="checkbox"
                checked={aiPaused}
                onChange={(e) => setAiPaused(e.target.checked)}
              />
              <span>
                <strong>Pause AI features immediately</strong> (blocks Insights,
                Curhat replies, summaries &amp; voice transcription)
              </span>
            </label>

            <div className="sa-field-row">
              <label className="sa-field">
                <span>Weekly AI Insights</span>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  placeholder={`Default (${aiDefaults.weeklyInsightLimit})`}
                  value={weeklyInsight}
                  onChange={(e) => setWeeklyInsight(e.target.value)}
                />
              </label>
              <label className="sa-field">
                <span>Daily AI Messages</span>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  placeholder={`Default (${aiDefaults.dailyOnDemandLimit})`}
                  value={dailyOnDemand}
                  onChange={(e) => setDailyOnDemand(e.target.value)}
                />
              </label>
              <label className="sa-field">
                <span>Daily Hard Cap (opt.)</span>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  placeholder={`Default (${aiDefaults.dailyGlobalLimit})`}
                  value={dailyGlobal}
                  onChange={(e) => setDailyGlobal(e.target.value)}
                />
              </label>
            </div>

            <label className="sa-field">
              <span>Admin Note (optional)</span>
              <input
                type="text"
                maxLength={200}
                placeholder="e.g. QRIS supporter — 30-day Pro AI pass"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>

          {statusMsg && (
            <p className="sa-status-ok" role="status">
              {statusMsg}
            </p>
          )}
          {error && (
            <p className="portal-error" role="alert">
              {error}
            </p>
          )}

          <div className="sa-form-actions">
            {family.aiOverride && (
              <button
                type="button"
                className="sa-inline-btn is-danger"
                disabled={saving}
                onClick={() => void handleResetOverride()}
              >
                Reset All Overrides
              </button>
            )}
            <button
              type="button"
              className="sa-inline-btn"
              disabled={saving}
              onClick={onClose}
            >
              Close
            </button>
            <button type="submit" className="portal-primary" disabled={saving}>
              {saving ? "Saving…" : "Save AI Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function FamilyStatusModal({
  family,
  onClose,
  onSaved,
}: {
  family: AdminFamilyRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [suspended, setSuspended] = useState(!family.suspended);
  const [reason, setReason] = useState(family.suspendedReason ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await saveFamilyStatus(family.id, {
        suspended,
        reason: reason.trim() || null,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update family status.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="sa-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sa-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sa-family-status-title"
      >
        <div className="sa-modal-head">
          <div>
            <h2 id="sa-family-status-title" className="sa-panel-title">
              {family.suspended
                ? `Unsuspend Family · ${family.name}`
                : `Suspend Family · ${family.name}`}
            </h2>
            <p className="sa-panel-sub">
              {family.memberCount} member(s) · {family.ownerEmails.join(", ") || "—"}
            </p>
          </div>
          <button
            type="button"
            className="sa-inline-btn"
            aria-label="Close dialog"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <form className="sa-form" onSubmit={(e) => void handleSubmit(e)}>
          <label className="sa-checkbox-row">
            <input
              type="checkbox"
              checked={suspended}
              onChange={(e) => setSuspended(e.target.checked)}
            />
            <span>
              <strong>Suspend entire family workspace</strong> (blocks logs,
              health, AI &amp; push reminders for all members; reversible with
              zero data loss)
            </span>
          </label>

          <label className="sa-field">
            <span>Reason / Note (optional)</span>
            <input
              type="text"
              maxLength={240}
              placeholder="e.g. Abuse investigation or requested pause"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>

          {error && (
            <p className="portal-error" role="alert">
              {error}
            </p>
          )}

          <div className="sa-form-actions">
            <button
              type="button"
              className="sa-inline-btn"
              disabled={saving}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={suspended ? "sa-inline-btn is-danger" : "portal-primary"}
              disabled={saving}
            >
              {saving
                ? "Saving…"
                : suspended
                  ? "Suspend Family"
                  : "Unsuspend Family"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function UserModerationModal({
  user,
  initialMode,
  onClose,
  onSaved,
}: {
  user: AdminUserRow;
  initialMode: "status" | "delete";
  onClose: () => void;
  onSaved: () => void;
}) {
  const [mode, setMode] = useState<"status" | "delete">(initialMode);
  const [disabled, setDisabled] = useState(!user.disabled);
  const [reason, setReason] = useState(user.disabledReason ?? "");
  const [confirmEmail, setConfirmEmail] = useState("");
  const soleParentFamilies = (user.families ?? []).filter(
    (f) => f.isSoleParent,
  );
  const [soleFamilyMode, setSoleFamilyMode] = useState<
    "block" | "soft_delete" | "hard_delete"
  >(soleParentFamilies.length > 0 ? "soft_delete" : "block");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleStatusSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await saveUserStatus(user.id, {
        disabled,
        reason: reason.trim() || null,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update user status.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (confirmEmail.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
      setError(`Type "${user.email}" to confirm account deletion.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await deleteUserAccount(user.id, soleFamilyMode);
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete user account.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="sa-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sa-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sa-user-mod-title"
      >
        <div className="sa-modal-head">
          <div>
            <h2 id="sa-user-mod-title" className="sa-panel-title">
              Manage Account · {user.name}
            </h2>
            <p className="sa-panel-sub">
              {user.email} · {user.familyCount} family(ies) · {user.logCount} logs
            </p>
          </div>
          <button
            type="button"
            className="sa-inline-btn"
            aria-label="Close dialog"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="sa-segmented" role="group" aria-label="Account action">
          <button
            type="button"
            className={mode === "status" ? "is-active" : ""}
            onClick={() => {
              setMode("status");
              setError(null);
            }}
          >
            {user.disabled ? "Re-enable Account" : "Disable Account"}
          </button>
          <button
            type="button"
            className={mode === "delete" ? "is-active" : ""}
            onClick={() => {
              setMode("delete");
              setError(null);
            }}
          >
            Delete Account
          </button>
        </div>

        {mode === "status" ? (
          <form className="sa-form" onSubmit={(e) => void handleStatusSubmit(e)}>
            <label className="sa-checkbox-row">
              <input
                type="checkbox"
                checked={disabled}
                onChange={(e) => setDisabled(e.target.checked)}
              />
              <span>
                <strong>Disable this user account</strong> (revokes all active
                sessions immediately, blocks password &amp; Google sign-in, and
                stops push reminders; co-parent data stays safe)
              </span>
            </label>

            <label className="sa-field">
              <span>Reason / Internal Note (optional)</span>
              <input
                type="text"
                maxLength={240}
                placeholder="e.g. Spam / compromised account / user request"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>

            {error && (
              <p className="portal-error" role="alert">
                {error}
              </p>
            )}

            <div className="sa-form-actions">
              <button
                type="button"
                className="sa-inline-btn"
                disabled={saving}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={
                  disabled ? "sa-inline-btn is-danger" : "portal-primary"
                }
                disabled={saving}
              >
                {saving
                  ? "Saving…"
                  : disabled
                    ? "Disable Account"
                    : "Re-enable Account"}
              </button>
            </div>
          </form>
        ) : (
          <form className="sa-form" onSubmit={(e) => void handleDeleteSubmit(e)}>
            <p className="sa-panel-sub">
              Permanently deletes credentials, sessions, and profile for{" "}
              <strong>{user.email}</strong>. Shared records in co-parented
              families are anonymized as <em>Former member</em>.
            </p>

            {soleParentFamilies.length > 0 && (
              <div className="sa-modal-warning">
                <strong>
                  Sole parent of {soleParentFamilies.length} active family(ies):
                </strong>{" "}
                {soleParentFamilies.map((f) => f.name).join(", ")}
                <label className="sa-field" style={{ marginTop: 8 }}>
                  <span>How should sole-owned families be handled?</span>
                  <select
                    value={soleFamilyMode}
                    onChange={(e) =>
                      setSoleFamilyMode(
                        e.target.value as "block" | "soft_delete" | "hard_delete",
                      )
                    }
                  >
                    <option value="soft_delete">
                      Soft-delete sole families (7-day purge window)
                    </option>
                    <option value="hard_delete">
                      Permanently delete sole families immediately
                    </option>
                    <option value="block">
                      Refuse deletion while sole-owned families exist
                    </option>
                  </select>
                </label>
              </div>
            )}

            <label className="sa-field">
              <span>Type user email ({user.email}) to confirm</span>
              <input
                type="email"
                required
                placeholder={user.email}
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
              />
            </label>

            {error && (
              <p className="portal-error" role="alert">
                {error}
              </p>
            )}

            <div className="sa-form-actions">
              <button
                type="button"
                className="sa-inline-btn"
                disabled={saving}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="sa-inline-btn is-danger"
                disabled={saving}
              >
                {saving ? "Deleting…" : "Delete Account Permanently"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
