import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export type LegalDocKind = "terms" | "privacy";

function PrivacyContent({ isId }: { isId: boolean }) {
  return (
    <>
      <p className="portal-muted">
        {isId
          ? "Berlaku untuk jurnal keluarga FamilyCradle (selaras dengan prinsip UU PDP No. 27/2022)."
          : "Applies to the FamilyCradle shared baby journal (aligned with Indonesia PDP Law No. 27/2022)."}
      </p>

      <h2>{isId ? "1. Data yang dikumpulkan" : "1. Data we collect"}</h2>
      <p>
        {isId
          ? "Kami menyimpan akun Anda (nama tampilan, email, kata sandi terenkripsi atau identitas masuk Google), profil keluarga, profil anak (nama, tanggal lahir, jenis kelamin, data lahir), serta catatan harian yang Anda masukkan (susu, menyusu, tidur, popok, MPASI, pumping, obat, pertumbuhan, vaksin, dan milestone)."
          : "We store your account (display name, email, hashed password or Google sign-in identity), family setup, child profiles (name, date of birth, sex, birth details), and daily care records you enter (feeding, sleep, diapers, solids, pumping, medicine, growth, vaccines, and milestones)."}
      </p>

      <h2>{isId ? "2. Tujuan penggunaan" : "2. How data is used"}</h2>
      <p>
        {isId
          ? "Data hanya digunakan untuk menampilkan jurnal bersama antar anggota keluarga yang diundang, menghitung ringkasan harian, serta mengirim pengingat atau analisis AI jika diaktifkan oleh orang tua. Tidak ada iklan atau pelacak pihak ketiga."
          : "Data is used solely to synchronize the shared journal among invited family members, compute daily summaries, and deliver reminders or optional AI insights when enabled by a parent. There are no ads or third-party trackers."}
      </p>

      <h2>
        {isId ? "3. Pemroses data & lokasi" : "3. Data processors & storage"}
      </h2>
      <ul>
        <li>
          {isId
            ? "Google Cloud Run (asia-southeast3) untuk aplikasi server."
            : "Google Cloud Run (asia-southeast3) for application hosting."}
        </li>
        <li>
          {isId
            ? "Turso / libSQL untuk penyimpanan basis data terenkripsi."
            : "Turso / libSQL for encrypted database storage."}
        </li>
        <li>
          {isId
            ? "Google OAuth (opsional, jika Anda memilih masuk dengan Google) hanya untuk memverifikasi nama, email, dan identitas akun Anda."
            : "Google OAuth (optional, when you choose Sign in with Google) solely to verify your name, email address, and account identity."}
        </li>
        <li>
          {isId
            ? "Gmail SMTP untuk pengiriman email verifikasi dan atur ulang kata sandi."
            : "Gmail SMTP for account verification and password-reset emails."}
        </li>
        <li>
          {isId
            ? "Have I Been Pwned (k-anonimitas: hanya 5 karakter pertama hash SHA-1 kata sandi yang dikirim, bukan kata sandi Anda)."
            : "Have I Been Pwned password check (k-anonymity: only the first 5 characters of a SHA-1 password hash are checked, never your password)."}
        </li>
        <li>
          {isId
            ? "OpenRouter (opsional, hanya jika orang tua mengaktifkan persetujuan AI): hanya mengirim usia, jenis kelamin, dan metrik terstruktur—tanpa nama, email, atau catatan bebas."
            : "OpenRouter (optional, only when a parent enables AI consent): receives only age, sex, and structured metrics—never names, emails, or free-text notes."}
        </li>
      </ul>

      <h2>{isId ? "4. Retensi & penghapusan" : "4. Retention & deletion"}</h2>
      <p>
        {isId
          ? "Anda dapat menghapus akun kapan saja di Pengaturan (catatan keluarga yang tersisa dianonimkan menjadi Mantan anggota). Keluarga atau profil anak yang dihapus memiliki masa pemulihan 7 hari sebelum dihapus permanen."
          : "You may delete your account anytime in Settings (remaining family entries are anonymized as Former member). Deleted families and child profiles have a 7-day restore window before permanent purge."}
      </p>
    </>
  );
}

