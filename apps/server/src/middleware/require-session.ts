import { fromNodeHeaders } from "better-auth/node";
import type { RequestHandler } from "express";
import { isUserAccountDisabled } from "../account-control.js";
import type { createAuth } from "../auth.js";
import type { Database } from "../routes/_shared.js";

type Auth = ReturnType<typeof createAuth>;

export function requireSession(auth: Auth, db?: Database): RequestHandler {
  return async (request, response, next) => {
    try {
      const session = await auth.api.getSession({
        headers: fromNodeHeaders(request.headers),
      });

      if (!session) {
        response.status(401).json({
          error: {
            code: "UNAUTHENTICATED",
            message: "Authentication required.",
          },
        });
        return;
      }

      if (db && session.user?.id) {
        const state = await isUserAccountDisabled(db, session.user.id);
        if (state.disabled) {
          response.status(403).json({
            error: {
              code: "ACCOUNT_DISABLED",
              message:
                "This account has been disabled. Please contact support.",
            },
          });
          return;
        }
      }

      response.locals.session = session;
      next();
    } catch (error) {
      next(error);
    }
  };
}
