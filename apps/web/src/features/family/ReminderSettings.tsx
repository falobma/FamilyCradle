import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiRequest } from "./familyApi";
import type { ReminderSetting } from "./familyApi";

export function ReminderSettings({ familyId }: { familyId: string }) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<ReminderSetting[]>([]);
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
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
        setSettings(result.settings);
        setVapidKey(result.vapidPublicKey);
        setPushEnabled(result.pushEnabled);
      })
      .catch(() => {
        if (active) setMessage(tRef.current("requestError"));
      });
    return () => {
      active = false;
    };
  }, [familyId]);

  async function togglePush() {
    setBusy(true);
    setMessage("");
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
        await apiRequest(
          "/api/push/subscriptions",
          "POST",
          subscription.toJSON() as unknown as Record<string, unknown>,
        );
        setPushEnabled(true);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      await apiRequest("/api/reminders", "PUT", { familyId, settings });
      setMessage(t("remindersSaved"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("requestError"));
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
          {(item.kind === "feed_interval" || item.kind === "pump_interval") && (
            <label>
              {t("reminderIntervalHours")}{" "}
              <input
                type="number"
                min={1}
                max={12}
                value={item.intervalHours ?? 3}
                onChange={(e) =>
                  update(index, { intervalHours: Number(e.target.value) })
                }
              />
            </label>
          )}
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
          {item.kind === "medicine" && (
            <label>
              <input
                type="checkbox"
                checked={item.ignoreQuietHours}
                onChange={(e) =>
                  update(index, { ignoreQuietHours: e.target.checked })
                }
              />{" "}
              {t("ignoreQuietHours")}
            </label>
          )}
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
      {message && <p role="status">{message}</p>}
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
