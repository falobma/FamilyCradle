import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { toNodeHandler } from "better-auth/node";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import type { Express } from "express";
import { Router } from "express";
import nodemailer from "nodemailer";
import pino from "pino";
import { createApp } from "./app.js";
import { createAuth } from "./auth.js";
import { readEnvironment } from "./config.js";
import { schema } from "./db/schema.js";
import { apiRateLimitMiddleware } from "./middleware/api-rate-limit.js";
import { requireSession } from "./middleware/require-session.js";
import { createFamilyRouter } from "./routes/families.js";
import { createHealthRouter } from "./routes/health.js";
import { createInsightsRouter } from "./routes/insights.js";
import { createInternalJobHandlers } from "./routes/internal.js";
import { createLogRouter } from "./routes/logs.js";
import { createMeRouter } from "./routes/me.js";
import { createReminderRouter } from "./routes/reminders.js";
import { createReportRouter } from "./routes/reports.js";
import { createSyncRouter } from "./routes/sync.js";

function updateCookies(jar: Map<string, string>, response: Response) {
  const headerValues = response.headers.getSetCookie?.() ?? [];
  for (const raw of headerValues) {
    const pair = raw.split(";")[0];
    if (!pair) continue;
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const name = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (val === "") jar.delete(name);
    else jar.set(name, val);
  }
}

function cookieHeader(jar: Map<string, string>) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function waitFor<T>(
  get: () => T | undefined,
  timeoutMs = 5000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = get();
    if (value !== undefined) return value;
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for async event.");
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
  }
}

