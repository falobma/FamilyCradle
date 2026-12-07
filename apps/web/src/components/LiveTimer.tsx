import { useEffect, useState } from "react";

type PauseWindow = {
  startedAt: string;
  endedAt?: string | undefined;
};

export function computeElapsedSeconds(
  startedAt: string,
  status: string,
  pauses: PauseWindow[] | undefined = [],
  nowMs: number,
  segments?: PauseWindow[] | undefined,
): number {
  if (Array.isArray(segments) && segments.length > 0) {
    return segments.reduce((sum, segment) => {
      const startMs = Date.parse(segment.startedAt);
      const endMs = segment.endedAt ? Date.parse(segment.endedAt) : nowMs;
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return sum;
      return sum + Math.max(0, Math.floor((endMs - startMs) / 1000));
    }, 0);
  }
  const startMs = Date.parse(startedAt);
  if (!Number.isFinite(startMs)) return 0;
  const openPause =
    status === "paused" ? pauses.find((pause) => !pause.endedAt) : undefined;
  const effectiveNow = openPause ? Date.parse(openPause.startedAt) : nowMs;
  const wall = Math.max(0, Math.floor((effectiveNow - startMs) / 1000));
  const pausedSec = pauses.reduce((sum, pause) => {
    if (!pause.endedAt) return sum;
    const pauseMs = Date.parse(pause.endedAt) - Date.parse(pause.startedAt);
    return sum + Math.max(0, Math.floor(pauseMs / 1000));
  }, 0);
  return Math.max(0, wall - pausedSec);
}

export function formatElapsedHms(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((part) => String(part).padStart(2, "0")).join(":");
}

export function LiveTimer({
  startedAt,
  status,
  pauses,
  segments,
  serverOffsetMs,
  label,
}: {
  startedAt: string;
  status: string;
  pauses?: PauseWindow[] | undefined;
  segments?: PauseWindow[] | undefined;
  serverOffsetMs: number;
  label?: string | undefined;
}) {
  const [tickNow, setTickNow] = useState(() => Date.now());

  useEffect(() => {
    if (status !== "running") return;
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const elapsed = computeElapsedSeconds(
    startedAt,
    status,
    pauses,
    tickNow + serverOffsetMs,
    segments,
  );
  const minutesElapsed = Math.floor(elapsed / 60);

  return (
    <>
      <span className="journal-timer" aria-live="off">
        {formatElapsedHms(elapsed)}
      </span>
      {status === "running" && (
        <span className="sr-only" aria-live="polite">
          {label ? `${label}: ` : ""}
          {minutesElapsed} min
        </span>
      )}
    </>
  );
}
