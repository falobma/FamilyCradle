import type PDFKit from "pdfkit";
import {
  formatHoursDecimal,
  formatMinutesHm,
  labelDiaperColor,
  labelDiaperConsistency,
  labelPortionEaten,
  labelSymptom,
} from "./doctor-summary-analytics.js";
import type {
  ClinicalInsight,
  DoctorSummaryData,
  InsightSeverity,
  KpiStatus,
  MedicineDoseMarker,
  ReportLanguage,
  VaccineRowSummary,
  WhoCurveSeries,
} from "./doctor-summary-analytics.js";

const PAGE_W = 595.28;
const MARGIN_X = 42;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const TOP_FIRST = 38;
const TOP_NEXT = 54;
const BOTTOM_LIMIT = 786;

const COLORS = {
  espresso: "#2E2017",
  chestnut: "#6E4C34",
  terracotta: "#B26A46",
  ochre: "#C7936B",
  nightBar: "#574135",
  cream: "#FAF5EF",
  sand: "#F2E9DF",
  rowAlt: "#FCF9F6",
  border: "#E4D7C8",
  borderStrong: "#CEBDA9",
  muted: "#766356",
  white: "#FFFFFF",
  attention: { text: "#9B2C27", bg: "#FDF0EE", border: "#E8B4B0", bar: "#C0392B" },
  watch: { text: "#8C500C", bg: "#FEF7E8", border: "#EBC991", bar: "#C87D1E" },
  positive: { text: "#225D42", bg: "#EDF6F0", border: "#A9D3BA", bar: "#2F7A57" },
  info: { text: "#57483D", bg: "#F4EEE7", border: "#DCD0C2", bar: "#8A7668" },
  neutral: { text: "#57483D", bg: "#F6F1EB", border: "#E0D4C7", bar: "#9A8779" },
} as const;

type PaletteTone = { text: string; bg: string; border: string; bar: string };

function toneFor(status: InsightSeverity | KpiStatus): PaletteTone {
  return COLORS[status];
}

function t(lang: ReportLanguage, id: string, en: string): string {
  return lang === "id" ? id : en;
}

/**
 * PDFKit standard Helvetica uses WinAnsi encoding.
 * Normalize common Unicode symbols that fall outside WinAnsi so glyphs never garble.
 */
export function safePdfText(input: string): string {
  return input
    .replaceAll("≥", ">=")
    .replaceAll("≤", "<=")
    .replaceAll("→", "->")
    .replaceAll("←", "<-")
    .replaceAll("↑", "+")
    .replaceAll("↓", "-")
    .replaceAll("✓", "OK")
    .replaceAll("✗", "X")
    .replaceAll("≈", "~")
    .replaceAll("\u00A0", " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, "");
}

function formatDateShort(isoDate: string, lang: ReportLanguage): string {
  const parts = isoDate.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDate;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthsEn = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const monthsId = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
  ];
  const monthName = (lang === "id" ? monthsId : monthsEn)[monthIdx] ?? parts[1];
  return `${day} ${monthName}`;
}

function formatDateFull(isoDate: string, lang: ReportLanguage): string {
  const parts = isoDate.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDate;
  return `${formatDateShort(isoDate, lang)} ${parts[0]}`;
}

