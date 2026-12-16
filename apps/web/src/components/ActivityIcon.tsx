import { SettingsIcon } from "./ui/icons/settings";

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
  | "symptom"
  | "settings"
  | "sparkle";

const INK = "#2C2420";

function StorybookSvg({
  size,
  className,
  kind,
  children,
}: {
  size: number;
  className?: string | undefined;
  kind: string;
  children: React.ReactNode;
}) {
  const px = Math.round(size * 1.15);
  return (
    <svg
      className={`activity-icon activity-icon-${kind}${className ? ` ${className}` : ""}`}
      width={px}
      height={px}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function ActivityIcon({
  kind,
  size = 18,
  className,
}: {
  kind: string;
  size?: number;
  className?: string;
}) {
  if (kind === "settings") {
    return (
      <SettingsIcon
        className={`activity-icon activity-icon-settings${className ? ` ${className}` : ""}`}
        size={size}
        aria-hidden="true"
      />
    );
  }

  switch (kind) {
    case "pumping":
      return (
        <StorybookSvg size={size} className={className} kind="pumping">
          {/* Funnel neck */}
          <path
            d="M11 6.2 14.5 9.8c2.2.4 3.5 1.8 4 3.8h-3.6c-.3-1.4-1.3-2.3-3.1-2.5L8.2 12.6 11 6.2Z"
            fill="#F28B6B"
            stroke={INK}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Pump handle */}
          <path
            d="M16.5 6.8 25.8 13c1.2.8 1.9 2.1 1.9 3.6v2.1a1.25 1.25 0 0 1-2.5 0v-2.1c0-.7-.3-1.3-.9-1.7L15.1 8.8a1.2 1.2 0 0 1 1.4-2Z"
            fill="#FEF2A6"
            stroke={INK}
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
            stroke={INK}
            strokeWidth="1.7"
          />
          {/* Bottle collar */}
          <path
            d="M12.5 15.8v-.3a2.2 2.2 0 0 1 2.2-2.2h4.1a2.2 2.2 0 0 1 2.2 2.2v.3h-8.5Z"
            fill="#FEF2A6"
            stroke={INK}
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
            stroke={INK}
            strokeWidth="1.7"
          />
          <path
            d="M10.5 21.8h8.5m1.8 0H23m-3.2 2.6H23m-3.2 2.6H23"
            stroke={INK}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </StorybookSvg>
      );

    case "bottle":
      return (
        <StorybookSvg size={size} className={className} kind="bottle">
          <g transform="rotate(32 16 16)">
            {/* Silicone nipple */}
            <path
              d="M14.1 3.3a1.9 1.9 0 0 1 3.8 0v2.1c0 .9.8 1.5 1.6 2h-7c.8-.5 1.6-1.1 1.6-2V3.3Z"
              fill="#F7C59F"
              stroke={INK}
              strokeWidth="1.65"
              strokeLinejoin="round"
            />
            {/* Yellow collar */}
            <rect
              x="10.6"
              y="7.4"
              width="10.8"
              height="3.6"
              rx="1.6"
              fill="#FEF2A6"
              stroke={INK}
              strokeWidth="1.65"
            />
            {/* Bottle upper glass (sky blue) */}
            <path
              d="M10.2 13.4a2.4 2.4 0 0 1 2.4-2.4h6.8a2.4 2.4 0 0 1 2.4 2.4v3.4H10.2v-3.4Z"
              fill="#CDE4F5"
            />
            {/* Bottle lower creamy milk */}
            <path
              d="M10.2 16.8h11.6v8.6a3 3 0 0 1-3 3h-5.6a3 3 0 0 1-3-3v-8.6Z"
              fill="#FFFDF0"
            />
            {/* Bottle outline */}
            <rect
              x="10.2"
              y="11"
              width="11.6"
              height="17.4"
              rx="3"
              stroke={INK}
              strokeWidth="1.65"
            />
            {/* Milk line & measurement ticks */}
            <path
              d="M10.2 16.8h8.1m-0.2 3.1h3.7m-2.7 2.9h2.7m-2.7 2.9h2.7"
              stroke={INK}
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            {/* Glossy shine */}
            <path
              d="M12.7 13.6v2.1"
              stroke="#FFFFFF"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </g>
        </StorybookSvg>
      );

    case "breastfeed":
      return (
        <StorybookSvg size={size} className={className} kind="breastfeed">
          {/* Warm rosy nursing heart */}
          <path
            d="M16 27.2C9.4 22.8 4.8 18.4 4.8 12.9a6.2 6.2 0 0 1 11.2-3.7 6.2 6.2 0 0 1 11.2 3.7c0 5.5-4.6 9.9-11.2 14.3Z"
            fill="#F9C6C9"
            stroke={INK}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Cozy inner golden heart/drop */}
          <path
            d="M16 21.8c-2.6-1.8-4.5-3.6-4.5-5.8a2.6 2.6 0 0 1 4.5-1.7 2.6 2.6 0 0 1 4.5 1.7c0 2.2-1.9 4-4.5 5.8Z"
            fill="#FEF2A6"
            stroke={INK}
            strokeWidth="1.45"
            strokeLinejoin="round"
          />
          {/* Soft shine */}
          <path
            d="M8.5 11.3a3 3 0 0 1 2.2-2.2"
            stroke="#FFFFFF"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </StorybookSvg>
      );

    case "wet":
      return (
        <StorybookSvg size={size} className={className} kind="wet">
          {/* Main bubbly baby-blue droplet */}
          <path
            d="M15.5 4.2C11.1 10.1 7.4 14.3 7.4 19a8.1 8.1 0 1 0 16.2 0c0-4.7-3.7-8.9-8.1-14.8Z"
            fill="#A8D8F5"
            stroke={INK}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Glossy water highlight */}
          <path
            d="M11.6 18.6a4.1 4.1 0 0 0 3.4 4.1"
            stroke="#FFFFFF"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          {/* Playful mini droplet */}
          <circle
            cx="24.6"
            cy="9.2"
            r="2.2"
            fill="#CDE4F5"
            stroke={INK}
            strokeWidth="1.45"
          />
        </StorybookSvg>
      );

    case "diaper":
    case "pup": {
      const tabColor = kind === "pup" ? "#F4C28C" : "#CBEAD9";
      const bandColor = kind === "pup" ? "#FBE3C4" : "#E4F5EC";
      return (
        <StorybookSvg size={size} className={className} kind={kind}>
          {/* Diaper body */}
          <path
            d="M5.2 9.4a2.2 2.2 0 0 1 2.2-2.2h17.2a2.2 2.2 0 0 1 2.2 2.2v4c0 5.9-4.1 10.8-9.7 11.7h-2.2c-5.6-.9-9.7-5.8-9.7-11.7v-4Z"
            fill="#FFFDF0"
            stroke={INK}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Waistband */}
          <path
            d="M5.2 11.4h21.6V9.4a2.2 2.2 0 0 0-2.2-2.2H7.4a2.2 2.2 0 0 0-2.2 2.2v2Z"
            fill={bandColor}
            stroke={INK}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Left & right pastel fastener tabs */}
          <rect
            x="4.2"
            y="11.4"
            width="5.6"
            height="3.4"
            rx="1.7"
            fill={tabColor}
            stroke={INK}
            strokeWidth="1.5"
          />
          <rect
            x="22.2"
            y="11.4"
            width="5.6"
            height="3.4"
            rx="1.7"
            fill={tabColor}
            stroke={INK}
            strokeWidth="1.5"
          />
          {/* Cute little heart/star motif on diaper front */}
          <circle cx="16" cy="18.2" r="2.1" fill="#FEF2A6" stroke={INK} strokeWidth="1.35" />
        </StorybookSvg>
      );
    }

    case "sleep":
      return (
        <StorybookSvg size={size} className={className} kind="sleep">
          {/* Cozy butter-yellow crescent moon */}
          <path
            d="M23.8 18.8a9.2 9.2 0 1 1-11.4-12.5 7.4 7.4 0 0 0 11.4 12.5Z"
            fill="#FEF2A6"
            stroke={INK}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Fluffy baby-blue cloud */}
          <path
            d="M15.4 26.2h9.8a3.2 3.2 0 0 0 .4-6.4 4.2 4.2 0 0 0-8-1.1 3 3 0 0 0-2.2 7.5Z"
            fill="#CDE4F5"
            stroke={INK}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          {/* Tiny twinkling star */}
          <path
            d="M23.2 5.4l.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9.9-2.2Z"
            fill="#F7D774"
            stroke={INK}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </StorybookSvg>
      );

    case "mpasi":
      return (
        <StorybookSvg size={size} className={className} kind="mpasi">
          {/* Baby spoon */}
          <path
            d="M19.8 13.8 24.4 6.6"
            stroke={INK}
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <ellipse
            cx="25.2"
            cy="5.8"
            rx="2.3"
            ry="1.7"
            transform="rotate(-35 25.2 5.8)"
            fill="#FEF2A6"
            stroke={INK}
            strokeWidth="1.5"
          />
          {/* Creamy food mound */}
          <path
            d="M8.2 14.5a7.8 4.4 0 0 1 15.6 0H8.2Z"
            fill="#FFFDF0"
            stroke={INK}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          {/* Cute pastel coral baby bowl */}
          <path
            d="M5.2 14.5h21.6a10.8 10.8 0 0 1-21.6 0Z"
            fill="#F6B092"
            stroke={INK}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Bowl base */}
          <path
            d="M11.6 26.8h8.8"
            stroke={INK}
            strokeWidth="2"
            strokeLinecap="round"
          />
          {/* Decorative yellow stripe */}
          <path
            d="M8.8 18.6h14.4"
            stroke="#FEF2A6"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </StorybookSvg>
      );

    case "medicine":
      return (
        <StorybookSvg size={size} className={className} kind="medicine">
          <g transform="rotate(-42 16 16)">
            {/* Top half (soft coral) */}
            <path
              d="M10.4 16v-5.2a5.6 5.6 0 0 1 11.2 0V16H10.4Z"
              fill="#F8B4B4"
              stroke={INK}
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
            {/* Bottom half (baby blue) */}
            <path
              d="M10.4 16h11.2v5.2a5.6 5.6 0 0 1-11.2 0V16Z"
              fill="#CDE4F5"
              stroke={INK}
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
            {/* Glossy shine */}
            <path
              d="M13.2 10.4v3.4"
              stroke="#FFFFFF"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </g>
        </StorybookSvg>
      );

    case "symptom":
      return (
        <StorybookSvg size={size} className={className} kind="symptom">
          {/* Thermometer body */}
          <path
            d="M19.2 18.6V7.4a3.2 3.2 0 0 0-6.4 0v11.2a5.6 5.6 0 1 0 6.4 0Z"
            fill="#FFFDF0"
            stroke={INK}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          {/* Coral bulb & mercury */}
          <circle cx="16" cy="23.2" r="3.1" fill="#F28B6B" />
          <path
            d="M16 12.8v9.6"
            stroke="#F28B6B"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {/* Little scale ticks */}
          <path
            d="M19.2 9.4h2.2m-2.2 3h1.7m-1.7 3h2.2"
            stroke={INK}
            strokeWidth="1.45"
            strokeLinecap="round"
          />
        </StorybookSvg>
      );

    default:
      return (
        <StorybookSvg size={size} className={className} kind="sparkle">
          {/* Main chunky nursery star */}
          <path
            d="M14.5 5.2 16.9 11.6 23.3 14l-6.4 2.4-2.4 6.4-2.4-6.4L5.7 14l6.4-2.4 2.4-6.4Z"
            fill="#FEF2A6"
            stroke={INK}
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          {/* Secondary rosy star */}
          <path
            d="M23.5 18.8 24.6 21.6 27.4 22.7l-2.8 1.1-1.1 2.8-1.1-2.8-2.8-1.1 2.8-1.1 1.1-2.8Z"
            fill="#F9C6C9"
            stroke={INK}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </StorybookSvg>
      );
  }
}