async function main() {
  const webBuild = resolve(process.cwd(), "apps/web/dist");
  for (const artifact of ["index.html", "sw.js", "manifest.webmanifest"]) {
    assert.ok(
      existsSync(resolve(webBuild, artifact)),
      `Missing built web artifact: ${artifact}. Run npm run build first.`,
    );
  }

  const dbPath = join(tmpdir(), `family-e2e-${randomUUID()}.db`);
  const client = createClient({ url: `file:${dbPath.replaceAll("\\", "/")}` });
  const db = drizzle(client, { schema });
  await client.execute("PRAGMA foreign_keys = ON");
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("./db/migrations", import.meta.url),
    ),
  });

  let delegate: Express | null = null;
  const server = createServer((req, res) => {
    if (!delegate) {
      res.statusCode = 503;
      res.end();
      return;
    }
    delegate(req, res);
  });

  await new Promise<void>((resolvePromise) => {
    server.listen(0, "127.0.0.1", () => resolvePromise());
  });
  const port = (server.address() as AddressInfo).port;
  const origin = `http://127.0.0.1:${port}`;

  try {
    const environment = readEnvironment({
      NODE_ENV: "test",
      PORT: String(port),
      APP_URL: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: "a-development-secret-that-is-at-least-32-bytes",
      TURSO_DATABASE_URL: `file:${dbPath.replaceAll("\\", "/")}`,
      TURSO_AUTH_TOKEN: "development-token",
      SMTP_USER: "familycradle.sender@example.com",
      SMTP_APP_PASSWORD: "development-app-password",
      INTERNAL_JOB_AUDIENCE: "https://example.com/internal/jobs",
      INTERNAL_JOB_SA_EMAIL:
        "familycradle-scheduler@example-project.iam.gserviceaccount.com",
    });

    const logger = pino({ level: "silent" });
    const capturedTexts: string[] = [];
    const jsonTransport = nodemailer.createTransport({ jsonTransport: true });
    const emailTransport = {
      sendMail: async (message: {
        from: string;
        to: string;
        subject: string;
        text: string;
      }) => {
        const info = await jsonTransport.sendMail(message);
        const parsed = JSON.parse(info.message) as { text?: string };
        if (parsed.text) capturedTexts.push(parsed.text);
        return info;
      },
    };

    const auth = createAuth(environment, db, emailTransport, logger);
    const apiRouter = Router();
    const internalJobs = createInternalJobHandlers(db, environment);
    apiRouter.use(createFamilyRouter(db));
    apiRouter.use(createLogRouter(db));
    apiRouter.use(createHealthRouter(db));
    apiRouter.use(
      createInsightsRouter(db, {
        model: environment.AI_MODEL,
        onDemandLimit: 50,
        globalLimit: 200,
      }),
    );
    apiRouter.use(createSyncRouter(db));
    apiRouter.use(createReportRouter(db));
    apiRouter.use(createReminderRouter(db, environment));
    apiRouter.use(createMeRouter(db));

    delegate = createApp({
      appOrigin: environment.APP_URL,
      apiAuthMiddleware: requireSession(auth),
      apiRateLimitMiddleware: apiRateLimitMiddleware(db),
      apiRouter,
      authHandler: toNodeHandler(auth),
      internalPurgeHandler: internalJobs.purge,
      internalReminderHandler: internalJobs.reminders,
      logger,
      checkDatabase: async () => {
        await db.run("SELECT 1");
      },
      isProduction: false,
    });

    const healthz = await fetch(`${origin}/healthz`);
    assert.equal(healthz.status, 200);
    const readyz = await fetch(`${origin}/readyz`);
    assert.equal(readyz.status, 200);

    for (const spaRoute of ["/", "/today", "/health", "/privacy", "/terms"]) {
      const spa = await fetch(`${origin}${spaRoute}`);
      assert.equal(spa.status, 200, `Expected 200 for SPA route ${spaRoute}`);
      assert.equal(
        spa.headers.get("cache-control"),
        "no-cache, no-store, must-revalidate",
      );
      const html = await spa.text();
      assert.ok(
        html.includes('<div id="root">'),
        `Missing root div on ${spaRoute}`,
      );
    }

    for (const asset of ["/manifest.webmanifest", "/sw.js"]) {
      const res = await fetch(`${origin}${asset}`);
      assert.equal(res.status, 200, `Expected 200 for ${asset}`);
      assert.equal(
        res.headers.get("cache-control"),
        "no-cache, no-store, must-revalidate",
      );
    }

    const jar = new Map<string, string>();
    const requestJson = async <T>(
      path: string,
      method = "GET",
      body?: unknown,
    ): Promise<{ status: number; body: T }> => {
      const res = await fetch(`${origin}${path}`, {
        method,
        headers: {
          origin,
          ...(cookieHeader(jar) ? { cookie: cookieHeader(jar) } : {}),
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        redirect: "manual",
      });
      updateCookies(jar, res);
      const data = (await res.json().catch(() => null)) as T;
      return { status: res.status, body: data };
    };

    const email = `smoke-${randomUUID().slice(0, 8)}@example.com`;
    const password = "Smoke-password-12345!";
    const signUp = await requestJson("/api/auth/sign-up/email", "POST", {
      name: "Smoke Bunda",
      email,
      password,
      callbackURL: `${origin}/account?verified=true`,
      termsAccepted: true,
      privacyAccepted: true,
      adultConfirmed: true,
      authorizedCaregiver: true,
    });
    assert.equal(signUp.status, 200);

    const mailText = await waitFor(() => capturedTexts[0]);
    const verifyMatch = mailText.match(/https?:\/\/[^\s]+/);
    assert.ok(verifyMatch, "Expected verification URL in captured email.");
    const verifyRes = await fetch(verifyMatch[0], { redirect: "manual" });
    assert.ok(verifyRes.status >= 200 && verifyRes.status < 400);

    const signIn = await requestJson("/api/auth/sign-in/email", "POST", {
      email,
      password,
    });
    assert.equal(signIn.status, 200);

    const api404 = await requestJson<{ error: { code: string } }>(
      "/api/nonexistent",
    );
    assert.equal(api404.status, 404);
    assert.equal(api404.body.error.code, "NOT_FOUND");

    const meGet = await requestJson<{
      profile: { displayName: string; nightMode: string } | null;
    }>("/api/me");
    assert.equal(meGet.status, 200);
    assert.equal(meGet.body.profile?.nightMode, "auto");

    const mePatch = await requestJson<{
      profile: { displayName: string; nightMode: string };
    }>("/api/me", "PATCH", { displayName: "Bunda Kala", nightMode: "on" });
    assert.equal(mePatch.status, 200);
    assert.equal(mePatch.body.profile.displayName, "Bunda Kala");

    const familyRes = await requestJson<{ id: string }>(
      "/api/families",
      "POST",
      {
        name: "Keluarga Smoke",
        myRole: "mom",
      },
    );
    assert.equal(familyRes.status, 201);
    const familyId = familyRes.body.id;

    const childRes = await requestJson<{ id: string }>(
      `/api/families/${familyId}/children`,
      "POST",
      {
        name: "Kala",
        sex: "female",
        dateOfBirth: "2026-02-01",
        birthWeightG: 3200,
        feedingMode: "mixed",
      },
    );
    assert.equal(childRes.status, 201);
    const childId = childRes.body.id;

    const logId = "019ac600-0000-7000-8000-000000000901";
    const logRes = await requestJson<{ items: Array<{ id: string }> }>(
      `/api/families/${familyId}/logs`,
      "POST",
      {
        id: logId,
        childId,
        type: "bottle",
        startedAt: new Date().toISOString(),
        amountMl: 90,
        details: { milkType: "asip" },
      },
    );
    assert.equal(logRes.status, 201);

    const syncRes = await requestJson<{ items: unknown[]; rev: number }>(
      `/api/families/${familyId}/sync?since=0`,
    );
    assert.equal(syncRes.status, 200);
    assert.ok(syncRes.body.items.length >= 1);

    const healthSummary = await requestJson<{
      milkTarget: { consumedMlToday: number };
    }>(`/api/children/${childId}/health-summary`);
    assert.equal(healthSummary.status, 200);
    assert.equal(healthSummary.body.milkTarget.consumedMlToday, 90);

    const todayParts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
        .formatToParts(new Date())
        .map(({ type, value }) => [type, value]),
    );
    const today = `${todayParts.year}-${todayParts.month}-${todayParts.day}`;
    const pdfRes = await fetch(`${origin}/api/children/${childId}/report.pdf`, {
      method: "POST",
      headers: {
        origin,
        cookie: cookieHeader(jar),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: today,
        to: today,
        language: "en",
        sections: [
          "feeding",
          "sleep",
          "diaper",
          "medicine",
          "growth",
          "vaccines",
        ],
      }),
    });
    assert.equal(pdfRes.status, 200);
    assert.ok(
      pdfRes.headers.get("content-type")?.includes("application/pdf"),
      "Expected PDF content-type",
    );
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString("utf8"), "%PDF-");

    console.log("E2E smoke passed");
  } finally {
    await new Promise<void>((resolvePromise) => {
      server.close(() => resolvePromise());
    });
    client.close();
    try {
      rmSync(dbPath, { force: true, maxRetries: 3, retryDelay: 50 });
    } catch {
      // Windows may keep a transient lock on temp SQLite files.
    }
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
