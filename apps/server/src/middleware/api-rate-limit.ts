import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { RequestHandler } from "express";
import type { createDatabase } from "../db/client.js";
import { apiRateLimit } from "../db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];
const WINDOW_MS = 5 * 60 * 1000;
const MAX_REQUESTS = 300;

export function apiRateLimitMiddleware(db: Database): RequestHandler {
  return async (request, response, next) => {
    const session = response.locals.session as
      { user?: { id?: unknown } } | undefined;
    const userId = session?.user?.id;
    const scope =
      typeof userId === "string"
        ? `user:${userId}`
        : `ip:${request.ip ?? request.socket.remoteAddress ?? "unknown"}`;

    const now = Date.now();
    const resetBefore = now - WINDOW_MS;
    const key = createHash("sha256").update(scope).digest("hex");
    try {
      const [record] = await db
        .insert(apiRateLimit)
        .values({ key, count: 1, windowStartedAt: now })
        .onConflictDoUpdate({
          target: apiRateLimit.key,
          set: {
            count: sql`CASE WHEN ${apiRateLimit.windowStartedAt} <= ${resetBefore} THEN 1 ELSE ${apiRateLimit.count} + 1 END`,
            windowStartedAt: sql`CASE WHEN ${apiRateLimit.windowStartedAt} <= ${resetBefore} THEN ${now} ELSE ${apiRateLimit.windowStartedAt} END`,
          },
        })
        .returning({
          count: apiRateLimit.count,
          startedAt: apiRateLimit.windowStartedAt,
        });

      if (!record || record.count > MAX_REQUESTS) {
        const retryAfter = Math.max(
          1,
          Math.ceil(
            (record ? record.startedAt + WINDOW_MS - now : WINDOW_MS) / 1000,
          ),
        );
        response.setHeader("Retry-After", String(retryAfter));
        response.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Try again later.",
          },
        });
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
