export type ActivityIconKind =
  | "bottle"
  | "breastfeed"
  | "diaper"
  | "wet"
  | "pup"
  | "sleep"
  | "mpasi"
  | "pumping"
  | "medicine"
  | "settings"
  | "sparkle";

const PLAYFUL_EMOJI: Record<Exclude<ActivityIconKind, "settings">, string> = {
  bottle: "🍼",
  breastfeed: "🤱",
  diaper: "🧷",
  wet: "💧",
  pup: "🧷",
  sleep: "🌙",
  mpasi: "🥣",
  pumping: "🫙",
  medicine: "💊",
  sparkle: "✨",
};

export function ActivityIcon({
  kind,
  size = 18,
  className,
}: {
  kind: string;
  size?: number;
  className?: string;
}) {
  if (kind === "pumping") {
    const px = Math.round(size * 1.15);
    return (
      <svg
        className={`activity-icon activity-icon-pumping${className ? ` ${className}` : ""}`}
        width={px}
        height={px}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        {/* Funnel neck */}
        <path
          d="M11 6.2 14.5 9.8c2.2.4 3.5 1.8 4 3.8h-3.6c-.3-1.4-1.3-2.3-3.1-2.5L8.2 12.6 11 6.2Z"
          fill="#F28B6B"
          stroke="#2C2420"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        {/* Pump handle */}
        <path
          d="M16.5 6.8 25.8 13c1.2.8 1.9 2.1 1.9 3.6v2.1a1.25 1.25 0 0 1-2.5 0v-2.1c0-.7-.3-1.3-.9-1.7L15.1 8.8a1.2 1.2 0 0 1 1.4-2Z"
          fill="#FEF2A6"
          stroke="#2C2420"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        {/* Flange rim */}
        <rect
          x="7.2"
          y="3.2"
          width="3.2"
          height="10.8"
          rx="1.6"
          transform="rotate(20 8.8 8.6)"
          fill="#FEF2A6"
          stroke="#2C2420"
          strokeWidth="1.7"
        />
        {/* Bottle collar */}
        <path
          d="M12.5 15.8v-.3a2.2 2.2 0 0 1 2.2-2.2h4.1a2.2 2.2 0 0 1 2.2 2.2v.3h-8.5Z"
          fill="#FEF2A6"
          stroke="#2C2420"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        {/* Bottle upper (sky blue) */}
        <path
          d="M10.5 18a2.2 2.2 0 0 1 2.2-2.2h8.1A2.2 2.2 0 0 1 23 18v3.8H10.5V18Z"
          fill="#CDE4F5"
        />
        {/* Bottle lower (creamy milk) */}
        <path
          d="M10.5 21.8H23v5.4a2.4 2.4 0 0 1-2.4 2.4h-7.7a2.4 2.4 0 0 1-2.4-2.4v-5.4Z"
          fill="#FFFDF0"
        />
        {/* Bottle outline + milk level + ticks */}
        <rect
          x="10.5"
          y="15.8"
          width="12.5"
          height="13.8"
          rx="2.4"
          stroke="#2C2420"
          strokeWidth="1.7"
        />
        <path
          d="M10.5 21.8h8.5m1.8 0H23m-3.2 2.6H23m-3.2 2.6H23"
          stroke="#2C2420"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (kind === "settings") {
    return (
      <svg
        className={`activity-icon activity-icon-settings${className ? ` ${className}` : ""}`}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="12"
          cy="12"
          r="3"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="m19.4 13.5 1-1.5-1-1.5-1.6-.4a6.8 6.8 0 0 0-.6-1.4l.8-1.5-1.4-1.4-1.5.8a6.8 6.8 0 0 0-1.4-.6L13.5 4h-3l-.4 1.6a6.8 6.8 0 0 0-1.4.6l-1.5-.8-1.4 1.4.8 1.5a6.8 6.8 0 0 0-.6 1.4l-1.6.4-1 1.5 1 1.5 1.6.4c.1.5.3 1 .6 1.4l-.8 1.5 1.4 1.4 1.5-.8c.4.3.9.5 1.4.6l.4 1.6h3l.4-1.6c.5-.1 1-.3 1.4-.6l1.5.8 1.4-1.4-.8-1.5c.3-.4.5-.9.6-1.4l1.6-.4Z"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  const emoji =
    PLAYFUL_EMOJI[kind as Exclude<ActivityIconKind, "settings">] ??
    PLAYFUL_EMOJI.sparkle;

  return (
    <span
      className={`activity-emoji${className ? ` ${className}` : ""}`}
      style={{ fontSize: `${Math.round(size * 1.05)}px` }}
      aria-hidden="true"
    >
      {emoji}
    </span>
  );
}
