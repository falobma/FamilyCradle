import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  MotionConfig,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";

const DEMO_VIDEO_SRC = "/demo/familycradle-demo-reels-web.mp4";
const DEMO_POSTER_SRC = "/demo/familycradle-demo-reels-poster.webp";
const DEMO_DURATION_FALLBACK = 43.5;

type Chapter = {
  id: string;
  start: number;
  labelKey: string;
  fallbackLabel: string;
};

type LightingMode = "day" | "night" | "dim";

type WorkbenchEntry = {
  id: string;
  time: string;
  label: string;
  detail: string;
  actor: string;
  role: "mom" | "dad" | "caregiver";
};

const DEMO_CHAPTERS: Chapter[] = [
  { id: "night-timers", start: 0, labelKey: "landingChapNight", fallbackLabel: "3:14 AM Timers" },
  { id: "family-sync", start: 11, labelKey: "landingChapSync", fallbackLabel: "Family Sync" },
  { id: "rhythm", start: 18, labelKey: "landingChapRhythm", fallbackLabel: "7-Day Rhythm" },
  { id: "health", start: 22, labelKey: "landingChapHealth", fallbackLabel: "Vaccines & MPASI" },
  { id: "doctor-pdf", start: 26, labelKey: "landingChapPdf", fallbackLabel: "Doctor PDF" },
  { id: "ai-curhat", start: 30, labelKey: "landingChapAi", fallbackLabel: "AI & Curhat" },
];

const EXTRUSION_DEPTHS = [-2, -4, -6, -8, -10, -12] as const;

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/* ---------- Crisp Monochrome SVG Icons ---------- */
function PlayIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7.5 5.25v13.5l11-6.75-11-6.75z" />
    </svg>
  );
}

function PauseIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6.5" y="5" width="3.8" height="14" rx="1" />
      <rect x="13.7" y="5" width="3.8" height="14" rx="1" />
    </svg>
  );
}

function VolumeOnIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </svg>
  );
}

function VolumeOffIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      <path d="m21 9-6 6" />
      <path d="m15 9 6 6" />
    </svg>
  );
}

function RestartIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function FullscreenIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 3H5a2 2 0 0 0-2 2v3" />
      <path d="M16 3h3a2 2 0 0 1 2 2v3" />
      <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
      <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function SparkleLockIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function PhonePwaIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <path d="M11 18h2" />
    </svg>
  );
}

function FileExportIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M9 15h6" />
      <path d="M9 11h3" />
    </svg>
  );
}

function MoonSmallIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}

/**
 * True CSS 3D Extruded Warm-Titanium Phone Chassis (6 stacked Z slices +
 * metallic side hardware buttons + specular glass glaze).
 */
function TitaniumPhone3D({
  finish = "dark",
  children,
  className = "",
  glazeX = "28%",
  glazeY = "16%",
  showIsland = true,
}: {
  finish?: "light" | "dark";
  children: ReactNode;
  className?: string;
  glazeX?: string;
  glazeY?: string;
  showIsland?: boolean;
}) {
  const isLight = finish === "light";
  const glazeStyle = { "--gx": glazeX, "--gy": glazeY } as CSSProperties;
  return (
    <div
      className={`fc-ti-phone ${isLight ? "fc-ti-phone-light" : "fc-ti-phone-dark"} ${className}`}
    >
      {/* 6 stacked 3D extrusion layers for true physical titanium thickness */}
      {EXTRUSION_DEPTHS.map((z) => (
        <span
          key={z}
          aria-hidden="true"
          className={`fc-ti-extrude ${isLight ? "is-light" : "is-dark"}`}
          style={{ transform: `translateZ(${z}px)` }}
        />
      ))}

      {/* Physical side buttons */}
      <span aria-hidden="true" className="fc-ti-btn is-action" />
      <span aria-hidden="true" className="fc-ti-btn is-vol-up" />
      <span aria-hidden="true" className="fc-ti-btn is-vol-down" />
      <span aria-hidden="true" className="fc-ti-btn is-power" />

      <div className="fc-ti-bezel">
        {showIsland && <span aria-hidden="true" className="fc-ti-island" />}
        <div className="fc-ti-screen">{children}</div>
        <span aria-hidden="true" className="fc-ti-glaze" style={glazeStyle} />
      </div>
    </div>
  );
}

/* ---------- High-Craft Mock App Screens Inside 3D Titanium Phones ---------- */
function ScreenNightTimer({ isId }: { isId: boolean }) {
  return (
    <div className="fc-mock-screen is-night-ui">
      <div className="fc-mock-status">
        <span>03:14</span>
        <span>5G · 92%</span>
      </div>
      <div className="fc-mock-appbar">
        <strong>FamilyCradle</strong>
        <span className="fc-mock-child-chip">Aria · 6m</span>
      </div>
      <div className="fc-mock-card-dark">
        <span className="fc-mock-pill-gold">
          <span className="fc-pulse-amber" />
          {isId ? "Menyusu · Kiri" : "Nursing · Left"}
        </span>
        <div className="fc-mock-big-time">12:48</div>
        <div className="fc-mock-btn-row">
          <span className="fc-mock-cta-warm">
            {isId ? "Pindah Kanan" : "Switch Right"}
          </span>
          <span className="fc-mock-cta-ghost">{isId ? "Selesai" : "Finish"}</span>
        </div>
      </div>
      <div className="fc-mock-quick-grid">
        <div>
          <span>{isId ? "Botol" : "Bottle"}</span>
          <strong>90 ml</strong>
        </div>
        <div>
          <span>{isId ? "Tidur" : "Sleep"}</span>
          <strong>3h 10m</strong>
        </div>
        <div>
          <span>{isId ? "Popok" : "Diaper"}</span>
          <strong>{isId ? "Basah" : "Wet"}</strong>
        </div>
        <div>
          <span>{isId ? "Peredup" : "Dimmer"}</span>
          <strong>40%</strong>
        </div>
      </div>
      <div className="fc-mock-feed-list">
        <div>
          <span>00:05</span>
          <strong>{isId ? "Botol ASIP 90 ml" : "Expressed 90 ml"}</strong>
          <em>{isId ? "Ayah" : "Dad"}</em>
        </div>
        <div>
          <span>21:40</span>
          <strong>{isId ? "Tidur malam" : "Bedtime sleep"}</strong>
          <em>{isId ? "Bunda" : "Mom"}</em>
        </div>
      </div>
    </div>
  );
}

