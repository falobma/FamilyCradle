type HealthErrorShape = {
  error?: {
    code?: string;
    message?: string;
    details?: { percentChange?: number; days?: number };
  };
};

export class HealthRequestError extends Error {
  readonly code: string;
  readonly details: { percentChange?: number; days?: number } | undefined;

  constructor(
    message: string,
    code: string,
    details?: { percentChange?: number; days?: number },
  ) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const healthGetCache = new Map<string, unknown>();
const inFlightGets = new Map<string, Promise<unknown>>();

export function getCachedHealth<T>(path: string): T | null {
  return (healthGetCache.get(path) as T | undefined) ?? null;
}

export function invalidateHealthCache(prefix?: string) {
  if (!prefix) {
    healthGetCache.clear();
    return;
  }
  for (const key of healthGetCache.keys()) {
    if (key.startsWith(prefix)) {
      healthGetCache.delete(key);
    }
  }
}

export function clearHealthCache() {
  healthGetCache.clear();
  inFlightGets.clear();
}

export async function healthApi<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  if (method === "GET") {
    const existing = inFlightGets.get(path);
    if (existing) {
      return existing as Promise<T>;
    }
    const request = (async () => {
      const response = await fetch(path, {
        method,
        credentials: "same-origin",
      });
      if (!response.ok) {
        const payload = (await response
          .json()
          .catch(() => null)) as HealthErrorShape | null;
        throw new HealthRequestError(
          payload?.error?.message ?? `Request failed (${response.status}).`,
          payload?.error?.code ?? "",
          payload?.error?.details,
        );
      }
      const data =
        response.status === 204
          ? (undefined as T)
          : ((await response.json()) as T);
      healthGetCache.set(path, data);
      return data;
    })().finally(() => {
      inFlightGets.delete(path);
    });
    inFlightGets.set(path, request);
    return request;
  }

  const options: RequestInit = { method, credentials: "same-origin" };
  if (body !== undefined) {
    options.headers = { "content-type": "application/json" };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  if (!response.ok) {
    const payload = (await response
      .json()
      .catch(() => null)) as HealthErrorShape | null;
    throw new HealthRequestError(
      payload?.error?.message ?? `Request failed (${response.status}).`,
      payload?.error?.code ?? "",
      payload?.error?.details,
    );
  }
  const childMatch = /^(\/api\/children\/[^/]+)/.exec(path);
  invalidateHealthCache(childMatch?.[1]);
  return response.status === 204
    ? (undefined as T)
    : ((await response.json()) as T);
}
