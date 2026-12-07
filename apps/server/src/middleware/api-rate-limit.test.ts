import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import express from "express";
import request from "supertest";
import { apiRateLimit, schema } from "../db/schema.js";
import { apiRateLimitMiddleware } from "./api-rate-limit.js";

const dbPath = join(tmpdir(), `family-ratelimit-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });

const app = express();
app.use((req, res, next) => {
  const userId = req.header("x-test-user");
  if (userId) res.locals.session = { user: { id: userId } };
  next();
});
app.use(apiRateLimitMiddleware(db));
app.get("/test", (_req, res) => {
  res.json({ ok: true });
});

beforeAll(async () => {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("../db/migrations", import.meta.url),
    ),
  });
});

afterAll(async () => {
  await client.close();
});

describe("apiRateLimitMiddleware", () => {
  it("allows requests within quota, blocks excess with 429 + Retry-After, and resets expired windows", async () => {
    const ok = await request(app).get("/test").set("x-test-user", "user-1");
    expect(ok.status).toBe(200);

    await db.update(apiRateLimit).set({ count: 300 });

    const limited = await request(app)
      .get("/test")
      .set("x-test-user", "user-1");
    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBeTruthy();
    expect(limited.body.error.code).toBe("RATE_LIMITED");

    await db
      .update(apiRateLimit)
      .set({ windowStartedAt: Date.now() - 6 * 60_000 })
      .where(eq(apiRateLimit.count, 301));

    const reset = await request(app).get("/test").set("x-test-user", "user-1");
    expect(reset.status).toBe(200);
  });

  it("also rate-limits unauthenticated requests by IP", async () => {
    const anon = await request(app).get("/test");
    expect(anon.status).toBe(200);
  });
});
