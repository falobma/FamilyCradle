import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { apiRequest } from "../family/familyApi";
import "./SupportPage.css";

export type PublicSupportConfig = {
  enabled: boolean;
  merchantName: string;
  nmid: string | null;
  qrisImageData: string | null;
  noteEn: string | null;
  noteId: string | null;
  updatedAt: string;
};

const STATIC_QRIS_FALLBACK = "/qris-support.png";
const MAX_SCREENSHOT_BYTES = 520_000;

async function compressImageToDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image."));
    };
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.readAsDataURL(file);
  });

  if (file.size <= 350_000 || typeof Image === "undefined") {
    return rawDataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image decode failed."));
      el.src = rawDataUrl;
    });
    const maxDim = 1080;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch {
    return rawDataUrl;
  }
}

export function SupportPage({
  signedIn,
  defaultSenderName,
  activeFamilyId,
}: {
  signedIn: boolean;
  defaultSenderName?: string;
  activeFamilyId?: string | null;
}) {
  const { i18n } = useTranslation();
  const isId = i18n.resolvedLanguage === "id";

  const [config, setConfig] = useState<PublicSupportConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [staticFallbackBroken, setStaticFallbackBroken] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  // Optional 1-line thank-you note state (signed-in parents only)
  const [noteOpen, setNoteOpen] = useState(false);
  const [senderNameDraft, setSenderNameDraft] = useState<string | null>(null);
  const senderName = senderNameDraft ?? defaultSenderName ?? "";
  const [amountRaw, setAmountRaw] = useState("");
  const [message, setMessage] = useState("");
  const [screenshotData, setScreenshotData] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteSent, setNoteSent] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/support-config", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { support?: PublicSupportConfig } | null) => {
        if (!active) return;
        setConfig(payload?.support ?? null);
      })
      .catch(() => {
        if (!active) return;
        setConfig(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const qrisSrc =
    config?.qrisImageData ||
    (!staticFallbackBroken ? STATIC_QRIS_FALLBACK : null);

  async function handleSaveQris() {
    if (!qrisSrc) return;
    setSaveFeedback(null);
    try {
      const response = await fetch(qrisSrc);
      if (!response.ok) throw new Error("Failed to fetch QRIS image.");
      const blob = await response.blob();
      const ext =
        blob.type === "image/webp"
          ? "webp"
          : blob.type === "image/jpeg"
            ? "jpg"
            : "png";
      const fileName = `familycradle-qris.${ext}`;
      const file = new File([blob], fileName, { type: blob.type || "image/png" });

      const nav = navigator as Navigator & {
        canShare?: (data: { files?: File[] }) => boolean;
        share?: (data: { files?: File[]; title?: string }) => Promise<void>;
      };
      const isIosStandalone =
        typeof window !== "undefined" &&
        ((window.navigator as Navigator & { standalone?: boolean })
          .standalone === true ||
          window.matchMedia("(display-mode: standalone)").matches) &&
        /iPad|iPhone|iPod/.test(navigator.userAgent);

      if (
        isIosStandalone &&
        typeof nav.canShare === "function" &&
        typeof nav.share === "function" &&
        nav.canShare({ files: [file] })
      ) {
        await nav.share({
          files: [file],
          title: "FamilyCradle QRIS",
        });
        setSaveFeedback(
          isId
            ? "Pilih 'Simpan Gambar' untuk menyimpan QRIS ke Galeri Foto."
            : "Choose 'Save Image' to save the QRIS to Photos.",
        );
        return;
      }

      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
      setSaveFeedback(
        isId
          ? "Gambar QRIS tersimpan! Buka aplikasi m-banking/e-wallet → QRIS → unggah dari galeri."
          : "QRIS image saved! Open your banking/e-wallet app → QRIS → upload from gallery.",
      );
    } catch {
      setSaveFeedback(
        isId
          ? "Tekan tahan gambar QRIS di atas untuk menyimpannya ke galeri."
          : "Long-press the QRIS image above to save it to your gallery.",
      );
    }
  }

  async function handleSelectScreenshot(file: File | undefined) {
    if (!file) return;
    setNoteError(null);
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setNoteError(
        isId
          ? "Screenshot harus berupa gambar PNG, JPG, atau WebP."
          : "Screenshot must be a PNG, JPEG, or WebP image.",
      );
      return;
    }
    if (file.size > 6_000_000) {
      setNoteError(
        isId
          ? "Ukuran gambar maksimal 6 MB."
          : "Image size must be 6 MB or smaller.",
      );
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file);
      if (dataUrl.length > MAX_SCREENSHOT_BYTES * 1.4) {
        setNoteError(
          isId
            ? "Gambar terlalu besar setelah kompresi. Coba pilih gambar yang lebih kecil."
            : "Image is still too large after compression. Please pick a smaller image.",
        );
        return;
      }
      setScreenshotData(dataUrl);
    } catch {
      setNoteError(
        isId
          ? "Gagal membaca gambar screenshot."
          : "Could not read screenshot image.",
      );
    }
  }

  async function handleSubmitNote(event: FormEvent) {
    event.preventDefault();
    setNoteError(null);
    const trimmedName = senderName.trim();
    const trimmedMsg = message.trim();
    if (!trimmedName || !trimmedMsg) {
      setNoteError(
        isId
          ? "Isi nama dan pesan singkat terlebih dahulu."
          : "Please fill in your name and a short note.",
      );
      return;
    }

    const digitsOnly = amountRaw.replace(/[^\d]/g, "");
    const parsedAmount = digitsOnly ? Number(digitsOnly) : null;
    if (
      parsedAmount !== null &&
      (!Number.isInteger(parsedAmount) || parsedAmount < 1000)
    ) {
      setNoteError(
        isId
          ? "Nominal opsional minimal Rp 1.000 (atau kosongkan)."
          : "Optional amount must be at least Rp 1,000 (or leave blank).",
      );
      return;
    }

    setSending(true);
    try {
      await apiRequest("/api/support/notes", "POST", {
        senderName: trimmedName,
        amountIdr: parsedAmount,
        message: trimmedMsg,
        screenshotData,
        familyId: activeFamilyId ?? null,
      });
      setNoteSent(true);
      setMessage("");
      setAmountRaw("");
      setScreenshotData(null);
    } catch (err) {
      setNoteError(
        err instanceof Error
          ? err.message
          : isId
            ? "Gagal mengirim pesan. Coba lagi sebentar."
            : "Could not send your note. Please try again.",
      );
    } finally {
      setSending(false);
    }
  }

  const customNote = isId ? config?.noteId : config?.noteEn;

  return (
    <section className="support-shell" aria-labelledby="support-title">
      <div className="support-top-bar">
        <Link className="support-back-link" to={signedIn ? "/today" : "/"}>
          ← {signedIn ? (isId ? "Kembali ke Hari Ini" : "Back to Today") : isId ? "Kembali ke Beranda" : "Back to Home"}
        </Link>
      </div>

      <div className="support-card">
        <div className="support-header">
          <span className="support-pill">
            {isId ? "100% Sukarela · Tanpa Iklan" : "100% Optional · Zero Ads"}
          </span>
          <h1 id="support-title">
            {isId
              ? "Dukung FamilyCradle tetap tenang & gratis"
              : "Help keep FamilyCradle calm & free"}
          </h1>
          <p className="support-lead">
            {customNote ||
              (isId
                ? "FamilyCradle dibuat secara independen agar setiap orang tua bisa mencatat tumbuh kembang si kecil tanpa iklan dan tanpa paywall. Setiap fitur tetap gratis apakah Anda berdonasi atau tidak — dukungan Anda membantu menutup biaya server, basis data, dan token AI."
                : "FamilyCradle is independently built so every parent can track baby care without ads or paywalls. Every core feature stays free whether you contribute or not — any voluntary support helps cover server hosting, database storage, and AI token costs.")}
          </p>
        </div>

        {loading ? (
          <div className="support-qris-box is-loading" aria-busy="true">
            <p className="portal-muted">
              {isId ? "Memuat kode QRIS…" : "Loading QRIS code…"}
            </p>
          </div>
        ) : config && !config.enabled ? (
          <div className="support-qris-box is-empty">
            <p className="portal-muted">
              {isId
                ? "Fitur dukungan / donasi sedang dinonaktifkan sementara oleh pengelola FamilyCradle. Semua fitur utama tetap aktif dan gratis."
                : "The support / donation feature is currently disabled by the FamilyCradle administrator. All core features remain active and free."}
            </p>
          </div>
        ) : (
          <div className="support-qris-grid">
            <div className="support-qris-panel">
              <div className="support-qris-pad">
                {qrisSrc ? (
                  <img
                    src={qrisSrc}
                    alt={
                      isId
                        ? `Kode QRIS untuk mendukung ${config?.merchantName || "FamilyCradle"}`
                        : `QRIS code to support ${config?.merchantName || "FamilyCradle"}`
                    }
                    className="support-qris-image"
                    onError={() => {
                      if (!config?.qrisImageData) setStaticFallbackBroken(true);
                    }}
                  />
                ) : (
                  <div className="support-qris-placeholder">
                    <span className="support-qris-placeholder-icon" aria-hidden="true">
                      QRIS
                    </span>
                    <p>
                      {isId
                        ? "Gambar QRIS sedang diperbarui oleh pembuat aplikasi. Silakan kembali sebentar lagi."
                        : "The maker’s QRIS image is being updated. Please check back shortly."}
                    </p>
                  </div>
                )}
              </div>

              <div className="support-merchant-meta">
                <strong>{config?.merchantName || "FamilyCradle"}</strong>
                {config?.nmid && (
                  <span className="support-nmid">NMID: {config.nmid}</span>
                )}
              </div>

              {qrisSrc && (
                <button
                  type="button"
                  className="portal-primary support-save-btn"
                  onClick={() => void handleSaveQris()}
                >
                  {isId ? "Simpan Gambar QRIS ke Galeri" : "Save QRIS Image to Gallery"}
                </button>
              )}
              {saveFeedback && (
                <p className="support-feedback" role="status">
                  {saveFeedback}
                </p>
              )}
            </div>

            <div className="support-guide">
              <h2>
                {isId
                  ? "Cara mudah dari ponsel yang sama"
                  : "Easy 3-step scan from the same phone"}
              </h2>
              <ol className="support-steps">
                <li>
                  <strong>{isId ? "Simpan gambar QRIS" : "Save the QRIS image"}</strong>
                  <span>
                    {isId
                      ? "Ketuk tombol di samping (atau tekan tahan gambar) agar tersimpan di galeri foto."
                      : "Tap the button beside the code (or long-press the QR image) to save it to your gallery."}
                  </span>
                </li>
                <li>
                  <strong>
                    {isId ? "Buka m-banking atau e-wallet" : "Open your banking or e-wallet app"}
                  </strong>
                  <span>
                    {isId
                      ? "BCA, Mandiri, BRI, BNI, GoPay, OVO, DANA, ShopeePay, SeaBank — pilih menu QRIS lalu unggah gambar dari galeri."
                      : "Works with BCA, Livin’ Mandiri, BRImo, GoPay, OVO, DANA, ShopeePay, SeaBank — pick QRIS → upload from gallery."}
                  </span>
                </li>
                <li>
                  <strong>
                    {isId ? "Masukkan nominal seikhlasnya" : "Enter any amount you feel comfortable with"}
                  </strong>
                  <span>
                    {isId
                      ? "Pastikan nama penerima sesuai di atas. Berapa pun sangat berarti untuk menjaga server & AI tetap menyala."
                      : "Verify the merchant name shown above. Even a small coffee goes a long way toward keeping servers & AI running."}
                  </span>
                </li>
              </ol>

              <p className="support-reassurance">
                {isId
                  ? "Terima kasih sudah menjadi bagian dari keluarga besar FamilyCradle — semoga aplikasi ini selalu membawa ketenangan dan kehangatan untuk hari-hari bersama si kecil."
                  : "Thank you for being part of the FamilyCradle community — we hope it brings a little more calm and joy to every day with your little one."}
              </p>
            </div>
          </div>
        )}
      </div>

      {signedIn && (!config || config.enabled) && (
        <div className="support-note-card">
          <div className="support-note-head">
            <div>
              <h2>
                {isId
                  ? "Sudah mendukung atau ingin titip salam?"
                  : "Supported via QRIS or want to say hi?"}
              </h2>
              <p className="portal-muted">
                {isId
                  ? "Opsional — tinggalkan 1 baris catatan agar pembuat aplikasi bisa mengucapkan terima kasih (atau memberi bonus kredit AI untuk keluarga Anda)."
                  : "Completely optional — leave a quick 1-line note so the maker can thank you personally (or top up bonus AI credits for your family)."}
              </p>
            </div>
            {!noteOpen && !noteSent && (
              <button
                type="button"
                className="portal-secondary"
                onClick={() => setNoteOpen(true)}
              >
                {isId ? "Tulis catatan singkat" : "Leave a thank-you note"}
              </button>
            )}
          </div>

          {noteSent ? (
            <div className="support-note-sent" role="status">
              <strong>
                {isId
                  ? "Terima kasih banyak atas kehangatan dan dukungannya!"
                  : "Thank you so much for your kindness and support!"}
              </strong>
              <p className="portal-muted">
                {isId
                  ? "Catatan Anda sudah diterima di kotak masuk FamilyCradle."
                  : "Your note has been delivered to the FamilyCradle inbox."}
              </p>
            </div>
          ) : (
            noteOpen && (
              <form
                className="support-note-form"
                onSubmit={(e) => void handleSubmitNote(e)}
              >
                <div className="support-note-row">
                  <label>
                    <span>{isId ? "Nama / Keluarga" : "Name / Family"}</span>
                    <input
                      type="text"
                      maxLength={60}
                      required
                      value={senderName}
                      onChange={(e) => setSenderNameDraft(e.target.value)}
                      placeholder={isId ? "mis. Keluarga Budi" : "e.g. The Maya Family"}
                    />
                  </label>
                  <label>
                    <span>
                      {isId ? "Nominal (opsional, Rp)" : "Amount (optional, IDR)"}
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={amountRaw}
                      onChange={(e) => setAmountRaw(e.target.value)}
                      placeholder={isId ? "mis. 50000" : "e.g. 50000"}
                    />
                  </label>
                </div>

                <label>
                  <span>{isId ? "Pesan singkat (1–2 baris)" : "Short note (1–2 lines)"}</span>
                  <textarea
                    rows={2}
                    maxLength={240}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={
                      isId
                        ? "Terima kasih sudah membantu kami di jam 3 pagi!"
                        : "Thank you for making 3 AM feeds calmer!"
                    }
                  />
                </label>

                <label>
                  <span>
                    {isId
                      ? "Lampirkan bukti transfer / screenshot (opsional)"
                      : "Attach payment screenshot (optional)"}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) =>
                      void handleSelectScreenshot(e.target.files?.[0])
                    }
                  />
                </label>

                {screenshotData && (
                  <div className="support-screenshot-preview">
                    <img
                      src={screenshotData}
                      alt={
                        isId
                          ? "Pratinjau bukti transfer"
                          : "Attached screenshot preview"
                      }
                    />
                    <button
                      type="button"
                      className="portal-secondary"
                      onClick={() => setScreenshotData(null)}
                    >
                      {isId ? "Hapus screenshot" : "Remove screenshot"}
                    </button>
                  </div>
                )}

                {noteError && (
                  <p className="portal-error" role="alert">
                    {noteError}
                  </p>
                )}

                <div className="support-note-actions">
                  <button
                    type="submit"
                    className="portal-primary"
                    disabled={sending}
                  >
                    {sending
                      ? isId
                        ? "Mengirim…"
                        : "Sending…"
                      : isId
                        ? "Kirim Catatan"
                        : "Send Note"}
                  </button>
                  <button
                    type="button"
                    className="portal-secondary"
                    disabled={sending}
                    onClick={() => setNoteOpen(false)}
                  >
                    {isId ? "Batal" : "Cancel"}
                  </button>
                </div>
              </form>
            )
          )}
        </div>
      )}
    </section>
  );
}
