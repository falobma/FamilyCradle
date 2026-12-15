import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearOfflineCache,
  enqueueMutation,
  flushOutbox,
  isRetryableFailure,
  listPendingMutations,
  loadFamilySnapshot,
  loadSessionSnapshot,
  mergeOptimisticRecords,
  saveFamilySnapshot,
  saveSessionSnapshot,
} from "./offlineCache";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("offlineCache", () => {
  beforeEach(async () => {
    await clearOfflineCache();
  });

  it("persists session and merged family snapshots and wipes them cleanly on sign-out", async () => {
    await saveSessionSnapshot({
      user: { id: "u1", name: "Bunda", email: "bunda@example.com" },
      families: [{ id: "fam-1", name: "Keluarga Kala", role: "mom" }],
      activeFamilyId: "fam-1",
    });

    const session = await loadSessionSnapshot();
    expect(session?.user.name).toBe("Bunda");
    expect(session?.activeFamilyId).toBe("fam-1");

    await saveFamilySnapshot("fam-1", {
      familyDetails: { id: "fam-1", name: "Keluarga Kala" },
      rev: 3,
    });
    await saveFamilySnapshot("fam-1", {
      entries: [{ id: "e1", type: "bottle" }],
      rev: 5,
    });

    const fam = await loadFamilySnapshot("fam-1");
    expect(fam?.familyDetails).toEqual({ id: "fam-1", name: "Keluarga Kala" });
    expect(fam?.entries).toEqual([{ id: "e1", type: "bottle" }]);
    expect(fam?.rev).toBe(5);

    await clearOfflineCache();
    expect(await loadSessionSnapshot()).toBeNull();
    expect(await loadFamilySnapshot("fam-1")).toBeNull();
  });

  it("queues mutations FIFO, retries after cold-start 503/network failures, and drops permanent 400s without blocking", async () => {
    await enqueueMutation({
      id: "m1",
      familyId: "fam-1",
      url: "/api/families/fam-1/logs",
      method: "POST",
      body: { id: "m1", type: "bottle" },
      createdAt: 1000,
    });
    await enqueueMutation({
      id: "m2",
      familyId: "fam-1",
      url: "/api/families/fam-1/schedule-checks",
      method: "POST",
      body: { id: "m2", kind: "feeding" },
      createdAt: 2000,
    });

    // Simulate Cloud Run cold start 503 -> stops FIFO flush and keeps both items queued
    const coldStartFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "Starting up" } }, 503));

    const firstAttempt = await flushOutbox({
      familyId: "fam-1",
      fetchImpl: coldStartFetch,
    });
    expect(firstAttempt).toEqual({
      flushed: 0,
      remaining: 2,
      dropped: [],
      unauthorized: false,
      networkError: true,
    });
    const afterRetry = await listPendingMutations("fam-1");
    expect(afterRetry[0]?.attempts).toBe(1);
    expect(afterRetry[0]?.lastError).toBe("Starting up");

    // Server wakes up: m1 succeeds, m2 returns 400 validation error -> m1 flushed, m2 dropped
    const recoveredFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "m1" }] }, 201))
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "Invalid check time" } }, 400),
      );

    const secondAttempt = await flushOutbox({
      familyId: "fam-1",
      fetchImpl: recoveredFetch,
    });
    expect(secondAttempt).toEqual({
      flushed: 1,
      remaining: 0,
      dropped: [{ id: "m2", status: 400, message: "Invalid check time" }],
      unauthorized: false,
      networkError: false,
    });
    expect(await listPendingMutations("fam-1")).toHaveLength(0);
  });

  it("pauses outbox without losing items when session expires (401)", async () => {
    await enqueueMutation({
      id: "m-auth",
      familyId: "fam-1",
      url: "/api/families/fam-1/logs",
      method: "POST",
      body: { id: "m-auth" },
    });

    const expiredFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({}, 401));

    const result = await flushOutbox({ fetchImpl: expiredFetch });
    expect(result.unauthorized).toBe(true);
    expect(result.remaining).toBe(1);
  });

  it("merges optimistic pending records without duplicating already-synced server rows", () => {
    const serverEntries = [{ id: "synced-1", type: "bottle" }];
    const pending = [
      {
        id: "synced-1",
        familyId: "fam-1",
        url: "/api/families/fam-1/logs",
        method: "POST" as const,
        createdAt: 1000,
        attempts: 0,
        lastError: null,
        optimistic: {
          kind: "log" as const,
          record: { id: "synced-1", type: "bottle" },
        },
      },
      {
        id: "local-2",
        familyId: "fam-1",
        url: "/api/families/fam-1/logs",
        method: "POST" as const,
        createdAt: 2000,
        attempts: 0,
        lastError: null,
        optimistic: {
          kind: "log" as const,
          record: { id: "local-2", type: "diaper" },
        },
      },
    ];

    const merged = mergeOptimisticRecords(serverEntries, pending, "log");
    expect(merged).toEqual([
      { id: "local-2", type: "diaper" },
      { id: "synced-1", type: "bottle" },
    ]);
    expect(isRetryableFailure(null)).toBe(true);
    expect(isRetryableFailure(503)).toBe(true);
    expect(isRetryableFailure(400)).toBe(false);
  });
});
