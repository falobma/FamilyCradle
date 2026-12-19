import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import pino from "pino";
import type { Logger } from "pino";
import { loadEnvironmentFile, readEnvironment } from "./config.js";
import type { Environment } from "./config.js";

function devLanOrigins(env: Environment): string[] {
  if (env.NODE_ENV !== "development") return [];
  const appUrl = new URL(env.APP_URL);
  if (appUrl.hostname !== "localhost" && appUrl.hostname !== "127.0.0.1") {
    return [];
  }
  const origins = new Set<string>();
  const portSuffix = appUrl.port ? `:${appUrl.port}` : "";
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && !entry.internal) {
        origins.add(`${appUrl.protocol}//${entry.address}${portSuffix}`);
      }
    }
  }
  return [...origins];
}

if (process.env.NODE_ENV !== "production") {
  loadEnvironmentFile();
}
const environment = readEnvironment();
const logger = pino({ level: environment.LOG_LEVEL });

async function initApi(env: Environment, log: Logger) {
  const [
    { toNodeHandler },
    { Router },
    { createAuth },
    { createEmailTransport },
    { createApp },
    { createDatabase },
    { requireSession },
    { apiRateLimitMiddleware },
    { createFamilyRouter },
    { createLogRouter },
    { createHealthRouter },
    { createInsightsRouter },
    { createCurhatRouter },
    { createSyncRouter },
    { createInternalJobHandlers },
    { createReportRouter },
    { createReminderRouter },
    { createScheduleRouter },
    { createMedicinePlanRouter },
    { createMeRouter },
    { createSupportRouter, getPublicSupportConfig },
    { createAdminRouter, getSystemBanner },
    { enforceActiveFamilyMiddleware },
    { parseSuperAdminEmails },
  ] = await Promise.all([
    import("better-auth/node"),
    import("express"),
    import("./auth.js"),
    import("./email.js"),
    import("./app.js"),
    import("./db/client.js"),
    import("./middleware/require-session.js"),
    import("./middleware/api-rate-limit.js"),
    import("./routes/families.js"),
    import("./routes/logs.js"),
    import("./routes/health.js"),
    import("./routes/insights.js"),
    import("./routes/curhat.js"),
    import("./routes/sync.js"),
    import("./routes/internal.js"),
    import("./routes/reports.js"),
    import("./routes/reminders.js"),
    import("./routes/schedules.js"),
    import("./routes/medicines.js"),
    import("./routes/me.js"),
    import("./routes/support.js"),
    import("./routes/admin.js"),
    import("./account-control.js"),
    import("./super-admin.js"),
  ]);

  const database = createDatabase(env);
  if (env.TURSO_DATABASE_URL.startsWith("file:")) {
    await database.client.execute("PRAGMA foreign_keys = ON");
  }

  const extraDevOrigins = devLanOrigins(env);
  if (extraDevOrigins.length > 0) {
    log.info(
      { origins: extraDevOrigins },
      "Allowing local network origins in development mode",
    );
  }
  const auth = createAuth(
    env,
    database.db,
    createEmailTransport(env),
    log,
    extraDevOrigins,
  );
  const apiRouter = Router();
  const internalJobs = createInternalJobHandlers(database.db, env);
  apiRouter.use(enforceActiveFamilyMiddleware(database.db));
  apiRouter.use(createFamilyRouter(database.db));
  apiRouter.use(createLogRouter(database.db));
  apiRouter.use(createHealthRouter(database.db));
  apiRouter.use(
    createInsightsRouter(database.db, {
      ...(env.AI_API_KEY ? { apiKey: env.AI_API_KEY } : {}),
      model: env.AI_MODEL,
      onDemandLimit: env.AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY,
      globalLimit: env.AI_DAILY_GLOBAL_LIMIT_PER_FAMILY,
      weeklyLimit: env.AI_WEEKLY_LIMIT_PER_FAMILY,
    }),
  );
  apiRouter.use(
    createCurhatRouter(database.db, {
      ...(env.AI_API_KEY ? { apiKey: env.AI_API_KEY } : {}),
      model: env.AI_MODEL,
      onDemandLimit: env.AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY,
      globalLimit: env.AI_DAILY_GLOBAL_LIMIT_PER_FAMILY,
    }),
  );
  apiRouter.use(createSyncRouter(database.db));
  apiRouter.use(createReportRouter(database.db));
  apiRouter.use(createReminderRouter(database.db, env));
  const superAdminEmails = parseSuperAdminEmails(env.SUPER_ADMIN_EMAILS);
  apiRouter.use(createScheduleRouter(database.db));
  apiRouter.use(createMedicinePlanRouter(database.db));
  apiRouter.use(createMeRouter(database.db, { superAdminEmails }));
  apiRouter.use(createSupportRouter(database.db));
  apiRouter.use(
    createAdminRouter(database.db, {
      superAdminEmails,
      aiDefaults: {
        dailyOnDemandLimit: env.AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY,
        dailyGlobalLimit: env.AI_DAILY_GLOBAL_LIMIT_PER_FAMILY,
        weeklyInsightLimit: env.AI_WEEKLY_LIMIT_PER_FAMILY,
      },
    }),
  );

  const app = createApp({
    appOrigin: env.APP_URL,
    extraAllowedOrigins: extraDevOrigins,
    apiAuthMiddleware: requireSession(auth, database.db),
    apiRateLimitMiddleware: apiRateLimitMiddleware(database.db),
    apiRouter,
    authHandler: toNodeHandler(auth),
    getAnnouncementBanner: () => getSystemBanner(database.db),
    getSupportConfig: () => getPublicSupportConfig(database.db),
    googleAuthEnabled: Boolean(
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
    ),
    internalPurgeHandler: internalJobs.purge,
    internalReminderHandler: internalJobs.reminders,
    logger: log,
    trustedProxies: env.TRUSTED_PROXIES.split(",")
      .map((proxy) => proxy.trim())
      .filter(Boolean),
    checkDatabase: async () => {
      await database.db.run("SELECT 1");
    },
    isProduction: env.NODE_ENV === "production",
  });

  return { app, database };
}

const apiReady = initApi(environment, logger);
apiReady.catch((error: unknown) => {
  logger.fatal({ err: error }, "Failed to initialize FamilyCradle API");
  process.exit(1);
});

const server = createServer((request, response) => {
  if (request.method === "GET" && request.url === "/healthz") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end('{"status":"ok"}');
    return;
  }
  void apiReady.then(({ app }) => {
    app(request, response);
  });
});

server.listen(environment.PORT, () => {
  logger.info({ port: environment.PORT }, "FamilyCradle API listening");
});

function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, "Shutting down");
  server.close(() => {
    void apiReady
      .then(({ database }) => database.client.close())
      .finally(() => process.exit(0));
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