function TermsContent({ isId }: { isId: boolean }) {
  return (
    <>
      <p className="portal-muted">
        {isId
          ? "Ketentuan penggunaan jurnal bayi FamilyCradle."
          : "Terms of use for the FamilyCradle baby journal."}
      </p>

      <h2>{isId ? "1. Kelayakan pengguna" : "1. Eligibility"}</h2>
      <p>
        {isId
          ? "Pengguna harus berusia minimal 18 tahun dan merupakan orang tua/wali sah atau pengasuh yang diberi izin oleh keluarga."
          : "Users must be at least 18 years old and be a parent, legal guardian, or authorized caregiver invited by the family."}
      </p>

      <h2>{isId ? "2. Bukan nasihat medis" : "2. Not medical advice"}</h2>
      <p>
        {isId
          ? "FamilyCradle adalah alat pencatatan keluarga. Target susu, rentang bangun, jadwal vaksin, dan wawasan AI bukan diagnosis, resep, atau pengganti saran dokter anak atau bidan."
          : "FamilyCradle is a family journaling tool. Milk targets, wake windows, vaccine schedules, and AI insights are not diagnoses, prescriptions, or a substitute for advice from a pediatrician or midwife."}
      </p>

      <h2>{isId ? "3. Keamanan akun" : "3. Account responsibility"}</h2>
      <p>
        {isId
          ? "Jaga kerahasiaan kata sandi dan kode undangan keluarga Anda. Kode undangan bersifat sekali pakai dan berlaku selama 72 jam."
          : "Keep your password and family invite codes confidential. Invite codes are single-use and expire after 72 hours."}
      </p>
    </>
  );
}

export function LegalModal({
  doc,
  onChangeDoc,
  onClose,
}: {
  doc: LegalDocKind | null;
  onChangeDoc: (next: LegalDocKind) => void;
  onClose: () => void;
}) {
  const { i18n, t } = useTranslation();
  const isId = i18n.resolvedLanguage === "id";
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (doc && !dialog.open) dialog.showModal();
    else if (!doc && dialog.open) dialog.close();
  }, [doc]);

  return (
    <dialog
      aria-labelledby="legal-modal-title"
      className="journal-detail-dialog legal-modal-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      ref={dialogRef}
    >
      {doc && (
        <div className="legal-modal-shell">
          <header className="legal-modal-header">
            <div>
              <p className="portal-kicker">FamilyCradle</p>
              <h2 id="legal-modal-title">
                {doc === "terms"
                  ? isId
                    ? "Syarat dan Ketentuan"
                    : "Terms of Service"
                  : isId
                    ? "Kebijakan Privasi"
                    : "Privacy Policy"}
              </h2>
            </div>
            <button
              aria-label={t("close")}
              className="legal-modal-close"
              onClick={onClose}
              type="button"
            >
              ×
            </button>
          </header>

          <div
            className="portal-tabs legal-modal-tabs"
            role="tablist"
            aria-label={isId ? "Dokumen hukum" : "Legal documents"}
          >
            <button
              aria-selected={doc === "terms"}
              className="portal-tab"
              onClick={() => onChangeDoc("terms")}
              role="tab"
              type="button"
            >
              {isId ? "Syarat dan Ketentuan" : "Terms of Service"}
            </button>
            <button
              aria-selected={doc === "privacy"}
              className="portal-tab"
              onClick={() => onChangeDoc("privacy")}
              role="tab"
              type="button"
            >
              {isId ? "Kebijakan Privasi" : "Privacy Policy"}
            </button>
          </div>

          <div className="legal-modal-body legal-page">
            {doc === "terms" ? (
              <TermsContent isId={isId} />
            ) : (
              <PrivacyContent isId={isId} />
            )}
          </div>

          <footer className="legal-modal-footer">
            <button
              className="portal-primary"
              onClick={onClose}
              type="button"
            >
              {t("close")}
            </button>
          </footer>
        </div>
      )}
    </dialog>
  );
}

export function PrivacyPage() {
  const { i18n } = useTranslation();
  const isId = i18n.resolvedLanguage === "id";

  return (
    <article className="portal-card legal-page" aria-labelledby="privacy-title">
      <p className="portal-kicker">FamilyCradle</p>
      <h1 id="privacy-title">
        {isId ? "Kebijakan Privasi" : "Privacy Policy"}
      </h1>
      <PrivacyContent isId={isId} />

      <div className="legal-actions">
        <Link className="portal-secondary" to="/account">
          {isId ? "Kembali ke akun" : "Back to account"}
        </Link>
        <Link className="portal-secondary" to="/terms">
          {isId ? "Syarat dan Ketentuan" : "Terms of Service"}
        </Link>
      </div>
    </article>
  );
}

export function TermsPage() {
  const { i18n } = useTranslation();
  const isId = i18n.resolvedLanguage === "id";

  return (
    <article className="portal-card legal-page" aria-labelledby="terms-title">
      <p className="portal-kicker">FamilyCradle</p>
      <h1 id="terms-title">
        {isId ? "Syarat dan Ketentuan" : "Terms of Service"}
      </h1>
      <TermsContent isId={isId} />

      <div className="legal-actions">
        <Link className="portal-secondary" to="/account">
          {isId ? "Kembali ke akun" : "Back to account"}
        </Link>
        <Link className="portal-secondary" to="/privacy">
          {isId ? "Kebijakan Privasi" : "Privacy Policy"}
        </Link>
      </div>
    </article>
  );
}
