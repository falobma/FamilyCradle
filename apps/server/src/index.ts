import { toNodeHandler } from "better-auth/node";
import pino from "pino";
import { Router } from "express";
import { createAuth } from "./auth.js";
import { loadEnvironmentFile, readEnvironment } from "./config.js";
import { createEmailTransport } from "./email.js";
import { createApp } from "./app.js";
import { createDatabase } from "./db/client.js";
import { requireSession } from "./middleware/require-session.js";
import { apiRateLimitMiddleware } from "./middleware/api-rate-limit.js";
import { createFamilyRouter } from "./routes/families.js";
import { createLogRouter } from "./routes/logs.js";
import { createHealthRouter } from "./routes/health.js";
import { createInsightsRouter } from "./routes/insights.js";
import { createSyncRouter } from "./routes/sync.js";
import { createInternalJobHandlers } from "./routes/internal.js";
import { createReportRouter } from "./routes/reports.js";
import { createReminderRouter } from "./routes/reminders.js";
import { createScheduleRouter } from "./routes/schedules.js";
import { createMeRouter } from "./routes/me.js";

loadEnvironmentFile();
const environment = readEnvironment();
const logger = pino({ level: environment.LOG_LEVEL });
const database = createDatabase(environment);
const auth = createAuth(
  environment,
  database.db,
  createEmailTransport(environment),
  logger,
);
const apiRouter = Router();
const internalJobs = createInternalJobHandlers(database.db, environment);
apiRouter.use(createFamilyRouter(database.db));
apiRouter.use(createLogRouter(database.db));
apiRouter.use(createHealthRouter(database.db));
apiRouter.use(
  createInsightsRouter(database.db, {
    ...(environment.AI_API_KEY ? { apiKey: environment.AI_API_KEY } : {}),
    model: environment.AI_MODEL,
    onDemandLimit: environment.AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY,
    globalLimit: environment.AI_DAILY_GLOBAL_LIMIT_PER_FAMILY,
  }),
);
apiRouter.use(createSyncRouter(database.db));
apiRouter.use(createReportRouter(database.db));
apiRouter.use(createReminderRouter(database.db, environment));
apiRouter.use(createScheduleRouter(database.db));
apiRouter.use(createMeRouter(database.db));
const app = createApp({
  appOrigin: environment.APP_URL,
  apiAuthMiddleware: requireSession(auth),
  apiRateLimitMiddleware: apiRateLimitMiddleware(database.db),
  apiRouter,
  authHandler: toNodeHandler(auth),
  internalPurgeHandler: internalJobs.purge,
  internalReminderHandler: internalJobs.reminders,
  logger,
  trustedProxies: environment.TRUSTED_PROXIES.split(",")
    .map((proxy) => proxy.trim())
    .filter(Boolean),
  checkDatabase: async () => {
    await database.db.run("SELECT 1");
  },
  isProduction: environment.NODE_ENV === "production",
});

await database.client.execute("PRAGMA foreign_keys = ON");

const server = app.listen(environment.PORT, () => {
  logger.info({ port: environment.PORT }, "FamilyCradle API listening");
});

function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, "Shutting down");
  server.close(() => {
    database.client.close();
    process.exit(0);
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
