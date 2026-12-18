import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiRequest } from "./familyApi";
import type { ReminderSetting } from "./familyApi";

const VISIBLE_KINDS = new Set<ReminderSetting["kind"]>([
  "feed_interval",
  "pump_interval",
]);

export function ReminderSettings({ familyId }: { familyId: string }) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<ReminderSetting[]>([]);
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  useEffect(() => {
    let active = true;
    void apiRequest<{
      settings: ReminderSetting[];
      vapidPublicKey: string | null;
      pushEnabled: boolean;
    }>(`/api/reminders?familyId=${encodeURIComponent(familyId)}`)
      .then((result) => {
        if (!active) return;
        const rows = Array.isArray(result.settings)
          ? result.settings.filter((item) => VISIBLE_KINDS.has(item.kind))
          : [];
        setSettings(rows);
        setVapidKey(result.vapidPublicKey);
        setPushEnabled(result.pushEnabled);
      })
      .catch(() => {
        if (active) setErrorMessage(tRef.current("requestError"));
      });
    return () => {
      active = false;
    };
  }, [familyId]);

  async function togglePush() {
    setBusy(true);
    setMessage("");
    setErrorMessage("");
    try {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !vapidKey
      ) {
        throw new Error(t("pushUnavailable"));
      }
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing && pushEnabled) {
        await apiRequest("/api/push/subscriptions", "DELETE", {
          endpoint: existing.endpoint,
        });
        await existing.unsubscribe();
        setPushEnabled(false);
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error(t("pushDenied"));
        const base64 = vapidKey.replace(/-/g, "+").replace(/_/g, "/");
        const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
        const subscription =
          existing ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: Uint8Array.from(atob(padded), (c) =>
              c.charCodeAt(0),
            ),
          }));
        const subJson = subscription.toJSON();
        await apiRequest("/api/push/subscriptions", "POST", {
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        });
        setPushEnabled(true);
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  function validateSettings(): string | null {
    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
    for (const item of settings) {
      const label = `${item.childName} · ${labels[item.kind]}`;
      if (
        item.intervalHours === null ||
        !Number.isInteger(item.intervalHours) ||
        item.intervalHours < 1 ||
        item.intervalHours > 12
      ) {
        return t("reminderInvalidInterval", { item: label });
      }
      if (
        (item.quietStart && !item.quietEnd) ||
        (!item.quietStart && item.quietEnd)
      ) {
        return t("reminderInvalidQuietPair", { item: label });
      }
      if (item.quietStart && !timePattern.test(item.quietStart)) {
        return t("reminderInvalidQuietTime", { item: label });
      }
      if (item.quietEnd && !timePattern.test(item.quietEnd)) {
        return t("reminderInvalidQuietTime", { item: label });
      }
    }
    return null;
  }

  async function save() {
    setMessage("");
    setErrorMessage("");
    const validationError = validateSettings();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }
    setBusy(true);
    try {
      await apiRequest("/api/reminders", "PUT", {
        familyId,
        settings: settings.map((item) => ({
          childId: item.childId,
          kind: item.kind,
          enabled: item.enabled,
          intervalHours: item.intervalHours,
          quietStart: item.quietStart,
          quietEnd: item.quietEnd,
          ignoreQuietHours: item.ignoreQuietHours,
          hideDetails: item.hideDetails,
        })),
      });
      setMessage(t("remindersSaved"));
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  const update = (index: number, patch: Partial<ReminderSetting>) =>
    setSettings((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  const labels: Record<ReminderSetting["kind"], string> = {
    feed_interval: t("reminderKind_feed_interval"),
    pump_interval: t("reminderKind_pump_interval"),
    medicine: t("reminderKind_medicine"),
    vaccine: t("reminderKind_vaccine"),
    timer: t("reminderKind_timer"),
  };

  return (
    <section className="portal-section" aria-labelledby="reminders-heading">
      <h4 id="reminders-heading">{t("remindersTitle")}</h4>
      <p>{t("remindersDesc")}</p>
      <p className="portal-muted">{t("remindersScheduleSyncNote")}</p>
      {vapidKey && (
        <button
          className="portal-secondary"
          disabled={busy}
          onClick={() => void togglePush()}
          type="button"
        >
          {pushEnabled ? t("disableDevice") : t("enableDevice")}
        </button>
      )}
      {!vapidKey && <p>{t("pushNotConfigured")}</p>}
      {typeof navigator !== "undefined" &&
        /iPhone|iPad|iPod/.test(navigator.userAgent) &&
        !window.matchMedia("(display-mode: standalone)").matches && (
          <p>{t("iosInstallPushHint")}</p>
        )}
      {settings.map((item, index) => (
        <div
          className="portal-reminder-row"
          key={`${item.childId}:${item.kind}`}
        >
          <strong>
            {item.childName} · {labels[item.kind]}
          </strong>
          <label>
            <input
              type="checkbox"
              checked={item.enabled}
              onChange={(e) => update(index, { enabled: e.target.checked })}
            />{" "}
            {t("reminderEnabled")}
          </label>
          <label>
            {t("reminderIntervalHours")}{" "}
            <input
              type="number"
              min={1}
              max={12}
              value={item.intervalHours ?? ""}
              onChange={(e) =>
                update(index, {
                  intervalHours:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
            />
          </label>
          <label>
            {t("quietHoursStart")}{" "}
            <input
              type="time"
              value={item.quietStart ?? ""}
              onChange={(e) =>
                update(index, { quietStart: e.target.value || null })
              }
            />
          </label>
          <label>
            {t("quietHoursEnd")}{" "}
            <input
              type="time"
              value={item.quietEnd ?? ""}
              onChange={(e) =>
                update(index, { quietEnd: e.target.value || null })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={item.hideDetails}
              onChange={(e) => update(index, { hideDetails: e.target.checked })}
            />{" "}
            {t("hideLockScreenDetails")}
          </label>
        </div>
      ))}
      {errorMessage && (
        <p className="portal-message portal-error" role="alert">
          {errorMessage}
        </p>
      )}
      {message && (
        <p className="portal-message portal-notice" role="status">
          {message}
        </p>
      )}
      <button
        className="portal-primary"
        disabled={busy || settings.length === 0}
        onClick={() => void save()}
        type="button"
      >
        {t("save")}
      </button>
    </section>
  );
}