function ScreenClinicalGrowth({ isId }: { isId: boolean }) {
  return (
    <div className="fc-mock-screen is-light-ui">
      <div className="fc-mock-status is-dark-ink">
        <span>09:41</span>
        <span>5G · 98%</span>
      </div>
      <div className="fc-mock-appbar is-dark-ink">
        <strong>{isId ? "Tumbuh & Vaksin" : "Growth & Health"}</strong>
        <span className="fc-mock-sage-chip">WHO P58</span>
      </div>
      <div className="fc-mock-card-light">
        <div className="fc-mock-card-top">
          <span>{isId ? "Berat badan" : "Weight"}</span>
          <strong>7.42 kg</strong>
        </div>
        <svg className="fc-mock-svg" viewBox="0 0 240 88" aria-hidden="true">
          <path
            d="M8 70 C70 50, 140 30, 232 14 L232 58 C140 66, 70 76, 8 84 Z"
            fill="rgba(125, 168, 154, 0.22)"
          />
          <path
            d="M8 76 C70 60, 140 44, 232 34"
            fill="none"
            stroke="#536f43"
            strokeWidth="1.2"
            strokeDasharray="3 3"
          />
          <path
            d="M8 76 C65 58, 130 44, 232 26"
            fill="none"
            stroke="#8c6343"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="232" cy="26" r="4" fill="#fffdfa" stroke="#8c6343" strokeWidth="2.2" />
        </svg>
      </div>
      <div className="fc-mock-guard-card">
        <div>
          <strong>{isId ? "Pelindung Obat 2 Jam" : "2h Duplicate Guard"}</strong>
          <span>Paracetamol 2.5 ml · 08:15</span>
        </div>
        <em>{isId ? "Aman" : "Safe"}</em>
      </div>
      <div className="fc-mock-vaccine-rows">
        <div>
          <strong>DPT-HB-Hib 2</strong>
          <span>{isId ? "Selesai" : "Done"}</span>
        </div>
        <div>
          <strong>PCV 2 · Rotavirus</strong>
          <span>{isId ? "Bulan depan" : "Next mo"}</span>
        </div>
      </div>
    </div>
  );
}

function ScreenDoctorAi({ isId }: { isId: boolean }) {
  return (
    <div className="fc-mock-screen is-night-ui">
      <div className="fc-mock-status">
        <span>21:15</span>
        <span>Wi-Fi</span>
      </div>
      <div className="fc-mock-appbar">
        <strong>{isId ? "Laporan & AI" : "Doctor PDF & AI"}</strong>
        <span className="fc-mock-pill-sage">{isId ? "Opsional" : "Opt-in"}</span>
      </div>
      <div className="fc-mock-pdf-mini">
        <div className="fc-mock-pdf-head">
          <strong>{isId ? "Ringkasan 14 Hari" : "14-Day Visit PDF"}</strong>
          <span>PDF</span>
        </div>
        <div className="fc-mock-pdf-grid">
          <div>
            <span>{isId ? "Susu/hari" : "Milk/day"}</span>
            <strong>745 ml</strong>
          </div>
          <div>
            <span>{isId ? "Tidur/hari" : "Sleep/day"}</span>
            <strong>14h 20m</strong>
          </div>
        </div>
      </div>
      <div className="fc-mock-ai-bubble">
        <span>{isId ? "Curhat & Wawasan AI" : "Nightly Curhat · Private"}</span>
        <p>
          {isId
            ? "Tidur malam Aria bertambah +42 menit minggu ini. Catatan siap dibawa ke dokter."
            : "Aria's night sleep stretch grew +42m this week. No names or emails leave your device."}
        </p>
      </div>
    </div>
  );
}

