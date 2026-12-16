import { useEffect, useState } from "react";
import {
  fetchChildPhotoDataUrl,
  getCachedChildPhoto,
} from "../lib/child-photo";

export type AvatarChild = {
  id: string;
  name: string;
  sex: "male" | "female";
  avatar?: string;
  color?: string;
  hasPhoto?: boolean;
  photoUpdatedAt?: string | null;
};

function defaultPresetForChild(child: AvatarChild): string {
  if (child.avatar && child.avatar !== "initials") return child.avatar;
  return child.sex === "female" ? "baby_girl_buns" : "baby_boy_curl";
}

function BabySvg({ preset }: { preset: string }) {
  switch (preset) {
    case "baby_girl_buns":
      return (
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="child-avatar-svg"
        >
          <circle cx="32" cy="32" r="32" fill="#FDE7EF" />
          {/* Two cute buns */}
          <circle cx="17" cy="20" r="7.5" fill="#46332D" />
          <circle cx="47" cy="20" r="7.5" fill="#46332D" />
          {/* Little sparkle pin */}
          <path
            d="M46 14l1.2 2.4 2.4 1.2-2.4 1.2-1.2 2.4-1.2-2.4-2.4-1.2 2.4-1.2z"
            fill="#F9D56E"
          />
          {/* Hair cap */}
          <path d="M16 33c0-11 7-18 16-18s16 7 16 18z" fill="#46332D" />
          {/* Ears */}
          <circle cx="16.5" cy="36" r="4" fill="#F4C7A6" />
          <circle cx="47.5" cy="36" r="4" fill="#F4C7A6" />
          {/* Face */}
          <circle cx="32" cy="36" r="15.5" fill="#FAD2B4" />
          {/* Bangs */}
          <path
            d="M17.5 31c3-6 9-9 14.5-9s11.5 3 14.5 9c-4.5-2.5-9-3.5-14.5-3.5S22 28.5 17.5 31z"
            fill="#46332D"
          />
          {/* Cheeks */}
          <circle cx="22.5" cy="39.5" r="2.8" fill="#F59EAE" opacity="0.65" />
          <circle cx="41.5" cy="39.5" r="2.8" fill="#F59EAE" opacity="0.65" />
          {/* Eyes */}
          <circle cx="26" cy="35.5" r="2.1" fill="#3A2823" />
          <circle cx="38" cy="35.5" r="2.1" fill="#3A2823" />
          {/* Smile */}
          <path
            d="M28.5 41.5c1.5 2 5.5 2 7 0"
            fill="none"
            stroke="#3A2823"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case "baby_boy_curl":
      return (
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="child-avatar-svg"
        >
          <circle cx="32" cy="32" r="32" fill="#E3F2EC" />
          {/* Ears */}
          <circle cx="16.5" cy="36" r="4" fill="#F2C4A2" />
          <circle cx="47.5" cy="36" r="4" fill="#F2C4A2" />
          {/* Face */}
          <circle cx="32" cy="36" r="16" fill="#FAD2B4" />
          {/* Cute top curl */}
          <path
            d="M27 20c0-4.5 5-7 8.5-4.5 2.5 1.8 1.5 5.8-2 6.2-2 .2-3-1.2-2-2.5"
            fill="none"
            stroke="#46332D"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M21 24c4-3 18-3 22 0"
            fill="none"
            stroke="#46332D"
            strokeWidth="4"
            strokeLinecap="round"
          />
          {/* Cheeks */}
          <circle cx="22.5" cy="39.5" r="2.8" fill="#F3A69E" opacity="0.6" />
          <circle cx="41.5" cy="39.5" r="2.8" fill="#F3A69E" opacity="0.6" />
          {/* Eyes */}
          <circle cx="26" cy="35.5" r="2.1" fill="#3A2823" />
          <circle cx="38" cy="35.5" r="2.1" fill="#3A2823" />
          {/* Smile */}
          <path
            d="M28 41.5c1.8 2.2 6.2 2.2 8 0"
            fill="none"
            stroke="#3A2823"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case "baby_sunny":
      return (
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="child-avatar-svg"
        >
          <circle cx="32" cy="32" r="32" fill="#FFF3D1" />
          <circle cx="16.5" cy="36" r="4" fill="#F2C4A2" />
          <circle cx="47.5" cy="36" r="4" fill="#F2C4A2" />
          <circle cx="32" cy="35" r="16" fill="#FAD4B6" />
          {/* Tuft */}
          <path
            d="M29 19c2-4 5-4 6 0M33 19c3-3 6-1 5 2"
            fill="none"
            stroke="#5B3F34"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          {/* Happy squinting eyes */}
          <path
            d="M23.5 34.5c1-1.8 3.5-1.8 4.5 0M36 34.5c1-1.8 3.5-1.8 4.5 0"
            fill="none"
            stroke="#3A2823"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="22" cy="39" r="3" fill="#F59EAE" opacity="0.65" />
          <circle cx="42" cy="39" r="3" fill="#F59EAE" opacity="0.65" />
          <path
            d="M27.5 40.5c2 3 7 3 9 0"
            fill="none"
            stroke="#3A2823"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case "baby_sleepy":
      return (
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="child-avatar-svg"
        >
          <circle cx="32" cy="32" r="32" fill="#EAE6FA" />
          <circle cx="16.5" cy="36" r="4" fill="#F2C4A2" />
          <circle cx="47.5" cy="36" r="4" fill="#F2C4A2" />
          <circle cx="32" cy="36" r="16" fill="#FAD4B6" />
          {/* Sleepy cap */}
          <path
            d="M17 31c1-10 8-16 15-16s14 6 15 16c-5-2.5-25-2.5-30 0z"
            fill="#8E7CC3"
          />
          <circle cx="46" cy="18" r="3.5" fill="#F9E596" />
          {/* Closed eyes */}
          <path
            d="M23.5 36c1.2 1.6 3.5 1.6 4.7 0M35.8 36c1.2 1.6 3.5 1.6 4.7 0"
            fill="none"
            stroke="#3A2823"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="22" cy="39.5" r="2.6" fill="#F59EAE" opacity="0.55" />
          <circle cx="42" cy="39.5" r="2.6" fill="#F59EAE" opacity="0.55" />
          <circle cx="32" cy="42" r="1.8" fill="#D98282" />
        </svg>
      );
    case "baby_sprout":
      return (
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="child-avatar-svg"
        >
          <circle cx="32" cy="32" r="32" fill="#E3F4E1" />
          <path d="M32 20c0-5 5-8 9-7-1 4-4 7-9 7z" fill="#63A36B" />
          <path d="M32 20c0-4-4-7-8-6 1 3 4 6 8 6z" fill="#7EC086" />
          <circle cx="16.5" cy="36" r="4" fill="#F2C4A2" />
          <circle cx="47.5" cy="36" r="4" fill="#F2C4A2" />
          <circle cx="32" cy="36" r="16" fill="#FAD4B6" />
          <circle cx="26" cy="35.5" r="2.1" fill="#3A2823" />
          <circle cx="38" cy="35.5" r="2.1" fill="#3A2823" />
          <circle cx="22" cy="39.5" r="2.8" fill="#F59EAE" opacity="0.6" />
          <circle cx="42" cy="39.5" r="2.8" fill="#F59EAE" opacity="0.6" />
          <path
            d="M28.5 41.5c1.6 2 5.4 2 7 0"
            fill="none"
            stroke="#3A2823"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return null;
  }
}

export function ChildAvatar({
  child,
  size = 40,
  className = "",
  previewPreset,
  previewPhotoUrl,
}: {
  child: AvatarChild;
  size?: number;
  className?: string;
  previewPreset?: string;
  previewPhotoUrl?: string | null;
}) {
  const effectivePreset = previewPreset ?? defaultPresetForChild(child);
  const shouldFetchPhoto =
    !previewPhotoUrl &&
    effectivePreset === "photo" &&
    Boolean(child.hasPhoto || child.avatar === "photo");

  const cacheKey = `${child.id}:${child.photoUpdatedAt ?? "v0"}`;
  const [fetched, setFetched] = useState<{
    key: string;
    url: string | null;
  } | null>(null);

  useEffect(() => {
    if (!shouldFetchPhoto) return;
    let cancelled = false;
    void fetchChildPhotoDataUrl(child.id, child.photoUpdatedAt).then((url) => {
      if (!cancelled) setFetched({ key: cacheKey, url });
    });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, child.id, child.photoUpdatedAt, shouldFetchPhoto]);

  const initial = (child.name.trim()[0] ?? "B").toUpperCase();
  const displayUrl =
    previewPhotoUrl ??
    (shouldFetchPhoto
      ? fetched?.key === cacheKey
        ? fetched.url
        : (getCachedChildPhoto(cacheKey) ?? null)
      : null);

  return (
    <span
      className={`child-avatar-frame ${className}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {effectivePreset === "photo" && displayUrl ? (
        <img
          src={displayUrl}
          alt={child.name}
          className="child-avatar-img"
          width={size}
          height={size}
        />
      ) : effectivePreset === "initials" ? (
        <span
          className="child-avatar-initials"
          style={{ fontSize: Math.max(13, Math.round(size * 0.42)) }}
        >
          {initial}
        </span>
      ) : (
        <BabySvg
          preset={
            effectivePreset === "photo"
              ? child.sex === "female"
                ? "baby_girl_buns"
                : "baby_boy_curl"
              : effectivePreset
          }
        />
      )}
    </span>
  );
}
