import * as webPush from "web-push";
import { loadEnvironmentFile, readEnvironment } from "../config.js";
import { createEmailTransport } from "../email.js";

function parseUrlFlag(argv: string[]): string | null {
  const index = argv.indexOf("--url");
  if (index === -1) return null;
  const target = argv[index + 1];
  if (!target) {
    throw new Error("--url requires an origin argument.");
  }
  return new URL(target).origin;
}

async function main() {
  const argv = process.argv.slice(2);
  loadEnvironmentFile();
  const environment = readEnvironment();
  const checkSmtp = argv.includes("--smtp");
  const origin = parseUrlFlag(argv);

  let vapidStatus: "configured" | "skipped" = "skipped";
  if (
    environment.VAPID_PUBLIC_KEY &&
    environment.VAPID_PRIVATE_KEY &&
    environment.VAPID_SUBJECT
  ) {
    webPush.setVapidDetails(
      environment.VAPID_SUBJECT,
      environment.VAPID_PUBLIC_KEY,
      environment.VAPID_PRIVATE_KEY,
    );
    vapidStatus = "configured";
  }

  let smtpStatus: "verified" | "skipped" = "skipped";
  if (checkSmtp) {
    const transporter = createEmailTransport(environment);
    await transporter.verify();
    smtpStatus = "verified";
  }

  let healthStatus: "ok" | "skipped" = "skipped";
  if (origin) {
    for (const endpoint of ["/healthz", "/readyz"]) {
      const response = await fetch(`${origin}${endpoint}`);
      if (response.status !== 200) {
        throw new Error(
          `Staging health check ${endpoint} returned HTTP ${response.status}.`,
        );
      }
    }
    healthStatus = "ok";
  }

  console.log(
    JSON.stringify({
      environment: environment.NODE_ENV,
      appOrigin: new URL(environment.APP_URL).origin,
      vapid: vapidStatus,
      smtp: smtpStatus,
      health: healthStatus,
    }),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
