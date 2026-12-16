import { createHash } from "node:crypto";
import { and, desc, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";
import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  apiRateLimit,
  child,
  childMilestone,
  childVaccine,
  family,
  familyMember,
  growthMeasurement,
  logEntry,
  userProfile,
} from "../db/schema.js";
import { familyDate } from "../health/rules.js";
import {
  sendError as sendApiError,
  sessionUserId as userId,
} from "./_shared.js";
import type { Database } from "./_shared.js";

const ReportSchema = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
  language: z.enum(["id", "en"]).default("id"),
  note: z.string().trim().max(1000).optional(),
  sections: z
    .array(
      z.enum(["feeding", "sleep", "diaper", "medicine", "growth", "vaccines"]),
    )
    .max(6)
    .default(["feeding", "sleep", "diaper", "medicine", "growth", "vaccines"]),
});

const DAILY_PDF_LIMIT = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

function sendError(
  response: Response,
  status: number,
  message: string,
  code?: string,
) {
  sendApiError(
    response,
    status,
    code ??
      (status === 401
        ? "UNAUTHENTICATED"
        : status === 404
          ? "NOT_FOUND"
          : status === 429
            ? "RATE_LIMITED"
            : "VALIDATION_ERROR"),
    message,
  );
}

async function reserveDailyPdfQuota(
  db: Database,
  familyId: string,
  familyDay: string,
) {
  const now = Date.now();
  const resetBefore = now - DAY_MS;
  const key = createHash("sha256")
    .update(`pdf:${familyId}:${familyDay}`)
    .digest("hex");
  const [record] = await db
    .insert(apiRateLimit)
    .values({ key, count: 1, windowStartedAt: now })
    .onConflictDoUpdate({
      target: apiRateLimit.key,
      set: {
        count: sql`CASE WHEN ${apiRateLimit.windowStartedAt} <= ${resetBefore} THEN 1 ELSE ${apiRateLimit.count} + 1 END`,
        windowStartedAt: sql`CASE WHEN ${apiRateLimit.windowStartedAt} <= ${resetBefore} THEN ${now} ELSE ${apiRateLimit.windowStartedAt} END`,
      },
    })
    .returning({ count: apiRateLimit.count });
  return Boolean(record && record.count <= DAILY_PDF_LIMIT);
}

function localMidnightUtc(date: string, timezone: string) {
  const desired = Date.parse(`${date}T00:00:00.000Z`);
  let instant = desired;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = Object.fromEntries(
      formatter
        .formatToParts(new Date(instant))
        .map(({ type, value }) => [type, value]),
    );
    const represented = Date.parse(
      `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.000Z`,
    );
    instant += desired - represented;
  }
  return new Date(instant).toISOString();
}

function valueLabel(language: "id" | "en", id: string, en: string) {
  return language === "id" ? id : en;
}

function entryDescription(
  entry: typeof logEntry.$inferSelect,
  language: "id" | "en",
) {
  let details: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(entry.details);
    if (typeof parsed === "object" && parsed !== null) {
      details = parsed as Record<string, unknown>;
    }
  } catch {
    // Invalid historical details are skipped in the printed summary.
  }
  if (entry.type === "bottle")
    return `${entry.amountMl ?? 0} ml ${String(details.milkType ?? "")}`;
  if (entry.type === "breastfeed")
    return valueLabel(language, "Menyusui langsung", "Breastfeeding");
  if (entry.type === "sleep")
    return `${valueLabel(language, "Tidur", "Sleep")} ${String(details.category ?? "")}`;
  if (entry.type === "diaper")
    return `${valueLabel(language, "Popok", "Diaper")} ${String(details.kind ?? "")}`;
  if (entry.type === "medicine") {
    const tempPart =
      typeof details.temperatureC === "number"
        ? ` · ${details.temperatureC.toFixed(1)}°C`
        : "";
    const symptomsPart =
      Array.isArray(details.symptoms) && details.symptoms.length > 0
        ? ` (${(details.symptoms as string[]).join(", ")})`
        : "";
    return `${valueLabel(language, "Obat", "Medicine")}: ${String(details.name ?? "")} · ${String(details.dose ?? "")} ${String(details.unit ?? "")}${tempPart}${symptomsPart}`;
  }
  if (entry.type === "mpasi")
    return `${valueLabel(language, "MPASI", "Food")} ${String(details.mealType ?? "")}`;
  if (entry.type === "pumping")
    return `${valueLabel(language, "Pumping", "Pumping")}: ${entry.amountMl ?? 0} ml`;
  return entry.type;
}