export function LandingPage({
  onGetStarted,
  onSignIn,
  supportEnabled = true,
}: {
  onGetStarted: () => void;
  onSignIn: () => void;
  supportEnabled?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const isId = i18n.resolvedLanguage === "id";
  const reduced = useReducedMotion();
  const canObserve = typeof IntersectionObserver !== "undefined";

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const heroStageRef = useRef<HTMLDivElement | null>(null);
  const archSectionRef = useRef<HTMLElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(DEMO_DURATION_FALLBACK);

  // Act 3 Interactive Live Bedside Workbench state
  const [lightingMode, setLightingMode] = useState<LightingMode>("night");
  const [milkTotalMl, setMilkTotalMl] = useState(540);
  const [diaperCount, setDiaperCount] = useState(5);
  const [medLoggedRecently, setMedLoggedRecently] = useState(true);
  const [duplicateAlert, setDuplicateAlert] = useState(false);
  const [workbenchLogs, setWorkbenchLogs] = useState<WorkbenchEntry[]>(() => [
    {
      id: "init-1",
      time: "08:15",
      label: "Paracetamol 2.5 ml",
      detail: "Dose logged · 2h guard active",
      actor: "Mom",
      role: "mom",
    },
    {
      id: "init-2",
      time: "06:30",
      label: "Expressed Bottle · 110 ml",
      detail: "Warm breastmilk · 12 min",
      actor: "Dad",
      role: "dad",
    },
    {
      id: "init-3",
      time: "03:14",
      label: "Nursing · Left Side",
      detail: "14 min · 3 AM dark mode",
      actor: "Mom",
      role: "mom",
    },
  ]);

  /* ---------- Global Scroll Progress Hairline ---------- */
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 30,
    mass: 0.2,
  });

  /* ---------- Act 1 Scroll-Linked 3D Studio Choreography ---------- */
  const { scrollYProgress: rawHeroScroll } = useScroll({
    target: heroStageRef,
    offset: ["start end", "end start"],
  });
  const heroScroll = useSpring(rawHeroScroll, {
    stiffness: 120,
    damping: 24,
    mass: 0.25,
  });

  const leftPhoneX = useTransform(heroScroll, [0, 0.5, 1], [18, 0, -34]);
  const rightPhoneX = useTransform(heroScroll, [0, 0.5, 1], [-18, 0, 34]);
  const flankPhoneY = useTransform(heroScroll, [0, 0.5, 1], [34, 0, -30]);
  const centerPhoneY = useTransform(heroScroll, [0, 0.5, 1], [16, 0, -18]);
  const centerPhoneScale = useTransform(heroScroll, [0, 0.45, 1], [0.97, 1.015, 0.985]);

  const topWidgetsY = useTransform(heroScroll, [0, 0.5, 1], [44, 0, -48]);
  const bottomWidgetsY = useTransform(heroScroll, [0, 0.5, 1], [66, 0, -36]);
  const leftWidgetsX = useTransform(heroScroll, [0, 0.5, 1], [16, 0, -20]);
  const rightWidgetsX = useTransform(heroScroll, [0, 0.5, 1], [-16, 0, 20]);

  /* ---------- Act 2 Studio Obsidian Bento 3D Choreography ---------- */
  const { scrollYProgress: rawArchScroll } = useScroll({
    target: archSectionRef,
    offset: ["start end", "end start"],
  });
  const archScroll = useSpring(rawArchScroll, {
    stiffness: 115,
    damping: 24,
    mass: 0.25,
  });

  const flagshipY = useTransform(archScroll, [0.02, 0.3], [46, 0]);
  const flagshipScale = useTransform(archScroll, [0.02, 0.3], [0.96, 1]);
  const flagshipRotateX = useTransform(archScroll, [0.02, 0.3], [4.5, 0]);
  const flagshipSheenX = useTransform(archScroll, [0.05, 0.55], ["-55%", "55%"]);
  const flagshipPhoneY = useTransform(archScroll, [0.05, 0.48], [62, -12]);
  const flagshipPhoneRotY = useTransform(archScroll, [0.05, 0.48], [-19, -7]);

  const pairY = useTransform(archScroll, [0.24, 0.56], [48, 0]);
  const pairScale = useTransform(archScroll, [0.24, 0.56], [0.96, 1]);
  const pairLeftPhoneY = useTransform(archScroll, [0.28, 0.72], [32, 0]);
  const pairLeftPhoneRotY = useTransform(archScroll, [0.28, 0.72], [15, 5]);
  const pairRightPhoneY = useTransform(archScroll, [0.28, 0.72], [32, 0]);
  const pairRightPhoneRotY = useTransform(archScroll, [0.28, 0.72], [-15, -5]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      video.pause();
      return;
    }
    video.muted = true;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.then === "function") {
      void playPromise
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }, []);

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }

  function toggleMute() {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted && video.paused) {
      void video.play().catch(() => undefined);
    }
  }

  function restartVideo() {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    setCurrentTime(0);
    void video.play().catch(() => undefined);
  }

  function handleWatchWithSound() {
    const video = videoRef.current;
    heroStageRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
    if (!video) return;
    video.currentTime = 0;
    video.muted = false;
    setIsMuted(false);
    setCurrentTime(0);
    void video.play().catch(() => undefined);
  }

  function seekTo(seconds: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = seconds;
    setCurrentTime(seconds);
    if (video.paused) {
      void video.play().catch(() => undefined);
    }
  }

  function handleFullscreen() {
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    if (!video) return;
    if (typeof video.requestFullscreen === "function") {
      void video.requestFullscreen().catch(() => undefined);
    } else if (typeof video.webkitEnterFullscreen === "function") {
      video.webkitEnterFullscreen();
    }
  }

  function handleQuickTap(action: "milk" | "nursing" | "diaper" | "med") {
    const nowLabel = "09:42";
    if (action === "med") {
      if (medLoggedRecently) {
        setDuplicateAlert(true);
        return;
      }
      setMedLoggedRecently(true);
      setDuplicateAlert(false);
      setWorkbenchLogs((prev) => [
        {
          id: `med-${Date.now()}`,
          time: nowLabel,
          label: "Paracetamol 2.5 ml",
          detail: isId ? "Dosis tercatat · aman" : "Dose logged · 2h guard active",
          actor: isId ? "Bunda" : "Mom",
          role: "mom",
        },
        ...prev.slice(0, 3),
      ]);
      return;
    }

    setDuplicateAlert(false);
    if (action === "milk") {
      setMilkTotalMl((v) => v + 90);
      setWorkbenchLogs((prev) => [
        {
          id: `milk-${Date.now()}`,
          time: nowLabel,
          label: isId ? "Botol ASIP · 90 ml" : "Bottle Feed · 90 ml",
          detail: isId ? "Tersinkron ke Ayah & pengasuh" : "Synced live to partner & caregiver",
          actor: isId ? "Ayah" : "Dad",
          role: "dad",
        },
        ...prev.slice(0, 3),
      ]);
    } else if (action === "nursing") {
      setWorkbenchLogs((prev) => [
        {
          id: `nurse-${Date.now()}`,
          time: nowLabel,
          label: isId ? "Menyusu · Sisi Kanan" : "Nursing · Right Side",
          detail: isId ? "Timer server aktif · 1 ketuk" : "Server timer live · 1-tap switch",
          actor: isId ? "Bunda" : "Mom",
          role: "mom",
        },
        ...prev.slice(0, 3),
      ]);
    } else if (action === "diaper") {
      setDiaperCount((v) => v + 1);
      setWorkbenchLogs((prev) => [
        {
          id: `diaper-${Date.now()}`,
          time: nowLabel,
          label: isId ? "Popok Basah" : "Wet Diaper",
          detail: isId ? "Hidrasi terpantau normal" : "Hydration count updated live",
          actor: isId ? "Pengasuh" : "Caregiver",
          role: "caregiver",
        },
        ...prev.slice(0, 3),
      ]);
    }
  }

  let activeChapterId = DEMO_CHAPTERS[0]?.id ?? "night-timers";
  for (const chapter of DEMO_CHAPTERS) {
    if (currentTime >= chapter.start - 0.25) {
      activeChapterId = chapter.id;
    }
  }

  const trustCards = isId
    ? [
        {
          icon: <ShieldIcon />,
          title: "Ruang keluarga khusus undangan",
          body: "Anggota bergabung hanya lewat kode undangan sekali pakai dengan hak akses terpisah untuk orang tua dan pengasuh.",
        },
        {
          icon: <SparkleLockIcon />,
          title: "AI 100% atas izin Anda",
          body: "Mati secara bawaan. Saat diaktifkan, hanya angka ringkasan yang dianalisis — tanpa nama atau email keluarga.",
        },
        {
          icon: <PhonePwaIcon />,
          title: "PWA + mode jam 3 pagi",
          body: "Pasang langsung ke layar utama iOS atau Android dengan tema malam hangat dan peredup layar bawaan.",
        },
        {
          icon: <FileExportIcon />,
          title: "Ekspor PDF, JSON & CSV",
          body: "Ekspor laporan dokter PDF atau cadangan data kapan saja. Tanpa iklan, tanpa jual data, hapus permanen kapan pun.",
        },
      ]
    : [
        {
          icon: <ShieldIcon />,
          title: "Invite-only family space",
          body: "Members join only via one-time family invite codes with role-scoped permissions for parents and caregivers.",
        },
        {
          icon: <SparkleLockIcon />,
          title: "100% opt-in privacy AI",
          body: "Off by default. When you enable insights or nightly Curhat, only structured metrics are analyzed — never names or emails.",
        },
        {
          icon: <PhonePwaIcon />,
          title: "Installable PWA + 3 AM",
          body: "Install straight to iOS or Android home screen with automatic warm night theme and built-in screen dimmer.",
        },
        {
          icon: <FileExportIcon />,
          title: "PDF, JSON & CSV export",
          body: "Export structured pediatrician PDFs or complete family backups anytime. Zero ads, zero data selling, zero lock-in.",
        },
      ];

  const enableScrollMotion = !reduced && canObserve;

  return (
    <MotionConfig reducedMotion="user">
      <div className="fc-studio-landing" id="home">
        {/* Global Top Scroll Progress Hairline */}
        {!reduced && (
          <motion.div
            className="fc-studio-progress"
            style={{ scaleX: smoothProgress }}
            aria-hidden="true"
          />
        )}

        {/* ================================================================
            ACT 1: Centered Hero + 3D Titanium Hardware Stage + Liquid Glass
           ================================================================ */}
        <section className="fc-act-hero" id="walkthrough">
          <div className="fc-hero-header">
            <p className="fc-hero-kicker">
              {isId
                ? "FamilyCradle · Jurnal Bayi Bersama · Gratis & Tanpa Iklan"
                : "FamilyCradle · Free, Ad-Free Shared Baby Journal"}
            </p>
            <h1 className="fc-studio-h1">
              {t(
                "landingHeadline",
                isId
                  ? "Catatan jam 3 pagi, akhirnya selalu sepaham."
                  : "Baby care at 3 AM, finally in calm sync.",
              )}
            </h1>
            <p className="fc-hero-sub">
              {t(
                "landingIntro",
                isId
                  ? "Catat ASI, botol, tidur, popok, MPASI, obat, kurva WHO, dan laporan PDF dokter dalam satu ketuk — tersinkron langsung antara Bunda, Ayah, dan pengasuh."
                  : "Log nursing, bottles, sleep, diapers, solids, medicine, WHO growth curves, and 1-tap pediatrician PDFs — synced live across Mom, Dad, and caregivers.",
              )}
            </p>
            <div className="fc-hero-cta-row">
              <button
                type="button"
                className="fc-pill-primary"
                onClick={onGetStarted}
              >
                <span>
                  {t(
                    "landingStartHere",
                    isId ? "Mulai di Sini" : "Start Here",
                  )}
                </span>
                <ArrowRightIcon />
              </button>
              <button
                type="button"
                className="fc-pill-outline"
                onClick={handleWatchWithSound}
              >
                <VolumeOnIcon size={15} />
                <span>
                  {t(
                    "landingWatchDemo",
                    isId ? "Tonton film 43d" : "Watch 43s film",
                  )}
                </span>
              </button>
            </div>
          </div>

          {/* Grand 3D Titanium Studio Stage */}
          <div className="fc-studio-stage" ref={heroStageRef}>
            <div className="fc-stage-pedestal-glow" aria-hidden="true" />

            {/* Left Flanking 3D Titanium Phone (hidden < lg) */}
            <motion.div
              className="fc-flank-phone is-left"
              aria-hidden="true"
              {...(enableScrollMotion
                ? { style: { x: leftPhoneX, y: flankPhoneY } }
                : {})}
            >
              <div className="fc-flank-rot-left">
                <TitaniumPhone3D finish="dark" glazeX="24%" glazeY="20%">
                  <ScreenNightTimer isId={isId} />
                </TitaniumPhone3D>
              </div>
            </motion.div>

            {/* Right Flanking 3D Titanium Phone (hidden < lg) */}
            <motion.div
              className="fc-flank-phone is-right"
              aria-hidden="true"
              {...(enableScrollMotion
                ? { style: { x: rightPhoneX, y: flankPhoneY } }
                : {})}
            >
              <div className="fc-flank-rot-right">
                <TitaniumPhone3D finish="light" glazeX="72%" glazeY="18%">
                  <ScreenClinicalGrowth isId={isId} />
                </TitaniumPhone3D>
              </div>
            </motion.div>

            {/* 4 Orbiting Liquid-Glass KPI Widgets (hidden < xl) */}
            <motion.div
              className="fc-orbit-widget is-tl"
              aria-hidden="true"
              {...(enableScrollMotion
                ? { style: { y: topWidgetsY, x: leftWidgetsX } }
                : {})}
            >
              <div className="fc-liquid-glass fc-float-a">
                <div className="fc-lg-top">
                  <span className="fc-lg-kicker">
                    <MoonSmallIcon />
                    {isId ? "JAM 3 PAGI" : "3:14 AM TIMER"}
                  </span>
                  <span className="fc-lg-status is-mint">
                    {isId ? "Aktif" : "Live"}
                  </span>
                </div>
                <strong className="fc-lg-value">12:48 · Left</strong>
                <span className="fc-lg-sub">
                  {isId
                    ? "Mode gelap otomatis · Peredup 40%"
                    : "Auto warm dark · Dimmer ready"}
                </span>
                <div className="fc-lg-bar">
                  <span style={{ width: "68%" }} />
                </div>
              </div>
            </motion.div>

            <motion.div
              className="fc-orbit-widget is-tr"
              aria-hidden="true"
              {...(enableScrollMotion
                ? { style: { y: topWidgetsY, x: rightWidgetsX } }
                : {})}
            >
              <div className="fc-liquid-glass fc-float-b">
                <div className="fc-lg-top">
                  <span className="fc-lg-kicker">
                    {isId ? "SERAH TERIMA" : "FAMILY SYNC"}
                  </span>
                  <span className="fc-lg-status is-mocha">3 synced</span>
                </div>
                <strong className="fc-lg-value">
                  {isId ? "Bunda · Ayah · Pengasuh" : "Mom, Dad & Nanny"}
                </strong>
                <span className="fc-lg-sub">
                  {isId
                    ? "Stok ASIP & jadwal minum selalu sama."
                    : "Zero morning handover confusion."}
                </span>
              </div>
            </motion.div>

            <motion.div
              className="fc-orbit-widget is-bl"
              aria-hidden="true"
              {...(enableScrollMotion
                ? { style: { y: bottomWidgetsY, x: leftWidgetsX } }
                : {})}
            >
              <div className="fc-liquid-glass fc-float-b">
                <div className="fc-lg-top">
                  <span className="fc-lg-kicker">
                    {isId ? "PELINDUNG OBAT" : "2H DOSE GUARD"}
                  </span>
                  <span className="fc-lg-status is-mint">
                    {isId ? "Aman" : "Protected"}
                  </span>
                </div>
                <div className="fc-lg-split-rows">
                  <div>
                    <span>Paracetamol</span>
                    <strong>2.5 ml</strong>
                  </div>
                  <div>
                    <span>{isId ? "Dosis berikutnya" : "Next due"}</span>
                    <strong>14:15</strong>
                  </div>
                </div>
                <span className="fc-lg-sub">
                  {isId ? "Cegah dosis ganda antar pengasuh" : "Prevents duplicate doses live"}
                </span>
              </div>
            </motion.div>

            <motion.div
              className="fc-orbit-widget is-br"
              aria-hidden="true"
              {...(enableScrollMotion
                ? { style: { y: bottomWidgetsY, x: rightWidgetsX } }
                : {})}
            >
              <div className="fc-liquid-glass-dark fc-float-a">
                <div className="fc-lg-top">
                  <span className="fc-lg-kicker is-gold">
                    {isId ? "AI & CURHAT OPSIONAL" : "OPT-IN AI & CURHAT"}
                  </span>
                  <span className="fc-lg-status is-gold">+42m</span>
                </div>
                <strong className="fc-lg-value is-light">
                  {isId ? "Pola 14 Hari · Privat" : "14-Day Rhythm · Private"}
                </strong>
                <p className="fc-lg-quote">
                  {isId
                    ? "“Tidur malam memanjang +42m minggu ini — siap ekspor PDF dokter.”"
                    : "“Night stretch up +42m this week — ready for pediatrician PDF.”"}
                </p>
              </div>
            </motion.div>

            {/* Centerpiece Hero 3D Extruded Titanium Phone Playing the Real 9:16 Walkthrough Film */}
            <motion.div
              className="fc-center-hero-phone"
              {...(enableScrollMotion
                ? { style: { y: centerPhoneY, scale: centerPhoneScale } }
                : {})}
            >
              <TitaniumPhone3D
                finish="dark"
                glazeX="32%"
                glazeY="14%"
                showIsland={false}
                className="is-hero-size"
              >
                <div className="fc-hero-video-wrap">
                  <video
                    ref={videoRef}
                    className="fc-hero-video"
                    src={DEMO_VIDEO_SRC}
                    poster={DEMO_POSTER_SRC}
                    muted={isMuted}
                    loop
                    playsInline
                    preload="metadata"
                    aria-label={
                      isId
                        ? "Video demo aplikasi FamilyCradle 43 detik"
                        : "43-second FamilyCradle app walkthrough demo"
                    }
                    onClick={togglePlay}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onLoadedMetadata={(event) => {
                      const d = event.currentTarget.duration;
                      if (Number.isFinite(d) && d > 0) setDuration(d);
                    }}
                    onTimeUpdate={(event) => {
                      setCurrentTime(event.currentTarget.currentTime);
                    }}
                  />
                  {!isPlaying && (
                    <button
                      type="button"
                      className="fc-hero-center-play"
                      aria-label={isId ? "Putar video demo" : "Play demo video"}
                      onClick={togglePlay}
                    >
                      <PlayIcon size={22} />
                    </button>
                  )}
                </div>
              </TitaniumPhone3D>
            </motion.div>
          </div>

          {/* Sleek Floating Pill Video Controls + Chapter Pills (Family Cents style) */}
          <div className="fc-player-bar-wrap">
            <div className="fc-player-pill">
              <button
                type="button"
                className="fc-player-icon-btn"
                onClick={togglePlay}
                aria-label={
                  isPlaying
                    ? isId
                      ? "Jeda video"
                      : "Pause video"
                    : isId
                      ? "Putar video"
                      : "Play video"
                }
              >
                {isPlaying ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
              </button>

              <button
                type="button"
                className={`fc-player-voice-btn${!isMuted ? " is-on" : ""}`}
                onClick={toggleMute}
              >
                {isMuted ? <VolumeOffIcon size={14} /> : <VolumeOnIcon size={14} />}
                <span className="fc-voice-label-full">
                  {isMuted
                    ? isId
                      ? "Nyalakan suara"
                      : "Listen with sound"
                    : isId
                      ? "Suara aktif"
                      : "Sound on"}
                </span>
                <span className="fc-voice-label-short">
                  {isMuted ? (isId ? "Suara" : "Sound") : isId ? "Aktif" : "On"}
                </span>
              </button>

              <span className="fc-player-clock">
                {formatClock(currentTime)} / {formatClock(duration)}
              </span>

              <button
                type="button"
                className="fc-player-icon-btn"
                onClick={restartVideo}
                aria-label={isId ? "Ulangi video" : "Restart video"}
                title={isId ? "Ulangi" : "Restart"}
              >
                <RestartIcon />
              </button>

              <button
                type="button"
                className="fc-player-icon-btn"
                onClick={handleFullscreen}
                aria-label={isId ? "Layar penuh" : "Fullscreen video"}
                title="Fullscreen"
              >
                <FullscreenIcon />
              </button>
            </div>

            <div
              className="fc-chapter-pills"
              role="group"
              aria-label={isId ? "Bab video demo" : "Demo video chapters"}
            >
              {DEMO_CHAPTERS.map((chapter) => {
                const active = activeChapterId === chapter.id;
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    className={`fc-chap-pill${active ? " is-active" : ""}`}
                    onClick={() => seekTo(chapter.start)}
                  >
                    {t(chapter.labelKey, chapter.fallbackLabel)}
                  </button>
                );
              })}
            </div>

            <p className="fc-capture-caption">
              {isId
                ? "Rekaman asli FamilyCradle · Berjalan di iOS, Android & browser desktop"
                : "Real FamilyCradle capture · Runs seamlessly on iOS, Android & desktop"}
            </p>
          </div>
        </section>

        {/* ================================================================
            ACT 2: Studio Espresso-Black 1-over-2 Bento Showcase + 3D Phones
           ================================================================ */}
        <section
          className="fc-act-studio-dark"
          id="features"
          ref={archSectionRef}
        >
          <div className="fc-studio-container">
            <div className="fc-dark-intro">
              <p className="fc-dark-eyebrow">
                {isId
                  ? "DIRANCANG UNTUK KESIBUKAN ORANG TUA"
                  : "BUILT FOR REAL PARENTING HOURS"}
              </p>
              <h2 className="fc-studio-h2 is-light">
                {isId
                  ? "Mengapa orang tua meninggalkan catatan chat & tabel manual."
                  : "Why parents leave notes apps & chat threads behind."}
              </h2>
              <p className="fc-dark-sub">
                {isId
                  ? "Catatan chat hilang di jam 3 pagi. Aplikasi bayi ramai penuh iklan & pop-up. FamilyCradle menyatukan ketenangan malam, sinkron keluarga, dan kejelasan klinis."
                  : "Chat threads bury feed times at 3 AM. Bloated trackers interrupt tired parents with ads. FamilyCradle unifies midnight calm, live family sync, and clinical clarity."}
              </p>
            </div>

            {/* 1-over-2 Studio Obsidian Bento Grid */}
            <div className="fc-bento-stack">
              {/* Flagship Full-Width Tile */}
              <motion.article
                className="fc-obsidian-tile is-flagship"
                {...(enableScrollMotion
                  ? {
                      style: {
                        y: flagshipY,
                        scale: flagshipScale,
                        rotateX: flagshipRotateX,
                      },
                    }
                  : {})}
              >
                <motion.span
                  aria-hidden="true"
                  className="fc-tile-top-sheen"
                  {...(enableScrollMotion
                    ? { style: { x: flagshipSheenX } }
                    : {})}
                />
                <div className="fc-flagship-copy">
                  <p className="fc-tile-kicker">
                    {isId ? "Jam 3 pagi & Serah Terima" : "3:14 AM & Family Handover"}
                  </p>
                  <h3 className="fc-tile-h3">
                    {isId
                      ? "Menyusu tengah malam tak lagi membingungkan serah terima pagi."
                      : "Midnight feeds never wreck your morning handover."}
                  </h3>
                  <p className="fc-tile-body">
                    {isId
                      ? "Catat timer menyusu kiri/kanan dengan satu tangan di tema malam hangat berperedup layar. Saat pagi tiba, pasangan dan pengasuh langsung melihat jam minum terakhir, stok ASIP, dan daftar tugas harian."
                      : "Start server-synced L/R nursing timers one-handed in automatic warm night mode with a built-in dimmer. By morning, your partner and caregiver already see last feeds, milk stash, and daily checklists."}
                  </p>
                  <div className="fc-tile-compare">
                    <div>
                      <span className="fc-compare-label">
                        {isId ? "MODE MALAM" : "3:14 AM SANCTUARY"}
                      </span>
                      <strong>
                        {isId ? "Gelap hangat + peredup" : "Warm dark + dimmer"}
                      </strong>
                      <span>
                        {isId ? "Ramah mata & kamar bayi." : "Protects drowsy eyes."}
                      </span>
                    </div>
                    <div>
                      <span className="fc-compare-label">
                        {isId ? "SERAH TERIMA" : "LIVE HANDOVER"}
                      </span>
                      <strong>
                        {isId ? "Bunda, Ayah & pengasuh" : "Role-scoped sync"}
                      </strong>
                      <span>
                        {isId ? "Nol chat bolak-balik." : "Zero morning guesswork."}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="fc-flagship-phone-stage">
                  <motion.div
                    className="fc-bento-phone-wrap"
                    {...(enableScrollMotion
                      ? {
                          style: {
                            y: flagshipPhoneY,
                            rotateY: flagshipPhoneRotY,
                          },
                        }
                      : {})}
                  >
                    <TitaniumPhone3D finish="light" glazeX="26%" glazeY="16%">
                      <ScreenNightTimer isId={isId} />
                    </TitaniumPhone3D>
                  </motion.div>
                </div>
              </motion.article>

              {/* Side-by-Side Bento Pair */}
              <motion.div
                className="fc-bento-pair"
                {...(enableScrollMotion
                  ? { style: { y: pairY, scale: pairScale } }
                  : {})}
              >
                <article className="fc-obsidian-tile is-half">
                  <span aria-hidden="true" className="fc-tile-top-sheen is-subtle" />
                  <div className="fc-half-copy">
                    <p className="fc-tile-kicker">
                      {isId ? "Ketelitian Klinis" : "Clinical Clarity"}
                    </p>
                    <h3 className="fc-tile-h3">
                      {isId
                        ? "Kurva WHO, 23+ vaksin, & pelindung dosis ganda."
                        : "WHO curves, vaccines & duplicate-dose guards."}
                    </h3>
                    <p className="fc-tile-body">
                      {isId
                        ? "Pantau pertumbuhan lengkap dengan usia koreksi prematur, jurnal alergen MPASI, hingga pengingat obat tersinkron dengan pengaman dosis ganda 2 jam."
                        : "Plot weight and height against WHO standards with preemie corrected age, log first-food allergens, and guard synced medicine schedules against accidental double doses."}
                    </p>
                  </div>
                  <div className="fc-half-phone-stage">
                    <motion.div
                      className="fc-bento-phone-wrap is-compact"
                      {...(enableScrollMotion
                        ? {
                            style: {
                              y: pairLeftPhoneY,
                              rotateY: pairLeftPhoneRotY,
                            },
                          }
                        : {})}
                    >
                      <TitaniumPhone3D finish="light" glazeX="30%" glazeY="18%">
                        <ScreenClinicalGrowth isId={isId} />
                      </TitaniumPhone3D>
                    </motion.div>
                  </div>
                </article>

                <article className="fc-obsidian-tile is-half">
                  <span aria-hidden="true" className="fc-tile-top-sheen is-subtle" />
                  <div className="fc-half-copy">
                    <p className="fc-tile-kicker">
                      {isId ? "Dokter PDF & AI Privat" : "Doctor PDF & Opt-In AI"}
                    </p>
                    <h3 className="fc-tile-h3">
                      {isId
                        ? "PDF kunjungan dokter 1 ketuk. AI hanya saat diminta."
                        : "Pediatrician PDFs in 1 tap. Private AI on your terms."}
                    </h3>
                    <p className="fc-tile-body">
                      {isId
                        ? "Ekspor ringkasan 7–90 hari siap cetak atau WhatsApp sebelum masuk ruang periksa. Aktifkan wawasan pola 14 hari atau Curhat malam hanya atas izin Anda."
                        : "Export a clean 7–90 day clinical summary before stepping into the exam room. Opt in to 14-day rhythm insights or nightly voice Curhat strictly whenever you choose."}
                    </p>
                  </div>
                  <div className="fc-half-phone-stage">
                    <motion.div
                      className="fc-bento-phone-wrap is-compact"
                      {...(enableScrollMotion
                        ? {
                            style: {
                              y: pairRightPhoneY,
                              rotateY: pairRightPhoneRotY,
                            },
                          }
                        : {})}
                    >
                      <TitaniumPhone3D finish="dark" glazeX="66%" glazeY="18%">
                        <ScreenDoctorAi isId={isId} />
                      </TitaniumPhone3D>
                    </motion.div>
                  </div>
                </article>
              </motion.div>
            </div>
          </div>
        </section>

        {/* ================================================================
            ACT 3: Interactive Live Bedside & Safety Workbench (#try-live)
           ================================================================ */}
        <section className="fc-act-workbench" id="try-live">
          <div className="fc-studio-container">
            <div className="fc-centered-head">
              <p className="fc-light-eyebrow">
                {isId ? "Coba langsung — di sini" : "Try the live bedside journal"}
              </p>
              <h2 className="fc-studio-h2">
                {isId
                  ? "Rasakan ketenangan jam 3 pagi sebelum mendaftar."
                  : "Feel 3 AM calm & safety guards right here."}
              </h2>
              <p className="fc-centered-sub">
                {isId
                  ? "Ketuk tombol catat cepat, ganti pencahayaan layar, atau coba ketuk Paracetamol untuk melihat pelindung dosis ganda bekerja secara langsung."
                  : "Tap a 1-tap care button, switch screen lighting, or tap Paracetamol to see FamilyCradle's 2-hour duplicate-dose guard fire live."}
              </p>
            </div>

            <div className="fc-workbench-card">
              {/* Left: Interactive 1-Tap Controls & Theme Switcher */}
              <div className="fc-wb-controls">
                <div className="fc-wb-label-row">
                  <strong>
                    {isId ? "Catat cepat 1 ketuk" : "1-tap care logging"}
                  </strong>
                  <span className="fc-wb-hint">
                    {isId ? "Sinkron instan" : "Instant live sync"}
                  </span>
                </div>

                <div className="fc-wb-action-chips">
                  <button
                    type="button"
                    className="fc-wb-chip"
                    onClick={() => handleQuickTap("milk")}
                  >
                    + {isId ? "Botol 90 ml" : "Bottle 90 ml"}
                  </button>
                  <button
                    type="button"
                    className="fc-wb-chip"
                    onClick={() => handleQuickTap("nursing")}
                  >
                    + {isId ? "Menyusu Kanan" : "Nursing Right"}
                  </button>
                  <button
                    type="button"
                    className="fc-wb-chip"
                    onClick={() => handleQuickTap("diaper")}
                  >
                    + {isId ? "Popok Basah" : "Wet Diaper"}
                  </button>
                  <button
                    type="button"
                    className="fc-wb-chip is-med"
                    onClick={() => handleQuickTap("med")}
                  >
                    + Paracetamol 2.5 ml
                  </button>
                </div>

                <div className="fc-wb-lighting-block">
                  <span className="fc-wb-sublabel">
                    {isId ? "Uji pencahayaan kamar bayi:" : "Test nursery lighting:"}
                  </span>
                  <div
                    className="fc-wb-mode-row"
                    role="group"
                    aria-label={isId ? "Pencahayaan layar" : "Screen lighting"}
                  >
                    {(
                      [
                        { id: "day", label: isId ? "Krem Pagi" : "Morning Cream" },
                        { id: "night", label: isId ? "Malam 03:14" : "3:14 AM Night" },
                        { id: "dim", label: isId ? "Peredup 40%" : "Dimmer 40%" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`fc-wb-mode-pill${lightingMode === m.id ? " is-active" : ""}`}
                        aria-pressed={lightingMode === m.id}
                        onClick={() => setLightingMode(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: Live Synced Preview Surface */}
              <div className={`fc-wb-preview is-${lightingMode}`}>
                {lightingMode === "dim" && (
                  <div className="fc-wb-dim-veil" aria-hidden="true" />
                )}
                <div className="fc-wb-preview-head">
                  <span>
                    {isId ? "PRATINJAU RUANG KELUARGA" : "LIVE FAMILY PREVIEW"}
                  </span>
                  <div className="fc-wb-totals">
                    <span>{milkTotalMl} ml</span>
                    <span>·</span>
                    <span>
                      {diaperCount} {isId ? "popok" : "diapers"}
                    </span>
                  </div>
                </div>

                {duplicateAlert && (
                  <div className="fc-wb-alert" role="status">
                    <strong>
                      {isId
                        ? "Pelindung Dosis Ganda Aktif"
                        : "Duplicate-Dose Guard Triggered"}
                    </strong>
                    <span>
                      {isId
                        ? "Paracetamol 2,5 ml baru saja diberikan pukul 08:15 oleh Bunda. Dosis berikutnya pukul 14:15."
                        : "Paracetamol 2.5 ml was logged at 08:15 by Mom. Next scheduled dose at 14:15."}
                    </span>
                  </div>
                )}

                <div className="fc-wb-log-list">
                  {workbenchLogs.map((entry) => (
                    <div className="fc-wb-log-row" key={entry.id}>
                      <span className="fc-wb-log-time">{entry.time}</span>
                      <div className="fc-wb-log-main">
                        <strong>{entry.label}</strong>
                        <span>{entry.detail}</span>
                      </div>
                      <span className={`fc-wb-actor is-role-${entry.role}`}>
                        {entry.actor}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================
            ACT 4: 4-Column Ownership/Privacy Grid + Closing CTA
           ================================================================ */}
        <section className="fc-act-ownership" id="privacy">
          <div className="fc-studio-container">
            <div className="fc-trust-grid">
              {trustCards.map((card) => (
                <article className="fc-trust-card" key={card.title}>
                  <span className="fc-trust-icon">{card.icon}</span>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </article>
              ))}
            </div>

            <hr className="fc-closing-divider" />

            <div className="fc-closing-block">
              <h2 className="fc-studio-h2 fc-closing-h2">
                {isId
                  ? "Siapkan ruang keluarga Anda dalam 30 detik."
                  : "Set up your family space in 30 seconds."}
              </h2>
              <p className="fc-closing-sub">
                {isId
                  ? "Gratis untuk memulai bersama pasangan atau seluruh pengasuh."
                  : "Free to start with your partner or the whole household."}
              </p>
              <div className="fc-closing-cta-row">
                <button
                  type="button"
                  className="fc-pill-primary"
                  onClick={onGetStarted}
                >
                  <span>
                    {isId ? "Buat ruang keluarga" : "Create family space"}
                  </span>
                  <ArrowRightIcon />
                </button>
                <button
                  type="button"
                  className="fc-text-chevron-btn"
                  onClick={onSignIn}
                >
                  {isId
                    ? "Sudah punya akun? Masuk ›"
                    : "Already have an account? Sign in ›"}
                </button>
              </div>

              {supportEnabled && (
                <p className="fc-quiet-qris">
                  {isId
                    ? "Dibangun secara independen, gratis, dan tanpa iklan. "
                    : "Independently built, free, and ad-free. "}
                  <Link to="/support">
                    {isId
                      ? "Dukung biaya server via QRIS ›"
                      : "Support server costs via QRIS ›"}
                  </Link>
                </p>
              )}
            </div>
          </div>
        </section>
      </div>
    </MotionConfig>
  );
}