function formatDateTimeTz(
  iso: string,
  timezone: string,
  lang: ReportLanguage,
): string {
  try {
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${formatDateShort(`${map.year}-${map.month}-${map.day}`, lang)}, ${map.hour}:${map.minute}`;
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function formatSigned(val: number, unit: string, decimals = 0): string {
  const sign = val > 0 ? "+" : "";
  const formatted = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
  return `${sign}${formatted}${unit}`;
}

class ReportPdfLayout {
  readonly doc: PDFKit.PDFDocument;
  readonly data: DoctorSummaryData;
  readonly lang: ReportLanguage;
  y: number = TOP_FIRST;
  pageNum: number = 1;

  constructor(doc: PDFKit.PDFDocument, data: DoctorSummaryData) {
    this.doc = doc;
    this.data = data;
    this.lang = data.language;
  }

  ensureSpace(requiredHeight: number): boolean {
    if (this.y + requiredHeight <= BOTTOM_LIMIT) return false;
    this.doc.addPage();
    this.pageNum += 1;
    this.y = TOP_NEXT;
    return true;
  }

  // Subtle vector cradle emblem for masthead
  private drawBrandMark(x: number, y: number) {
    const d = this.doc;
    d.save();
    d.roundedRect(x, y, 26, 26, 7).fill(COLORS.chestnut);
    // Stylized cradle arc + warm dot inside
    d.strokeColor(COLORS.cream)
      .lineWidth(1.8)
      .moveTo(x + 6, y + 14)
      .bezierCurveTo(x + 8, y + 21, x + 18, y + 21, x + 20, y + 14)
      .stroke();
    d.moveTo(x + 8, y + 20.5)
      .bezierCurveTo(x + 11, y + 22.5, x + 15, y + 22.5, x + 18, y + 20.5)
      .lineWidth(1.2)
      .stroke();
    d.circle(x + 13, y + 10.5, 3.2).fill(COLORS.cream);
    d.restore();
  }

  private drawPill(
    x: number,
    y: number,
    text: string,
    tone: PaletteTone,
    fontSize = 7.2,
  ): number {
    const clean = safePdfText(text);
    this.doc.font("Helvetica-Bold").fontSize(fontSize);
    const w = this.doc.widthOfString(clean) + 12;
    const h = fontSize + 6.5;
    this.doc
      .save()
      .roundedRect(x, y, w, h, h / 2)
      .fillAndStroke(tone.bg, tone.border)
      .fillColor(tone.text)
      .text(clean, x + 6, y + 3.2, { lineBreak: false })
      .restore();
    return w;
  }

  drawMasthead() {
    const d = this.doc;
    const { data, lang } = this;
    const startY = this.y;

    // Calculate header card height dynamically
    const hasCorrected = Boolean(data.child.correctedAgeLabel);
    const headerH = hasCorrected ? 118 : 106;

    // Outer card
    d.save();
    d.roundedRect(MARGIN_X, startY, CONTENT_W, headerH, 8)
      .fillAndStroke(COLORS.cream, COLORS.border);
    // Top chestnut accent bar (clipped cleanly via top rounded cap look)
    d.roundedRect(MARGIN_X, startY, CONTENT_W, 5, 2.5).fill(COLORS.chestnut);
    d.restore();

    // Brand mark & Title row
    this.drawBrandMark(MARGIN_X + 14, startY + 14);
    d.font("Helvetica-Bold")
      .fontSize(8.5)
      .fillColor(COLORS.chestnut)
      .text("FAMILYCRADLE", MARGIN_X + 48, startY + 14, {
        characterSpacing: 1.1,
        lineBreak: false,
      });
    const visitBadgeLabel =
      data.resolvedVisitType === "sick"
        ? t(lang, "KUNJUNGAN SAKIT", "SICK VISIT")
        : t(lang, "KONTROL RUTIN", "ROUTINE CHECKUP");
    const visitBadgeTone =
      data.resolvedVisitType === "sick" ? COLORS.attention : COLORS.positive;
    this.drawPill(MARGIN_X + 132, startY + 11.5, visitBadgeLabel, visitBadgeTone, 6.4);
    d.font("Helvetica-Bold")
      .fontSize(15)
      .fillColor(COLORS.espresso)
      .text(
        safePdfText(
          t(lang, "Ringkasan Kunjungan Dokter", "Doctor Visit Summary"),
        ),
        MARGIN_X + 48,
        startY + 25,
        { lineBreak: false },
      );

    // Period & coverage badge on right
    const periodStr = `${formatDateFull(data.from, lang)} - ${formatDateFull(data.to, lang)}`;
    const covStr = t(
      lang,
      `${data.periodDays} hari · ${data.loggedDays} hari tercatat (${data.coveragePercent}%)`,
      `${data.periodDays} days · ${data.loggedDays} logged (${data.coveragePercent}%)`,
    );
    d.font("Helvetica-Bold")
      .fontSize(8.8)
      .fillColor(COLORS.espresso)
      .text(safePdfText(periodStr), MARGIN_X + CONTENT_W - 210, startY + 15, {
        width: 196,
        align: "right",
        lineBreak: false,
      });
    d.font("Helvetica")
      .fontSize(7.8)
      .fillColor(COLORS.muted)
      .text(safePdfText(covStr), MARGIN_X + CONTENT_W - 210, startY + 28, {
        width: 196,
        align: "right",
        lineBreak: false,
      });

    // Divider line
    const divY = startY + 49;
    d.save()
      .moveTo(MARGIN_X + 14, divY)
      .lineTo(MARGIN_X + CONTENT_W - 14, divY)
      .strokeColor(COLORS.border)
      .lineWidth(0.75)
      .stroke()
      .restore();

    // Patient demographics grid (3 columns)
    const gridY = divY + 8;
    const col1X = MARGIN_X + 14;
    const col2X = MARGIN_X + 190;
    const col3X = MARGIN_X + 356;

    const childDisplay = data.child.nickname
      ? `${data.child.name} (${data.child.nickname})`
      : data.child.name;

    this.drawMetaPair(col1X, gridY, t(lang, "ANAK", "CHILD"), childDisplay, 168);
    this.drawMetaPair(
      col1X,
      gridY + 25,
      t(lang, "LAHIR / USIA", "DOB / AGE"),
      `${formatDateFull(data.child.dateOfBirth, lang)} · ${data.child.ageLabel} (${data.child.sexLabel})`,
      168,
    );

    const birthStats = [
      `${(data.child.birthWeightG / 1000).toFixed(2)} kg`,
      data.child.birthLengthMm !== null
        ? `${(data.child.birthLengthMm / 10).toFixed(1)} cm`
        : null,
      data.child.birthHeadCircMm !== null
        ? `HC ${(data.child.birthHeadCircMm / 10).toFixed(1)} cm`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");

    this.drawMetaPair(
      col2X,
      gridY,
      t(lang, "DATA LAHIR", "BIRTH BASELINE"),
      birthStats,
      158,
    );
    this.drawMetaPair(
      col2X,
      gridY + 25,
      t(lang, "POLA MINUM", "FEEDING MODE"),
      data.child.feedingModeLabel,
      158,
    );

    this.drawMetaPair(
      col3X,
      gridY,
      t(lang, "DIBUAT OLEH", "PREPARED BY"),
      data.preparedBy,
      142,
    );
    this.drawMetaPair(
      col3X,
      gridY + 25,
      t(lang, "TANGGAL CETAK", "GENERATED"),
      formatDateTimeTz(data.preparedAt, data.timezone, lang),
      142,
    );

    if (hasCorrected && data.child.correctedAgeLabel) {
      d.font("Helvetica-Bold")
        .fontSize(7.6)
        .fillColor(COLORS.chestnut)
        .text(
          safePdfText(
            t(
              lang,
              `Usia koreksi (prematur ${data.child.gestationalAgeLabel ?? ""}): ${data.child.correctedAgeLabel} — digunakan untuk acuan WHO & target harian`,
              `Corrected age (preterm ${data.child.gestationalAgeLabel ?? ""}): ${data.child.correctedAgeLabel} — used for WHO & age references`,
            ),
          ),
          col1X,
          gridY + 50,
          { width: CONTENT_W - 28, lineBreak: false },
        );
    }

    this.y = startY + headerH + 10;

    // Allergies & Food Precautions Banner (if any)
    const allergyParts: string[] = [];
    if (data.child.allergiesNote) allergyParts.push(data.child.allergiesNote);
    if (data.child.avoidedFoods.length > 0) {
      allergyParts.push(
        `${t(lang, "Dihindari", "Avoid")}: ${data.child.avoidedFoods.join(", ")}`,
      );
    }
    if (data.child.suspectedFoods.length > 0) {
      allergyParts.push(
        `${t(lang, "Diduga reaksi", "Suspected")}: ${data.child.suspectedFoods.join(", ")}`,
      );
    }
    if (allergyParts.length > 0) {
      this.drawCalloutBox(
        t(lang, "CATATAN ALERGI & PANTANGAN", "ALLERGIES & FOOD PRECAUTIONS"),
        allergyParts.join("  |  "),
        COLORS.attention,
      );
    }

    // Parent's Note Box (if provided)
    if (data.parentNote) {
      this.drawCalloutBox(
        t(lang, "CATATAN ORANG TUA UNTUK DOKTER", "PARENT NOTE FOR CLINICIAN"),
        data.parentNote,
        COLORS.info,
      );
    }
  }

  private drawMetaPair(
    x: number,
    y: number,
    label: string,
    value: string,
    width: number,
  ) {
    this.doc
      .font("Helvetica-Bold")
      .fontSize(6.6)
      .fillColor(COLORS.muted)
      .text(safePdfText(label), x, y, {
        width,
        characterSpacing: 0.5,
        lineBreak: false,
      });
    this.doc
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .fillColor(COLORS.espresso)
      .text(safePdfText(value), x, y + 9, {
        width,
        ellipsis: true,
        lineBreak: false,
      });
  }

  private drawCalloutBox(title: string, body: string, tone: PaletteTone) {
    const cleanBody = safePdfText(body);
    this.doc.font("Helvetica").fontSize(8.5);
    const bodyH = this.doc.heightOfString(cleanBody, {
      width: CONTENT_W - 28,
      lineGap: 2,
    });
    const boxH = Math.max(36, 20 + bodyH + 6);
    this.ensureSpace(boxH + 8);

    const startY = this.y;
    this.doc.save();
    this.doc
      .roundedRect(MARGIN_X, startY, CONTENT_W, boxH, 6)
      .fillAndStroke(tone.bg, tone.border);
    this.doc.rect(MARGIN_X, startY + 1, 4, boxH - 2).fill(tone.bar);
    this.doc.restore();

    this.doc
      .font("Helvetica-Bold")
      .fontSize(7.2)
      .fillColor(tone.text)
      .text(safePdfText(title), MARGIN_X + 13, startY + 7, {
        characterSpacing: 0.6,
        lineBreak: false,
      });
    this.doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor(COLORS.espresso)
      .text(cleanBody, MARGIN_X + 13, startY + 18, {
        width: CONTENT_W - 26,
        lineGap: 2,
      });

    this.y = startY + boxH + 8;
  }

  drawKpiStrip() {
    const { kpis } = this.data;
    if (kpis.length === 0) return;
    const cardH = 58;
    this.ensureSpace(cardH + 10);

    const gap = 8;
    const count = kpis.length;
    const cardW = (CONTENT_W - gap * (count - 1)) / count;
    const startY = this.y;

    for (let i = 0; i < count; i += 1) {
      const kpi = kpis[i]!;
      const tone = toneFor(kpi.status);
      const x = MARGIN_X + i * (cardW + gap);

      this.doc.save();
      this.doc
        .roundedRect(x, startY, cardW, cardH, 6)
        .fillAndStroke(COLORS.white, COLORS.border);
      // Top semantic bar
      this.doc.rect(x + 6, startY, cardW - 12, 3).fill(tone.bar);
      this.doc.restore();

      this.doc
        .font("Helvetica-Bold")
        .fontSize(6.6)
        .fillColor(COLORS.muted)
        .text(safePdfText(kpi.label), x + 9, startY + 9, {
          width: cardW - 18,
          characterSpacing: 0.4,
          lineBreak: false,
        });
      this.doc
        .font("Helvetica-Bold")
        .fontSize(13.5)
        .fillColor(COLORS.espresso)
        .text(safePdfText(kpi.value), x + 9, startY + 21, {
          width: cardW - 18,
          ellipsis: true,
          lineBreak: false,
        });
      this.doc
        .font("Helvetica")
        .fontSize(7.4)
        .fillColor(tone.text)
        .text(safePdfText(kpi.subtext), x + 9, startY + 41, {
          width: cardW - 18,
          ellipsis: true,
          lineBreak: false,
        });
    }

    this.y = startY + cardH + 12;
  }

  drawSectionHeader(title: string, rightBadge?: string, minFollowing = 115) {
    this.ensureSpace(minFollowing);
    const y = this.y;
    // Left vertical pill accent
    this.doc.save();
    this.doc.roundedRect(MARGIN_X, y + 1, 3.5, 14, 1.5).fill(COLORS.chestnut);
    this.doc.restore();

    this.doc
      .font("Helvetica-Bold")
      .fontSize(11.5)
      .fillColor(COLORS.espresso)
      .text(safePdfText(title), MARGIN_X + 10, y + 1.5, {
        width: CONTENT_W - 160,
        lineBreak: false,
      });

    if (rightBadge) {
      this.doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(safePdfText(rightBadge), MARGIN_X + CONTENT_W - 190, y + 4, {
          width: 190,
          align: "right",
          lineBreak: false,
        });
    }

    this.doc
      .save()
      .moveTo(MARGIN_X, y + 19)
      .lineTo(MARGIN_X + CONTENT_W, y + 19)
      .strokeColor(COLORS.border)
      .lineWidth(0.75)
      .stroke()
      .restore();

    this.y = y + 25;
  }

  private estimateDiscussionBoxHeight(topics: string[]): number {
    if (topics.length === 0) return 0;
    this.doc.font("Helvetica").fontSize(8.1);
    let totalTextH = 0;
    for (const topic of topics) {
      totalTextH +=
        this.doc.heightOfString(safePdfText(topic), {
          width: CONTENT_W - 36,
          lineGap: 1.5,
        }) + 4;
    }
    return 24 + totalTextH + 6;
  }

  private estimateInsightCardHeight(insight: ClinicalInsight): number {
    this.doc.font("Helvetica-Bold").fontSize(8.5);
    const titleH = this.doc.heightOfString(safePdfText(insight.title), {
      width: CONTENT_W - 20,
      lineGap: 1.2,
    });
    this.doc.font("Helvetica").fontSize(7.8);
    const detailH = this.doc.heightOfString(safePdfText(insight.detail), {
      width: CONTENT_W - 20,
      lineGap: 1.5,
    });
    return Math.max(41, 19 + titleH + 2.5 + detailH + 6.5);
  }

  drawExecutiveInsights() {
    const { insights, discussionTopics } = this.data;
    const { lang } = this;

    // Fit prioritized insights + discussion checklist cleanly on Page 1 ("1-Page Executive Brief")
    const reservedForDiscussion =
      discussionTopics.length > 0
        ? this.estimateDiscussionBoxHeight(discussionTopics) + 8
        : 0;

    const shownInsights: ClinicalInsight[] = [];
    let simulatedY = this.y + 25; // section header height
    for (const insight of insights) {
      if (shownInsights.length >= 5) break;
      const h = this.estimateInsightCardHeight(insight) + 4.5;
      if (
        shownInsights.length > 0 &&
        simulatedY + h + reservedForDiscussion > BOTTOM_LIMIT
      ) {
        break;
      }
      shownInsights.push(insight);
      simulatedY += h;
    }

    const overflowCount = Math.max(0, insights.length - shownInsights.length);
    const badgeText =
      insights.length > 0
        ? overflowCount > 0
          ? t(
              lang,
              `${shownInsights.length} prioritas utama (+${overflowCount} lainnya di rincian)`,
              `Top ${shownInsights.length} priorities (+${overflowCount} more in sections)`,
            )
          : t(
              lang,
              `${insights.length} ringkasan observasi`,
              `${insights.length} key observations`,
            )
        : undefined;

    this.drawSectionHeader(
      t(lang, "Temuan Utama & Pola Klinis", "Key Clinical Insights & Patterns"),
      badgeText,
      60,
    );

    if (shownInsights.length === 0) {
      this.drawMutedNote(
        t(
          lang,
          "Data pada periode ini masih terbatas untuk merangkum pola. Lihat rincian di bawah.",
          "Limited data recorded in this period to synthesize patterns. See section details below.",
        ),
      );
    } else {
      for (const insight of shownInsights) {
        this.drawInsightCard(insight);
      }
    }

    if (discussionTopics.length > 0) {
      this.drawDiscussionBox(discussionTopics);
    }
  }

  startDetailedSectionsPage() {
    if (this.pageNum === 1 && this.y > TOP_FIRST + 180) {
      this.doc.addPage();
      this.pageNum += 1;
      this.y = TOP_NEXT;
    }
  }

  private drawInsightCard(insight: ClinicalInsight) {
    const tone = toneFor(insight.severity);
    const badgeLabel =
      insight.severity === "attention"
        ? t(this.lang, "PERHATIAN", "ATTENTION")
        : insight.severity === "watch"
          ? t(this.lang, "PANTAU", "WATCH")
          : insight.severity === "positive"
            ? t(this.lang, "STABIL", "ON TRACK")
            : t(this.lang, "INFO", "INFO");

    const titleClean = safePdfText(insight.title);
    const detailClean = safePdfText(insight.detail);

    this.doc.font("Helvetica-Bold").fontSize(8.5);
    const titleH = this.doc.heightOfString(titleClean, {
      width: CONTENT_W - 20,
      lineGap: 1.2,
    });
    this.doc.font("Helvetica").fontSize(7.8);
    const detailH = this.doc.heightOfString(detailClean, {
      width: CONTENT_W - 20,
      lineGap: 1.5,
    });
    const cardH = Math.max(41, 19 + titleH + 2.5 + detailH + 6.5);
    this.ensureSpace(cardH + 5);

    const startY = this.y;
    this.doc.save();
    this.doc
      .roundedRect(MARGIN_X, startY, CONTENT_W, cardH, 5)
      .fillAndStroke(tone.bg, tone.border);
    this.doc.rect(MARGIN_X, startY + 1, 3.5, cardH - 2).fill(tone.bar);
    this.doc.restore();

    const pillW = this.drawPill(MARGIN_X + 10, startY + 5.5, badgeLabel, tone, 6.3);
    this.doc
      .font("Helvetica-Bold")
      .fontSize(7)
      .fillColor(COLORS.muted)
      .text(safePdfText(insight.category.toUpperCase()), MARGIN_X + 15 + pillW, startY + 8, {
        lineBreak: false,
      });

    const titleY = startY + 19;
    this.doc
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .fillColor(COLORS.espresso)
      .text(titleClean, MARGIN_X + 10, titleY, {
        width: CONTENT_W - 20,
        lineGap: 1.2,
      });

    const detailY = titleY + titleH + 2.5;
    this.doc
      .font("Helvetica")
      .fontSize(7.8)
      .fillColor(COLORS.muted)
      .text(detailClean, MARGIN_X + 10, detailY, {
        width: CONTENT_W - 20,
        lineGap: 1.5,
      });

    this.y = startY + cardH + 4.5;
  }

  private drawDiscussionBox(topics: string[]) {
    const lang = this.lang;
    let totalTextH = 0;
    this.doc.font("Helvetica").fontSize(8.1);
    const heights = topics.map((topic) => {
      const h = this.doc.heightOfString(safePdfText(topic), {
        width: CONTENT_W - 36,
        lineGap: 1.5,
      });
      totalTextH += h + 4;
      return h;
    });
    const boxH = 24 + totalTextH + 4;
    this.ensureSpace(boxH + 6);

    const startY = this.y;
    this.doc.save();
    this.doc
      .roundedRect(MARGIN_X, startY, CONTENT_W, boxH, 6)
      .fillAndStroke(COLORS.cream, COLORS.borderStrong);
    this.doc.restore();

    this.doc
      .font("Helvetica-Bold")
      .fontSize(8)
      .fillColor(COLORS.chestnut)
      .text(
        safePdfText(
          t(
            lang,
            "TOPIK DISKUSI YANG DISARANKAN SAAT KONSULTASI",
            "SUGGESTED DISCUSSION TOPICS FOR THIS VISIT",
          ),
        ),
        MARGIN_X + 12,
        startY + 7.5,
        { characterSpacing: 0.4, lineBreak: false },
      );

    let cy = startY + 21.5;
    for (let i = 0; i < topics.length; i += 1) {
      this.doc
        .save()
        .roundedRect(MARGIN_X + 12, cy + 1.5, 7, 7, 1.5)
        .strokeColor(COLORS.chestnut)
        .lineWidth(0.9)
        .stroke()
        .restore();
      this.doc
        .font("Helvetica")
        .fontSize(8.1)
        .fillColor(COLORS.espresso)
        .text(safePdfText(topics[i]!), MARGIN_X + 24, cy, {
          width: CONTENT_W - 36,
          lineGap: 1.5,
        });
      cy += heights[i]! + 4;
    }

    this.y = startY + boxH + 8;
  }

  private drawMutedNote(text: string) {
    const clean = safePdfText(text);
    this.doc.font("Helvetica-Oblique").fontSize(8.3);
    const h = this.doc.heightOfString(clean, { width: CONTENT_W });
    this.ensureSpace(h + 8);
    this.doc
      .font("Helvetica-Oblique")
      .fontSize(8.3)
      .fillColor(COLORS.muted)
      .text(clean, MARGIN_X, this.y, { width: CONTENT_W });
    this.y += h + 8;
  }

  private drawMetricStrip(
    items: Array<{ label: string; value: string; hint?: string | undefined }>,
  ) {
    if (items.length === 0) return;
    const stripH = 42;
    this.ensureSpace(stripH + 8);

    const startY = this.y;
    this.doc.save();
    this.doc
      .roundedRect(MARGIN_X, startY, CONTENT_W, stripH, 5)
      .fillAndStroke(COLORS.cream, COLORS.border);
    this.doc.restore();

    const colW = CONTENT_W / items.length;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      const x = MARGIN_X + i * colW;
      if (i > 0) {
        this.doc
          .save()
          .moveTo(x, startY + 7)
          .lineTo(x, startY + stripH - 7)
          .strokeColor(COLORS.border)
          .lineWidth(0.6)
          .stroke()
          .restore();
      }
      this.doc
        .font("Helvetica-Bold")
        .fontSize(6.5)
        .fillColor(COLORS.muted)
        .text(safePdfText(item.label.toUpperCase()), x + 8, startY + 6.5, {
          width: colW - 14,
          height: 9,
          ellipsis: true,
        });
      const valText = safePdfText(item.value);
      const valSize = valText.length > 22 ? 7.8 : valText.length > 14 ? 8.6 : 9.6;
      this.doc
        .font("Helvetica-Bold")
        .fontSize(valSize)
        .fillColor(COLORS.espresso)
        .text(valText, x + 8, startY + 16.5, {
          width: colW - 14,
          height: item.hint ? 12 : 22,
          ellipsis: true,
        });
      if (item.hint) {
        this.doc
          .font("Helvetica")
          .fontSize(6.8)
          .fillColor(COLORS.muted)
          .text(safePdfText(item.hint), x + 8, startY + 30.5, {
            width: colW - 14,
            height: 9,
            ellipsis: true,
          });
      }
    }

    this.y = startY + stripH + 8;
  }

  private drawTable(options: {
    columns: Array<{
      header: string;
      width: number;
      align?: "left" | "right" | "center";
    }>;
    rows: Array<{
      cells: string[];
      highlight?: boolean | undefined;
      tone?: PaletteTone | undefined;
    }>;
    caption?: string;
  }) {
    const { columns, rows, caption } = options;
    if (rows.length === 0) return;

    const headerH = 20;
    const rowPadY = 4.5;

    const drawHeader = () => {
      const y = this.y;
      this.doc.save();
      this.doc
        .roundedRect(MARGIN_X, y, CONTENT_W, headerH, 3)
        .fill(COLORS.sand);
      this.doc.restore();

      let cx = MARGIN_X;
      for (const col of columns) {
        this.doc
          .font("Helvetica-Bold")
          .fontSize(7.2)
          .fillColor(COLORS.chestnut)
          .text(safePdfText(col.header), cx + 5, y + 6, {
            width: col.width - 10,
            align: col.align ?? "left",
            lineBreak: false,
          });
        cx += col.width;
      }
      this.y = y + headerH;
    };

    if (caption) {
      this.ensureSpace(headerH + 34);
      this.doc
        .font("Helvetica-Bold")
        .fontSize(8.2)
        .fillColor(COLORS.chestnut)
        .text(safePdfText(caption), MARGIN_X, this.y, { lineBreak: false });
      this.y += 13;
    } else {
      this.ensureSpace(headerH + 22);
    }

    drawHeader();

    for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
      const row = rows[rIdx]!;
      this.doc.font("Helvetica").fontSize(7.8);
      let maxH = 10;
      for (let c = 0; c < columns.length; c += 1) {
        const txt = safePdfText(row.cells[c] ?? "");
        const h = this.doc.heightOfString(txt, {
          width: Math.max(20, columns[c]!.width - 10),
          lineGap: 1.5,
        });
        if (h > maxH) maxH = h;
      }
      const rowH = maxH + rowPadY * 2;
      if (this.y + rowH > BOTTOM_LIMIT) {
        this.doc.addPage();
        this.pageNum += 1;
        this.y = TOP_NEXT;
        drawHeader();
      }

      const ry = this.y;
      if (row.tone) {
        this.doc.save().rect(MARGIN_X, ry, CONTENT_W, rowH).fill(row.tone.bg).restore();
      } else if (row.highlight) {
        this.doc.save().rect(MARGIN_X, ry, CONTENT_W, rowH).fill(COLORS.cream).restore();
      } else if (rIdx % 2 === 1) {
        this.doc.save().rect(MARGIN_X, ry, CONTENT_W, rowH).fill(COLORS.rowAlt).restore();
      }

      let cx = MARGIN_X;
      for (let c = 0; c < columns.length; c += 1) {
        const col = columns[c]!;
        const txt = safePdfText(row.cells[c] ?? "");
        this.doc
          .font(c === 0 || row.highlight ? "Helvetica-Bold" : "Helvetica")
          .fontSize(7.8)
          .fillColor(row.tone ? row.tone.text : COLORS.espresso)
          .text(txt, cx + 5, ry + rowPadY, {
            width: Math.max(20, col.width - 10),
            align: col.align ?? "left",
            lineGap: 1.5,
          });
        cx += col.width;
      }

      // Row hairline
      this.doc
        .save()
        .moveTo(MARGIN_X, ry + rowH)
        .lineTo(MARGIN_X + CONTENT_W, ry + rowH)
        .strokeColor(COLORS.border)
        .lineWidth(0.4)
        .stroke()
        .restore();

      this.y = ry + rowH;
    }

    this.y += 10;
  }

  // -------------------------------------------------------------------------
  // SECTION: GROWTH & ANTHROPOMETRY
  // -------------------------------------------------------------------------
  drawGrowthSection() {
    const { growth } = this.data;
    const { lang } = this;

    this.drawSectionHeader(
      t(lang, "Pertumbuhan & Antropometri (WHO)", "Growth & Anthropometry (WHO)"),
      growth.latestDate
        ? t(lang, `Terakhir diukur ${formatDateFull(growth.latestDate, lang)}`, `Latest ${formatDateFull(growth.latestDate, lang)}`)
        : t(lang, "Data dasar lahir", "Birth baseline"),
    );

    if (!growth.hasData) {
      this.drawMutedNote(
        t(lang, "Belum ada catatan pertumbuhan.", "No growth measurements recorded."),
      );
      return;
    }

    // Summary Strip
    const metricItems: Array<{
      label: string;
      value: string;
      hint?: string | undefined;
    }> = [];
    if (growth.latestWeightG !== null) {
      const deltaHint =
        growth.weightDeltaFromPriorG !== null && growth.weightDeltaDays !== null
          ? `${formatSigned(growth.weightDeltaFromPriorG, " g")} / ${growth.weightDeltaDays}d${growth.weightVelocityGPerWeek !== null ? ` (${formatSigned(growth.weightVelocityGPerWeek, " g/wk")})` : ""}`
          : t(lang, "Pengukuran awal", "Initial record");
      metricItems.push({
        label: t(lang, "Berat Terkini", "Latest Weight"),
        value: `${(growth.latestWeightG / 1000).toFixed(2)} kg`,
        hint: deltaHint,
      });
    }
    if (growth.latestLengthMm !== null) {
      metricItems.push({
        label: t(lang, "Panjang / Tinggi", "Length / Height"),
        value: `${(growth.latestLengthMm / 10).toFixed(1)} cm`,
        hint:
          growth.lengthDeltaFromPriorMm !== null
            ? `${formatSigned(growth.lengthDeltaFromPriorMm / 10, " cm", 1)} ${t(lang, "dari sebelumnya", "vs prior")}`
            : undefined,
      });
    }
    if (growth.latestHeadCircMm !== null) {
      metricItems.push({
        label: t(lang, "Lingkar Kepala", "Head Circ."),
        value: `${(growth.latestHeadCircMm / 10).toFixed(1)} cm`,
        hint:
          growth.headDeltaFromPriorMm !== null
            ? `${formatSigned(growth.headDeltaFromPriorMm / 10, " cm", 1)} ${t(lang, "dari sebelumnya", "vs prior")}`
            : undefined,
      });
    }
    if (metricItems.length > 0) this.drawMetricStrip(metricItems);

    // Side-by-side WHO Growth Curves (Weight & Length trajectory over WHO -2..+2 SD band)
    if (growth.whoCurves.weight || growth.whoCurves.length) {
      this.drawWhoGrowthCurves(growth.whoCurves.weight, growth.whoCurves.length);
    }

    // Channel-crossing drift callout if detected
    if (growth.channelDrifts.length > 0) {
      const driftLines = growth.channelDrifts.map(
        (dr) =>
          `${dr.label}: z ${dr.fromZ > 0 ? "+" : ""}${dr.fromZ.toFixed(1)} (${formatDateShort(dr.fromDate, lang)}) -> z ${dr.toZ > 0 ? "+" : ""}${dr.toZ.toFixed(1)} (${formatDateShort(dr.toDate, lang)}) [${dr.deltaZ > 0 ? "+" : ""}${dr.deltaZ.toFixed(1)} SD]`,
      );
      this.drawCalloutBox(
        t(lang, "PERGESERAN LINTASAN KURVA WHO", "WHO PERCENTILE CHANNEL SHIFT NOTED"),
        driftLines.join("\n"),
        COLORS.watch,
      );
    }

    // Visual WHO Z-Score Gauge Panel
    if (growth.indicators.length > 0) {
      const rowH = 22;
      const boxH = 26 + growth.indicators.length * rowH + 14;
      this.ensureSpace(boxH + 10);

      const startY = this.y;
      this.doc.save();
      this.doc
        .roundedRect(MARGIN_X, startY, CONTENT_W, boxH, 6)
        .fillAndStroke(COLORS.white, COLORS.border);
      this.doc.restore();

      this.doc
        .font("Helvetica-Bold")
        .fontSize(7.6)
        .fillColor(COLORS.chestnut)
        .text(
          safePdfText(
            t(
              lang,
              "POSISI KURVA REFERENSI WHO (-3 SD hingga +3 SD, pita hijau = rentang -2 hingga +2 SD)",
              "WHO REFERENCE BAND POSITION (-3 SD to +3 SD; shaded band = -2 to +2 SD reference range)",
            ),
          ),
          MARGIN_X + 10,
          startY + 8,
          { lineBreak: false },
        );

      const trackX = MARGIN_X + 185;
      const trackW = 195;
      const scaleX = (z: number) => {
        const clamped = Math.max(-3.2, Math.min(3.2, z));
        return trackX + ((clamped + 3.2) / 6.4) * trackW;
      };

      let gy = startY + 25;
      for (const ind of growth.indicators) {
        const barY = gy + 4;
        // Full track (-3.2 to +3.2)
        this.doc.save();
        this.doc
          .roundedRect(trackX, barY, trackW, 7, 3.5)
          .fill("#EFE8E0");
        // Normal band (-2 to +2 SD)
        const nStart = scaleX(-2);
        const nEnd = scaleX(2);
        this.doc.rect(nStart, barY, nEnd - nStart, 7).fill("#D5E9DC");
        // Center median 0 SD tick
        const zeroX = scaleX(0);
        this.doc
          .moveTo(zeroX, barY - 2)
          .lineTo(zeroX, barY + 9)
          .strokeColor("#6E9E81")
          .lineWidth(0.8)
          .stroke();
        // Marker dot
        const dotX = scaleX(ind.zScore);
        const dotColor = ind.inReferenceBand
          ? COLORS.positive.bar
          : COLORS.attention.bar;
        this.doc
          .circle(dotX, barY + 3.5, 4.5)
          .fillAndStroke(dotColor, COLORS.white);
        this.doc.restore();

        // Left label
        this.doc
          .font("Helvetica-Bold")
          .fontSize(8)
          .fillColor(COLORS.espresso)
          .text(safePdfText(ind.label), MARGIN_X + 10, gy + 2, {
            width: 170,
            ellipsis: true,
            lineBreak: false,
          });

        // Right numeric readout
        const zStr = `z ${ind.zScore >= 0 ? "+" : ""}${ind.zScore.toFixed(1)} · P${ind.percentile}`;
        this.doc
          .font("Helvetica-Bold")
          .fontSize(8)
          .fillColor(ind.inReferenceBand ? COLORS.positive.text : COLORS.attention.text)
          .text(safePdfText(zStr), trackX + trackW + 10, gy + 2, {
            width: 112,
            align: "right",
            lineBreak: false,
          });

        gy += rowH;
      }

      // Axis ticks at bottom
      const tickY = gy + 1;
      for (const tick of [-3, -2, 0, 2, 3]) {
        const tx = scaleX(tick);
        this.doc
          .font("Helvetica")
          .fontSize(6.5)
          .fillColor(COLORS.muted)
          .text(tick === 0 ? "0 SD" : `${tick > 0 ? "+" : ""}${tick}`, tx - 10, tickY, {
            width: 20,
            align: "center",
            lineBreak: false,
          });
      }

      this.y = startY + boxH + 10;
    }

    // Trajectory Table
    if (growth.trajectory.length > 0) {
      this.drawTable({
        caption: t(
          lang,
          "Riwayat Pengukuran (ditandai * = dalam periode laporan)",
          "Growth Trajectory (* = recorded within report period)",
        ),
        columns: [
          { header: t(lang, "Tanggal", "Date"), width: 78 },
          { header: t(lang, "Usia", "Age"), width: 58 },
          { header: t(lang, "Berat", "Weight"), width: 68, align: "right" },
          { header: t(lang, "Panjang", "Length"), width: 66, align: "right" },
          { header: t(lang, "L. Kepala", "Head"), width: 62, align: "right" },
          { header: "WHO Z (W/L/H)", width: 96, align: "center" },
          { header: t(lang, "Lokasi / Catatan", "Location / Note"), width: 83.28 },
        ],
        rows: growth.trajectory.map((r) => ({
          highlight: r.inPeriod && !r.isBirth,
          cells: [
            `${formatDateFull(r.measuredAt, lang)}${r.inPeriod && !r.isBirth ? " *" : ""}`,
            r.ageLabel,
            r.weightG !== null ? `${(r.weightG / 1000).toFixed(2)} kg` : "—",
            r.lengthMm !== null ? `${(r.lengthMm / 10).toFixed(1)} cm` : "—",
            r.headCircMm !== null ? `${(r.headCircMm / 10).toFixed(1)} cm` : "—",
            [
              r.wfaZ !== null ? `${r.wfaZ > 0 ? "+" : ""}${r.wfaZ.toFixed(1)}` : "-",
              r.lhfaZ !== null ? `${r.lhfaZ > 0 ? "+" : ""}${r.lhfaZ.toFixed(1)}` : "-",
              r.hcfaZ !== null ? `${r.hcfaZ > 0 ? "+" : ""}${r.hcfaZ.toFixed(1)}` : "-",
            ].join(" / "),
            [r.place ?? "", r.note ?? ""].filter(Boolean).join(" · ") || "—",
          ],
        })),
      });
    }

    if (growth.recentMilestones.length > 0) {
      const mText = growth.recentMilestones
        .map(
          (m) =>
            `${m.title}${m.achievedOn ? ` (${formatDateShort(m.achievedOn, lang)})` : ""}`,
        )
        .join("  ·  ");
      this.drawCalloutBox(
        t(lang, "TONGGAK PERKEMBANGAN TERCAPAI BARU-BARU INI", "RECENTLY ACHIEVED MILESTONES"),
        mText,
        COLORS.positive,
      );
    }
  }

  // -------------------------------------------------------------------------
  // SECTION: FEEDING & NUTRITION
  // -------------------------------------------------------------------------
  drawFeedingSection() {
    const { feeding } = this.data;
    const { lang } = this;

    this.drawSectionHeader(
      t(lang, "Makan, Menyusu & Nutrisi", "Feeding & Nutrition"),
      feeding.hasData
        ? t(
            lang,
            `${feeding.feedDaysCount} hari catatan · ${feeding.totalFeeds} sesi susu${feeding.mpasiMeals ? ` · ${feeding.mpasiMeals}x MPASI` : ""}`,
            `${feeding.feedDaysCount} logged days · ${feeding.totalFeeds} milk feeds${feeding.mpasiMeals ? ` · ${feeding.mpasiMeals} solids` : ""}`,
          )
        : undefined,
    );

    if (!feeding.hasData) {
      this.drawMutedNote(
        t(lang, "Tidak ada catatan makan/menyusu pada periode ini.", "No feeding records for this period."),
      );
      return;
    }

    // Metrics Strip
    const strip: Array<{
      label: string;
      value: string;
      hint?: string | undefined;
    }> = [];
    if (feeding.bottleSessions > 0) {
      const refHint =
        feeding.milkTargetMl !== null && feeding.milkTargetMode !== "frequency"
          ? t(lang, `Ref ~${feeding.milkTargetMl} ml/hr`, `Est ~${feeding.milkTargetMl} ml/d`)
          : feeding.leftoverPercent > 0
            ? `${t(lang, "Sisa", "Leftover")} ${feeding.leftoverPercent}%`
            : undefined;
      strip.push({
        label: t(lang, "Botol / Hari", "Avg Bottle / Day"),
        value: `${feeding.avgDailyBottleMl} ml`,
        hint: refHint,
      });
    }
    strip.push({
      label: t(lang, "Frekuensi Susu", "Milk Feeds / Day"),
      value: `${feeding.avgDailyFeeds}x`,
      hint: feeding.medianIntervalMin
        ? `${t(lang, "Jeda median", "Median gap")} ${formatMinutesHm(feeding.medianIntervalMin, lang)}`
        : undefined,
    });
    if (feeding.bfSessions > 0) {
      const lr =
        feeding.bfLeftMinutes > 0 || feeding.bfRightMinutes > 0
          ? `L ${feeding.bfLeftMinutes}m / R ${feeding.bfRightMinutes}m`
          : `${feeding.bfSessions} ${t(lang, "sesi", "sessions")}`;
      strip.push({
        label: t(lang, "Menyusui Langsung", "Direct Breastfeed"),
        value: formatMinutesHm(feeding.bfMinutes, lang),
        hint: lr,
      });
    } else if (feeding.bottleConsumedMl > 0) {
      const asipPct = Math.round((feeding.asipMl / feeding.bottleConsumedMl) * 100);
      const formPct = Math.round((feeding.formulaMl / feeding.bottleConsumedMl) * 100);
      strip.push({
        label: t(lang, "Komposisi Botol", "Bottle Mix"),
        value:
          asipPct > 0 && formPct > 0
            ? `${asipPct}% ASI / ${formPct}% F`
            : asipPct >= formPct
              ? `ASIP (${asipPct}%)`
              : `Formula (${formPct}%)`,
        hint:
          feeding.longestStretchMin
            ? `${t(lang, "Jeda terpanjang", "Longest gap")} ${formatMinutesHm(feeding.longestStretchMin, lang)}`
            : undefined,
      });
    }
    if (feeding.mpasiMeals > 0) {
      strip.push({
        label: t(lang, "MPASI", "Solid Meals"),
        value: `${feeding.mpasiMeals} ${t(lang, "kali", "meals")}`,
        hint:
          feeding.newFoodsInPeriod.length > 0
            ? `${feeding.newFoodsInPeriod.length} ${t(lang, "menu baru", "new foods")}`
            : feeding.mpasiTextures.slice(0, 1).join(""),
      });
    } else if (feeding.pumpingSessions > 0) {
      strip.push({
        label: "Pumping",
        value: `${feeding.pumpingMl} ml`,
        hint: `${feeding.pumpingSessions} ${t(lang, "sesi", "sessions")}`,
      });
    }
    this.drawMetricStrip(strip.slice(0, 4));

    // Daily Bottle Intake Vector Bar Chart (when >= 2 days with bottle ml)
    const chartDays = feeding.daily.slice(-14);
    const hasBottleBars = chartDays.filter((d) => d.bottleMl > 0).length >= 2;
    if (hasBottleBars) {
      this.drawStackedBarChart({
        title: t(
          lang,
          "Tren Asupan Botol Harian (ml)",
          "Daily Bottle Intake Trend (ml)",
        ),
        subtitle:
          feeding.intakeTrendPct !== null
            ? t(
                lang,
                `Tren paruh kedua: ${formatSigned(feeding.intakeTrendPct, "%")}`,
                `Second-half trend: ${formatSigned(feeding.intakeTrendPct, "%")}`,
              )
            : undefined,
        unit: "ml",
        bars: chartDays.map((d) => ({
          label: formatDateShort(d.date, lang),
          segments: [
            { value: d.asipMl, color: COLORS.chestnut },
            { value: d.formulaMl, color: COLORS.ochre },
            { value: d.mixedMl, color: COLORS.terracotta },
          ],
          total: d.bottleMl,
        })),
        legend: [
          { label: t(lang, "ASIP", "Breastmilk (EBM)"), color: COLORS.chestnut },
          { label: "Formula", color: COLORS.ochre },
          { label: t(lang, "Campur", "Mixed"), color: COLORS.terracotta },
        ],
        referenceLine:
          feeding.milkTargetMl !== null && feeding.milkTargetMode !== "frequency"
            ? {
                value: feeding.milkTargetMl,
                label: `${t(lang, "Ref", "Est")} ${feeding.milkTargetMl}ml`,
              }
            : undefined,
      });
    }

    // MPASI Summary Callout (if solids or new foods or reactions)
    if (feeding.mpasiMeals > 0 || feeding.newFoodsInPeriod.length > 0) {
      const mpasiDetails: string[] = [];
      if (feeding.mpasiTextures.length > 0) {
        mpasiDetails.push(
          `${t(lang, "Tekstur", "Textures")}: ${feeding.mpasiTextures.join(", ")}`,
        );
      }
      const acceptParts = Object.entries(feeding.mpasiAcceptanceCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${labelPortionEaten(k, lang)}: ${v}x`);
      if (acceptParts.length > 0) {
        mpasiDetails.push(
          `${t(lang, "Porsi dimakan", "Portion eaten")}: ${acceptParts.join(", ")}`,
        );
      }
      if (feeding.newFoodsInPeriod.length > 0) {
        mpasiDetails.push(
          `${t(lang, "Makanan baru dikenalkan", "New foods introduced")}: ${feeding.newFoodsInPeriod.slice(0, 8).join(", ")}`,
        );
      }
      if (mpasiDetails.length > 0) {
        this.drawCalloutBox(
          t(lang, "RINGKASAN MPASI & PENERIMAAN MAKANAN", "SOLIDS (MPASI) & FOOD VARIETY"),
          mpasiDetails.join("\n"),
          COLORS.info,
        );
      }
      if (feeding.mpasiReactions.length > 0) {
        const rxLines = feeding.mpasiReactions.map(
          (r) =>
            `${formatDateTimeTz(r.startedAt, this.data.timezone, lang)} · ${r.kind}${r.foods.length ? ` (${r.foods.join(", ")})` : ""}${r.note ? ` — ${r.note}` : ""}`,
        );
        this.drawCalloutBox(
          t(lang, "REAKSI MAKANAN TERCATAT", "LOGGED FOOD REACTIONS"),
          rxLines.join("\n"),
          COLORS.attention,
        );
      }
    }

    // Daily Feeding Rollup Table (latest up to 14 logged days)
    const tableDays = feeding.daily.slice(-14);
    const truncatedNotice =
      feeding.daily.length > 14
        ? t(
            lang,
            ` (menampilkan 14 hari terakhir dari ${feeding.daily.length} hari tercatat)`,
            ` (showing latest 14 of ${feeding.daily.length} logged days)`,
          )
        : "";
    this.drawTable({
      caption: `${t(lang, "Ringkasan Harian Makan & Menyusu", "Daily Feeding Rollup")}${truncatedNotice}`,
      columns: [
        { header: t(lang, "Tanggal", "Date"), width: 82 },
        { header: t(lang, "Total Sesi", "Feeds"), width: 62, align: "right" },
        { header: t(lang, "Botol (ml)", "Bottle (ml)"), width: 84, align: "right" },
        { header: t(lang, "ASI Langsung", "Direct BF"), width: 96, align: "right" },
        { header: "MPASI", width: 72, align: "right" },
        { header: "Pumping", width: 115.28, align: "right" },
      ],
      rows: tableDays.map((d) => ({
        cells: [
          formatDateFull(d.date, lang),
          `${d.totalFeeds}x`,
          d.bottleSessions > 0 ? `${d.bottleMl} ml (${d.bottleSessions}x)` : "—",
          d.bfSessions > 0
            ? `${d.bfSessions}x (${formatMinutesHm(d.bfMinutes, lang)})`
            : "—",
          d.mpasiMeals > 0 ? `${d.mpasiMeals}x` : "—",
          d.pumpingMl > 0 ? `${d.pumpingMl} ml` : "—",
        ],
      })),
    });

    if (feeding.notableNotes.length > 0) {
      this.drawNotesList(
        t(lang, "Catatan Pengasuh (Makan/Menyusu)", "Caregiver Feeding Notes"),
        feeding.notableNotes,
      );
    }
  }

  // -------------------------------------------------------------------------
  // SECTION: SLEEP PATTERNS
  // -------------------------------------------------------------------------
  drawSleepSection() {
    const { sleep } = this.data;
    const { lang } = this;

    this.drawSectionHeader(
      t(lang, "Pola & Kualitas Tidur", "Sleep Patterns & Quality"),
      sleep.hasData
        ? t(
            lang,
            `${sleep.sleepDaysCount} hari catatan · acuan usia ${sleep.typicalSleepHours} jam`,
            `${sleep.sleepDaysCount} logged days · age ref ${sleep.typicalSleepHours} hrs`,
          )
        : undefined,
    );

    if (!sleep.hasData) {
      this.drawMutedNote(
        t(lang, "Tidak ada catatan tidur pada periode ini.", "No sleep records for this period."),
      );
      return;
    }

    const totalQuality =
      sleep.qualityCounts.nyenyak +
      sleep.qualityCounts.gelisah +
      sleep.qualityCounts.sering_bangun;
    const qualitySummary =
      totalQuality > 0
        ? t(
            lang,
            `${Math.round((sleep.qualityCounts.nyenyak / totalQuality) * 100)}% nyenyak`,
            `${Math.round((sleep.qualityCounts.nyenyak / totalQuality) * 100)}% sound`,
          )
        : t(lang, "Belum dinilai", "Unrated");

    this.drawMetricStrip([
      {
        label: t(lang, "Rata-rata / 24j", "Avg Total / 24h"),
        value: formatHoursDecimal(sleep.avgDailyMinutes, lang),
        hint: t(lang, `Kisaran ${sleep.typicalSleepHours} jam`, `Typical ${sleep.typicalSleepHours} hrs`),
      },
      {
        label: t(lang, "Malam / Siang", "Night / Nap Split"),
        value: `${(sleep.avgNightMinutesPerDay / 60).toFixed(1)}h / ${(sleep.avgNapMinutesPerDay / 60).toFixed(1)}h`,
        hint: `${sleep.avgNapsPerDay} ${t(lang, "tidur siang/hr", "naps/day")}`,
      },
      {
        label: t(lang, "Durasi Terpanjang", "Longest Stretch"),
        value: formatMinutesHm(sleep.longestStretchMinutes, lang),
        hint: `${t(lang, "Rata-rata sesi", "Avg session")} ${formatMinutesHm(sleep.avgSessionMinutes, lang)}`,
      },
      {
        label: t(lang, "Kualitas Tidur", "Sleep Quality"),
        value: qualitySummary,
        hint:
          totalQuality > 0
            ? `${sleep.qualityCounts.gelisah + sleep.qualityCounts.sering_bangun} ${t(lang, "gelisah/bangun", "restless/waking")}`
            : undefined,
      },
    ]);

    // 24-Hour Rhythm Strip (Sleep + Feed + Fever timeline over latest 7 days)
    if (this.data.rhythmDays.length >= 2) {
      this.drawRhythmStrip();
    }

    // Stacked Daily Sleep Bar Chart (Night vs Nap)
    const chartDays = sleep.daily.slice(-14);
    if (chartDays.length >= 2) {
      const typicalMatch = /(\d+(?:\.\d+)?)/.exec(sleep.typicalSleepHours);
      const minTypicalHrs = typicalMatch ? Number(typicalMatch[1]) : null;
      this.drawStackedBarChart({
        title: t(lang, "Durasi Tidur Harian (Jam — Malam vs Siang)", "Daily Sleep Duration (Hours — Night vs Naps)"),
        subtitle:
          sleep.sleepTrendPct !== null
            ? t(
                lang,
                `Tren paruh kedua: ${formatSigned(sleep.sleepTrendPct, "%")}`,
                `Second-half trend: ${formatSigned(sleep.sleepTrendPct, "%")}`,
              )
            : undefined,
        unit: "h",
        bars: chartDays.map((d) => ({
          label: formatDateShort(d.date, lang),
          segments: [
            { value: Math.round((d.nightMin / 60) * 10) / 10, color: COLORS.nightBar },
            { value: Math.round((d.napMin / 60) * 10) / 10, color: COLORS.ochre },
          ],
          total: Math.round((d.totalMin / 60) * 10) / 10,
        })),
        legend: [
          { label: t(lang, "Tidur malam", "Night sleep"), color: COLORS.nightBar },
          { label: t(lang, "Tidur siang", "Naps"), color: COLORS.ochre },
        ],
        referenceLine:
          minTypicalHrs !== null
            ? {
                value: minTypicalHrs,
                label: `${t(lang, "Min usia", "Age min")} ${minTypicalHrs}h`,
              }
            : undefined,
      });
    }

    // Daily Sleep Rollup Table
    const tableDays = sleep.daily.slice(-14);
    this.drawTable({
      caption: t(lang, "Ringkasan Harian Tidur", "Daily Sleep Summary"),
      columns: [
        { header: t(lang, "Tanggal", "Date"), width: 84 },
        { header: t(lang, "Total", "Total"), width: 76, align: "right" },
        { header: t(lang, "Malam", "Night"), width: 76, align: "right" },
        { header: t(lang, "Siang", "Naps"), width: 92, align: "right" },
        { header: t(lang, "Terpanjang", "Longest"), width: 80, align: "right" },
        { header: t(lang, "Kualitas", "Quality"), width: 103.28 },
      ],
      rows: tableDays.map((d) => {
        const qParts: string[] = [];
        if (d.qualityCounts.nyenyak > 0)
          qParts.push(`${t(lang, "Nyenyak", "Sound")} ${d.qualityCounts.nyenyak}`);
        if (d.qualityCounts.gelisah > 0)
          qParts.push(`${t(lang, "Gelisah", "Restless")} ${d.qualityCounts.gelisah}`);
        if (d.qualityCounts.sering_bangun > 0)
          qParts.push(`${t(lang, "Bangun", "Waking")} ${d.qualityCounts.sering_bangun}`);
        return {
          cells: [
            formatDateFull(d.date, lang),
            formatMinutesHm(d.totalMin, lang),
            d.nightMin > 0 ? formatMinutesHm(d.nightMin, lang) : "—",
            d.napCount > 0
              ? `${formatMinutesHm(d.napMin, lang)} (${d.napCount}x)`
              : "—",
            d.longestStretchMin > 0 ? formatMinutesHm(d.longestStretchMin, lang) : "—",
            qParts.join(", ") || "—",
          ],
        };
      }),
    });

    if (sleep.notableNotes.length > 0) {
      this.drawNotesList(
        t(lang, "Catatan Pengasuh (Tidur)", "Caregiver Sleep Notes"),
        sleep.notableNotes,
      );
    }
  }

  // -------------------------------------------------------------------------
  // SECTION: DIAPERS & ELIMINATION
  // -------------------------------------------------------------------------
  drawDiaperSection() {
    const { diaper } = this.data;
    const { lang } = this;

    this.drawSectionHeader(
      t(lang, "Popok, Hidrasi & Eliminasi", "Diapers, Hydration & Elimination"),
      diaper.hasData
        ? t(lang, `${diaper.total} total ganti popok`, `${diaper.total} total changes`)
        : undefined,
    );

    if (!diaper.hasData) {
      this.drawMutedNote(
        t(lang, "Tidak ada catatan popok pada periode ini.", "No diaper records for this period."),
      );
      return;
    }

    const topColors = Object.entries(diaper.colors)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${labelDiaperColor(k, lang)} (${v})`)
      .join(", ");
    const topCons = Object.entries(diaper.consistencies)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${labelDiaperConsistency(k, lang)} (${v})`)
      .join(", ");

    this.drawMetricStrip([
      {
        label: t(lang, "Basah / Hari", "Avg Wet / Day"),
        value: `${diaper.avgWetPerDay}`,
        hint: `${diaper.wetTotal} ${t(lang, "total basah", "total wet")}`,
      },
      {
        label: t(lang, "BAB / Hari", "Avg Dirty / Day"),
        value: `${diaper.avgPupPerDay}`,
        hint: `${diaper.pupTotal} ${t(lang, "total BAB", "total dirty")}`,
      },
      {
        label: t(lang, "Warna Dominan", "Top Stool Colors"),
        value: topColors || "—",
      },
      {
        label: t(lang, "Konsistensi / Ruam", "Texture / Rash"),
        value: topCons || "—",
        hint:
          diaper.rashCount > 0
            ? `${diaper.rashCount}x ${t(lang, "ruam popok", "diaper rash")}`
            : t(lang, "Tidak ada ruam tercatat", "No rash logged"),
      },
    ]);

    if (diaper.flagEvents.length > 0) {
      const lines = diaper.flagEvents.slice(0, 8).map(
        (ev) =>
          `${formatDateTimeTz(ev.startedAt, this.data.timezone, lang)} · ${ev.reason}${ev.detail ? ` (${ev.detail})` : ""}${ev.note ? ` — ${ev.note}` : ""}`,
      );
      const hasColorRedFlag = diaper.flagEvents.some(
        (e) => e.reason.includes("Warna") || e.reason.includes("Unusual stool color"),
      );
      this.drawCalloutBox(
        t(lang, "CATATAN ELIMINASI YANG PERLU DIPERHATIKAN", "NOTABLE ELIMINATION EVENTS"),
        lines.join("\n"),
        hasColorRedFlag ? COLORS.attention : COLORS.watch,
      );
    }

    const tableDays = diaper.daily.slice(-14);
    this.drawTable({
      caption: t(lang, "Ringkasan Harian Popok", "Daily Diaper Rollup"),
      columns: [
        { header: t(lang, "Tanggal", "Date"), width: 86 },
        { header: t(lang, "Basah", "Wet"), width: 58, align: "right" },
        { header: t(lang, "BAB", "Dirty"), width: 58, align: "right" },
        { header: t(lang, "Campur", "Mixed"), width: 62, align: "right" },
        { header: t(lang, "Warna BAB", "Stool Color"), width: 88 },
        { header: t(lang, "Konsistensi", "Consistency"), width: 92 },
        { header: t(lang, "Ruam", "Rash"), width: 67.28, align: "center" },
      ],
      rows: tableDays.map((d) => ({
        tone: d.rash > 0 ? COLORS.watch : undefined,
        cells: [
          formatDateFull(d.date, lang),
          String(d.wet),
          String(d.pup),
          String(d.mixed),
          d.dominantColor ?? "—",
          d.dominantConsistency ?? "—",
          d.rash > 0 ? `${d.rash}x` : "—",
        ],
      })),
    });
  }

  // -------------------------------------------------------------------------
  // SECTION: ILLNESS, FEVER & MEDICATIONS
  // -------------------------------------------------------------------------
  drawMedicineSection() {
    const { medicine } = this.data;
    const { lang } = this;

    this.drawSectionHeader(
      t(lang, "Riwayat Demam, Gejala & Obat", "Fever, Symptoms & Medications"),
      medicine.hasData
        ? t(
            lang,
            `${medicine.totalMedicineDoses} dosis obat · ${medicine.symptomDays} hari bergejala`,
            `${medicine.totalMedicineDoses} med doses · ${medicine.symptomDays} symptom days`,
          )
        : undefined,
    );

    if (!medicine.hasData) {
      this.drawMutedNote(
        t(
          lang,
          "Tidak ada catatan obat, demam, atau gejala pada periode ini.",
          "No recorded medications, fever, or symptoms in this period.",
        ),
      );
      return;
    }

    const topSymStr =
      Object.entries(medicine.symptomCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k, v]) => `${labelSymptom(k, lang)} (${v})`)
        .join(", ") || "—";

    this.drawMetricStrip([
      {
        label: t(lang, "Suhu Puncak", "Peak Temp"),
        value:
          medicine.peakTemperatureC !== null
            ? `${medicine.peakTemperatureC.toFixed(1)}°C`
            : "—",
        hint:
          medicine.peakTemperatureAt !== null
            ? formatDateTimeTz(medicine.peakTemperatureAt, this.data.timezone, lang)
            : undefined,
      },
      {
        label: t(lang, "Episode >= 38.0°C", "Readings >= 38.0°C"),
        value: `${medicine.feverCount}x`,
        hint:
          medicine.lowGradeCount > 0
            ? `+ ${medicine.lowGradeCount}x (37.5-37.9°C)`
            : `${medicine.symptomDays} ${t(lang, "hari bergejala", "symptom days")}`,
      },
      {
        label: t(lang, "Total Dosis Obat", "Medication Doses"),
        value: `${medicine.totalMedicineDoses}`,
        hint: `${medicine.medicineGroups.length} ${t(lang, "jenis obat", "medication(s)")}`,
      },
      {
        label: t(lang, "Gejala Utama", "Top Symptoms"),
        value: topSymStr,
      },
    ]);

    // Sick Days vs Healthy Baseline Comparison Strip
    if (this.data.sickVsBaseline) {
      const sb = this.data.sickVsBaseline;
      const cmpParts: string[] = [];
      if (sb.sickAvgBottleMl !== null && sb.baselineAvgBottleMl !== null) {
        cmpParts.push(
          `${t(lang, "Botol", "Bottle")}: ${sb.sickAvgBottleMl} vs ${sb.baselineAvgBottleMl} ml/d${sb.bottleDeltaPct !== null ? ` (${formatSigned(sb.bottleDeltaPct, "%")})` : ""}`,
        );
      }
      if (sb.sickAvgSleepMin !== null && sb.baselineAvgSleepMin !== null) {
        cmpParts.push(
          `${t(lang, "Tidur", "Sleep")}: ${(sb.sickAvgSleepMin / 60).toFixed(1)}h vs ${(sb.baselineAvgSleepMin / 60).toFixed(1)}h/d`,
        );
      }
      if (sb.sickAvgWetDiapers !== null && sb.baselineAvgWetDiapers !== null) {
        cmpParts.push(
          `${t(lang, "Popok basah", "Wet diapers")}: ${sb.sickAvgWetDiapers} vs ${sb.baselineAvgWetDiapers}/d`,
        );
      }
      if (cmpParts.length > 0) {
        this.drawCalloutBox(
          t(
            lang,
            `PERBANDINGAN HARI BERGEJALA (${sb.sickDays} HR) VS HARI NORMAL (${sb.baselineDays} HR)`,
            `SYMPTOM DAYS (${sb.sickDays}D) VS. HEALTHY BASELINE (${sb.baselineDays}D)`,
          ),
          cmpParts.join("   |   "),
          sb.bottleDeltaPct !== null && sb.bottleDeltaPct <= -20
            ? COLORS.attention
            : COLORS.watch,
        );
      }
    }

    // Active Medicine Plans (Prescriptions / Schedules)
    if (medicine.activePlans.length > 0) {
      this.drawTable({
        caption: t(lang, "Jadwal Obat Aktif / Terdaftar", "Active Medication Plans"),
        columns: [
          { header: t(lang, "Nama Obat", "Medication"), width: 112 },
          { header: t(lang, "Dosis & Rute", "Dose & Route"), width: 98 },
          { header: t(lang, "Jadwal", "Schedule"), width: 114 },
          { header: t(lang, "Aturan Makan", "Meal Timing"), width: 78 },
          { header: t(lang, "Mulai / Status", "Start / Status"), width: 109.28 },
        ],
        rows: medicine.activePlans.map((p) => ({
          highlight: p.status === "active",
          cells: [
            p.name,
            [p.doseLabel, p.route].filter(Boolean).join(" · "),
            p.scheduleSummary,
            p.mealTiming,
            `${formatDateShort(p.startDate, lang)}${p.durationDays ? ` (${p.durationDays}d)` : ""} · ${p.status}`,
          ],
        })),
      });
    }

    // Temperature Trend Mini-Chart with Medication Dose Overlay (when >= 2 readings)
    if (medicine.temperatureReadings.length >= 2) {
      this.drawTemperatureChart(
        medicine.temperatureReadings.slice(-16),
        medicine.medicineDoseMarkers,
      );
    }

    // Medication Response Callout (post-dose temperature change)
    if (medicine.medicineResponses.length > 0) {
      const respLines = medicine.medicineResponses.slice(-3).map(
        (r) =>
          `${formatDateTimeTz(r.givenAt, this.data.timezone, lang)} · ${r.medicineName}${r.doseLabel ? ` (${r.doseLabel})` : ""}: ${r.beforeC.toFixed(1)}°C -> ${r.afterC.toFixed(1)}°C (${r.deltaC > 0 ? "+" : ""}${r.deltaC.toFixed(1)}°C ${t(lang, "dalam", "in")} ${r.elapsedHours}h)`,
      );
      this.drawCalloutBox(
        t(lang, "RESPONS SUHU PASCA PEMBERIAN OBAT (1–6 JAM)", "POST-MEDICATION TEMPERATURE RESPONSE (1–6H)"),
        respLines.join("\n"),
        COLORS.info,
      );
    }

    // Medication Administration Summary Table
    if (medicine.medicineGroups.length > 0) {
      this.drawTable({
        caption: t(lang, "Ringkasan Pemberian Obat dalam Periode", "Medication Summary in Period"),
        columns: [
          { header: t(lang, "Nama Obat", "Medication"), width: 132 },
          { header: t(lang, "Dosis", "Dose"), width: 82 },
          { header: t(lang, "Total Dosis", "Count"), width: 62, align: "right" },
          { header: t(lang, "Jeda Rata2", "Avg Gap"), width: 72, align: "right" },
          { header: t(lang, "Terakhir Diberikan", "Last Given"), width: 163.28 },
        ],
        rows: medicine.medicineGroups.map((g) => ({
          cells: [
            g.name,
            [g.doseLabel, g.route].filter(Boolean).join(" · ") || "—",
            `${g.doses}x`,
            g.avgIntervalHours !== null ? `${g.avgIntervalHours}h` : "—",
            formatDateTimeTz(g.lastGivenAt, this.data.timezone, lang),
          ],
        })),
      });
    }

    // Chronological Clinical Timeline (exact timestamps matter for illness/meds!)
    if (medicine.timeline.length > 0) {
      const shown = medicine.timeline.slice(-36);
      const capNotice =
        medicine.timeline.length > 36
          ? t(
              lang,
              ` (36 catatan terakhir dari ${medicine.timeline.length})`,
              ` (latest 36 of ${medicine.timeline.length} entries)`,
            )
          : "";
      this.drawTable({
        caption: `${t(lang, "Linimasa Kronologis Suhu, Gejala & Obat", "Chronological Fever, Symptom & Medication Log")}${capNotice}`,
        columns: [
          { header: t(lang, "Waktu", "Date & Time"), width: 88 },
          { header: t(lang, "Jenis", "Type"), width: 58 },
          { header: t(lang, "Suhu", "Temp"), width: 50, align: "right" },
          { header: t(lang, "Rincian", "Details"), width: 210 },
          { header: t(lang, "Catatan", "Note"), width: 105.28 },
        ],
        rows: shown.map((ev) => ({
          tone:
            ev.temperatureC !== null && ev.temperatureC >= 38.0
              ? COLORS.attention
              : undefined,
          cells: [
            formatDateTimeTz(ev.startedAt, this.data.timezone, lang),
            ev.type === "medicine"
              ? t(lang, "Obat", "Medicine")
              : t(lang, "Gejala", "Symptom"),
            ev.temperatureC !== null ? `${ev.temperatureC.toFixed(1)}°C` : "—",
            [ev.summary, ev.severity ? `[${ev.severity}]` : ""]
              .filter(Boolean)
              .join(" "),
            ev.note ?? "—",
          ],
        })),
      });
    }
  }

  // -------------------------------------------------------------------------
  // SECTION: IMMUNIZATIONS
  // -------------------------------------------------------------------------
  drawVaccinesSection() {
    const { vaccines } = this.data;
    const { lang } = this;

    this.drawSectionHeader(
      t(lang, "Status Imunisasi", "Immunization Status"),
      vaccines.hasData
        ? t(
            lang,
            `${vaccines.counts.done} selesai · ${vaccines.counts.late} terlewat · ${vaccines.counts.due + vaccines.counts.dueSoon} jatuh tempo`,
            `${vaccines.counts.done} completed · ${vaccines.counts.late} overdue · ${vaccines.counts.due + vaccines.counts.dueSoon} due`,
          )
        : undefined,
    );

    if (!vaccines.hasData) {
      this.drawMutedNote(
        t(lang, "Belum ada jadwal imunisasi yang tercatat.", "No immunization schedule recorded."),
      );
      return;
    }

    this.drawMetricStrip([
      {
        label: t(lang, "Selesai", "Completed"),
        value: String(vaccines.counts.done),
      },
      {
        label: t(lang, "Terlewat (Kejar)", "Overdue (Catch-up)"),
        value: String(vaccines.counts.late),
      },
      {
        label: t(lang, "Jatuh Tempo / Segera", "Due Now / Soon"),
        value: String(vaccines.counts.due + vaccines.counts.dueSoon),
      },
      {
        label: t(lang, "Berikutnya (60 Hr)", "Upcoming (60d)"),
        value: String(vaccines.upcomingNext60d.length),
      },
    ]);

    const statusBadgeText = (status: VaccineRowSummary["status"]) => {
      const map: Record<VaccineRowSummary["status"], { id: string; en: string }> = {
        late: { id: "TERLEWAT", en: "OVERDUE" },
        due: { id: "JATUH TEMPO", en: "DUE NOW" },
        due_soon: { id: "SEGERA", en: "DUE SOON" },
        done: { id: "SELESAI", en: "GIVEN" },
        upcoming: { id: "TERJADWAL", en: "UPCOMING" },
        skipped: { id: "DILEWATI", en: "SKIPPED" },
      };
      return map[status][lang];
    };

    if (vaccines.actionable.length > 0) {
      this.drawTable({
        caption: t(lang, "Perlu Ditinjau / Diberikan Saat Kunjungan", "Actionable Vaccines (Overdue / Due Now)"),
        columns: [
          { header: t(lang, "Vaksin / Dosis", "Vaccine / Dose"), width: 190 },
          { header: t(lang, "Status", "Status"), width: 88, align: "center" },
          { header: t(lang, "Jadwal Target", "Due Date"), width: 92 },
          { header: t(lang, "Catatan", "Note"), width: 141.28 },
        ],
        rows: vaccines.actionable.map((v) => ({
          tone: v.status === "late" ? COLORS.attention : COLORS.watch,
          cells: [
            v.label,
            statusBadgeText(v.status),
            formatDateFull(v.dueDate, lang),
            v.note ?? "—",
          ],
        })),
      });
    }

    if (vaccines.recentlyGiven.length > 0) {
      this.drawTable({
        caption: t(lang, "Imunisasi Diberikan Baru-Baru Ini", "Recently Administered Vaccines"),
        columns: [
          { header: t(lang, "Vaksin / Dosis", "Vaccine / Dose"), width: 180 },
          { header: t(lang, "Tanggal Diberikan", "Date Given"), width: 94 },
          { header: t(lang, "Fasilitas / Tempat", "Clinic / Place"), width: 122 },
          { header: t(lang, "No. Batch", "Batch #"), width: 115.28 },
        ],
        rows: vaccines.recentlyGiven.map((v) => ({
          cells: [
            v.label,
            v.givenDate ? formatDateFull(v.givenDate, lang) : "—",
            v.givenPlace ?? "—",
            v.batchNumber ?? "—",
          ],
        })),
      });
    }

    if (vaccines.upcomingNext60d.length > 0) {
      this.drawTable({
        caption: t(lang, "Jadwal Imunisasi Berikutnya (60 Hari ke Depan)", "Upcoming Scheduled Vaccines (Next 60 Days)"),
        columns: [
          { header: t(lang, "Vaksin / Dosis", "Vaccine / Dose"), width: 240 },
          { header: t(lang, "Jadwal Target", "Target Date"), width: 110 },
          { header: t(lang, "Kategori", "Category"), width: 161.28 },
        ],
        rows: vaccines.upcomingNext60d.map((v) => ({
          cells: [v.label, formatDateFull(v.dueDate, lang), v.category],
        })),
      });
    }
  }

  // -------------------------------------------------------------------------
  // VECTOR MICRO-CHARTS
  // -------------------------------------------------------------------------
  private drawStackedBarChart(options: {
    title: string;
    subtitle?: string | undefined;
    unit: string;
    bars: Array<{
      label: string;
      segments: Array<{ value: number; color: string }>;
      total: number;
    }>;
    legend: Array<{ label: string; color: string }>;
    referenceLine?: { value: number; label: string } | undefined;
  }) {
    const chartH = 128;
    this.ensureSpace(chartH + 12);

    const startY = this.y;
    const d = this.doc;
    d.save();
    d.roundedRect(MARGIN_X, startY, CONTENT_W, chartH, 6)
      .fillAndStroke(COLORS.white, COLORS.border);
    d.restore();

    // Title & Legend
    d.font("Helvetica-Bold")
      .fontSize(8)
      .fillColor(COLORS.espresso)
      .text(safePdfText(options.title), MARGIN_X + 10, startY + 8, {
        lineBreak: false,
      });

    if (options.subtitle) {
      d.font("Helvetica")
        .fontSize(7.4)
        .fillColor(COLORS.muted)
        .text(safePdfText(options.subtitle), MARGIN_X + 10, startY + 19, {
          lineBreak: false,
        });
    }

    // Legend right-aligned (including dashed reference line label so it never overlaps bar values)
    let lx = MARGIN_X + CONTENT_W - 10;
    if (options.referenceLine) {
      const refTxt = safePdfText(options.referenceLine.label);
      d.font("Helvetica-Bold").fontSize(6.8);
      const rtw = d.widthOfString(refTxt);
      lx -= rtw;
      d.fillColor(COLORS.positive.text).text(refTxt, lx, startY + 9, {
        lineBreak: false,
      });
      lx -= 14;
      d.save()
        .moveTo(lx, startY + 13)
        .lineTo(lx + 10, startY + 13)
        .dash(2.5, { space: 2 })
        .strokeColor(COLORS.positive.bar)
        .lineWidth(1.1)
        .stroke()
        .undash()
        .restore();
      lx -= 10;
    }
    for (let i = options.legend.length - 1; i >= 0; i -= 1) {
      const item = options.legend[i]!;
      const txt = safePdfText(item.label);
      d.font("Helvetica").fontSize(7);
      const tw = d.widthOfString(txt);
      lx -= tw;
      d.fillColor(COLORS.muted).text(txt, lx, startY + 9, { lineBreak: false });
      lx -= 11;
      d.save().rect(lx, startY + 10, 7, 7).fill(item.color).restore();
      lx -= 10;
    }

    // Plot box
    const plotX = MARGIN_X + 38;
    const plotY = startY + 33;
    const plotW = CONTENT_W - 52;
    const plotH = 68;
    const maxData = Math.max(
      1,
      ...options.bars.map((b) => b.total),
      options.referenceLine ? options.referenceLine.value * 1.05 : 0,
    );
    const maxY = Math.ceil(maxData * 1.12);

    // Horizontal grid lines (0%, 50%, 100%)
    for (const frac of [0, 0.5, 1]) {
      const gy = plotY + plotH - frac * plotH;
      d.save()
        .moveTo(plotX, gy)
        .lineTo(plotX + plotW, gy)
        .strokeColor(COLORS.border)
        .lineWidth(0.5)
        .stroke()
        .restore();
      const val = Math.round(maxY * frac);
      d.font("Helvetica")
        .fontSize(6.5)
        .fillColor(COLORS.muted)
        .text(`${val}${options.unit}`, MARGIN_X + 4, gy - 3.5, {
          width: 30,
          align: "right",
          lineBreak: false,
        });
    }

    // Bars
    const n = options.bars.length;
    const slotW = plotW / Math.max(1, n);
    const barW = Math.min(22, Math.max(8, slotW * 0.56));
    const showValueAbove = n <= 10;

    for (let i = 0; i < n; i += 1) {
      const bar = options.bars[i]!;
      const bx = plotX + i * slotW + (slotW - barW) / 2;
      let accY = plotY + plotH;

      for (const seg of bar.segments) {
        if (seg.value <= 0) continue;
        const sh = (seg.value / maxY) * plotH;
        d.save().rect(bx, accY - sh, barW, sh).fill(seg.color).restore();
        accY -= sh;
      }

      if (showValueAbove && bar.total > 0) {
        d.font("Helvetica-Bold")
          .fontSize(6.3)
          .fillColor(COLORS.espresso)
          .text(String(bar.total), bx - 5, Math.max(plotY - 2, accY - 9), {
            width: barW + 10,
            align: "center",
            lineBreak: false,
          });
      }

      // X-axis label (skip every other if > 10 bars)
      if (n <= 10 || i % 2 === 0 || i === n - 1) {
        d.font("Helvetica")
          .fontSize(6.3)
          .fillColor(COLORS.muted)
          .text(safePdfText(bar.label), bx - 8, plotY + plotH + 5, {
            width: barW + 16,
            align: "center",
            lineBreak: false,
          });
      }
    }

    // Reference dashed line (label shown cleanly in legend to avoid colliding with bar values)
    if (options.referenceLine && options.referenceLine.value <= maxY) {
      const refY = plotY + plotH - (options.referenceLine.value / maxY) * plotH;
      d.save()
        .moveTo(plotX, refY)
        .lineTo(plotX + plotW, refY)
        .dash(3, { space: 3 })
        .strokeColor(COLORS.positive.bar)
        .lineWidth(0.95)
        .stroke()
        .undash()
        .restore();
    }

    this.y = startY + chartH + 10;
  }

  // -------------------------------------------------------------------------
  // WHO PLOTTED GROWTH CURVES (Weight & Length side-by-side over -2..+2 SD)
  // -------------------------------------------------------------------------
  private drawWhoGrowthCurves(
    weightCurve: WhoCurveSeries | null,
    lengthCurve: WhoCurveSeries | null,
  ) {
    const curves = [weightCurve, lengthCurve].filter(
      (c): c is WhoCurveSeries => c !== null,
    );
    if (curves.length === 0) return;

    const chartH = 136;
    this.ensureSpace(chartH + 10);

    const startY = this.y;
    const gap = 10;
    const cardW = curves.length === 2 ? (CONTENT_W - gap) / 2 : CONTENT_W;
    const d = this.doc;

    for (let idx = 0; idx < curves.length; idx += 1) {
      const curve = curves[idx]!;
      const cx = MARGIN_X + idx * (cardW + gap);

      d.save();
      d.roundedRect(cx, startY, cardW, chartH, 6)
        .fillAndStroke(COLORS.white, COLORS.border);
      d.restore();

      const title =
        curve.metric === "weight"
          ? t(this.lang, "Kurva WHO: Berat Badan (kg)", "WHO Curve: Weight-for-Age (kg)")
          : t(this.lang, "Kurva WHO: Panjang/Tinggi (cm)", "WHO Curve: Length/Height (cm)");

      d.font("Helvetica-Bold")
        .fontSize(7.6)
        .fillColor(COLORS.espresso)
        .text(safePdfText(title), cx + 10, startY + 8, {
          width: cardW - 20,
          lineBreak: false,
        });

      // Mini legend top-right inside card
      d.font("Helvetica")
        .fontSize(6.2)
        .fillColor(COLORS.positive.text)
        .text("-2..+2 SD", cx + cardW - 56, startY + 9, {
          width: 46,
          align: "right",
          lineBreak: false,
        });

      const plotX = cx + 32;
      const plotY = startY + 24;
      const plotW = cardW - 44;
      const plotH = 88;

      const allYVals = [
        ...curve.reference.flatMap((r) => [r.minus2, r.plus2]),
        ...curve.points.map((p) => p.value),
      ];
      const minY = Math.floor(Math.min(...allYVals) * 0.95);
      const maxY = Math.ceil(Math.max(...allYVals) * 1.04);
      const spanY = Math.max(1, maxY - minY);
      const maxX = Math.max(30, curve.maxAgeDays);

      const xFor = (ageDays: number) =>
        plotX + (Math.max(0, Math.min(maxX, ageDays)) / maxX) * plotW;
      const yFor = (val: number) =>
        plotY + plotH - ((val - minY) / spanY) * plotH;

      // Grid lines
      for (const frac of [0, 0.5, 1]) {
        const gy = plotY + plotH - frac * plotH;
        const val = minY + spanY * frac;
        d.save()
          .moveTo(plotX, gy)
          .lineTo(plotX + plotW, gy)
          .strokeColor(COLORS.border)
          .lineWidth(0.45)
          .stroke()
          .restore();
        d.font("Helvetica")
          .fontSize(6)
          .fillColor(COLORS.muted)
          .text(
            curve.metric === "weight" ? val.toFixed(1) : String(Math.round(val)),
            cx + 4,
            gy - 3,
            { width: 24, align: "right", lineBreak: false },
          );
      }

      // Shaded WHO -2 SD to +2 SD polygon
      const clippedRef = curve.reference.filter((r) => r.ageDays <= maxX);
      if (clippedRef.length >= 2) {
        d.save();
        d.fillColor("#DDEEE3");
        d.moveTo(xFor(clippedRef[0]!.ageDays), yFor(clippedRef[0]!.plus2));
        for (let i = 1; i < clippedRef.length; i += 1) {
          d.lineTo(xFor(clippedRef[i]!.ageDays), yFor(clippedRef[i]!.plus2));
        }
        for (let i = clippedRef.length - 1; i >= 0; i -= 1) {
          d.lineTo(xFor(clippedRef[i]!.ageDays), yFor(clippedRef[i]!.minus2));
        }
        d.closePath().fill();
        d.restore();

        // Median dashed curve
        d.save().strokeColor("#6D9E80").lineWidth(0.8).dash(2.5, { space: 2.5 });
        d.moveTo(xFor(clippedRef[0]!.ageDays), yFor(clippedRef[0]!.median));
        for (let i = 1; i < clippedRef.length; i += 1) {
          d.lineTo(xFor(clippedRef[i]!.ageDays), yFor(clippedRef[i]!.median));
        }
        d.stroke().undash().restore();
      }

      // Child trajectory line
      const pts = curve.points
        .slice()
        .sort((a, b) => a.ageDays - b.ageDays);
      if (pts.length >= 2) {
        d.save().strokeColor(COLORS.espresso).lineWidth(1.5);
        for (let i = 0; i < pts.length; i += 1) {
          const px = xFor(pts[i]!.ageDays);
          const py = yFor(pts[i]!.value);
          if (i === 0) d.moveTo(px, py);
          else d.lineTo(px, py);
        }
        d.stroke().restore();
      }
      for (let i = 0; i < pts.length; i += 1) {
        const pt = pts[i]!;
        const px = xFor(pt.ageDays);
        const py = yFor(pt.value);
        const isLast = i === pts.length - 1;
        d.save()
          .circle(px, py, isLast ? 3.4 : 2.3)
          .fillAndStroke(
            pt.inPeriod || isLast ? COLORS.chestnut : COLORS.espresso,
            COLORS.white,
          )
          .restore();
      }

      // X-axis age labels (0m, mid, max)
      const ageLabelAt = (days: number) => {
        const m = Math.round(days / 30.4375);
        return m === 0 ? "0m" : `${m}m`;
      };
      for (const [frac, align] of [
        [0, "left"],
        [0.5, "center"],
        [1, "right"],
      ] as const) {
        const days = maxX * frac;
        const lx =
          align === "left"
            ? plotX
            : align === "right"
              ? plotX + plotW - 28
              : plotX + plotW / 2 - 14;
        d.font("Helvetica")
          .fontSize(6)
          .fillColor(COLORS.muted)
          .text(ageLabelAt(days), lx, plotY + plotH + 5, {
            width: 28,
            align,
            lineBreak: false,
          });
      }
    }

    this.y = startY + chartH + 10;
  }

  // -------------------------------------------------------------------------
  // 24-HOUR RHYTHM STRIP (Sleep + Feed + Fever Timeline, latest 7 days)
  // -------------------------------------------------------------------------
  private drawRhythmStrip() {
    const days = this.data.rhythmDays;
    if (days.length < 2) return;

    const rowH = 14.5;
    const chartH = 38 + days.length * rowH + 14;
    this.ensureSpace(chartH + 10);

    const startY = this.y;
    const d = this.doc;
    d.save();
    d.roundedRect(MARGIN_X, startY, CONTENT_W, chartH, 6)
      .fillAndStroke(COLORS.white, COLORS.border);
    d.restore();

    d.font("Helvetica-Bold")
      .fontSize(8)
      .fillColor(COLORS.espresso)
      .text(
        safePdfText(
          t(
            this.lang,
            "Ritme 24 Jam — Tidur, Menyusu & Demam (7 Hari Terakhir)",
            "24-Hour Rhythm Strip — Sleep, Feeds & Fever (Latest 7 Days)",
          ),
        ),
        MARGIN_X + 10,
        startY + 8,
        { lineBreak: false },
      );

    // Compact legend right-aligned
    const legendItems = [
      { label: t(this.lang, "Malam", "Night"), color: COLORS.nightBar, shape: "rect" as const },
      { label: t(this.lang, "Siang", "Nap"), color: COLORS.ochre, shape: "rect" as const },
      { label: t(this.lang, "Susu/Makan", "Feed"), color: COLORS.positive.bar, shape: "dot" as const },
      { label: t(this.lang, "Demam", "Fever"), color: COLORS.attention.bar, shape: "dot" as const },
    ];
    let lx = MARGIN_X + CONTENT_W - 10;
    for (let i = legendItems.length - 1; i >= 0; i -= 1) {
      const item = legendItems[i]!;
      const txt = safePdfText(item.label);
      d.font("Helvetica").fontSize(6.6);
      const tw = d.widthOfString(txt);
      lx -= tw;
      d.fillColor(COLORS.muted).text(txt, lx, startY + 9, { lineBreak: false });
      lx -= 10;
      if (item.shape === "rect") {
        d.save().rect(lx, startY + 10, 7, 6).fill(item.color).restore();
      } else {
        d.save().circle(lx + 3.5, startY + 13, 2.7).fill(item.color).restore();
      }
      lx -= 8;
    }

    const trackX = MARGIN_X + 54;
    const trackW = CONTENT_W - 66;
    const topY = startY + 26;
    const xAtMin = (min: number) =>
      trackX + (Math.max(0, Math.min(1440, min)) / 1440) * trackW;

    // Vertical time guides (00, 06, 12, 18, 24)
    const gridBottom = topY + days.length * rowH;
    for (const hr of [0, 6, 12, 18, 24]) {
      const gx = xAtMin(hr * 60);
      d.save()
        .moveTo(gx, topY - 2)
        .lineTo(gx, gridBottom)
        .strokeColor(COLORS.border)
        .lineWidth(0.5)
        .stroke()
        .restore();
      const lbl = `${String(hr).padStart(2, "0")}:00`;
      const lblX = hr === 0 ? gx : hr === 24 ? gx - 24 : gx - 12;
      d.font("Helvetica")
        .fontSize(6.1)
        .fillColor(COLORS.muted)
        .text(lbl, lblX, gridBottom + 3, {
          width: 24,
          align: hr === 0 ? "left" : hr === 24 ? "right" : "center",
          lineBreak: false,
        });
    }

    // Day rows
    for (let i = 0; i < days.length; i += 1) {
      const day = days[i]!;
      const ry = topY + i * rowH;

      // Subtle track background
      d.save()
        .roundedRect(trackX, ry + 2.5, trackW, 8.5, 2)
        .fill("#F6F1EB")
        .restore();

      // Date label
      d.font("Helvetica-Bold")
        .fontSize(6.6)
        .fillColor(COLORS.espresso)
        .text(safePdfText(formatDateShort(day.date, this.lang)), MARGIN_X + 10, ry + 3.5, {
          width: 40,
          lineBreak: false,
        });

      // Sleep spans
      for (const span of day.sleepSpans) {
        const sx = xAtMin(span.startMin);
        const ex = xAtMin(span.endMin);
        const sw = Math.max(2, ex - sx);
        d.save()
          .roundedRect(sx, ry + 2.5, sw, 8.5, 1.5)
          .fill(span.category === "night" ? COLORS.nightBar : COLORS.ochre)
          .restore();
      }

      // Feed dots along top rim
      for (const feed of day.feedMarks) {
        const fx = xAtMin(feed.min);
        d.save()
          .circle(fx, ry + 6.75, feed.kind === "mpasi" ? 2.3 : 2.0)
          .fillAndStroke(
            feed.kind === "mpasi" ? COLORS.terracotta : COLORS.positive.bar,
            COLORS.white,
          )
          .restore();
      }

      // Fever diamonds
      for (const fev of day.feverMarks) {
        const fx = xAtMin(fev.min);
        const cy = ry + 6.75;
        d.save()
          .polygon([fx, cy - 3.6], [fx + 3.6, cy], [fx, cy + 3.6], [fx - 3.6, cy])
          .fillAndStroke(COLORS.attention.bar, COLORS.white)
          .restore();
      }
    }

    this.y = startY + chartH + 10;
  }

  private drawTemperatureChart(
    readings: Array<{ startedAt: string; temperatureC: number }>,
    medMarkers: MedicineDoseMarker[] = [],
  ) {
    const timestamps = readings
      .map((r) => Date.parse(r.startedAt))
      .filter((ts) => Number.isFinite(ts));
    const minTs = Math.min(...timestamps);
    const maxTs = Math.max(...timestamps);
    const spanTs = Math.max(60 * 60_000, maxTs - minTs);

    const visibleMeds = medMarkers
      .filter((m) => {
        const ts = Date.parse(m.startedAt);
        return Number.isFinite(ts) && ts >= minTs - 30 * 60_000 && ts <= maxTs + 30 * 60_000;
      })
      .slice(0, 6);

    const chartH = visibleMeds.length > 0 ? 132 : 116;
    this.ensureSpace(chartH + 10);

    const startY = this.y;
    const d = this.doc;
    d.save();
    d.roundedRect(MARGIN_X, startY, CONTENT_W, chartH, 6)
      .fillAndStroke(COLORS.white, COLORS.border);
    d.restore();

    d.font("Helvetica-Bold")
      .fontSize(8)
      .fillColor(COLORS.espresso)
      .text(
        safePdfText(
          t(
            this.lang,
            "Kurva Suhu Tubuh & Waktu Obat (°C — garis merah = 38.0°C)",
            "Temperature Curve & Medication Timing (°C — red line = 38.0°C)",
          ),
        ),
        MARGIN_X + 10,
        startY + 8,
        { lineBreak: false },
      );

    const plotX = MARGIN_X + 38;
    const plotY = startY + 26;
    const plotW = CONTENT_W - 56;
    const plotH = 64;

    const minT = Math.min(36.0, Math.floor(Math.min(...readings.map((r) => r.temperatureC)) - 0.3));
    const maxT = Math.max(39.0, Math.ceil(Math.max(...readings.map((r) => r.temperatureC)) + 0.3));
    const xForTs = (ts: number) =>
      plotX + (Math.max(0, Math.min(spanTs, ts - minTs)) / spanTs) * plotW;
    const yFor = (temp: number) =>
      plotY + plotH - ((temp - minT) / Math.max(0.5, maxT - minT)) * plotH;

    // Horizontal grid lines
    for (const tick of [minT, 37.0, 38.0, maxT]) {
      if (tick < minT || tick > maxT) continue;
      const gy = yFor(tick);
      const isFeverLine = tick === 38.0;
      d.save();
      if (isFeverLine) d.dash(3, { space: 3 });
      d.moveTo(plotX, gy)
        .lineTo(plotX + plotW, gy)
        .strokeColor(isFeverLine ? COLORS.attention.bar : COLORS.border)
        .lineWidth(isFeverLine ? 0.9 : 0.5)
        .stroke();
      if (isFeverLine) d.undash();
      d.restore();

      d.font(isFeverLine ? "Helvetica-Bold" : "Helvetica")
        .fontSize(6.5)
        .fillColor(isFeverLine ? COLORS.attention.text : COLORS.muted)
        .text(`${tick.toFixed(1)}°`, MARGIN_X + 4, gy - 3.5, {
          width: 30,
          align: "right",
          lineBreak: false,
        });
    }

    // Medication dose vertical dashed overlays
    for (let i = 0; i < visibleMeds.length; i += 1) {
      const m = visibleMeds[i]!;
      const mx = xForTs(Date.parse(m.startedAt));
      d.save()
        .moveTo(mx, plotY)
        .lineTo(mx, plotY + plotH)
        .dash(2, { space: 2 })
        .strokeColor(COLORS.watch.bar)
        .lineWidth(0.95)
        .stroke()
        .undash()
        .restore();
      const tag = `M${i + 1}`;
      d.save()
        .roundedRect(mx - 8, plotY + plotH - 11, 16, 10, 2.5)
        .fillAndStroke(COLORS.watch.bg, COLORS.watch.border)
        .restore();
      d.font("Helvetica-Bold")
        .fontSize(6)
        .fillColor(COLORS.watch.text)
        .text(tag, mx - 8, plotY + plotH - 9, {
          width: 16,
          align: "center",
          lineBreak: false,
        });
    }

    const n = readings.length;
    const coords = readings.map((r) => ({
      x: n === 1 ? plotX + plotW / 2 : xForTs(Date.parse(r.startedAt)),
      y: yFor(r.temperatureC),
      temp: r.temperatureC,
      label: formatDateTimeTz(r.startedAt, this.data.timezone, this.lang),
    }));

    // Connecting line
    d.save().strokeColor(COLORS.chestnut).lineWidth(1.5);
    for (let i = 0; i < coords.length; i += 1) {
      const pt = coords[i]!;
      if (i === 0) d.moveTo(pt.x, pt.y);
      else d.lineTo(pt.x, pt.y);
    }
    d.stroke().restore();

    // Points & labels (de-conflict adjacent labels when points are very close in time)
    let lastLabelX = -100;
    for (let i = 0; i < coords.length; i += 1) {
      const pt = coords[i]!;
      const isFever = pt.temp >= 38.0;
      d.save()
        .circle(pt.x, pt.y, isFever ? 3.5 : 2.8)
        .fillAndStroke(
          isFever ? COLORS.attention.bar : COLORS.chestnut,
          COLORS.white,
        )
        .restore();
      if (pt.x - lastLabelX >= 20 || i === n - 1) {
        d.font("Helvetica-Bold")
          .fontSize(6.4)
          .fillColor(isFever ? COLORS.attention.text : COLORS.espresso)
          .text(`${pt.temp.toFixed(1)}`, pt.x - 12, pt.y - 11, {
            width: 24,
            align: "center",
            lineBreak: false,
          });
        lastLabelX = pt.x;
      }
      if (i === 0 || i === n - 1 || (n > 4 && i === Math.floor(n / 2))) {
        const labelX =
          i === 0 ? plotX : i === n - 1 ? plotX + plotW - 72 : pt.x - 36;
        d.font("Helvetica")
          .fontSize(6.3)
          .fillColor(COLORS.muted)
          .text(safePdfText(pt.label), labelX, plotY + plotH + 5, {
            width: 72,
            align: i === 0 ? "left" : i === n - 1 ? "right" : "center",
            lineBreak: false,
          });
      }
    }

    // Medication legend strip at bottom of card
    if (visibleMeds.length > 0) {
      const medLegend = visibleMeds
        .map(
          (m, idx) =>
            `M${idx + 1}: ${m.name}${m.doseLabel ? ` ${m.doseLabel}` : ""} (${formatDateTimeTz(m.startedAt, this.data.timezone, this.lang)})`,
        )
        .join("  ·  ");
      d.font("Helvetica")
        .fontSize(6.5)
        .fillColor(COLORS.watch.text)
        .text(safePdfText(medLegend), MARGIN_X + 10, startY + chartH - 14, {
          width: CONTENT_W - 20,
          ellipsis: true,
          lineBreak: false,
        });
    }

    this.y = startY + chartH + 10;
  }

  drawClinicianNotesBox() {
    const boxH = 84;
    this.ensureSpace(boxH + 8);
    const startY = this.y;
    const d = this.doc;

    d.save();
    d.roundedRect(MARGIN_X, startY, CONTENT_W, boxH, 6)
      .fillAndStroke(COLORS.white, COLORS.borderStrong);
    d.restore();

    d.font("Helvetica-Bold")
      .fontSize(7.6)
      .fillColor(COLORS.chestnut)
      .text(
        safePdfText(
          t(
            this.lang,
            "CATATAN DOKTER & RENCANA TINDAK LANJUT (UNTUK DIISI SAAT KONSULTASI)",
            "CLINICIAN NOTES & FOLLOW-UP PLAN (FOR USE DURING CONSULTATION)",
          ),
        ),
        MARGIN_X + 12,
        startY + 9,
        { characterSpacing: 0.4, lineBreak: false },
      );

    for (let i = 0; i < 3; i += 1) {
      const ly = startY + 34 + i * 19;
      d.save()
        .moveTo(MARGIN_X + 12, ly)
        .lineTo(MARGIN_X + CONTENT_W - 12, ly)
        .strokeColor(COLORS.border)
        .lineWidth(0.7)
        .stroke()
        .restore();
    }

    this.y = startY + boxH + 8;
  }

  private drawNotesList(
    heading: string,
    notes: Array<{ startedAt: string; label: string; note: string }>,
  ) {
    const cleanRows = notes.slice(-5).map(
      (n) =>
        `${formatDateTimeTz(n.startedAt, this.data.timezone, this.lang)} (${n.label}): ${n.note}`,
    );
    this.drawCalloutBox(heading.toUpperCase(), cleanRows.join("\n"), COLORS.neutral);
  }

  // -------------------------------------------------------------------------
  // RUNNING HEADERS & FOOTERS (Buffered pages pass)
  // -------------------------------------------------------------------------
  drawRunningChrome() {
    const d = this.doc;
    const { data, lang } = this;
    const range = d.bufferedPageRange();
    const totalPages = range.count;
    const disclaimer = safePdfText(
      t(
        lang,
        "Ringkasan catatan keluarga FamilyCradle. Bukan diagnosis medis atau pengganti nasihat dokter.",
        "FamilyCradle parent record summary. Not a medical diagnosis or substitute for clinical advice.",
      ),
    );
    const runningHeader = safePdfText(
      `FamilyCradle · ${t(lang, "Ringkasan Kunjungan Dokter", "Doctor Visit Summary")} · ${data.child.name} (${formatDateShort(data.from, lang)} - ${formatDateShort(data.to, lang)})`,
    );

    for (let i = 0; i < totalPages; i += 1) {
      d.switchToPage(range.start + i);
      // Temporarily clear bottom/top page margins so chrome never triggers PDFKit auto-pagination
      const prevBottom = d.page.margins.bottom;
      const prevTop = d.page.margins.top;
      d.page.margins.bottom = 0;
      d.page.margins.top = 0;

      // Running header on pages 2+
      if (i > 0) {
        d.save();
        d.font("Helvetica-Bold")
          .fontSize(7.4)
          .fillColor(COLORS.muted)
          .text(runningHeader, MARGIN_X, 24, {
            width: CONTENT_W,
            lineBreak: false,
          });
        d.moveTo(MARGIN_X, 37)
          .lineTo(MARGIN_X + CONTENT_W, 37)
          .strokeColor(COLORS.border)
          .lineWidth(0.6)
          .stroke();
        d.restore();
      }

      // Running footer on every page
      d.save();
      d.moveTo(MARGIN_X, 800)
        .lineTo(MARGIN_X + CONTENT_W, 800)
        .strokeColor(COLORS.border)
        .lineWidth(0.6)
        .stroke();
      d.font("Helvetica")
        .fontSize(7.2)
        .fillColor(COLORS.muted)
        .text(disclaimer, MARGIN_X, 807, {
          width: CONTENT_W - 85,
          lineBreak: false,
        });
      d.font("Helvetica-Bold")
        .fontSize(7.4)
        .fillColor(COLORS.chestnut)
        .text(
          safePdfText(
            `${t(lang, "Halaman", "Page")} ${i + 1} / ${totalPages}`,
          ),
          MARGIN_X + CONTENT_W - 80,
          807,
          { width: 80, align: "right", lineBreak: false },
        );
      d.restore();

      d.page.margins.bottom = prevBottom;
      d.page.margins.top = prevTop;
    }
  }
}

