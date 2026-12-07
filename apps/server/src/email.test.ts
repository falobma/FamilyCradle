import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { toNodeHandler } from "better-auth/node";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import nodemailer from "nodemailer";
import pino from "pino";
import request from "supertest";
import { createApp } from "./app.js";
import { createAuth } from "./auth.js";
import { readEnvironment } from "./config.js";
import { schema } from "./db/schema.js";
import { createEmailTransport } from "./email.js";
import { requireSession } from "./middleware/require-session.js";

const environment = readEnvironment({
  NODE_ENV: "test",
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

type CapturedMail = {
  from?: { address?: string; name?: string };
  to?: Array<{ address?: string }>;
  subject?: string;
  text?: string;
};

const databasePath = join(tmpdir(), `family-email-${randomUUID()}.db`);
const client = createClient({
  url: `file:${databasePath.replaceAll("\\", "/")}`,
});
const database = drizzle(client, { schema });
const capturedMails: CapturedMail[] = [];
const jsonTransport = nodemailer.createTransport({ jsonTransport: true });

const emailTransport = {
  sendMail: async (message: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }) => {
    const info = await jsonTransport.sendMail(message);
    capturedMails.push(JSON.parse(info.message) as CapturedMail);
    return info;
  },
};

const logger = pino({ level: "silent" });
const auth = createAuth(environment, database, emailTransport, logger);
const app = createApp({
  appOrigin: environment.APP_URL,
  apiAuthMiddleware: requireSession(auth),
  authHandler: toNodeHandler(auth),
  checkDatabase: async () => undefined,
  logger,
});

beforeAll(async () => {
  await migrate(database, {
    migrationsFolder: fileURLToPath(
      new URL("./db/migrations", import.meta.url),
    ),
  });
});

afterAll(async () => {
  await client.close();
});

describe("SMTP email configuration & localization", () => {
  it("configures Gmail SMTP over TLS port 465 with environment credentials", () => {
    const transporter = createEmailTransport(environment);
    expect(transporter.options).toMatchObject({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: environment.SMTP_USER,
        pass: environment.SMTP_APP_PASSWORD,
      },
    });
  });

  it("delivers sanitized English and Indonesian verification/reset emails without credential leaks", async () => {
    capturedMails.length = 0;

    const signUpId = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", environment.APP_URL)
      .set("Accept-Language", "id")
      .send({
        name: "Bunda Uji",
        email: "uji-id@example.com",
        password: "A-strong-password-123",
        termsAccepted: true,
        privacyAccepted: true,
        adultConfirmed: true,
        authorizedCaregiver: true,
      });
    expect(signUpId.status).toBe(200);

    await viWaitFor(() => capturedMails.length >= 1);
    const idVerifyMail = capturedMails[0]!;
    expect(idVerifyMail.subject).toBe("Verifikasi email FamilyCradle");
    expect(idVerifyMail.to?.[0]?.address).toBe("uji-id@example.com");
    expect(idVerifyMail.text).toContain(environment.APP_URL);
    expect(idVerifyMail.text).not.toContain(environment.SMTP_APP_PASSWORD);

    const signUpEn = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", environment.APP_URL)
      .set("Accept-Language", "en")
      .send({
        name: "Parent Test",
        email: "test-en@example.com",
        password: "A-strong-password-123",
        termsAccepted: true,
        privacyAccepted: true,
        adultConfirmed: true,
        authorizedCaregiver: true,
      });
    expect(signUpEn.status).toBe(200);

    await viWaitFor(() => capturedMails.length >= 2);
    const enVerifyMail = capturedMails[1]!;
    expect(enVerifyMail.subject).toBe("Verify your FamilyCradle email");
    expect(enVerifyMail.text).toContain(`${environment.APP_URL}/api/auth/`);

    await request(app)
      .post("/api/auth/request-password-reset")
      .set("Origin", environment.APP_URL)
      .set("Accept-Language", "id")
      .send({
        email: "uji-id@example.com",
        redirectTo: `${environment.APP_URL}/reset-password`,
      });
    await viWaitFor(() => capturedMails.length >= 3);
    const resetMail = capturedMails[2]!;
    expect(resetMail.subject).toBe("Atur ulang kata sandi FamilyCradle");
    expect(resetMail.text).toContain(
      encodeURIComponent(`${environment.APP_URL}/reset-password`),
    );
  });
});

async function viWaitFor(condition: () => boolean, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for async email capture.");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
