import { config as loadDotEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export function loadEnvironmentFile() {
  loadDotEnv({
    path: fileURLToPath(new URL("../../../.env", import.meta.url)),
  });
}

const EnvironmentSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
    APP_URL: z.url(),
    BETTER_AUTH_URL: z.url(),
    BETTER_AUTH_SECRET: z.string().min(32),
    TRUSTED_PROXIES: z.string().default(""),
    TURSO_DATABASE_URL: z.url(),
    TURSO_AUTH_TOKEN: z.string().min(1),
    SMTP_USER: z.email(),
    SMTP_APP_PASSWORD: z.string().min(1),
    INTERNAL_JOB_AUDIENCE: z.string().min(1),
    INTERNAL_JOB_SA_EMAIL: z.email(),
    AI_API_KEY: z.string().min(1).optional(),
    AI_MODEL: z.string().min(1).default("openai/gpt-6-luna"),
    AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY: z.coerce
      .number()
      .int()
      .positive()
      .default(50),
    AI_DAILY_GLOBAL_LIMIT_PER_FAMILY: z.coerce
      .number()
      .int()
      .positive()
      .default(200),
    AI_WEEKLY_LIMIT_PER_FAMILY: z.coerce.number().int().positive().default(10),
    VAPID_PUBLIC_KEY: z.string().min(1).optional(),
    VAPID_PRIVATE_KEY: z.string().min(1).optional(),
    VAPID_SUBJECT: z.string().min(1).optional(),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    SUPER_ADMIN_EMAILS: z.string().default("falobma36@gmail.com"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
  })
  .refine(
    (environment) => environment.APP_URL === environment.BETTER_AUTH_URL,
    {
      path: ["BETTER_AUTH_URL"],
      message: "Must match APP_URL for same-origin authentication.",
    },
  )
  .refine(
    (environment) =>
      Boolean(environment.VAPID_PUBLIC_KEY) ===
        Boolean(environment.VAPID_PRIVATE_KEY) &&
      Boolean(environment.VAPID_PUBLIC_KEY) ===
        Boolean(environment.VAPID_SUBJECT),
    {
      path: ["VAPID_PUBLIC_KEY"],
      message:
        "VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT must be configured together.",
    },
  )
  .refine(
    (environment) =>
      Boolean(environment.GOOGLE_CLIENT_ID) ===
      Boolean(environment.GOOGLE_CLIENT_SECRET),
    {
      path: ["GOOGLE_CLIENT_ID"],
      message:
        "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured together.",
    },
  )
  .refine(
    (environment) =>
      environment.NODE_ENV !== "production" ||
      environment.TRUSTED_PROXIES.split(",").some((proxy) => proxy.trim()),
    {
      path: ["TRUSTED_PROXIES"],
      message:
        "At least one trusted proxy IP or CIDR is required in production.",
    },
  );

export type Environment = z.infer<typeof EnvironmentSchema>;

export function readEnvironment(
  source: NodeJS.ProcessEnv = process.env,
): Environment {
  const parsed = EnvironmentSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid server environment:\n${problems}`);
  }
  return parsed.data;
}