export function createReportRouter(db: Database) {
  const router = Router();

  router.post(
    "/children/:cid/report.pdf",
    async (request: Request, response: Response, next) => {
      try {
        const currentUserId = userId(response);
        if (!currentUserId) {
          sendError(response, 401, "Authentication required.");
          return;
        }
        const childId = request.params.cid ?? "";
        const parsed = ReportSchema.safeParse(request.body);
        if (!parsed.success) {
          sendError(response, 400, "Invalid report options.");
          return;
        }
        const { from, to, language, note, sections } = parsed.data;
        if (
          from > to ||
          Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) >
            90 * 86_400_000
        ) {
          sendError(response, 400, "Choose a period of up to 90 days.");
          return;
        }

        const access = await db
          .select({ child, family })
          .from(child)
          .innerJoin(family, eq(family.id, child.familyId))
          .innerJoin(
            familyMember,
            and(
              eq(familyMember.familyId, child.familyId),
              eq(familyMember.userId, currentUserId),
              isNull(familyMember.removedAt),
            ),
          )
          .where(
            and(
              eq(child.id, childId),
              isNull(child.deletedAt),
              isNull(family.deletedAt),
            ),
          )
          .get();
        if (!access) {
          sendError(response, 404, "Child not found.");
          return;
        }

        const familyToday = familyDate(
          new Date().toISOString(),
          access.family.timezone,
        );
        if (!(await reserveDailyPdfQuota(db, access.family.id, familyToday))) {
          sendError(
            response,
            429,
            "Daily PDF report limit (10 per family) reached.",
            "RATE_LIMITED",
          );
          return;
        }

        const start = localMidnightUtc(from, access.family.timezone);
        const dayAfterTo = new Date(`${to}T00:00:00.000Z`);
        dayAfterTo.setUTCDate(dayAfterTo.getUTCDate() + 1);
        const end = localMidnightUtc(
          dayAfterTo.toISOString().slice(0, 10),
          access.family.timezone,
        );
        const [creator, entries, measurements, vaccines] = await Promise.all([
          db
            .select({ displayName: userProfile.displayName })
            .from(userProfile)
            .where(eq(userProfile.userId, currentUserId))
            .get(),
          db
            .select()
            .from(logEntry)
            .where(
              and(
                eq(logEntry.familyId, access.family.id),
                eq(logEntry.childId, childId),
                isNull(logEntry.deletedAt),
                gte(logEntry.startedAt, start),
                lt(logEntry.startedAt, end),
              ),
            )
            .orderBy(logEntry.startedAt)
            .limit(2500),
          db
            .select()
            .from(growthMeasurement)
            .where(
              and(
                eq(growthMeasurement.familyId, access.family.id),
                eq(growthMeasurement.childId, childId),
                isNull(growthMeasurement.deletedAt),
                gte(growthMeasurement.measuredAt, from),
                lte(growthMeasurement.measuredAt, to),
              ),
            )
            .orderBy(growthMeasurement.measuredAt)
            .limit(500),
          db
            .select()
            .from(childVaccine)
            .where(
              and(
                eq(childVaccine.familyId, access.family.id),
                eq(childVaccine.childId, childId),
                isNull(childVaccine.deletedAt),
                gte(childVaccine.dueDate, from),
                lte(childVaccine.dueDate, to),
              ),
            )
            .orderBy(childVaccine.dueDate)
            .limit(200),
        ]);

        response.status(200);
        response.setHeader("Content-Type", "application/pdf");
        response.setHeader(
          "Content-Disposition",
          'attachment; filename="FamilyCradle-doctor-summary.pdf"',
        );
        response.setHeader("Cache-Control", "private, no-store");
        const { default: PDFDocument } = await import("pdfkit");
        const document = new PDFDocument({
          size: "A4",
          margin: 48,
          bufferPages: true,
        });
        document.on("error", (pdfError) => {
          if (!response.headersSent) next(pdfError);
          else response.destroy(pdfError);
        });
        document.pipe(response);
        const title = valueLabel(
          language,
          "Ringkasan untuk dokter",
          "Doctor visit summary",
        );
        const label = (id: string, en: string) => valueLabel(language, id, en);
        const formatDateTime = (iso: string) =>
          new Date(iso).toLocaleString(language === "id" ? "id-ID" : "en-US", {
            timeZone: access.family.timezone,
            hour12: false,
          });
        const formatTime = (iso: string) =>
          new Date(iso).toLocaleTimeString(
            language === "id" ? "id-ID" : "en-US",
            {
              timeZone: access.family.timezone,
              hour12: false,
            },
          );
        document.fontSize(20).fillColor("#6e4c34").text("FamilyCradle");
        document.moveDown(0.3).fontSize(16).fillColor("#33241a").text(title);
        document.moveDown(0.4).fontSize(11);
        document.text(`${label("Anak", "Child")}: ${access.child.name}`);
        document.text(`${label("Periode", "Period")}: ${from} – ${to}`);
        document.text(
          `${label("Dibuat", "Prepared")}: ${formatDateTime(new Date().toISOString())}`,
        );
        document.text(
          `${label("Dibuat oleh", "Prepared by")}: ${creator?.displayName ?? "Former member"}`,
        );
        if (note) {
          document.moveDown(0.5).fontSize(11).fillColor("#33241a");
          document.text(
            `${label("Catatan untuk dokter", "Note for clinician")}: ${note}`,
          );
        }
        document.moveDown(0.8);

        const writeSection = (heading: string, rows: string[]) => {
          document.fontSize(13).fillColor("#6e4c34").text(heading);
          document.moveDown(0.2).fontSize(9).fillColor("#33241a");
          if (rows.length === 0)
            document.text(
              label(
                "Tidak ada catatan pada periode ini.",
                "No records for this period.",
              ),
            );
          for (const row of rows) document.text(row, { lineGap: 3 });
          document.moveDown(0.65);
        };

        if (sections.includes("feeding")) {
          const rows = entries
            .filter((entry) =>
              ["bottle", "breastfeed", "pumping", "mpasi"].includes(entry.type),
            )
            .map(
              (entry) =>
                `${formatDateTime(entry.startedAt)} · ${entryDescription(entry, language)}`,
            );
          writeSection(label("Makan dan menyusu", "Feeding"), rows);
        }
        if (sections.includes("sleep")) {
          const rows = entries
            .filter((entry) => entry.type === "sleep")
            .map(
              (entry) =>
                `${formatDateTime(entry.startedAt)} · ${entryDescription(entry, language)}${entry.endedAt ? ` · ${label("Selesai", "Ended")}: ${formatTime(entry.endedAt)}` : ` · ${label("Masih berlangsung", "Ongoing")}`}`,
            );
          writeSection(label("Tidur", "Sleep"), rows);
        }
        if (sections.includes("diaper")) {
          const rows = entries
            .filter((entry) => entry.type === "diaper")
            .map(
              (entry) =>
                `${formatDateTime(entry.startedAt)} · ${entryDescription(entry, language)}`,
            );
          writeSection(label("Popok", "Diapers"), rows);
        }
        if (sections.includes("medicine")) {
          const rows = entries
            .filter((entry) => entry.type === "medicine")
            .map(
              (entry) =>
                `${formatDateTime(entry.startedAt)} · ${entryDescription(entry, language)}`,
            );
          writeSection(
            label("Riwayat obat yang dicatat", "Recorded medicine history"),
            rows,
          );
        }
        if (sections.includes("growth")) {
          const rows = measurements.map(
            (measurement) =>
              `${measurement.measuredAt} · ${[
                measurement.weightG !== null
                  ? `${label("Berat", "Weight")}: ${(measurement.weightG / 1000).toFixed(2)} kg`
                  : "",
                measurement.lengthMm !== null
                  ? `${label("Panjang/tinggi", "Length/height")}: ${(measurement.lengthMm / 10).toFixed(1)} cm`
                  : "",
                measurement.headCircMm !== null
                  ? `${label("Lingkar kepala", "Head circumference")}: ${(measurement.headCircMm / 10).toFixed(1)} cm`
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}`,
          );
          writeSection(
            label("Pengukuran pertumbuhan", "Growth measurements"),
            rows,
          );
        }
        if (sections.includes("vaccines")) {
          const rows = vaccines.map(
            (vaccine) =>
              `${vaccine.dueDate} · ${language === "id" ? vaccine.doseLabelId : vaccine.doseLabelEn} · ${vaccine.givenDate ? `${label("diberikan", "given")}: ${vaccine.givenDate}` : label("belum dicatat diberikan", "not recorded as given")}`,
          );
          writeSection(label("Imunisasi", "Vaccines"), rows);
        }
        document
          .fontSize(8)
          .fillColor("#6e4c34")
          .text(
            label(
              "Ringkasan catatan keluarga. Bukan diagnosis atau pengganti nasihat klinis.",
              "Family record summary. Not a diagnosis or a substitute for clinical advice.",
            ),
            { align: "left" },
          );
        const pages = document.bufferedPageRange();
        for (let index = 0; index < pages.count; index += 1) {
          document.switchToPage(index);
          document
            .fontSize(8)
            .fillColor("#806b5b")
            .text(`${label("Halaman", "Page")} ${index + 1}`, 48, 800, {
              lineBreak: false,
            });
        }
        document.end();
      } catch (error) {
        next(error);
      }
    },
  );

  function csvCell(value: unknown): string {
    const raw = value === null || value === undefined ? "" : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  }

  router.get(
    "/families/:fid/export",
    async (request: Request, response: Response, next) => {
      try {
        const uid = userId(response);
        if (!uid) {
          sendError(response, 401, "Authentication required.");
          return;
        }
        const fid = String(request.params.fid ?? "");
        const format = request.query.format === "csv" ? "csv" : "json";

        const memberRow = await db
          .select({
            familyName: family.name,
            timezone: family.timezone,
          })
          .from(familyMember)
          .innerJoin(family, eq(family.id, familyMember.familyId))
          .where(
            and(
              eq(familyMember.familyId, fid),
              eq(familyMember.userId, uid),
              isNull(familyMember.removedAt),
              isNull(family.deletedAt),
            ),
          )
          .get();

        if (!memberRow) {
          sendError(response, 404, "Family not found.");
          return;
        }

        const [childrenRows, logRows, growthRows, vaccineRows, milestoneRows] =
          await Promise.all([
            db
              .select()
              .from(child)
              .where(and(eq(child.familyId, fid), isNull(child.deletedAt))),
            db
              .select()
              .from(logEntry)
              .where(
                and(eq(logEntry.familyId, fid), isNull(logEntry.deletedAt)),
              )
              .orderBy(desc(logEntry.startedAt)),
            db
              .select()
              .from(growthMeasurement)
              .where(
                and(
                  eq(growthMeasurement.familyId, fid),
                  isNull(growthMeasurement.deletedAt),
                ),
              )
              .orderBy(desc(growthMeasurement.measuredAt)),
            db
              .select()
              .from(childVaccine)
              .where(
                and(
                  eq(childVaccine.familyId, fid),
                  isNull(childVaccine.deletedAt),
                ),
              ),
            db
              .select()
              .from(childMilestone)
              .where(
                and(
                  eq(childMilestone.familyId, fid),
                  isNull(childMilestone.deletedAt),
                ),
              ),
          ]);

        const stamp = new Date().toISOString().slice(0, 10);
        const childNames = new Map(childrenRows.map((c) => [c.id, c.name]));

        if (format === "csv") {
          const header = [
            "started_at",
            "ended_at",
            "child",
            "type",
            "status",
            "amount_ml",
            "duration_sec",
            "details",
            "note",
          ].join(",");
          const lines = logRows.map((row) =>
            [
              csvCell(row.startedAt),
              csvCell(row.endedAt ?? ""),
              csvCell(row.childId ? (childNames.get(row.childId) ?? "") : ""),
              csvCell(row.type),
              csvCell(row.status),
              csvCell(row.amountMl ?? ""),
              csvCell(row.durationSec ?? ""),
              csvCell(row.details),
              csvCell(row.note ?? ""),
            ].join(","),
          );
          response.setHeader("content-type", "text/csv; charset=utf-8");
          response.setHeader(
            "content-disposition",
            `attachment; filename="familycradle-logs-${stamp}.csv"`,
          );
          response.send([header, ...lines].join("\r\n"));
          return;
        }

        response.setHeader("content-type", "application/json; charset=utf-8");
        response.setHeader(
          "content-disposition",
          `attachment; filename="familycradle-backup-${stamp}.json"`,
        );
        response.send(
          JSON.stringify(
            {
              exportedAt: new Date().toISOString(),
              family: {
                id: fid,
                name: memberRow.familyName,
                timezone: memberRow.timezone,
              },
              children: childrenRows,
              logs: logRows.map((row) => ({
                ...row,
                details: (() => {
                  try {
                    return JSON.parse(row.details) as unknown;
                  } catch {
                    return row.details;
                  }
                })(),
              })),
              growth: growthRows,
              vaccines: vaccineRows,
              milestones: milestoneRows,
            },
            null,
            2,
          ),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
