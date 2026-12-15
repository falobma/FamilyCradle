import {
  CreateMpasiFoodSchema,
  UpdateMpasiFoodSchema,
} from "@familycradle/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Router } from "express";
import { auditLog, child, mpasiFood } from "../../db/schema.js";
import { createUuidV7 } from "../../ids.js";
import {
  bumpFamilyRev as bump,
  routeHandler as handler,
  routeParam as param,
  sendError as err,
  sessionUserId as uid,
} from "../_shared.js";
import type { Database as Db } from "../_shared.js";
import { allergens, membership } from "./helpers.js";

export function registerFoodRoutes(router: Router, db: Db) {
  router.get(
    "/children/:cid/foods",
    handler(async (req, res) => {
      const userId = uid(res);
      const cid = param(req, "cid");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const target = await db
        .select({ familyId: child.familyId })
        .from(child)
        .where(and(eq(child.id, cid), isNull(child.deletedAt)))
        .get();
      if (!target || !(await membership(db, target.familyId, userId)))
        return void err(res, 404, "NOT_FOUND", "Child not found.");
      const foods = await db
        .select()
        .from(mpasiFood)
        .where(eq(mpasiFood.childId, cid));
      res.json({ items: foods });
    }),
  );

  router.post(
    "/children/:cid/foods",
    handler(async (req, res) => {
      const userId = uid(res);
      const cid = param(req, "cid");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const body = CreateMpasiFoodSchema.safeParse(req.body);
      if (!body.success)
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Request validation failed.",
        );
      const target = await db
        .select({ familyId: child.familyId })
        .from(child)
        .where(and(eq(child.id, cid), isNull(child.deletedAt)))
        .get();
      if (!target || !(await membership(db, target.familyId, userId)))
        return void err(res, 404, "NOT_FOUND", "Child not found.");
      const now = new Date().toISOString();
      const name = body.data.name.toLowerCase();
      const flagged = body.data.isCommonAllergen ?? allergens.has(name);
      const foodId = createUuidV7();
      await db.transaction(async (tx) => {
        const rev = await bump(tx, target.familyId);
        await tx
          .insert(mpasiFood)
          .values({
            id: foodId,
            familyId: target.familyId,
            childId: cid,
            name,
            foodGroup: body.data.foodGroup,
            isCommonAllergen: flagged,
            createdBy: userId,
            createdAt: now,
            updatedAt: now,
            updatedBy: userId,
            rev,
          })
          .onConflictDoNothing();
        const [food] = await tx
          .select()
          .from(mpasiFood)
          .where(and(eq(mpasiFood.childId, cid), eq(mpasiFood.name, name)));
        if (!food) throw new Error("Food could not be created.");
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: target.familyId,
          actorUserId: userId,
          entityType: "mpasi_food",
          entityId: food.id,
          action: "create",
          changes: JSON.stringify({
            foodGroup: food.foodGroup,
            isCommonAllergen: food.isCommonAllergen,
          }),
          at: now,
        });
      });
      const food = await db
        .select()
        .from(mpasiFood)
        .where(and(eq(mpasiFood.childId, cid), eq(mpasiFood.name, name)))
        .get();
      res.status(201).json(food);
    }),
  );

  router.patch(
    "/foods/:id",
    handler(async (req, res) => {
      const userId = uid(res);
      const id = param(req, "id");
      if (!userId)
        return void err(
          res,
          401,
          "UNAUTHENTICATED",
          "Authentication required.",
        );
      const body = UpdateMpasiFoodSchema.safeParse(req.body);
      if (!body.success)
        return void err(
          res,
          400,
          "VALIDATION_ERROR",
          "Request validation failed.",
        );
      const current = await db
        .select()
        .from(mpasiFood)
        .where(eq(mpasiFood.id, id))
        .get();
      if (!current || !(await membership(db, current.familyId, userId)))
        return void err(res, 404, "NOT_FOUND", "Food not found.");
      const now = new Date().toISOString();
      const updated = await db.transaction(async (tx) => {
        const rev = await bump(tx, current.familyId);
        const [food] = await tx
          .update(mpasiFood)
          .set({
            ...body.data,
            updatedAt: now,
            updatedBy: userId,
            version: sql`${mpasiFood.version} + 1`,
            rev,
          })
          .where(eq(mpasiFood.id, id))
          .returning();
        if (!food) throw new Error("Food could not be updated.");
        await tx.insert(auditLog).values({
          id: createUuidV7(),
          familyId: current.familyId,
          actorUserId: userId,
          entityType: "mpasi_food",
          entityId: id,
          action: "update",
          changes: JSON.stringify(body.data),
          at: now,
        });
        return food;
      });
      res.json(updated);
    }),
  );
}
