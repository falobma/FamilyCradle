import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import type { IncomingMessage } from "node:http";
import type { RequestHandler } from "express";
import type { Router } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";

export interface AppDependencies {
  appOrigin: string;
  extraAllowedOrigins?: string[];
  checkDatabase: () => Promise<void>;
  apiAuthMiddleware?: RequestHandler;
  apiRateLimitMiddleware?: RequestHandler;
  apiRouter?: Router;
  authHandler?: RequestHandler;
  getAnnouncementBanner?: () => Promise<{ enabled: boolean } | null>;
  getSupportConfig?: () => Promise<Record<string, unknown> | null>;
  googleAuthEnabled?: boolean;
  internalPurgeHandler?: RequestHandler;
  internalReminderHandler?: RequestHandler;
  isProduction?: boolean;
  logger?: Logger;
  trustedProxies?: string[];
}

export function createApp({
  appOrigin,
  extraAllowedOrigins = [],
  checkDatabase,
  apiAuthMiddleware,
  apiRateLimitMiddleware,
  apiRouter,
  authHandler,
  getAnnouncementBanner,
  getSupportConfig,
  googleAuthEnabled = false,
  internalPurgeHandler,
  internalReminderHandler,
  isProduction = false,
  logger,
  trustedProxies = [],
}: AppDependencies) {
  const app = express();
  const allowedAppOrigins = new Set([
    new URL(appOrigin).origin,
    ...extraAllowedOrigins.map((origin) => new URL(origin).origin),
  ]);
  if (trustedProxies.length > 0) {
    app.set("trust proxy", trustedProxies);
  }
  const requestLoggerOptions = {
    serializers: {
      req: (request: IncomingMessage) => ({
        method: request.method,
        url: request.url?.split("?")[0],
      }),
    },
  };

  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          frameAncestors: ["'none'"],
          imgSrc: ["'self'", "data:"],
          mediaSrc: ["'self'", "data:", "blob:"],
          objectSrc: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          upgradeInsecureRequests: isProduction ? [] : null,
        },
      },
      hsts: isProduction ? {} : false,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    }),
  );
  app.use(
    logger
      ? pinoHttp({ ...requestLoggerOptions, logger })
      : pinoHttp(requestLoggerOptions),
  );
  if (authHandler) {
    app.all("/api/auth/*", authHandler);
  }
  app.get("/api/auth-providers", (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.status(200).json({ google: googleAuthEnabled });
  });
  app.get("/api/announcement", async (_request, response, next) => {
    try {
      response.setHeader("Cache-Control", "no-store");
      const banner = getAnnouncementBanner
        ? await getAnnouncementBanner()
        : null;
      response.status(200).json({
        banner: banner && banner.enabled ? banner : null,
      });
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/support-config", async (_request, response, next) => {
    try {
      response.setHeader("Cache-Control", "no-store");
      const support = getSupportConfig ? await getSupportConfig() : null;
      response.status(200).json({
        support: support ?? {
          enabled: true,
          merchantName: "FamilyCradle",
          nmid: null,
          qrisImageData: null,
          noteEn: null,
          noteId: null,
          updatedAt: new Date(0).toISOString(),
        },
      });
    } catch (error) {
      next(error);
    }
  });
  if (internalPurgeHandler) {
    app.post("/internal/jobs/purge", internalPurgeHandler);
  }
  if (internalReminderHandler) {
    app.post("/internal/jobs/reminders", internalReminderHandler);
  }
  const importJson = express.json({ limit: "2mb", strict: true });
  const photoJson = express.json({ limit: "512kb", strict: true });
  const standardJson = express.json({ limit: "100kb", strict: true });
  app.use((request, response, next) => {
    const largeUpload =
      (request.method === "POST" &&
        (/^\/api\/families\/[^/]+\/import\/csv\/?$/.test(request.path) ||
          /^\/api\/children\/[^/]+\/curhat\/?$/.test(request.path) ||
          /^\/api\/support\/notes\/?$/.test(request.path))) ||
      (request.method === "PUT" &&
        /^\/api\/admin\/support-config\/?$/.test(request.path));
    if (largeUpload) return importJson(request, response, next);
    const photoUpload =
      (request.method === "POST" &&
        /^\/api\/children\/[^/]+\/growth\/?$/.test(request.path)) ||
      (request.method === "PUT" &&
        /^\/api\/children\/[^/]+\/photo\/?$/.test(request.path));
    return (photoUpload ? photoJson : standardJson)(request, response, next);
  });
  if (apiAuthMiddleware) {
    app.use("/api", apiAuthMiddleware);
  }
  if (apiRateLimitMiddleware) {
    app.use("/api", apiRateLimitMiddleware);
  }
  app.use("/api", (request, response, next) => {
    const requestOrigin = request.get("origin");
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(request.method) &&
      (!requestOrigin || !allowedAppOrigins.has(requestOrigin))
    ) {
      response.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "Request origin is not allowed.",
        },
      });
      return;
    }
    next();
  });
  if (apiRouter) {
    app.use("/api", apiRouter);
  }

  app.get("/healthz", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/readyz", async (request, response) => {
    try {
      await checkDatabase();
      response.status(200).json({ status: "ready" });
    } catch (error) {
      request.log.error({ err: error }, "Database readiness check failed");
      response.status(503).json({ status: "not_ready" });
    }
  });

  app.use((request, response, next) => {
    if (request.path !== "/api" && !request.path.startsWith("/api/")) {
      next();
      return;
    }

    response.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Resource not found.",
      },
    });
  });

  const webBuild = resolve(process.cwd(), "apps/web/dist");
  if (existsSync(webBuild)) {
    app.use(
      express.static(webBuild, {
        index: false,
        maxAge: isProduction ? "1y" : 0,
        setHeaders: (response, filePath) => {
          if (
            /(?:^|[\\/])(?:sw\.js|registerSW\.js|push-sw\.js|manifest\.webmanifest|index\.html)$/.test(
              filePath,
            )
          ) {
            response.setHeader(
              "Cache-Control",
              "no-cache, no-store, must-revalidate",
            );
          }
        },
      }),
    );
    app.get("*", (request, response, next) => {
      if (request.path.startsWith("/api/")) {
        next();
        return;
      }
      response.setHeader(
        "Cache-Control",
        "no-cache, no-store, must-revalidate",
      );
      response.sendFile(resolve(webBuild, "index.html"), (error) => {
        if (error) next(error);
      });
    });
  }

  app.use(
    (
      error: unknown,
      request: express.Request,
      response: express.Response,
      next: express.NextFunction,
    ) => {
      if (response.headersSent) {
        next(error);
        return;
      }

      const invalidJson =
        error instanceof SyntaxError &&
        "status" in error &&
        error.status === 400;
      const tooLarge =
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        error.status === 413;
      request.log.error(
        { errorType: error instanceof Error ? error.name : "UnknownError" },
        "Unhandled request error",
      );
      response.status(invalidJson ? 400 : tooLarge ? 413 : 500).json({
        error: {
          code: invalidJson
            ? "VALIDATION_ERROR"
            : tooLarge
              ? "TOO_LARGE"
              : "INTERNAL",
          message: invalidJson
            ? "Request body must be valid JSON."
            : tooLarge
              ? "Request body is too large."
              : "An unexpected error occurred.",
        },
      });
    },
  );

  return app;
}
