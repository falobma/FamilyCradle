import * as webPush from "web-push";
import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import type { createDatabase } from "./db/client.js";
import type { Environment } from "./config.js";
import {
  child,
  childVaccine,
  family,
  familyMember,
  logEntry,
  notificationLog,
  pushSubscription,
  reminderSetting,
  userProfile,
} from "./db/schema.js";
import { createUuidV7 } from "./ids.js";

type Database = ReturnType<typeof createDatabase>["db"];
type Candidate = { kind: string; refId: string; title: string; body: string; url: string };
const minute = 60_000;
const hour = 60 * minute;

function localParts(date: Date, timezone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function minutesOfDay(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours! * 60 + minutes!;
}

function quietNow(start: string | null, end: string | null, now: Date, timezone: string) {
  if (!start || !end || start === end) return false;
  const parts = localParts(now, timezone);
  const current = parts.hour * 60 + parts.minute;
  const quietStart = minutesOfDay(start);
  const quietEnd = minutesOfDay(end);
  return quietStart < quietEnd
    ? current >= quietStart && current < quietEnd
    : current >= quietStart || current < quietEnd;
}

function validEndpoint(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port) return false;
    const host = url.hostname;
    return [
      "fcm.googleapis.com",
      "updates.push.services.mozilla.com",
      "web.push.apple.com",
    ].includes(host);
  } catch {
    return false;
  }
}

