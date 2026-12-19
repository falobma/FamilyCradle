import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  MAX_CURHAT_AUDIO_BYTES,
  MAX_CURHAT_DURATION_SEC,
} from "@familycradle/shared";
import { ChildAvatar } from "../../components/ChildAvatar";
import type { Child } from "../family/familyApi";
import { api, familyDateInTz } from "../timeline/journalHelpers";
import { SleekDateBar } from "../timeline/SleekDateBar";

type CurhatAiUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number | null;
  estimatedCostIdr: number | null;
};

type CurhatEntryItem = {
  id: string;
  entryDate: string;
  role: "user" | "assistant";
  inputMode: "voice" | "text";
  content: string;
  hasAudio: boolean;
  durationSec: number | null;
  createdAt: string;
  createdByName?: string;
  aiUsage?: CurhatAiUsage | null;
};

function formatEstimatedIdr(idr: number | null): string {
  if (idr === null || !Number.isFinite(idr)) return "";
  if (idr < 1) return `~Rp ${idr.toFixed(2)}`;
  if (idr < 100) return `~Rp ${idr.toFixed(1)}`;
  return `~Rp ${Math.round(idr).toLocaleString("id-ID")}`;
}

function formatSummaryChipDate(
  dateIso: string,
  todayIso: string,
  isEn: boolean,
): string {
  if (dateIso === todayIso) {
    return isEn ? "Today" : "Hari ini";
  }
  const todayMs = Date.parse(`${todayIso}T12:00:00Z`);
  const targetMs = Date.parse(`${dateIso}T12:00:00Z`);
  if (!Number.isNaN(todayMs) && !Number.isNaN(targetMs)) {
    const diffDays = Math.round((todayMs - targetMs) / 86_400_000);
    if (diffDays === 1) {
      return isEn ? "Yesterday" : "Kemarin";
    }
    return new Intl.DateTimeFormat(isEn ? "en-US" : "id-ID", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(targetMs));
  }
  return dateIso;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  // Matches **bold**, *italic* (single asterisk not preceded/followed by space), and `code`
  const tokenRegex = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\s][^*\n]*?\*)/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={`b-${keyIdx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(<code key={`c-${keyIdx++}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={`i-${keyIdx++}`}>{token.slice(1, -1)}</em>);
    } else {
      parts.push(token);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function FormattedCurhatText({ content }: { content: string }) {
  const blocks = content.split(/\n{2,}/);
  return (
    <div className="curhat-bubble-text">
      {blocks.map((block, bIdx) => {
        const lines = block.split("\n");
        const isBulletList =
          lines.length > 0 &&
          lines.every((l) => /^\s*([-*•])\s+/.test(l) || l.trim() === "");
        const isNumberedList =
          lines.length > 0 &&
          lines.every((l) => /^\s*\d+\.\s+/.test(l) || l.trim() === "");

        if (isBulletList) {
          return (
            <ul key={`ul-${bIdx}`} className="curhat-md-list">
              {lines
                .filter((l) => l.trim().length > 0)
                .map((line, lIdx) => (
                  <li key={`li-${lIdx}`}>
                    {renderInlineMarkdown(line.replace(/^\s*[-*•]\s+/, ""))}
                  </li>
                ))}
            </ul>
          );
        }
        if (isNumberedList) {
          return (
            <ol key={`ol-${bIdx}`} className="curhat-md-list is-ordered">
              {lines
                .filter((l) => l.trim().length > 0)
                .map((line, lIdx) => (
                  <li key={`li-${lIdx}`}>
                    {renderInlineMarkdown(line.replace(/^\s*\d+\.\s+/, ""))}
                  </li>
                ))}
            </ol>
          );
        }
        return (
          <p key={`p-${bIdx}`} className="curhat-md-para">
            {lines.map((line, lIdx) => (
              <Fragment key={`ln-${lIdx}`}>
                {lIdx > 0 && <br />}
                {renderInlineMarkdown(line)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

export type CurhatDailySummaryItem = {
  id: string;
  summaryDate: string;
  headline: string;
  story: string;
  mood: string;
  highlights: string[];
  updatedAt: string;
};

type CurhatResponse = {
  date: string;
  aiEnabled: boolean;
  entries: CurhatEntryItem[];
  dailySummary: CurhatDailySummaryItem | null;
  recentSummaryDates: string[];
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: {
        results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
      }) => void)
    | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function moodBadgeLabel(mood: string, isEn: boolean): string {
  switch (mood) {
    case "ceria":
      return isEn ? "☀️ Joyful" : "☀️ Ceria";
    case "tenang":
      return isEn ? "🌿 Calm" : "🌿 Tenang";
    case "rewel":
      return isEn ? "🌧️ Fussy" : "🌧️ Rewel";
    case "lelah_tapi_bersyukur":
      return isEn ? "🌙 Tired but grateful" : "🌙 Lelah tapi bersyukur";
    default:
      return isEn ? "💛 Warm" : "💛 Hangat";
  }
}

function formatDurationMMSS(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "audio/webm";
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Could not read audio"));
        return;
      }
      const comma = reader.result.indexOf(",");
      resolve(comma >= 0 ? reader.result.slice(comma + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error("Could not read audio"));
    reader.readAsDataURL(blob);
  });
}

function AudioEntryPlayer({
  entryId,
  durationSec,
}: {
  entryId: string;
  durationSec: number | null;
}) {
  const { t } = useTranslation();
  const [audioSrc, setAudioSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadAudio() {
    if (audioSrc || loading) return;
    setLoading(true);
    setError("");
    try {
      const result = await api<{ mimeType: string; audioBase64: string }>(
        `/api/curhat/entries/${entryId}/audio`,
      );
      setAudioSrc(`data:${result.mimeType};base64,${result.audioBase64}`);
    } catch {
      setError(t("curhatAudioLoadError", "Gagal memuat rekaman suara."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="curhat-audio-player">
      {audioSrc ? (
        <audio controls autoPlay src={audioSrc} className="curhat-audio-el" />
      ) : (
        <button
          type="button"
          className="curhat-audio-play-btn"
          disabled={loading}
          onClick={() => void loadAudio()}
        >
          <span>{loading ? "⏳" : "▶"}</span>
          <span>
            {loading
              ? t("loading")
              : t("curhatPlayVoice", "Putar rekaman suara")}
            {durationSec ? ` (${formatDurationMMSS(durationSec)})` : ""}
          </span>
        </button>
      )}
      {error && <small className="curhat-audio-error">{error}</small>}
    </div>
  );
}

export function CurhatPage({
  selectedChild,
  familyTimezone,
  aiConsent,
  aiAccess,
  onOpenSettings,
}: {
  familyId: string;
  childrenList: Child[];
  selectedChild: Child | undefined;
  familyTimezone: string;
  aiConsent: boolean;
  aiAccess?:
    | {
        enabled: boolean;
        reason: "paused" | "expired" | "free_tier_disabled" | null;
        expiresAt: string | null;
      }
    | undefined;
  onOpenSettings?: (() => void) | undefined;
}) {
  const { i18n, t } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "id";
  const isEn = lang.startsWith("en");
  const todayStr = familyDateInTz(familyTimezone);

  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [entries, setEntries] = useState<CurhatEntryItem[]>([]);
  const [dailySummary, setDailySummary] =
    useState<CurhatDailySummaryItem | null>(null);
  const [recentDates, setRecentDates] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState("");
  const [draftText, setDraftText] = useState("");

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [pendingAudio, setPendingAudio] = useState<{
    base64: string;
    mimeType: string;
    durationSec: number;
    previewUrl: string;
  } | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);

  const childId = selectedChild?.id ?? null;
  const loadKey = childId ? `${childId}:${selectedDate}` : "";
  const [loadedKey, setLoadedKey] = useState("");
  const isFetchingDay = Boolean(loadKey) && loadedKey !== loadKey;

  useEffect(() => {
    if (!childId) return;
    let active = true;
    void api<CurhatResponse>(
      `/api/children/${childId}/curhat?date=${encodeURIComponent(selectedDate)}`,
    )
      .then((data) => {
        if (!active) return;
        setEntries(data.entries);
        setDailySummary(data.dailySummary);
        setRecentDates(data.recentSummaryDates);
        setError("");
        setLoadedKey(`${childId}:${selectedDate}`);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : t("requestError"));
        setLoadedKey(`${childId}:${selectedDate}`);
      });
    return () => {
      active = false;
    };
  }, [childId, selectedDate, t]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      speechRef.current?.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const stopRecording = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      speechRef.current?.stop();
    } catch {
      // ignore
    }
    speechRef.current = null;
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setRecording(false);
  }, []);

  async function startRecording() {
    if (recording || sending) return;
    setError("");
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError(
        t(
          "curhatMicUnsupported",
          "Browser ini belum mendukung rekaman mikrofon. Kamu tetap bisa mengetik curhat di bawah.",
        ),
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: 24_000,
      });
      chunksRef.current = [];
      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      setPendingAudio(null);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size === 0) {
          setError(
            t(
              "curhatAudioEmptyError",
              "Rekaman terlalu singkat. Coba rekam lagi.",
            ),
          );
          return;
        }
        if (blob.size > MAX_CURHAT_AUDIO_BYTES) {
          setError(
            t(
              "curhatAudioTooLargeError",
              "Rekaman terlalu besar (maks 450 KB). Coba rekam lebih singkat.",
            ),
          );
          return;
        }
        const durationSec = Math.max(
          1,
          Math.min(
            MAX_CURHAT_DURATION_SEC,
            Math.round((Date.now() - recordStartRef.current) / 1000),
          ),
        );
        const previewUrl = URL.createObjectURL(blob);
        void blobToBase64(blob)
          .then((base64) => {
            if (!base64.trim()) {
              URL.revokeObjectURL(previewUrl);
              setError(
                t(
                  "curhatAudioEmptyError",
                  "Rekaman terlalu singkat. Coba rekam lagi.",
                ),
              );
              return;
            }
            setPendingAudio({ base64, mimeType, durationSec, previewUrl });
          })
          .catch(() => {
            URL.revokeObjectURL(previewUrl);
            setError(t("curhatAudioReadError", "Gagal memproses rekaman."));
          });
      };

      recorder.start(500);
      recorderRef.current = recorder;
      setRecording(true);

      // Start live SpeechRecognition alongside MediaRecorder when supported
      const SpeechCtor =
        (
          window as unknown as {
            SpeechRecognition?: new () => SpeechRecognitionLike;
            webkitSpeechRecognition?: new () => SpeechRecognitionLike;
          }
        ).SpeechRecognition ??
        (
          window as unknown as {
            webkitSpeechRecognition?: new () => SpeechRecognitionLike;
          }
        ).webkitSpeechRecognition;
      if (SpeechCtor) {
        try {
          const rec = new SpeechCtor();
          rec.lang = isEn ? "en-US" : "id-ID";
          rec.continuous = true;
          rec.interimResults = true;
          const baseText = draftText.trim();
          rec.onresult = (event) => {
            let transcript = "";
            for (let i = 0; i < event.results.length; i += 1) {
              transcript += event.results[i]?.[0]?.transcript ?? "";
            }
            const combined = [baseText, transcript.trim()]
              .filter(Boolean)
              .join(" ");
            setDraftText(combined);
          };
          rec.onerror = () => {
            // Silently ignore; audio recording itself continues
          };
          rec.start();
          speechRef.current = rec;
        } catch {
          // ignore speech recognition errors
        }
      }

      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor(
          (Date.now() - recordStartRef.current) / 1000,
        );
        setRecordSeconds(elapsed);
        if (elapsed >= 90) {
          stopRecording();
        }
      }, 500);
    } catch {
      setError(
        t(
          "curhatMicDenied",
          "Izin mikrofon ditolak. Aktifkan izin mikrofon atau ketik curhatmu.",
        ),
      );
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!childId || sending) return;
    if (recording) {
      stopRecording();
      return;
    }
    const text = draftText.trim();
    const validAudio =
      pendingAudio && pendingAudio.base64.trim().length > 0
        ? pendingAudio
        : null;
    if (!text && !validAudio) return;

    setSending(true);
    setError("");
    try {
      const selectedLanguage = lang === "id" || lang === "mixed" ? lang : "en";
      const result = await api<{
        userEntry: CurhatEntryItem;
        assistantEntry: CurhatEntryItem | null;
      }>(`/api/children/${childId}/curhat`, "POST", {
        entryDate: selectedDate,
        inputMode: validAudio ? "voice" : "text",
        content: text,
        ...(validAudio
          ? {
              audioBase64: validAudio.base64,
              mimeType: validAudio.mimeType,
              durationSec: validAudio.durationSec,
            }
          : {}),
        language: selectedLanguage,
      });
      setEntries((prev) => [
        ...prev,
        result.userEntry,
        ...(result.assistantEntry ? [result.assistantEntry] : []),
      ]);
      window.dispatchEvent(new Event("familycradle:curhat-saved"));
      setDraftText("");
      if (pendingAudio?.previewUrl)
        URL.revokeObjectURL(pendingAudio.previewUrl);
      setPendingAudio(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("requestError"));
    } finally {
      setSending(false);
    }
  }

  async function handleGenerateSummary() {
    if (!childId || summarizing) return;
    setSummarizing(true);
    setError("");
    try {
      const selectedLanguage = lang === "id" || lang === "mixed" ? lang : "en";
      const result = await api<{ dailySummary: CurhatDailySummaryItem | null }>(
        `/api/children/${childId}/curhat/summarize`,
        "POST",
        { date: selectedDate, language: selectedLanguage },
      );
      if (result.dailySummary) {
        setDailySummary(result.dailySummary);
        setRecentDates((prev) =>
          prev.includes(selectedDate) ? prev : [selectedDate, ...prev],
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("requestError"));
    } finally {
      setSummarizing(false);
    }
  }

  async function handleDeleteEntry(entryId: string) {
    try {
      await api(`/api/curhat/entries/${entryId}`, "DELETE");
      setEntries((prev) => prev.filter((e) => e.id !== entryId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("requestError"));
    }
  }

  if (!selectedChild) {
    return (
      <section className="portal-card curhat-page">
        <h2>{t("curhatTitle", "Curhat ke AI")}</h2>
        <p className="portal-muted">{t("insightsNoChild")}</p>
        {onOpenSettings && (
          <button
            type="button"
            className="portal-primary"
            onClick={onOpenSettings}
          >
            {t("addFirstChildCta")}
          </button>
        )}
      </section>
    );
  }

  return (
    <section
      className="curhat-page"
      aria-label={t("curhatTitle", "Curhat ke AI")}
    >
      {/* Header & Date Picker */}
      <div className="curhat-hero-card">
        <div className="curhat-hero-top">
          <ChildAvatar child={selectedChild} size={48} />
          <div>
            <h1>
              {t("curhatChildHeading", {
                defaultValue: "Curhat hari {{name}}",
                name: selectedChild.name,
              })}
            </h1>
            <p className="portal-muted">
              {t(
                "curhatHeroSubtitle",
                "Rekam suara atau tulis ceritamu hari ini — semua rekaman tersimpan dan bisa diringkas otomatis.",
              )}
            </p>
          </div>
        </div>

        <div className="curhat-date-row">
          <SleekDateBar
            selectedDate={selectedDate}
            todayIso={todayStr}
            onSelectDate={setSelectedDate}
          />
        </div>

        {recentDates.length > 0 && (
          <div className="curhat-recent-dates">
            <div className="curhat-recent-head">
              <span className="curhat-recent-label">
                {t("curhatSavedSummariesLabel", "Ringkasan tersimpan:")}
              </span>
              <span className="curhat-retention-pill">
                {isEn ? "Last 7 days" : "7 hari terakhir"}
              </span>
            </div>
            <div className="curhat-recent-rail" role="list">
              {recentDates.slice(0, 7).map((d) => (
                <button
                  key={d}
                  type="button"
                  role="listitem"
                  title={d}
                  className={`curhat-date-chip ${d === selectedDate ? "is-active" : ""}`}
                  onClick={() => setSelectedDate(d)}
                >
                  {formatSummaryChipDate(d, todayStr, isEn)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {aiAccess && !aiAccess.enabled ? (
        <div className="curhat-consent-banner is-ai-disabled" role="alert">
          <div>
            <strong>
              {isEn
                ? aiAccess.reason === "expired"
                  ? "AI Capabilities Expired"
                  : "AI Capabilities Disabled"
                : aiAccess.reason === "expired"
                  ? "Kemampuan AI Berakhir"
                  : "Kemampuan AI Nonaktif"}
            </strong>
            <p>
              {isEn
                ? aiAccess.reason === "expired"
                  ? aiAccess.expiresAt
                    ? `Your AI capabilities expired on ${aiAccess.expiresAt.slice(0, 10)}. Please contact the admin at Falobma36@gmail.com to renew your AI access.`
                    : "Your AI capabilities have expired. Please contact the admin at Falobma36@gmail.com to renew your AI access."
                  : "Your AI capabilities are currently disabled. Please contact the admin at Falobma36@gmail.com to enable AI access."
                : aiAccess.reason === "expired"
                  ? aiAccess.expiresAt
                    ? `Kemampuan AI Anda telah berakhir pada ${aiAccess.expiresAt.slice(0, 10)}. Silakan hubungi admin di Falobma36@gmail.com untuk memperpanjang akses AI.`
                    : "Kemampuan AI Anda telah berakhir. Silakan hubungi admin di Falobma36@gmail.com untuk memperpanjang akses AI."
                  : "Kemampuan AI Anda saat ini tidak aktif. Silakan hubungi admin di Falobma36@gmail.com untuk mengaktifkan akses AI."}
            </p>
          </div>
        </div>
      ) : (
        !aiConsent && (
          <div className="curhat-consent-banner">
            <p>
              {t(
                "curhatAiConsentHint",
                "Curhat & rekaman tetap tersimpan! Aktifkan izin AI di Pengaturan Keluarga agar AI bisa membalas & merangkum cerita harimu.",
              )}
            </p>
            {onOpenSettings && (
              <button
                type="button"
                className="portal-inline-button"
                onClick={onOpenSettings}
              >
                {t("aiOpenSettings")}
              </button>
            )}
          </div>
        )
      )}

      {/* Keepsake "Tutup Hari" Daily Summary Card */}
      <div className="curhat-summary-card">
        <div className="curhat-summary-head">
          <div>
            <span className="curhat-kicker">
              🌙 {t("curhatTutupHariKicker", "Tutup Hari · Ringkasan Harian")}
            </span>
            {dailySummary && <h3>{dailySummary.headline}</h3>}
          </div>
          {dailySummary && (
            <span className="curhat-mood-badge">
              {moodBadgeLabel(dailySummary.mood, isEn)}
            </span>
          )}
        </div>

        {dailySummary ? (
          <>
            <p className="curhat-summary-story">{dailySummary.story}</p>
            {dailySummary.highlights.length > 0 && (
              <ul className="curhat-summary-highlights">
                {dailySummary.highlights.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            )}
            <div className="curhat-summary-actions">
              <button
                type="button"
                className="portal-inline-button"
                disabled={summarizing || (aiAccess != null && !aiAccess.enabled)}
                onClick={() => void handleGenerateSummary()}
              >
                {summarizing
                  ? t("curhatSummarizing", "Merangkum hari ini...")
                  : t("curhatRefreshSummary", "✨ Perbarui ringkasan")}
              </button>
            </div>
          </>
        ) : (
          <div className="curhat-summary-empty">
            <p className="portal-muted">
              {aiAccess && !aiAccess.enabled
                ? isEn
                  ? "AI daily summaries are unavailable while AI capabilities are expired or disabled. Please contact the admin at Falobma36@gmail.com."
                  : "Ringkasan harian AI tidak tersedia saat kemampuan AI berakhir atau nonaktif. Silakan hubungi admin di Falobma36@gmail.com."
                : t(
                    "curhatSummaryPrompt",
                    "Sudah selesai hari ini? Gabungkan semua curhat & catatan harian menjadi satu ringkasan kenangan.",
                  )}
            </p>
            <button
              type="button"
              className="portal-primary"
              disabled={summarizing || (aiAccess != null && !aiAccess.enabled)}
              onClick={() => void handleGenerateSummary()}
            >
              {summarizing
                ? t("curhatSummarizing", "Merangkum hari ini...")
                : t("curhatCreateSummaryBtn", "✨ Tutup Hari & Buat Ringkasan")}
            </button>
          </div>
        )}
      </div>

      {error && (
        <p className="portal-message portal-error" role="alert">
          {error}
        </p>
      )}

      {/* Conversation Thread */}
      <div className="curhat-thread" aria-live="polite">
        {isFetchingDay ? (
          <p className="portal-loading">{t("loading")}</p>
        ) : entries.length === 0 ? (
          <div className="curhat-empty-state">
            <span className="curhat-empty-icon" aria-hidden="true">
              🎙️
            </span>
            <h3>
              {t("curhatEmptyTitle", "Bagaimana hari si kecil hari ini?")}
            </h3>
            <p className="portal-muted">
              {t(
                "curhatEmptyHint",
                "Tekan tombol mikrofon untuk curhat lewat suara, atau ketik momen lucu, keluhan, dan perasaanmu hari ini.",
              )}
            </p>
          </div>
        ) : (
          entries.map((entry) => {
            const timeLabel = new Date(entry.createdAt).toLocaleTimeString(
              isEn ? "en-US" : "id-ID",
              { hour: "2-digit", minute: "2-digit" },
            );
            return (
              <article
                key={entry.id}
                className={`curhat-bubble ${entry.role === "user" ? "is-user" : "is-assistant"}`}
              >
                <div className="curhat-bubble-meta">
                  <span>
                    {entry.role === "user"
                      ? entry.inputMode === "voice"
                        ? `🎙️ ${entry.createdByName || t("curhatYou", "Kamu")}`
                        : entry.createdByName || t("curhatYou", "Kamu")
                      : `✨ ${t("curhatAiName", "Teman Curhat AI")}`}
                  </span>
                  <div className="curhat-bubble-meta-right">
                    <time dateTime={entry.createdAt}>{timeLabel}</time>
                    {entry.role === "user" && (
                      <button
                        type="button"
                        className="curhat-delete-btn"
                        aria-label={t("delete")}
                        onClick={() => void handleDeleteEntry(entry.id)}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
                {entry.hasAudio && (
                  <AudioEntryPlayer
                    entryId={entry.id}
                    durationSec={entry.durationSec}
                  />
                )}
                {entry.role === "assistant" ? (
                  <FormattedCurhatText content={entry.content} />
                ) : (
                  <p className="curhat-bubble-text">{entry.content}</p>
                )}
                {entry.role === "assistant" && entry.aiUsage && (
                  <details className="curhat-usage-details">
                    <summary className="curhat-usage-summary">
                      <span className="curhat-usage-summary-left">
                        <span aria-hidden="true">⚡</span>
                        {entry.aiUsage.estimatedCostIdr !== null && (
                          <span className="curhat-usage-cost">
                            {formatEstimatedIdr(entry.aiUsage.estimatedCostIdr)}
                          </span>
                        )}
                        <span>
                          {entry.aiUsage.totalTokens.toLocaleString("en-US")}{" "}
                          tok
                        </span>
                      </span>
                      <span className="curhat-usage-chevron" aria-hidden="true">
                        ▾
                      </span>
                    </summary>
                    <div className="curhat-usage-panel">
                      {entry.aiUsage.model && (
                        <div className="curhat-usage-model">
                          <span>Model:</span>
                          <code>{entry.aiUsage.model}</code>
                        </div>
                      )}
                      <div className="curhat-usage-grid">
                        <span>
                          In:{" "}
                          <strong>
                            {entry.aiUsage.inputTokens.toLocaleString("en-US")}
                          </strong>
                        </span>
                        <span>
                          Out:{" "}
                          <strong>
                            {entry.aiUsage.outputTokens.toLocaleString("en-US")}
                          </strong>
                        </span>
                        <span>
                          Think:{" "}
                          <strong>
                            {entry.aiUsage.thinkingTokens.toLocaleString(
                              "en-US",
                            )}
                          </strong>
                        </span>
                        {entry.aiUsage.costUsd !== null && (
                          <span>
                            USD:{" "}
                            <strong>${entry.aiUsage.costUsd.toFixed(6)}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </details>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Voice + Text Composer */}
      <form className="curhat-composer" onSubmit={(e) => void handleSubmit(e)}>
        {recording && (
          <div className="curhat-recording-banner" role="status">
            <span className="curhat-rec-dot" aria-hidden="true" />
            <span>
              {t("curhatRecordingNow", "Merekam suara...")}{" "}
              <strong>{formatDurationMMSS(recordSeconds)}</strong> / 1:30
            </span>
            <button
              type="button"
              className="portal-inline-button"
              onClick={stopRecording}
            >
              {t("stopRecording", "Selesai rekam")}
            </button>
          </div>
        )}
        {pendingAudio && !recording && (
          <div className="curhat-pending-audio">
            <audio
              controls
              src={pendingAudio.previewUrl}
              className="curhat-audio-el"
            />
            <button
              type="button"
              className="portal-inline-button"
              onClick={() => {
                URL.revokeObjectURL(pendingAudio.previewUrl);
                setPendingAudio(null);
              }}
            >
              {t("curhatDiscardVoice", "Hapus rekaman")}
            </button>
          </div>
        )}
        <div className="curhat-composer-row">
          <button
            type="button"
            className={`curhat-mic-btn ${recording ? "is-recording" : ""}`}
            aria-label={
              recording
                ? t("stopRecording", "Selesai rekam")
                : t("startRecording", "Rekam suara")
            }
            disabled={sending}
            onClick={() => {
              if (recording) stopRecording();
              else void startRecording();
            }}
          >
            {recording ? "⏹" : "🎙️"}
          </button>
          <textarea
            className="curhat-input"
            rows={2}
            maxLength={4000}
            placeholder={t(
              "curhatPlaceholder",
              "Ceritakan hari si kecil atau perasaanmu di sini...",
            )}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            disabled={sending}
          />
          <button
            type="submit"
            className="portal-primary curhat-send-btn"
            disabled={
              sending || recording || (!draftText.trim() && !pendingAudio)
            }
          >
            {sending ? "..." : t("send", "Kirim")}
          </button>
        </div>
      </form>
    </section>
  );
}
