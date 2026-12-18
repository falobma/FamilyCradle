import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { OptionSelector } from "../../components/OptionSelector";
import {
  CARE_SCHEDULE_INTERVAL_OPTIONS,
  isFeedingEnabled,
  isModuleEnabled,
  previewScheduleTimes,
} from "@familycradle/shared";
import type { TrackableModule } from "@familycradle/shared";
import { apiRequest, isParentRole } from "./familyApi";
import { ActivityIcon } from "../../components/ActivityIcon";
import type {
  CareScheduleItem,
  FamilySummary,
  ReminderSetting,
} from "./familyApi";

const VISIBLE_REMINDER_KINDS = new Set<ReminderSetting["kind"]>([
  "feed_interval",
  "pump_interval",
]);

function formatIntervalOption(minutes: number, hoursLabel: string) {
  const hours = minutes / 60;
  const formatted = Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
  return `${formatted} ${hoursLabel}`;
}

export function ScheduleSettings({
  familyId,
  role,
  enabledModules,
}: {
  familyId: string;
  role: FamilySummary["role"];
  enabledModules?: TrackableModule[];
}) {
  const { t } = useTranslation();
  const canEditSchedule = isParentRole(role);
  const [schedules, setSchedules] = useState<CareScheduleItem[]>([]);
  const [reminders, setReminders] = useState<ReminderSetting[]>([]);
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<{ schedules?: CareScheduleItem[] }>(
        `/api/families/${encodeURIComponent(familyId)}/schedules`,
      ).catch(() => null),
      apiRequest<{
        settings?: ReminderSetting[];
        vapidPublicKey?: string | null;
        pushEnabled?: boolean;
      }>(`/api/reminders?familyId=${encodeURIComponent(familyId)}`).catch(
        () => null,
      ),
    ]).then(([schedulesRes, remindersRes]) => {
      if (!active) return;
      setErrorMessage(
        !schedulesRes && !remindersRes ? tRef.current("requestError") : "",
      );
      setSchedules(
        Array.isArray(schedulesRes?.schedules) ? schedulesRes.schedules : [],
      );
      setReminders(
        Array.isArray(remindersRes?.settings)
          ? remindersRes.settings.filter((item) =>
              VISIBLE_REMINDER_KINDS.has(item.kind),
            )
          : [],
      );
      setVapidKey(remindersRes?.vapidPublicKey ?? null);
      setPushEnabled(Boolean(remindersRes?.pushEnabled));
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [familyId]);

  const updateSchedule = (index: number, patch: Partial<CareScheduleItem>) =>
    setSchedules((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );

  const findReminderFor = (
    item: CareScheduleItem,
  ): ReminderSetting | undefined => {
    if (item.kind === "feeding" && item.childId) {
      return reminders.find(
        (r) => r.kind === "feed_interval" && r.childId === item.childId,
      );
    }
    if (item.kind === "pumping") {
      return reminders.find((r) => r.kind === "pump_interval");
    }
    return undefined;
  };

  const updateReminderFor = (
    item: CareScheduleItem,
    patch: Partial<ReminderSetting>,
  ) => {
    setReminders((rows) =>
      rows.map((row) => {
        if (
          item.kind === "feeding" &&
          row.kind === "feed_interval" &&
          row.childId === item.childId
        ) {
          return { ...row, ...patch };
        }
        if (item.kind === "pumping" && row.kind === "pump_interval") {
          return { ...row, ...patch };
        }
        return row;
      }),
    );
  };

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

  function validateAll(): string | null {
    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
    for (const item of schedules) {
      const label =
        item.kind === "feeding"
          ? `${t("feedingScheduleTitle")} · ${item.childName ?? ""}`
          : t("pumpingScheduleTitle");
      if (!timePattern.test(item.startTime)) {
        return t("reminderInvalidQuietTime", { item: label });
      }
    }
    for (const r of reminders) {
      const label =
        r.kind === "feed_interval"
          ? `${r.childName} · ${t("reminderKind_feed_interval")}`
          : `${r.childName} · ${t("reminderKind_pump_interval")}`;
      if (
        r.intervalHours === null ||
        !Number.isInteger(r.intervalHours) ||
        r.intervalHours < 1 ||
        r.intervalHours > 12
      ) {
        return t("reminderInvalidInterval", { item: label });
      }
      if ((r.quietStart && !r.quietEnd) || (!r.quietStart && r.quietEnd)) {
        return t("reminderInvalidQuietPair", { item: label });
      }
      if (
        (r.quietStart && !timePattern.test(r.quietStart)) ||
        (r.quietEnd && !timePattern.test(r.quietEnd))
      ) {
        return t("reminderInvalidQuietTime", { item: label });
      }
    }
    return null;
  }

  async function save() {
    setMessage("");
    setErrorMessage("");
    const validationError = validateAll();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }
    setBusy(true);
    try {
      const tasks: Array<Promise<unknown>> = [];
      if (canEditSchedule && schedules.length > 0) {
        tasks.push(
          apiRequest<{ schedules?: CareScheduleItem[] }>(
            `/api/families/${encodeURIComponent(familyId)}/schedules`,
            "PUT",
            {
              schedules: schedules.map((item) => ({
                childId: item.childId,
                kind: item.kind,
                enabled: item.enabled,
                dailyCount: item.dailyCount,
                intervalMinutes: item.intervalMinutes,
                startTime: item.startTime,
                carryOverOvernight: item.carryOverOvernight,
              })),
            },
          ).then((result) => {
            if (Array.isArray(result?.schedules)) {
              setSchedules(result.schedules);
            }
          }),
        );
      }
      if (reminders.length > 0) {
        tasks.push(
          apiRequest("/api/reminders", "PUT", {
            familyId,
            settings: reminders.map((r) => {
              const matchedSchedule = schedules.find((s) =>
                r.kind === "feed_interval"
                  ? s.kind === "feeding" && s.childId === r.childId
                  : s.kind === "pumping",
              );
              const syncedIntervalHours = matchedSchedule
                ? Math.max(
                    1,
                    Math.min(
                      12,
                      Math.round(matchedSchedule.intervalMinutes / 60),
                    ),
                  )
                : (r.intervalHours ?? 3);
              return {
                childId: r.childId,
                kind: r.kind,
                enabled: r.enabled,
                intervalHours: syncedIntervalHours,
                quietStart: r.quietStart,
                quietEnd: r.quietEnd,
                ignoreQuietHours: r.ignoreQuietHours,
                hideDetails: r.hideDetails,
              };
            }),
          }),
        );
      }
      await Promise.all(tasks);
      setMessage(t("schedulesSaved"));
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t("requestError"),
      );
    } finally {
      setBusy(false);
    }
  }

  const hasCards = schedules.length > 0;

  return (
    <section className="portal-section" aria-labelledby="schedules-heading">
      <div className="settings-section-head">
        <span className="quick-activity-icon is-pumping" aria-hidden="true">
          ⏰
        </span>
        <div>
          <h3 id="schedules-heading">{t("schedulesTitle")}</h3>
          <p className="portal-muted">{t("schedulesDesc")}</p>
        </div>
      </div>
      {!canEditSchedule && (
        <p className="portal-muted">{t("schedulesParentOnlyHint")}</p>
      )}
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
      {!vapidKey && <p className="portal-muted">{t("pushNotConfigured")}</p>}
      {typeof navigator !== "undefined" &&
        /iPhone|iPad|iPod/.test(navigator.userAgent) &&
        !window.matchMedia("(display-mode: standalone)").matches && (
          <p className="portal-muted">{t("iosInstallPushHint")}</p>
        )}

      {loaded && !hasCards && reminders.length === 0 && (
        <p className="portal-muted">{t("noChildren")}</p>
      )}

      <div className="schedule-settings-list">
        {schedules.map((item, index) => {
          if (item.kind === "feeding" && !isFeedingEnabled(enabledModules)) {
            return null;
          }
          if (
            item.kind === "pumping" &&
            !isModuleEnabled(enabledModules, "pumping")
          ) {
            return null;
          }
          const preview = previewScheduleTimes({
            dailyCount: item.dailyCount,
            intervalMinutes: item.intervalMinutes,
            startTime: item.startTime,
          });
          const title =
            item.kind === "feeding"
              ? `${t("feedingScheduleTitle")} · ${item.childName ?? ""}`
              : t("pumpingScheduleTitle");
          const reminder = findReminderFor(item);
          return (
            <div
              className="portal-reminder-row schedule-settings-card"
              key={`${item.kind}:${item.childId ?? "family"}`}
            >
              <div className="schedule-settings-card-head">
                <strong className="schedule-settings-title">
                  <ActivityIcon
                    kind={item.kind === "feeding" ? "bottle" : "pumping"}
                    size={18}
                  />{" "}
                  {title}
                </strong>
                <label className="schedule-toggle-label">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    disabled={!canEditSchedule || busy}
                    onChange={(event) =>
                      updateSchedule(index, { enabled: event.target.checked })
                    }
                  />{" "}
                  {t("scheduleEnabled")}
                </label>
              </div>

              <div className="schedule-settings-fields">
                <label>
                  {t("scheduleDailyCount")}
                  <OptionSelector
                    title={t("scheduleDailyCount")}
                    disabled={!canEditSchedule || busy}
                    value={String(item.dailyCount)}
                    onChange={(next) =>
                      updateSchedule(index, {
                        dailyCount: Number(next),
                      })
                    }
                  >
                    {Array.from({ length: 16 }, (_, n) => n + 1).map(
                      (count) => (
                        <option key={count} value={count}>
                          {t("scheduleTimesPerDay", { count })}
                        </option>
                      ),
                    )}
                  </OptionSelector>
                </label>

                <label>
                  {t("scheduleIntervalLabel")}
                  <OptionSelector
                    title={t("scheduleIntervalLabel")}
                    disabled={!canEditSchedule || busy}
                    value={String(item.intervalMinutes)}
                    onChange={(next) =>
                      updateSchedule(index, {
                        intervalMinutes: Number(next),
                      })
                    }
                  >
                    {CARE_SCHEDULE_INTERVAL_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {t("scheduleEveryHours", {
                          hours: formatIntervalOption(minutes, t("hoursUnit")),
                        })}
                      </option>
                    ))}
                  </OptionSelector>
                </label>

                <label>
                  {t("scheduleStartTime")}
                  <input
                    type="time"
                    disabled={!canEditSchedule || busy}
                    value={item.startTime}
                    onChange={(event) => {
                      if (event.target.value) {
                        updateSchedule(index, {
                          startTime: event.target.value,
                        });
                      }
                    }}
                  />
                </label>
              </div>

              <label className="schedule-overnight-toggle">
                <input
                  type="checkbox"
                  checked={item.carryOverOvernight}
                  disabled={!canEditSchedule || busy}
                  onChange={(event) =>
                    updateSchedule(index, {
                      carryOverOvernight: event.target.checked,
                    })
                  }
                />{" "}
                {item.kind === "feeding"
                  ? t("scheduleCarryOverFeeding")
                  : t("scheduleCarryOverPumping")}
              </label>

              <div
                className="schedule-preview"
                aria-label={t("schedulePreviewLabel")}
              >
                <span className="schedule-preview-label">
                  {t("schedulePreviewLabel")}
                </span>
                <div className="schedule-preview-chips">
                  {preview.map((slot, slotIdx) => (
                    <span
                      className="schedule-preview-chip"
                      key={`${slotIdx}-${slot.time}`}
                    >
                      #{slotIdx + 1} {slot.time}
                      {slot.nextDay ? ` (${t("scheduleNextDayShort")})` : ""}
                    </span>
                  ))}
                </div>
              </div>

              {reminder && (
                <details className="schedule-push-subrow schedule-push-collapsible">
                  <summary className="schedule-push-summary">
                    <span className="schedule-preview-label">
                      {t("schedulePushHeading")}
                    </span>
                    <span className="schedule-push-summary-right">
                      <span
                        className={`schedule-push-pill ${reminder.enabled ? "is-on" : ""}`}
                      >
                        {reminder.enabled ? "ON" : "OFF"}
                      </span>
                      <span className="disclosure-chevron" aria-hidden="true">
                        ▾
                      </span>
                    </span>
                  </summary>
                  <div className="schedule-push-controls">
                    <label className="schedule-toggle-label">
                      <input
                        type="checkbox"
                        checked={reminder.enabled}
                        disabled={busy}
                        onChange={(event) =>
                          updateReminderFor(item, {
                            enabled: event.target.checked,
                          })
                        }
                      />{" "}
                      {t("reminderEnabled")}
                    </label>
                    <label>
                      {t("quietHoursStart")}{" "}
                      <input
                        type="time"
                        disabled={busy}
                        value={reminder.quietStart ?? ""}
                        onChange={(event) =>
                          updateReminderFor(item, {
                            quietStart: event.target.value || null,
                          })
                        }
                      />
                    </label>
                    <label>
                      {t("quietHoursEnd")}{" "}
                      <input
                        type="time"
                        disabled={busy}
                        value={reminder.quietEnd ?? ""}
                        onChange={(event) =>
                          updateReminderFor(item, {
                            quietEnd: event.target.value || null,
                          })
                        }
                      />
                    </label>
                    <label className="schedule-toggle-label">
                      <input
                        type="checkbox"
                        checked={reminder.hideDetails}
                        disabled={busy}
                        onChange={(event) =>
                          updateReminderFor(item, {
                            hideDetails: event.target.checked,
                          })
                        }
                      />{" "}
                      {t("hideLockScreenDetails")}
                    </label>
                  </div>
                </details>
              )}
            </div>
          );
        })}

        {!hasCards &&
          reminders.map((r, index) => (
            <div
              className="portal-reminder-row schedule-settings-card"
              key={`${r.childId}:${r.kind}`}
            >
              <strong>
                {r.childName} ·{" "}
                {r.kind === "feed_interval"
                  ? t("reminderKind_feed_interval")
                  : t("reminderKind_pump_interval")}
              </strong>
              <label className="schedule-toggle-label">
                <input
                  type="checkbox"
                  checked={r.enabled}
                  disabled={busy}
                  onChange={(event) =>
                    setReminders((rows) =>
                      rows.map((row, i) =>
                        i === index
                          ? { ...row, enabled: event.target.checked }
                          : row,
                      ),
                    )
                  }
                />{" "}
                {t("reminderEnabled")}
              </label>
            </div>
          ))}
      </div>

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
      {(canEditSchedule || reminders.length > 0) && (
        <button
          className="portal-primary"
          disabled={busy || (schedules.length === 0 && reminders.length === 0)}
          onClick={() => void save()}
          type="button"
        >
          {t("save")}
        </button>
      )}
    </section>
  );
}
