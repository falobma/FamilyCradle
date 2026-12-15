export function prefetchJournal() {
  void import("../features/timeline/Journal");
}

export function prefetchHealth() {
  void import("../features/growth/HealthRecords");
}

export function prefetchAiInsights() {
  void import("../features/insights/AiInsights");
}

export function prefetchGrowthTrends() {
  void import("../features/growth/GrowthTrends");
}

export function scheduleIdle(fn: () => void, fallbackMs = 1200): () => void {
  if (typeof window === "undefined") return () => undefined;
  if ("requestIdleCallback" in window) {
    const id = window.requestIdleCallback(fn, { timeout: fallbackMs + 1000 });
    return () => window.cancelIdleCallback(id);
  }
  const timer = globalThis.setTimeout(fn, fallbackMs);
  return () => globalThis.clearTimeout(timer);
}
