import type { RequestHandler } from "express";
import type { createDatabase } from "../db/client.js";
import type { Environment } from "../config.js";
import { purgeExpiredData } from "../purge.js";
import { dispatchReminders } from "../reminder-dispatcher.js";

type Database = ReturnType<typeof createDatabase>["db"];

export function createInternalJobHandlers(
  db: Database,
  environment: Environment,
) {
  let verifierPromise: Promise<
    InstanceType<(typeof import("google-auth-library"))["OAuth2Client"]>
  > | null = null;

  const getVerifier = () => {
    if (!verifierPromise) {
      verifierPromise = import("google-auth-library").then(
        ({ OAuth2Client }) => new OAuth2Client(),
      );
    }
    return verifierPromise;
  };

  const createHandler =
    (job: "purge" | "reminders"): RequestHandler =>
    async (request, response) => {
      const match = /^Bearer\s+(.+)$/i.exec(request.get("authorization") ?? "");
      if (!match?.[1]) {
        response.status(401).json({
          error: { code: "UNAUTHENTICATED", message: "Unauthorized" },
        });
        return;
      }

      try {
        const verifier = await getVerifier();
        const ticket = await verifier.verifyIdToken({
          idToken: match[1],
          audience: environment.INTERNAL_JOB_AUDIENCE,
        });
        const payload = ticket.getPayload();
        if (
          payload?.aud !== environment.INTERNAL_JOB_AUDIENCE ||
          payload.email !== environment.INTERNAL_JOB_SA_EMAIL ||
          payload.email_verified !== true
        ) {
          response.status(401).json({
            error: { code: "UNAUTHENTICATED", message: "Unauthorized" },
          });
          return;
        }
      } catch {
        response.status(401).json({
          error: { code: "UNAUTHENTICATED", message: "Unauthorized" },
        });
        return;
      }

      try {
        const result =
          job === "purge"
            ? await purgeExpiredData(db)
            : await dispatchReminders(db, environment);
        response.json(result);
      } catch (error) {
        request.log.error(
          { errorType: error instanceof Error ? error.name : "UnknownError" },
          `Scheduled ${job} job failed`,
        );
        response.status(500).json({
          error: { code: "INTERNAL", message: "Scheduled job failed" },
        });
      }
    };

  return {
    purge: createHandler("purge"),
    reminders: createHandler("reminders"),
  };
}
