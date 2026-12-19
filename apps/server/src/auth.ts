import { createHash } from "node:crypto";
import { APIError, createAuthMiddleware, getIP } from "better-auth/api";
import { betterAuth } from "better-auth";
import { haveIBeenPwned } from "better-auth/plugins";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { lte, sql } from "drizzle-orm";
import type { Logger } from "pino";
import type { Environment } from "./config.js";
import type { createDatabase } from "./db/client.js";
import { authEmailRateLimit, familyAuthSchema } from "./db/schema.js";
import { createUserProfile } from "./db/user-profile.js";
import { anonymizeAccountReferences } from "./account-deletion.js";
import {
  isUserAccountDisabled,
  isUserEmailDisabled,
} from "./account-control.js";

type Database = ReturnType<typeof createDatabase>["db"];
type EmailTransport = {
  sendMail: (message: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }) => Promise<unknown>;
};
type SyntheticUserParameters = {
  coreFields: {
    name: string;
    email: string;
    emailVerified: boolean;
    image: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  additionalFields: Record<string, unknown>;
  id: string;
};
const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;

function rateLimitKey(scope: string) {
  return createHash("sha256").update(scope).digest("hex");
}

type AuthEmailKind = "verification" | "password-reset";

export function buildAuthActionUrl(
  environment: Environment,
  url: string,
  callbackPath: "/account" | "/reset-password",
) {
  const appUrl = new URL(environment.APP_URL);
  const actionUrl = new URL(url, appUrl);
  actionUrl.protocol = appUrl.protocol;
  actionUrl.host = appUrl.host;
  actionUrl.searchParams.set(
    "callbackURL",
    `${appUrl.origin}${callbackPath}${callbackPath === "/account" ? "?verified=true" : ""}`,
  );
  return actionUrl.toString();
}

function localizedEmail(
  kind: AuthEmailKind,
  url: string,
  acceptLanguage: string | null,
) {
  const isIndonesian = acceptLanguage?.toLowerCase().startsWith("id") ?? false;
  const messages = {
    verification: isIndonesian
      ? {
          subject: "Verifikasi email FamilyCradle",
          body: `Verifikasi alamat email Anda dengan membuka tautan ini:\n${url}`,
        }
      : {
          subject: "Verify your FamilyCradle email",
          body: `Verify your email address by opening this link:\n${url}`,
        },
    "password-reset": isIndonesian
      ? {
          subject: "Atur ulang kata sandi FamilyCradle",
          body: `Atur ulang kata sandi Anda dengan membuka tautan ini:\n${url}`,
        }
      : {
          subject: "Reset your FamilyCradle password",
          body: `Reset your password by opening this link:\n${url}`,
        },
  };

  return messages[kind];
}

export function createAuth(
  environment: Environment,
  database: Database,
  emailTransport: EmailTransport,
  logger: Logger,
  extraTrustedOrigins: string[] = [],
) {
  async function sendAuthEmail(
    to: string,
    kind: AuthEmailKind,
    url: string,
    acceptLanguage: string | null,
  ) {
    const message = localizedEmail(kind, url, acceptLanguage);
    await emailTransport.sendMail({
      from: `FamilyCradle <${environment.SMTP_USER}>`,
      to,
      subject: message.subject,
      text: message.body,
    });
  }

  function dispatchAuthEmail(
    to: string,
    kind: AuthEmailKind,
    url: string,
    acceptLanguage: string | null,
  ) {
    void sendAuthEmail(to, kind, url, acceptLanguage).catch(
      (error: unknown) => {
        const code =
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          typeof error.code === "string"
            ? error.code
            : undefined;
        logger.error(
          {
            provider: "gmail-smtp",
            ...(code ? { code } : {}),
            errorType: error instanceof Error ? error.name : "UnknownError",
          },
          "Authentication email delivery failed; the user can request another email",
        );
      },
    );
  }

  async function enforceEmailRateLimit(
    scope: string,
    max: number,
    windowSeconds: number,
  ) {
    const now = Date.now();
    const resetBefore = now - windowSeconds * 1000;
    await database
      .delete(authEmailRateLimit)
      .where(
        lte(authEmailRateLimit.windowStartedAt, now - RATE_LIMIT_RETENTION_MS),
      );

    const [result] = await database
      .insert(authEmailRateLimit)
      .values({
        key: rateLimitKey(scope),
        count: 1,
        windowStartedAt: now,
      })
      .onConflictDoUpdate({
        target: authEmailRateLimit.key,
        set: {
          count: sql`CASE WHEN ${authEmailRateLimit.windowStartedAt} <= ${resetBefore} THEN 1 ELSE ${authEmailRateLimit.count} + 1 END`,
          windowStartedAt: sql`CASE WHEN ${authEmailRateLimit.windowStartedAt} <= ${resetBefore} THEN ${now} ELSE ${authEmailRateLimit.windowStartedAt} END`,
        },
      })
      .returning({ count: authEmailRateLimit.count });

    if (!result || result.count > max) {
      throw new APIError("TOO_MANY_REQUESTS", {
        message: "Too many authentication attempts. Try again later.",
      });
    }
  }

  const googleSocialProvider =
    environment.GOOGLE_CLIENT_ID && environment.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: environment.GOOGLE_CLIENT_ID,
            clientSecret: environment.GOOGLE_CLIENT_SECRET,
            prompt: "select_account" as const,
            disableImplicitSignUp: true,
          },
        }
      : undefined;

  return betterAuth({
    appName: "FamilyCradle",
    baseURL: environment.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: environment.BETTER_AUTH_SECRET,
    trustedOrigins: [environment.APP_URL, ...extraTrustedOrigins],
    database: drizzleAdapter(database, {
      provider: "sqlite",
      schema: familyAuthSchema,
      transaction: true,
    }),
    ...(googleSocialProvider ? { socialProviders: googleSocialProvider } : {}),
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      customSyntheticUser: ({
        coreFields,
        additionalFields,
        id,
      }: SyntheticUserParameters) => ({
        ...coreFields,
        ...additionalFields,
        termsAccepted: true,
        privacyAccepted: true,
        adultConfirmed: true,
        authorizedCaregiver: true,
        tosAcceptedAt: new Date(),
        tosVersion: "terms-1/privacy-1",
        id,
      }),
      sendResetPassword: async ({ user, url }, request) => {
        dispatchAuthEmail(
          user.email,
          "password-reset",
          buildAuthActionUrl(environment, url, "/reset-password"),
          request?.headers.get("accept-language") ?? null,
        );
      },
    },
    emailVerification: {
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: async ({ user, url }, request) => {
        dispatchAuthEmail(
          user.email,
          "verification",
          buildAuthActionUrl(environment, url, "/account"),
          request?.headers.get("accept-language") ?? null,
        );
      },
    },
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await anonymizeAccountReferences(database, user.id);
        },
      },
      additionalFields: {
        termsAccepted: {
          type: "boolean",
          required: true,
          input: true,
          returned: false,
          defaultValue: false,
        },
        privacyAccepted: {
          type: "boolean",
          required: true,
          input: true,
          returned: false,
          defaultValue: false,
        },
        adultConfirmed: {
          type: "boolean",
          required: true,
          input: true,
          returned: false,
          defaultValue: false,
        },
        authorizedCaregiver: {
          type: "boolean",
          required: true,
          input: true,
          returned: false,
          defaultValue: false,
        },
        tosAcceptedAt: {
          type: "date",
          required: true,
          input: false,
          returned: false,
          defaultValue: () => new Date(),
        },
        tosVersion: {
          type: "string",
          required: true,
          input: false,
          returned: false,
          defaultValue: "terms-1/privacy-1",
        },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (newSession) => {
            const state = await isUserAccountDisabled(
              database,
              newSession.userId,
            );
            if (state.disabled) {
              throw new APIError("FORBIDDEN", {
                message:
                  "This account has been disabled. Please contact support.",
              });
            }
          },
        },
      },
      user: {
        create: {
          after: async (user, context) => {
            if (!(user.tosAcceptedAt instanceof Date)) {
              throw new Error("Missing server-recorded terms acceptance time");
            }
            if (typeof user.tosVersion !== "string") {
              throw new Error("Missing server-recorded terms version");
            }

            const safeDisplayName = user.name.trim().slice(0, 40) || "Parent";
            await createUserProfile(
              database,
              {
                id: user.id,
                name: safeDisplayName,
                tosAcceptedAt: user.tosAcceptedAt,
                tosVersion: user.tosVersion,
              },
              context?.request?.headers.get("accept-language") ?? null,
            );
          },
        },
      },
    },
    session: {
      expiresIn: 7 * 24 * 60 * 60,
      updateAge: 60 * 60,
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 5 * 60,
      max: 300,
      customRules: {
        "/sign-up/email": {
          window: 60 * 60,
          max: 5,
        },
        "/sign-in/email": false,
        "/request-password-reset": false,
      },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (context.path === "/sign-up/email") {
          if (
            context.body?.termsAccepted !== true ||
            context.body?.privacyAccepted !== true ||
            context.body?.adultConfirmed !== true ||
            context.body?.authorizedCaregiver !== true
          ) {
            throw new APIError("BAD_REQUEST", {
              message:
                "Terms, privacy, age, and caregiver confirmations are required.",
            });
          }
          if (
            typeof context.body.name !== "string" ||
            context.body.name.trim().length < 1 ||
            context.body.name.trim().length > 40
          ) {
            throw new APIError("BAD_REQUEST", {
              message: "Display name must be between 1 and 40 characters.",
            });
          }
          return;
        }

        if (
          context.path !== "/sign-in/email" &&
          context.path !== "/request-password-reset" &&
          context.path !== "/send-verification-email"
        ) {
          return;
        }

        const email =
          typeof context.body?.email === "string"
            ? context.body.email.trim().toLowerCase()
            : "";
        if (email) {
          const disabledState = await isUserEmailDisabled(database, email);
          if (disabledState.disabled) {
            throw new APIError("FORBIDDEN", {
              message:
                "This account has been disabled. Please contact support.",
            });
          }
        }
        const ipAddress = context.request
          ? getIP(context.request, context.context.options)
          : null;

        if (context.path === "/sign-in/email") {
          await enforceEmailRateLimit(
            `sign-in-ip:${ipAddress ?? "unknown"}`,
            60,
            15 * 60,
          );
          await enforceEmailRateLimit(
            `sign-in:${ipAddress ?? "unknown"}:${email}`,
            15,
            15 * 60,
          );
          return;
        }

        const scope =
          context.path === "/send-verification-email"
            ? "verification-email"
            : "password-reset";
        await enforceEmailRateLimit(
          `email-action-ip:${ipAddress ?? "unknown"}`,
          20,
          60 * 60,
        );
        await enforceEmailRateLimit(
          `${scope}:${email || ipAddress || "unknown"}`,
          3,
          60 * 60,
        );
      }),
    },
    advanced: {
      useSecureCookies: environment.NODE_ENV === "production",
      ipAddress: {
        trustedProxies: environment.TRUSTED_PROXIES.split(",")
          .map((proxy) => proxy.trim())
          .filter(Boolean),
      },
    },
    plugins: [haveIBeenPwned()],
  });
}
