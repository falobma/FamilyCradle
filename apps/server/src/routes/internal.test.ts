import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { OAuth2Client } from "google-auth-library";
import pino from "pino";
import request from "supertest";
import { createApp } from "../app.js";
import { readEnvironment } from "../config.js";
import { schema } from "../db/schema.js";
import { createInternalJobHandlers } from "./internal.js";

const dbPath = join(tmpdir(), `family-internal-${randomUUID()}.db`);
const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
const db = drizzle(client, { schema });

const env = readEnvironment({
  APP_URL: "http://localhost:5173",
  BETTER_AUTH_URL: "http://localhost:5173",
  BETTER_AUTH_SECRET: "a-development-secret-that-is-at-least-32-bytes",
  TURSO_DATABASE_URL: "libsql://familycradle-dev-example.turso.io",
  TURSO_AUTH_TOKEN: "development-token",
  SMTP_USER: "familycradle.sender@example.com",
  SMTP_APP_PASSWORD: "development-app-password",
  INTERNAL_JOB_AUDIENCE: "https://example.com/internal/jobs",
  INTERNAL_JOB_SA_EMAIL:
    "familycradle-scheduler@example-project.iam.gserviceaccount.com",
});

const internalHandlers = createInternalJobHandlers(db, env);
const app = createApp({
  appOrigin: env.APP_URL,
  checkDatabase: async () => undefined,
  internalPurgeHandler: internalHandlers.purge,
  internalReminderHandler: internalHandlers.reminders,
  logger: pino({ level: "silent" }),
});

beforeAll(async () => {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("../db/migrations", import.meta.url),
    ),
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await client.close();
});

describe("internal Cloud Scheduler endpoints", () => {
  it("rejects missing or invalid OIDC bearer tokens with structured 401 errors", async () => {
    const missing = await request(app).post("/internal/jobs/purge");
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe("UNAUTHENTICATED");

    vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValueOnce({
      getPayload: () => ({
        aud: env.INTERNAL_JOB_AUDIENCE,
        email: "wrong@example.com",
        email_verified: true,
      }),
    } as never);

    const wrongEmail = await request(app)
      .post("/internal/jobs/purge")
      .set("Authorization", "Bearer fake-token");
    expect(wrongEmail.status).toBe(401);
  });

  it("executes purge and reminders when OIDC claims match", async () => {
    vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValue({
      getPayload: () => ({
        aud: env.INTERNAL_JOB_AUDIENCE,
        email: env.INTERNAL_JOB_SA_EMAIL,
        email_verified: true,
      }),
    } as never);

    const purge = await request(app)
      .post("/internal/jobs/purge")
      .set("Authorization", "Bearer valid-token");
    expect(purge.status).toBe(200);
    expect(purge.body).toMatchObject({ purgedFamilies: 0, purgedLogs: 0 });

    const reminders = await request(app)
      .post("/internal/jobs/reminders")
      .set("Authorization", "Bearer valid-token");
    expect(reminders.status).toBe(200);
    expect(reminders.body).toMatchObject({ status: "disabled", sent: 0 });
  });
});
