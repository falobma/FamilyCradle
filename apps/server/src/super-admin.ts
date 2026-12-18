import { eq } from "drizzle-orm";
import type { Database } from "./routes/_shared.js";
import { user } from "./db/schema.js";

export const DEFAULT_SUPER_ADMIN_EMAILS = ["falobma36@gmail.com"] as const;

export function parseSuperAdminEmails(raw?: string | null): Set<string> {
  const entries = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  if (entries.length === 0) {
    return new Set(DEFAULT_SUPER_ADMIN_EMAILS);
  }
  return new Set(entries);
}

export function isSuperAdminEmail(
  email: string | null | undefined,
  allowedEmails: ReadonlySet<string> = new Set(DEFAULT_SUPER_ADMIN_EMAILS),
): boolean {
  if (!email) return false;
  return allowedEmails.has(email.trim().toLowerCase());
}

export async function isVerifiedSuperAdmin(
  db: Database,
  userId: string,
  allowedEmails: ReadonlySet<string> = new Set(DEFAULT_SUPER_ADMIN_EMAILS),
): Promise<{ ok: true; email: string } | { ok: false }> {
  const row = await db
    .select({
      email: user.email,
      emailVerified: user.emailVerified,
      tosVersion: user.tosVersion,
    })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  if (!row || !row.emailVerified || row.tosVersion === "deleted") {
    return { ok: false };
  }
  if (!isSuperAdminEmail(row.email, allowedEmails)) {
    return { ok: false };
  }
  return { ok: true, email: row.email };
}
