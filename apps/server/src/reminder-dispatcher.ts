import {
  computeCareSchedulePlan,
  computeMedicinePlanDay,
  dateInTimeZone,
  isAllowedPushEndpoint,
  isFeedingEnabled,
  isLogTypeEnabled,
  isModuleEnabled,
  normalizeMedicineKey,
  parseEnabledModules,
} from "@familycradle/shared";
import type { MedicineLogForPlan, MedicinePlanRecord } from "@familycradle/shared";
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import {
  getDisabledUserIds,
  getSuspendedFamilyIds,
} from "./account-control.js";
import type { createDatabase } from "./db/client.js";
import type { Environment } from "./config.js";
import {
  careSchedule,
  careScheduleCheck,
  child,
  childVaccine,
  family,
  familyMember,
  logEntry,
  medicinePlan,
  notificationLog,
  pushSubscription,
  reminderSetting,
  userProfile,
} from "./db/schema.js";
import { createUuidV7 } from "./ids.js";

type Database = ReturnType<typeof createDatabase>["db"];
type Candidate = {
  kind: string;
  refId: string;
  title: string;
  body: string;
  url: string;
};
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

function quietNow(
  start: string | null,
  end: string | null,
  now: Date,
  timezone: string,
) {
  if (!start || !end || start === end) return false;
  const parts = localParts(now, timezone);
  const current = parts.hour * 60 + parts.minute;
  const quietStart = minutesOfDay(start);
  const quietEnd = minutesOfDay(end);
  return quietStart < quietEnd
    ? current >= quietStart && current < quietEnd
    : current >= quietStart || current < quietEnd;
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
  if (
    !environment.VAPID_PUBLIC_KEY ||
    !environment.VAPID_PRIVATE_KEY ||
    !environment.VAPID_SUBJECT
  ) {
    return { status: "disabled", sent: 0, skipped: 0 };
  }
  const webPush = await import("web-push");
  webPush.setVapidDetails(
    environment.VAPID_SUBJECT,
    environment.VAPID_PUBLIC_KEY,
    environment.VAPID_PRIVATE_KEY,
  );
  const settings = await db
    .select({
      setting: reminderSetting,
      familyTimezone: family.timezone,
      familyEnabledModules: family.enabledModules,
      role: familyMember.role,
      language: userProfile.language,
      userTimezone: userProfile.timezone,
      childName: child.name,
    })
    .from(reminderSetting)
    .innerJoin(
      familyMember,
      and(
        eq(familyMember.familyId, reminderSetting.familyId),
        eq(familyMember.userId, reminderSetting.userId),
        isNull(familyMember.removedAt),
      ),
    )
    .innerJoin(
      family,
      and(eq(family.id, reminderSetting.familyId), isNull(family.deletedAt)),
    )
    .innerJoin(
      child,
      and(eq(child.id, reminderSetting.childId), isNull(child.deletedAt)),
    )
    .leftJoin(userProfile, eq(userProfile.userId, reminderSetting.userId))
    .where(eq(reminderSetting.enabled, true));

  let sent = 0;
  let skipped = 0;
  const nowMs = now.valueOf();
  const [disabledUserIds, suspendedFamilyIds] = await Promise.all([
    getDisabledUserIds(db),
    getSuspendedFamilyIds(db),
  ]);

  for (const {
    setting,
    familyTimezone,
    familyEnabledModules,
    role,
    language,
    userTimezone,
    childName,
  } of settings) {
    if (
      disabledUserIds.has(setting.userId) ||
      suspendedFamilyIds.has(setting.familyId)
    ) {
      skipped += 1;
      continue;
    }
    const enabledModules = parseEnabledModules(familyEnabledModules);
    if (
      (setting.kind === "feed_interval" && !isFeedingEnabled(enabledModules)) ||
      (setting.kind === "pump_interval" &&
        !isModuleEnabled(enabledModules, "pumping")) ||
      (setting.kind === "medicine" &&
        !isModuleEnabled(enabledModules, "illness"))
    ) {
      skipped += 1;
      continue;
    }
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

    const lookbackIso = new Date(nowMs - 72 * hour).toISOString();
    const [
      recentEntries,
      familyPumpingEntries,
      sharedSchedule,
      recentScheduleChecks,
    ] = await Promise.all([
      db
        .select()
        .from(logEntry)
        .where(
          and(
            eq(logEntry.familyId, setting.familyId),
            eq(logEntry.childId, setting.childId),
            isNull(logEntry.deletedAt),
            gte(logEntry.startedAt, lookbackIso),
          ),
        )
        .orderBy(sql`${logEntry.startedAt} DESC`)
        .limit(100),
      setting.kind === "pump_interval" || setting.kind === "timer"
        ? db
            .select()
            .from(logEntry)
            .where(
              and(
                eq(logEntry.familyId, setting.familyId),
                isNull(logEntry.childId),
                eq(logEntry.type, "pumping"),
                isNull(logEntry.deletedAt),
                gte(logEntry.startedAt, lookbackIso),
              ),
            )
            .orderBy(sql`${logEntry.startedAt} DESC`)
            .limit(50)
        : Promise.resolve([]),
      setting.kind === "feed_interval"
        ? db
            .select()
            .from(careSchedule)
            .where(
              and(
                eq(careSchedule.familyId, setting.familyId),
                eq(careSchedule.childId, setting.childId),
                eq(careSchedule.kind, "feeding"),
              ),
            )
            .get()
        : setting.kind === "pump_interval"
          ? db
              .select()
              .from(careSchedule)
              .where(
                and(
                  eq(careSchedule.familyId, setting.familyId),
                  isNull(careSchedule.childId),
                  eq(careSchedule.kind, "pumping"),
                ),
              )
              .get()
          : Promise.resolve(undefined),
      setting.kind === "feed_interval"
        ? db
            .select()
            .from(careScheduleCheck)
            .where(
              and(
                eq(careScheduleCheck.familyId, setting.familyId),
                eq(careScheduleCheck.childId, setting.childId),
                eq(careScheduleCheck.kind, "feeding"),
                isNull(careScheduleCheck.deletedAt),
                gte(careScheduleCheck.checkedAt, lookbackIso),
              ),
            )
            .orderBy(sql`${careScheduleCheck.checkedAt} DESC`)
            .limit(50)
        : setting.kind === "pump_interval"
          ? db
              .select()
              .from(careScheduleCheck)
              .where(
                and(
                  eq(careScheduleCheck.familyId, setting.familyId),
                  isNull(careScheduleCheck.childId),
                  eq(careScheduleCheck.kind, "pumping"),
                  isNull(careScheduleCheck.deletedAt),
                  gte(careScheduleCheck.checkedAt, lookbackIso),
                ),
              )
              .orderBy(sql`${careScheduleCheck.checkedAt} DESC`)
              .limit(50)
          : Promise.resolve([]),
    ]);
    const candidates: Candidate[] = [];
    const when = localParts(now, familyTimezone);
    const detail = (id: string, en: string) => (locale === "id" ? id : en);
    const url = "/today";
    const formatSlotClock = (utcMs: number) => {
      const parts = localParts(new Date(utcMs), userTz);
      return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
    };

    if (setting.kind === "feed_interval") {
      const sleeping = recentEntries.some(
        (entry) =>
          entry.type === "sleep" &&
          ["running", "paused"].includes(entry.status),
      );
      if (sharedSchedule?.enabled) {
        const allFeedEvents = [
          ...recentEntries
            .filter(
              (entry) =>
                ["bottle", "breastfeed"].includes(entry.type) &&
                entry.status === "completed",
            )
            .map((entry) => ({
              id: entry.id,
              source: "log" as const,
              actualAt: entry.startedAt,
            })),
          ...recentScheduleChecks.map((check) => ({
            id: check.id,
            source: "check" as const,
            actualAt: check.checkedAt,
          })),
        ];
        const todayEvents = allFeedEvents.filter(
          (event) =>
            dateInTimeZone(Date.parse(event.actualAt), familyTimezone) ===
            when.date,
        );
        const previousEvents = allFeedEvents
          .filter(
            (event) =>
              dateInTimeZone(Date.parse(event.actualAt), familyTimezone) <
              when.date,
          )
          .sort((a, b) => Date.parse(b.actualAt) - Date.parse(a.actualAt));
        const plan = computeCareSchedulePlan({
          config: sharedSchedule,
          dayDate: when.date,
          familyTimezone,
          todayEvents,
          previousDayLastEventAt: previousEvents[0]?.actualAt ?? null,
          nowMs,
        });
        if (
          !sleeping &&
          !plan.isComplete &&
          plan.nextSlot &&
          plan.nextSlot.status === "overdue"
        ) {
          const clockLabel = formatSlotClock(plan.nextSlot.timeMs);
          candidates.push({
            kind: "feed_interval",
            refId: `${setting.childId}:schedule:${when.date}:${plan.nextSlot.index}:${plan.nextSlot.timeIso}`,
            title: "FamilyCradle",
            body: detail(
              `Waktunya jadwal menyusu #${plan.nextSlot.index}${childName ? ` untuk ${childName}` : ""} (${clockLabel}).`,
              `Feeding #${plan.nextSlot.index} is due${childName ? ` for ${childName}` : ""} (scheduled ${clockLabel}).`,
            ),
            url,
          });
        }
      } else {
        const lastFeed = recentEntries.find(
          (entry) =>
            ["bottle", "breastfeed"].includes(entry.type) &&
            entry.status === "completed",
        );
        const interval = (setting.intervalHours ?? 3) * hour;
        const lastFeedStart = lastFeed ? Date.parse(lastFeed.startedAt) : 0;
        if (lastFeed && !sleeping && nowMs - lastFeedStart >= interval) {
          candidates.push({
            kind: "feed_interval",
            refId: `${setting.childId}:${lastFeed.id}`,
            title: "FamilyCradle",
            body: detail(
              `Sudah sekitar ${setting.intervalHours ?? 3} jam sejak catatan susu terakhir${childName ? ` untuk ${childName}` : ""}.`,
              `It has been about ${setting.intervalHours ?? 3} hours since the last feeding record${childName ? ` for ${childName}` : ""}.`,
            ),
            url,
          });
        }
      }
    } else if (
      setting.kind === "pump_interval" &&
      (sharedSchedule?.enabled || role === "mom")
    ) {
      if (sharedSchedule?.enabled) {
        const allPumpEvents = [
          ...familyPumpingEntries
            .filter((entry) => entry.status === "completed")
            .map((entry) => ({
              id: entry.id,
              source: "log" as const,
              actualAt: entry.startedAt,
            })),
          ...recentScheduleChecks.map((check) => ({
            id: check.id,
            source: "check" as const,
            actualAt: check.checkedAt,
          })),
        ];
        const todayEvents = allPumpEvents.filter(
          (event) =>
            dateInTimeZone(Date.parse(event.actualAt), familyTimezone) ===
            when.date,
        );
        const previousEvents = allPumpEvents
          .filter(
            (event) =>
              dateInTimeZone(Date.parse(event.actualAt), familyTimezone) <
              when.date,
          )
          .sort((a, b) => Date.parse(b.actualAt) - Date.parse(a.actualAt));
        const plan = computeCareSchedulePlan({
          config: sharedSchedule,
          dayDate: when.date,
          familyTimezone,
          todayEvents,
          previousDayLastEventAt: previousEvents[0]?.actualAt ?? null,
          nowMs,
        });
        if (
          !plan.isComplete &&
          plan.nextSlot &&
          plan.nextSlot.status === "overdue"
        ) {
          const clockLabel = formatSlotClock(plan.nextSlot.timeMs);
          candidates.push({
            kind: "pump_interval",
            refId: `${setting.familyId}:pump-schedule:${when.date}:${plan.nextSlot.index}:${plan.nextSlot.timeIso}`,
            title: "FamilyCradle",
            body: detail(
              `Waktunya jadwal pumping #${plan.nextSlot.index} (${clockLabel}).`,
              `Pumping session #${plan.nextSlot.index} is due (scheduled ${clockLabel}).`,
            ),
            url,
          });
        }
      } else {
        const lastPump = familyPumpingEntries.find(
          (entry) =>
            entry.createdBy === setting.userId && entry.status === "completed",
        );
        const interval = (setting.intervalHours ?? 3) * hour;
        const lastPumpStart = lastPump ? Date.parse(lastPump.startedAt) : 0;
        if (lastPump && nowMs - lastPumpStart >= interval) {
          candidates.push({
            kind: "pump_interval",
            refId: `${setting.childId}:${lastPump.id}`,
            title: "FamilyCradle",
            body: detail(
              `Sudah sekitar ${setting.intervalHours ?? 3} jam sejak catatan pumping Anda${childName ? ` untuk ${childName}` : ""}.`,
              `It has been about ${setting.intervalHours ?? 3} hours since your last pumping record${childName ? ` for ${childName}` : ""}.`,
            ),
            url,
          });
        }
      }
    } else if (setting.kind === "medicine") {
      const activePlans = await db
        .select()
        .from(medicinePlan)
        .where(
          and(
            eq(medicinePlan.familyId, setting.familyId),
            eq(medicinePlan.childId, setting.childId),
            eq(medicinePlan.status, "active"),
            isNull(medicinePlan.deletedAt),
          ),
        );

      const medicineLogs: MedicineLogForPlan[] = recentEntries
        .filter((entry) => entry.type === "medicine")
        .map((entry) => {
          const parsed = parseDetails(entry.details);
          return {
            id: entry.id,
            childId: entry.childId,
            startedAt: entry.startedAt,
            name: typeof parsed.name === "string" ? parsed.name : "",
            planId:
              typeof parsed.planId === "string" ? parsed.planId : undefined,
            slotTime:
              typeof parsed.slotTime === "string" ? parsed.slotTime : undefined,
          };
        });

      const handledPlanNames = new Set<string>();
      for (const row of activePlans) {
        let parsedTimes: string[] = [];
        try {
          const arr = JSON.parse(row.timesOfDay);
          if (Array.isArray(arr)) {
            parsedTimes = arr.filter(
              (item): item is string => typeof item === "string",
            );
          }
        } catch {
          parsedTimes = [];
        }
        const planRecord: MedicinePlanRecord = {
          id: row.id,
          familyId: row.familyId,
          childId: row.childId,
          name: row.name,
          dose: row.dose,
          unit: row.unit,
          route: row.route,
          concentration: row.concentration,
          mealTiming: row.mealTiming,
          scheduleMode: row.scheduleMode,
          timesOfDay: parsedTimes,
          intervalHours: row.intervalHours,
          maxDosesPer24h: row.maxDosesPer24h,
          startDate: row.startDate,
          durationDays: row.durationDays,
          instructions: row.instructions,
          status: row.status,
          version: row.version,
        };
        const state = computeMedicinePlanDay({
          plan: planRecord,
          dayDate: when.date,
          familyTimezone,
          logs: medicineLogs,
          nowMs,
        });
        if (state.isBeforeStart || state.isCourseFinished) continue;
        handledPlanNames.add(normalizeMedicineKey(row.name));

        if (row.scheduleMode === "fixed_times") {
          for (const slot of state.slots) {
            if (slot.matchedLog) continue;
            if (nowMs >= slot.timeMs && nowMs < slot.timeMs + 30 * minute) {
              candidates.push({
                kind: "medicine",
                refId: `plan:${row.id}:${when.date}:${slot.time}:due`,
                title: "FamilyCradle",
                body: detail(
                  `Waktunya obat ${row.name} (${row.dose} ${row.unit}) jadwal ${slot.time}${childName ? ` untuk ${childName}` : ""}.`,
                  `Time for ${row.name} (${row.dose} ${row.unit}) — ${slot.time} dose${childName ? ` for ${childName}` : ""}.`,
                ),
                url: "/today",
              });
            } else if (
              (role === "mom" || role === "dad") &&
              nowMs >= slot.timeMs + 30 * minute &&
              nowMs <= slot.timeMs + 4 * hour
            ) {
              candidates.push({
                kind: "medicine",
                refId: `plan:${row.id}:${when.date}:${slot.time}:overdue`,
                title: "FamilyCradle",
                body: detail(
                  `Pengingat: ${row.name} jadwal ${slot.time}${childName ? ` untuk ${childName}` : ""} belum dicentang.`,
                  `Reminder: ${row.name} (${slot.time} dose${childName ? ` for ${childName}` : ""}) hasn't been checked off yet.`,
                ),
                url: "/today",
              });
            }
          }
        } else if (
          state.latestLog &&
          state.nextDueMs !== null &&
          !state.at24hCap &&
          isDueWindow(state.nextDueMs, nowMs)
        ) {
          candidates.push({
            kind: "medicine",
            refId: `plan-int:${row.id}:${state.latestLog.id}`,
            title: "FamilyCradle",
            body: detail(
              `Waktunya dosis berikutnya: ${row.name} (${row.dose} ${row.unit})${childName ? ` untuk ${childName}` : ""}.`,
              `Next dose is due: ${row.name} (${row.dose} ${row.unit})${childName ? ` for ${childName}` : ""}.`,
            ),
            url: "/today",
          });
        }
      }

      const seenMedicines = new Set<string>(handledPlanNames);
      for (const entry of recentEntries) {
        if (entry.type !== "medicine") continue;
        const parsed = parseDetails(entry.details);
        const rawName =
          typeof parsed.name === "string" ? parsed.name.trim() : "";
        const normalizedName = rawName.toLocaleLowerCase() || entry.id;
        // recentEntries is ordered newest-first; skip older doses once a newer dose exists.
        if (seenMedicines.has(normalizedName)) continue;
        seenMedicines.add(normalizedName);
        const nextDose = parsed.nextDoseInHours;
        if (
          typeof nextDose === "number" &&
          isDueWindow(Date.parse(entry.startedAt) + nextDose * hour, nowMs)
        ) {
          candidates.push({
            kind: "medicine",
            refId: entry.id,
            title: "FamilyCradle",
            body: rawName
              ? detail(
                  `Waktunya dosis berikutnya: ${rawName}${childName ? ` untuk ${childName}` : ""}.`,
                  `Next dose is due: ${rawName}${childName ? ` for ${childName}` : ""}.`,
                )
              : detail(
                  "Periksa jadwal obat yang sudah dicatat keluarga.",
                  "Check the medicine schedule recorded by your family.",
                ),
            url: "/health/illness",
          });
        }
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
            isNull(childVaccine.statusOverride),
          ),
        )
        .orderBy(childVaccine.dueDate);
      for (const vaccine of vaccines) {
        if (
          vaccine.category === "optional_endemic" &&
          !vaccine.followOptional
        ) {
          continue;
        }
        const days = Math.round(
          (Date.parse(`${vaccine.dueDate}T00:00:00Z`) -
            Date.parse(`${when.date}T00:00:00Z`)) /
            86_400_000,
        );
        const dueDay = days === 0 || days === 3;
        const late = when.date > vaccine.windowEndDate;
        if (late || dueDay) {
          candidates.push({
            kind: "vaccine",
            refId: `${vaccine.id}:${late ? "late" : when.date === vaccine.dueDate ? "due" : "3day"}`,
            title: "FamilyCradle",
            body:
              locale === "id"
                ? `${vaccine.doseLabelId}${late ? " tercatat terlambat" : ` dijadwalkan ${vaccine.dueDate}`}. Periksa jadwal bersama tenaga kesehatan.`
                : `${vaccine.doseLabelEn}${late ? " is marked late" : ` is scheduled for ${vaccine.dueDate}`}. Check the schedule with your health professional.`,
            url,
          });
        }
      }
    } else if (setting.kind === "timer") {
      const allTimerEntries = [...recentEntries, ...familyPumpingEntries];
      for (const entry of allTimerEntries) {
        if (!["running", "paused"].includes(entry.status)) continue;
        if (!isLogTypeEnabled(enabledModules, entry.type)) continue;
        const age = nowMs - Date.parse(entry.startedAt);
        if (
          (entry.type === "sleep" && age >= 14 * hour) ||
          (entry.type === "breastfeed" && age >= 90 * minute) ||
          (entry.type === "pumping" && age >= hour)
        ) {
          candidates.push({
            kind: "timer",
            refId: entry.id,
            title: "FamilyCradle",
            body: detail(
              "Sebuah timer masih berjalan. Periksa jurnal keluarga.",
              "A timer is still running. Check the family journal.",
            ),
            url,
          });
        }
      }
    }

    for (const candidate of candidates) {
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
          target: [
            notificationLog.userId,
            notificationLog.kind,
            notificationLog.refId,
          ],
        })
        .returning({ id: notificationLog.id });
      if (!claimed) continue;

      const payload = JSON.stringify({
        title: candidate.title,
        body: setting.hideDetails
          ? detail(
              "Ada pengingat baru di FamilyCradle.",
              "You have a new FamilyCradle reminder.",
            )
          : candidate.body,
        url: candidate.url,
        tag: `${candidate.kind}:${candidate.refId}`,
      });
      let delivered = false;
      for (const subscription of subscriptions) {
        if (!isAllowedPushEndpoint(subscription.endpoint)) {
          await db
            .delete(pushSubscription)
            .where(eq(pushSubscription.id, subscription.id));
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
          await db
            .update(pushSubscription)
            .set({ failureCount: 0, lastUsedAt: now.toISOString() })
            .where(eq(pushSubscription.id, subscription.id));
          sent += 1;
        } catch (caught) {
          const statusCode =
            typeof caught === "object" &&
            caught !== null &&
            "statusCode" in caught
              ? caught.statusCode
              : null;
          if (statusCode === 404 || statusCode === 410) {
            await db
              .delete(pushSubscription)
              .where(eq(pushSubscription.id, subscription.id));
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
        await db
          .delete(notificationLog)
          .where(eq(notificationLog.id, claimed.id));
      }
    }
  }
  return { status: "ok", sent, skipped };
}