export function renderDoctorSummaryPdf(
  doc: PDFKit.PDFDocument,
  data: DoctorSummaryData,
): void {
  const layout = new ReportPdfLayout(doc, data);

  // Page 1: Self-Contained Executive Clinical Brief
  layout.drawMasthead();
  layout.drawKpiStrip();
  layout.drawExecutiveInsights();

  // Start detailed sections cleanly on Page 2 when sections are present
  if (data.sections.length > 0) {
    layout.startDetailedSectionsPage();
  }

  // Visit-mode clinical section ordering
  const order: Array<DoctorSummaryData["sections"][number]> =
    data.resolvedVisitType === "sick"
      ? ["medicine", "diaper", "feeding", "sleep", "growth", "vaccines"]
      : ["growth", "vaccines", "feeding", "sleep", "diaper", "medicine"];

  for (const section of order) {
    if (!data.sections.includes(section)) continue;
    if (section === "medicine") layout.drawMedicineSection();
    else if (section === "growth") layout.drawGrowthSection();
    else if (section === "feeding") layout.drawFeedingSection();
    else if (section === "sleep") layout.drawSleepSection();
    else if (section === "diaper") layout.drawDiaperSection();
    else if (section === "vaccines") layout.drawVaccinesSection();
  }

  // Printable notes box for the consultation
  layout.drawClinicianNotesBox();

  // Final pass: running headers & page X / Y footers
  layout.drawRunningChrome();
}
