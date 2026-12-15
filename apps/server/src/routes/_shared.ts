import { eq, sql } from "drizzle-orm";
import type { Request, Response } from "express";
import type { z } from "zod";
import type { createDatabase } from "../db/client.js";
import { familyRevCounter } from "../db/schema.js";

export type Database = ReturnType<typeof createDatabase>["db"];
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function sessionUserId(response: Response): string | null {
  const session: unknown = response.locals.session;
  if (typeof session !== "object" || session === null || !("user" in session)) {
    return null;
  }
  const sessionUser = session.user;
  if (
    typeof sessionUser !== "object" ||
    sessionUser === null ||
    !("id" in sessionUser) ||
    typeof sessionUser.id !== "string"
  ) {
    return null;
  }
  return sessionUser.id;
}

export function sendError(
  response: Response,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
) {
  response.status(status).json({
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  });
}

export function routeParam(request: Request, key: string): string {
  return request.params[key] ?? "";
}

export function routeHandler(
  fn: (request: Request, response: Response) => Promise<void>,
) {
  return (
    request: Request,
    response: Response,
    next: (error?: unknown) => void,
  ) => {
    void fn(request, response).catch(next);
  };
}

export function parseBody<T extends z.ZodType>(
  request: Request,
  response: Response,
  schema: T,
): z.output<T> | null {
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) {
    sendError(response, 400, "VALIDATION_ERROR", "Request validation failed.", {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
    return null;
  }
  return parsed.data;
}

export async function bumpFamilyRev(
  transaction: Transaction,
  familyId: string,
) {
  const [counter] = await transaction
    .update(familyRevCounter)
    .set({ rev: sql`${familyRevCounter.rev} + 1` })
    .where(eq(familyRevCounter.familyId, familyId))
    .returning({ rev: familyRevCounter.rev });
  if (!counter) {
    throw new Error("Family revision counter is missing.");
  }
  return counter.rev;
}
