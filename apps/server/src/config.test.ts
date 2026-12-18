import { describe, expect, it } from "vitest";
import { readEnvironment } from "./config.js";

const validEnvironment = {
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
};

describe("server environment", () => {
  it("accepts a libSQL URL and ignores unrelated process variables", () => {
    const environment = readEnvironment({
      ...validEnvironment,
      PATH: "ignored",
    });

    expect(environment.TURSO_DATABASE_URL).toBe(
      "libsql://familycradle-dev-example.turso.io",
    );
    expect(environment.PORT).toBe(8080);
    expect(environment.AI_MODEL).toBe("openai/gpt-6-luna");
    expect(environment.AI_API_KEY).toBeUndefined();
    expect(environment.AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY).toBe(50);
    expect(environment.AI_DAILY_GLOBAL_LIMIT_PER_FAMILY).toBe(200);
    expect(environment.AI_WEEKLY_LIMIT_PER_FAMILY).toBe(10);
  });

  it("accepts custom AI family quota limits", () => {
    const environment = readEnvironment({
      ...validEnvironment,
      AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY: "75",
      AI_DAILY_GLOBAL_LIMIT_PER_FAMILY: "300",
      AI_WEEKLY_LIMIT_PER_FAMILY: "12",
    });

    expect(environment.AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY).toBe(75);
    expect(environment.AI_DAILY_GLOBAL_LIMIT_PER_FAMILY).toBe(300);
    expect(environment.AI_WEEKLY_LIMIT_PER_FAMILY).toBe(12);
  });

  it("rejects auth URLs that do not match the app origin", () => {
    expect(() =>
      readEnvironment({
        ...validEnvironment,
        BETTER_AUTH_URL: "http://localhost:8080",
      }),
    ).toThrow("Must match APP_URL");
  });

  it("requires trusted proxy ranges in production", () => {
    expect(() =>
      readEnvironment({
        ...validEnvironment,
        NODE_ENV: "production",
      }),
    ).toThrow("At least one trusted proxy");
    expect(
      readEnvironment({
        ...validEnvironment,
        NODE_ENV: "production",
        TRUSTED_PROXIES: "192.0.2.0/24",
      }).TRUSTED_PROXIES,
    ).toBe("192.0.2.0/24");
  });

  it("requires Google OAuth client ID and secret together", () => {
    expect(() =>
      readEnvironment({
        ...validEnvironment,
        GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
      }),
    ).toThrow("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET");

    const configured = readEnvironment({
      ...validEnvironment,
      GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "test-client-secret",
    });
    expect(configured.GOOGLE_CLIENT_ID).toBe(
      "test-client-id.apps.googleusercontent.com",
    );
    expect(configured.GOOGLE_CLIENT_SECRET).toBe("test-client-secret");
  });
});