function parseDetails(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function isDueWindow(due: number, now: number) {
  // Keep a full-day delivery window so a reminder suppressed by quiet hours
  // can be delivered after quiet hours end.
  return due <= now && due > now - 24 * hour;
}

export async function dispatchReminders(
  db: Database,
  environment: Environment,
  now = new Date(),
) {
  if (!environment.VAPID_PUBLIC_KEY || !environment.VAPID_PRIVATE_KEY || !environment.VAPID_SUBJECT) {
    return { status: "disabled", sent: 0, skipped: 0 };
  }
  webPush.setVapidDetails(
    environment.VAPID_SUBJECT,
    environment.VAPID_PUBLIC_KEY,
    environment.VAPID_PRIVATE_KEY,
  );
  const settings = await db
    .select({ setting: reminderSetting, familyTimezone: family.timezone, role: familyMember.role, language: userProfile.language, userTimezone: userProfile.timezone })
    .from(reminderSetting)
    .innerJoin(
      familyMember,
      and(
        eq(familyMember.familyId, reminderSetting.familyId),
        eq(familyMember.userId, reminderSetting.userId),
        isNull(familyMember.removedAt),
      ),
    )
    .innerJoin(family, and(eq(family.id, reminderSetting.familyId), isNull(family.deletedAt)))
    .leftJoin(userProfile, eq(userProfile.userId, reminderSetting.userId))
    .where(eq(reminderSetting.enabled, true));

  let sent = 0;
  let skipped = 0;
  const nowMs = now.valueOf();

  for (const { setting, familyTimezone, role, language, userTimezone } of settings) {
    const subscriptions = await db
      .select()
      .from(pushSubscription)
      .where(
        and(
          eq(pushSubscription.userId, setting.userId),
          isNull(pushSubscription.disabledAt),
        ),
      );
    if (subscriptions.length === 0) continue;
    const locale = language === "id" ? "id" : "en";
    const userTz = userTimezone ?? familyTimezone;
    if (
      quietNow(setting.quietStart, setting.quietEnd, now, userTz) &&
      !setting.ignoreQuietHours
    ) {
      skipped += 1;
      continue;
    }

    const recentEntries = await db
      .select()
      .from(logEntry)
      .where(
        and(
          eq(logEntry.familyId, setting.familyId),
          eq(logEntry.childId, setting.childId),
          isNull(logEntry.deletedAt),
          gte(logEntry.startedAt, new Date(nowMs - 36 * hour).toISOString()),
        ),
      )
      .orderBy(sql`${logEntry.startedAt} DESC`)
      .limit(100);
    const profile = await db
      .select({ name: child.name })
      .from(child)
      .where(eq(child.id, setting.childId))
      .get();
    let candidate: Candidate | null = null;
    const when = localParts(now, familyTimezone);
    const detail = (id: string, en: string) => (locale === "id" ? id : en);
    const url = "/account";

    if (setting.kind === "feed_interval") {
      const lastFeed = recentEntries.find((entry) => ["bottle", "breastfeed"].includes(entry.type));
      const sleeping = recentEntries.some((entry) => entry.type === "sleep" && ["running", "paused"].includes(entry.status));
      const interval = (setting.intervalHours ?? 3) * hour;
      if (lastFeed && !sleeping && nowMs - Date.parse(lastFeed.startedAt) >= interval) {
        candidate = {
          kind: "feed_interval",
          refId: `${setting.childId}:${lastFeed.id}`,
          title: "FamilyCradle",
          body: detail(`Sudah sekitar ${setting.intervalHours ?? 3} jam sejak catatan susu terakhir${profile ? ` untuk ${profile.name}` : ""}.`, `It has been about ${setting.intervalHours ?? 3} hours since the last feeding record${profile ? ` for ${profile.name}` : ""}.`),
          url,
        };
      }
    } else if (setting.kind === "pump_interval" && role === "mom") {
      const lastPump = recentEntries.find((entry) => entry.type === "pumping" && entry.createdBy === setting.userId);
      const interval = (setting.intervalHours ?? 3) * hour;
      if (lastPump && nowMs - Date.parse(lastPump.startedAt) >= interval) {
        candidate = {
          kind: "pump_interval",
          refId: `${setting.childId}:${lastPump.id}`,
          title: "FamilyCradle",
          body: detail(`Sudah sekitar ${setting.intervalHours ?? 3} jam sejak catatan pumping Anda${profile ? ` untuk ${profile.name}` : ""}.`, `It has been about ${setting.intervalHours ?? 3} hours since your last pumping record${profile ? ` for ${profile.name}` : ""}.`),
          url,
        };
      }
    } else if (setting.kind === "medicine") {
      const dueEntry = recentEntries.find((entry) => {
        if (entry.type !== "medicine") return false;
        const nextDose = parseDetails(entry.details).nextDoseInHours;
        return typeof nextDose === "number" && isDueWindow(Date.parse(entry.startedAt) + nextDose * hour, nowMs);
      });
      if (dueEntry) {
        candidate = {
          kind: "medicine",
          refId: dueEntry.id,
          title: "FamilyCradle",
          body: detail("Periksa jadwal obat yang sudah dicatat keluarga.", "Check the medicine schedule recorded by your family."),
          url,
        };
      }
    } else if (setting.kind === "vaccine") {
      const vaccines = await db
        .select()
        .from(childVaccine)
        .where(
          and(
            eq(childVaccine.familyId, setting.familyId),
            eq(childVaccine.childId, setting.childId),
            isNull(childVaccine.deletedAt),
            isNull(childVaccine.givenDate),
          ),
        )
        .orderBy(childVaccine.dueDate);
      const due = vaccines.find((vaccine) => {
        const days = Math.round((Date.parse(`${vaccine.dueDate}T00:00:00Z`) - Date.parse(`${when.date}T00:00:00Z`)) / 86_400_000);
        const dueDay = days === 0 || days === 3;
        const late = when.date > vaccine.windowEndDate;
        return late || dueDay;
      });
      if (due) {
        const late = when.date > due.windowEndDate;
        candidate = {
          kind: "vaccine",
          refId: `${due.id}:${late ? "late" : when.date === due.dueDate ? "due" : "3day"}`,
          title: "FamilyCradle",
          body: locale === "id"
            ? `${due.doseLabelId}${late ? " tercatat terlambat" : ` dijadwalkan ${due.dueDate}`}. Periksa jadwal bersama tenaga kesehatan.`
            : `${due.doseLabelEn}${late ? " is marked late" : ` is scheduled for ${due.dueDate}`}. Check the schedule with your health professional.`,
          url,
        };
      }
    } else if (setting.kind === "timer") {
      const timer = recentEntries.find((entry) => {
        if (!["running", "paused"].includes(entry.status)) return false;
        const age = nowMs - Date.parse(entry.startedAt);
        return (
          (entry.type === "sleep" && age >= 14 * hour) ||
          (entry.type === "breastfeed" && age >= 90 * minute) ||
          (entry.type === "pumping" && age >= hour)
        );
      });
      if (timer) {
        candidate = {
          kind: "timer",
          refId: timer.id,
          title: "FamilyCradle",
          body: detail("Sebuah timer masih berjalan. Periksa jurnal keluarga.", "A timer is still running. Check the family journal."),
          url,
        };
      }
    }

    if (!candidate) continue;
    const [claimed] = await db
      .insert(notificationLog)
      .values({
        id: createUuidV7(),
        userId: setting.userId,
        kind: candidate.kind,
        refId: candidate.refId,
        sentAt: now.toISOString(),
      })
      .onConflictDoNothing({
        target: [notificationLog.userId, notificationLog.kind, notificationLog.refId],
      })
      .returning({ id: notificationLog.id });
    if (!claimed) continue;

    const payload = JSON.stringify({
      title: candidate.title,
      body: setting.hideDetails
        ? detail("Ada pengingat baru di FamilyCradle.", "You have a new FamilyCradle reminder.")
        : candidate.body,
      url: candidate.url,
      tag: `${candidate.kind}:${candidate.refId}`,
    });
    let delivered = false;
    for (const subscription of subscriptions) {
      if (!validEndpoint(subscription.endpoint)) {
        await db.delete(pushSubscription).where(eq(pushSubscription.id, subscription.id));
        continue;
      }
      try {
        await webPush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          payload,
          { TTL: 3600 },
        );
        delivered = true;
        await db.update(pushSubscription).set({ failureCount: 0, lastUsedAt: now.toISOString() }).where(eq(pushSubscription.id, subscription.id));
        sent += 1;
      } catch (caught) {
        const statusCode = typeof caught === "object" && caught !== null && "statusCode" in caught ? caught.statusCode : null;
        if (statusCode === 404 || statusCode === 410) {
          await db.delete(pushSubscription).where(eq(pushSubscription.id, subscription.id));
        } else {
          await db
            .update(pushSubscription)
            .set({
              failureCount: sql`${pushSubscription.failureCount} + 1`,
              disabledAt: sql`CASE WHEN ${pushSubscription.failureCount} + 1 >= 5 THEN ${now.toISOString()} ELSE ${pushSubscription.disabledAt} END`,
            })
            .where(eq(pushSubscription.id, subscription.id));
        }
      }
    }
    if (!delivered) {
      await db.delete(notificationLog).where(eq(notificationLog.id, claimed.id));
    }
  }
  return { status: "ok", sent, skipped };
}
